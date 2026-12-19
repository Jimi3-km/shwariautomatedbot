/**
 * M-Pesa STK push through Safaricom's Daraja API, with the business's own app.
 *
 * The prompt goes to the customer's phone and the money goes straight to the
 * business's paybill or till. Daraja does not sign its callbacks, so a callback
 * only prompts us to ask: a payment counts when Safaricom, queried with the
 * business's own credentials, says it succeeded.
 */
import crypto from 'node:crypto';
import { serviceClient } from '../supabase.js';
import { encryptToken, decryptToken } from './meta/tokens.js';
import { publicApiUrl } from '../config/publicUrl.js';
import { OFFICIAL_APP_URL } from './authEmail.js';
import { dueOn, recordPaid, type CollectKind } from './collect.js';

const HOSTS = { sandbox: 'https://sandbox.safaricom.co.ke', production: 'https://api.safaricom.co.ke' };
export type DarajaEnvironment = keyof typeof HOSTS;

interface Credentials { key: string; secret: string; passkey: string }
export interface DarajaAccount {
  environment: DarajaEnvironment; kind: 'paybill' | 'till';
  shortcode: string; till_number: string | null; credentials_cipher: string;
}

/** Safaricom refuses callback addresses with "mpesa" or "safaricom" in them. */
const base = () => (publicApiUrl() || OFFICIAL_APP_URL).replace(/\/+$/, '');
const callbackUrl = (reference: string) => `${base()}/api/webhooks/daraja/${reference}`;

export async function darajaOf(tenantId: string): Promise<DarajaAccount | null> {
  const { data } = await serviceClient.from('daraja_accounts')
    .select('environment, kind, shortcode, till_number, credentials_cipher').eq('tenant_id', tenantId).maybeSingle();
  return (data as DarajaAccount) ?? null;
}

/** 07.., 01.., +254.. and 254.. are all the same phone to Safaricom. */
export function msisdn(raw: string): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  const local = digits.startsWith('254') ? digits.slice(3) : digits.startsWith('0') ? digits.slice(1) : digits;
  return /^[17]\d{8}$/.test(local) ? `254${local}` : null;
}

async function accessToken(environment: DarajaEnvironment, c: Credentials): Promise<string> {
  const res = await fetch(`${HOSTS[environment]}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${Buffer.from(`${c.key}:${c.secret}`).toString('base64')}` },
    signal: AbortSignal.timeout(15_000),
  });
  const json: any = await res.json().catch(() => null);
  if (!res.ok || !json?.access_token) throw new Error('Safaricom did not accept the consumer key and secret.');
  return json.access_token;
}

async function call(account: DarajaAccount, path: string, body: Record<string, unknown>): Promise<any> {
  const c = JSON.parse(decryptToken(account.credentials_cipher)) as Credentials;
  // Safaricom wants East Africa Time, yyyymmddhhmmss.
  const timestamp = new Date(Date.now() + 3 * 3_600_000).toISOString().replace(/\D/g, '').slice(0, 14);
  const res = await fetch(`${HOSTS[account.environment]}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken(account.environment, c)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      BusinessShortCode: account.shortcode,
      Password: Buffer.from(`${account.shortcode}${c.passkey}${timestamp}`).toString('base64'),
      Timestamp: timestamp,
      ...body,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const json: any = await res.json().catch(() => null);
  if (!res.ok || !json) throw new Error(json?.errorMessage || `Safaricom answered ${res.status}`);
  return json;
}

export async function connectDaraja(input: {
  tenantId: string; userId: string; environment: string; kind: string;
  shortcode: string; tillNumber: string; key: string; secret: string; passkey: string;
}): Promise<void> {
  const environment = input.environment === 'production' ? 'production' : 'sandbox';
  const kind = input.kind === 'till' ? 'till' : 'paybill';
  if (!/^\d{5,8}$/.test(input.shortcode)) throw new Error('Enter the shortcode using digits only.');
  if (kind === 'till' && !/^\d{5,8}$/.test(input.tillNumber)) throw new Error('Enter the till number using digits only.');
  if (!input.key || !input.secret || !input.passkey) throw new Error('Enter the consumer key, consumer secret and passkey.');
  const credentials = { key: input.key, secret: input.secret, passkey: input.passkey };
  await accessToken(environment, credentials); // Safaricom refuses a wrong pair
  const { error } = await serviceClient.from('daraja_accounts').upsert({
    tenant_id: input.tenantId, environment, kind, shortcode: input.shortcode,
    till_number: kind === 'till' ? input.tillNumber : null,
    credentials_cipher: encryptToken(JSON.stringify(credentials)), connected_by: input.userId,
  });
  if (error) throw new Error('Could not save the connection.');
}

export interface Attempt { created_at: string; status: 'pending' | 'paid' | 'review' | 'failed' }

/**
 * Whether another prompt may be sent to a phone. `attempts` are the prompts
 * already sent to it in the last 24 hours, newest first. Returns the reason to
 * refuse, or null to send.
 */
export function mayPrompt(attempts: Attempt[], now: Date = new Date()): string | null {
  const last = attempts[0];
  // One prompt on screen at a time; an unanswered one lapses in about a minute.
  if (last?.status === 'pending' && now.getTime() - new Date(last.created_at).getTime() < 90_000) {
    return 'A request is already on your phone. Please wait a minute and try again.';
  }
  // Ignored or refused prompts are what a stranger's number would show.
  if (attempts.filter((x) => x.status === 'pending' || x.status === 'failed').length >= 3) {
    return 'Too many requests to this number today. Please pay the business another way.';
  }
  // Paid ones do not count against a regular customer, up to a ceiling.
  if (attempts.length >= 10) return 'This number has reached the limit for today.';
  return null;
}

export async function promptPayment(kind: CollectKind, recordId: string, phone: string): Promise<{ reference: string } | { error: string }> {
  const to = msisdn(phone);
  if (!to) return { error: 'Enter a Safaricom number, for example 0712 345 678.' };
  const due = await dueOn(kind, recordId);
  if (!due) return { error: 'There is nothing to pay here.' };
  if (due.paid) return { error: 'This has already been paid. Thank you.' };
  const account = await darajaOf(due.tenantId);
  if (!account || due.currency !== 'KES') return { error: 'This business does not take M-Pesa requests for this.' };

  const { data: attempts, error: readError } = await serviceClient.from('collections')
    .select('created_at, status').eq('phone', to)
    .gte('created_at', new Date(Date.now() - 24 * 3_600_000).toISOString())
    .order('created_at', { ascending: false });
  if (readError) return { error: 'Could not send the request. Please try again.' };
  const refusal = mayPrompt((attempts ?? []) as Attempt[]);
  if (refusal) return { error: refusal };

  const reference = `stk-${crypto.randomUUID()}`;
  const amount = Math.ceil(due.amount); // M-Pesa takes whole shillings
  const { error } = await serviceClient.from('collections').insert({
    reference, tenant_id: due.tenantId, kind, record_id: String(recordId),
    amount, currency: 'KES', provider: 'daraja', phone: to,
  });
  if (error) return { error: 'Could not send the request. Please try again.' };

  try {
    const sent = await call(account, '/mpesa/stkpush/v1/processrequest', {
      TransactionType: account.kind === 'till' ? 'CustomerBuyGoodsOnline' : 'CustomerPayBillOnline',
      Amount: amount,
      PartyA: to,
      PartyB: account.kind === 'till' ? account.till_number : account.shortcode,
      PhoneNumber: to,
      CallBackURL: callbackUrl(reference),
      AccountReference: reference.slice(4, 16),
      TransactionDesc: 'Payment',
    });
    if (sent.ResponseCode !== '0') throw new Error(sent.ResponseDescription || 'Refused');
    await serviceClient.from('collections').update({ checkout_request_id: sent.CheckoutRequestID }).eq('reference', reference);
  } catch (e) {
    console.warn('[daraja] prompt not sent:', e instanceof Error ? e.message : e);
    await serviceClient.from('collections').update({ status: 'failed' }).eq('reference', reference);
    return { error: 'M-Pesa did not accept the request. Check the number and try again.' };
  }
  return { reference };
}

/**
 * The query answers that mean the money is not coming. Anything else, such as
 * 4999 ("still under processing"), means ask again later.
 */
const FINAL_FAILURES = new Set([
  '1',    // not enough money
  '1001', // the phone was busy with another M-Pesa session
  '1019', // the request expired
  '1025', // the prompt could not be sent
  '1032', // the customer cancelled
  '1037', // the phone could not be reached
  '2001', // wrong PIN
  '9999', // the prompt could not be sent
]);

export function outcomeOf(resultCode: unknown): 'paid' | 'failed' | 'pending' {
  if (resultCode === undefined || resultCode === null) return 'pending';
  const code = String(resultCode);
  if (code === '0') return 'paid';
  return FINAL_FAILURES.has(code) ? 'failed' : 'pending';
}

/** Ask Safaricom what became of a prompt, and record it if it was paid. */
export async function settleStk(reference: string, receipt?: string): Promise<'paid' | 'pending' | 'failed' | 'review' | 'unknown'> {
  const { data: c } = await serviceClient.from('collections').select('*')
    .eq('reference', reference).eq('provider', 'daraja').maybeSingle();
  if (!c) return 'unknown';
  // A receipt means Safaricom says it was paid, so ask again even if we gave up.
  if (c.status !== 'pending' && !(c.status === 'failed' && receipt)) return c.status;
  const account = await darajaOf(c.tenant_id);
  if (!account || !c.checkout_request_id) return 'pending';

  // While the customer is still deciding, the query answers with an error.
  const result = await call(account, '/mpesa/stkpushquery/v1/query', { CheckoutRequestID: c.checkout_request_id })
    .catch((e) => { console.warn('[daraja] query:', e instanceof Error ? e.message : e); return null; });
  const outcome = outcomeOf(result?.ResultCode);
  if (outcome !== 'paid') {
    if (result?.ResultCode !== undefined) console.warn('[daraja] result', result.ResultCode, result.ResultDesc);
    if (outcome === 'failed') {
      await serviceClient.from('collections').update({ status: 'failed' }).eq('reference', reference);
    }
    return outcome;
  }
  const code = receipt && /^[A-Z0-9]{10}$/.test(receipt) ? receipt : c.checkout_request_id;
  await recordPaid(c, { code, method: 'mpesa' });
  return 'paid';
}

export async function sweepStk(): Promise<number> {
  const since = new Date(Date.now() - 48 * 3_600_000).toISOString();
  const { data } = await serviceClient.from('collections').select('reference')
    .eq('status', 'pending').eq('provider', 'daraja').gte('created_at', since)
    .order('created_at', { ascending: false }).limit(20);
  let paid = 0;
  for (const c of data ?? []) {
    if ((await settleStk(c.reference).catch(() => 'pending')) === 'paid') paid++;
  }
  return paid;
}
