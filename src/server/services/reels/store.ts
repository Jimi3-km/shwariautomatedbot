/**
 * What the reel agent remembers. Everything personal is encrypted at rest.
 */
import { serviceClient } from '../../supabase.js';
import { decryptToken, encryptToken } from '../meta/tokens.js';

export type Status =
  | 'waiting' | 'offered' | 'intro' | 'running' | 'asking' | 'person'
  | 'confirm' | 'submitting' | 'submitted' | 'stopped' | 'failed';

export const ACTIVE: Status[] = ['offered', 'intro', 'running', 'asking', 'person', 'confirm', 'submitting'];

export interface ReviewLine { field: string; value: string }

export interface Detail {
  /** What the browser agent last said, in words for the person. */
  note?: string;
  questions?: string[];
  review?: ReviewLine[];
  /** Where the person has to do their step, and when they last opened it. */
  page?: string;
  openedAt?: number;
  /** Why a reel that came in during another application was not worth applying for. */
  skipped?: string;
}

export interface Application {
  id: string;
  title: string;
  url: string;
  status: Status;
  sessionId: string | null;
  runId: string | null;
  runs: number;
  detail: Detail;
  toldAt: number | null;
  version: number;
  updatedAt: number;
}

export type Change = Partial<Pick<Application, 'status' | 'sessionId' | 'runId' | 'runs' | 'detail' | 'toldAt'>>;

export interface Account { accessToken: string; profileId: string | null; about: string }

export interface Store {
  account(): Promise<Account | null>;
  saveAccount(change: { profileId?: string; about?: string }): Promise<void>;
  /** False when this message was already handled. */
  firstTime(mid: string): Promise<boolean>;
  active(): Promise<Application | null>;
  nextWaiting(): Promise<Application | null>;
  /** The newest finished application the person has not been told about. */
  untold(): Promise<Application | null>;
  /**
   * False when it is already there. With `skipped` it is not applied for, only
   * kept until there is a quiet moment to tell the person why.
   */
  add(input: { sourceKey: string; title: string; url: string; skipped?: string }): Promise<boolean>;
  /** Null when another run changed it first; the caller must then do nothing. */
  move(app: Application, change: Change): Promise<Application | null>;
  /** The password kept for a site, or the one given, once it is stored. */
  passwordFor(host: string, fresh: string): Promise<string>;
}

const igId = () => (process.env.REEL_AGENT_IG_ID ?? '').trim();

function fail(what: string, error: { code?: string } | null): void {
  if (error) throw new Error(`could not ${what} (${error.code ?? 'unknown'})`);
}

const COLUMNS = 'id, title, url, status, session_id, run_id, runs, detail_encrypted, told_at, version, updated_at';

function read(row: any): Application {
  return {
    id: row.id, title: row.title, url: row.url, status: row.status,
    sessionId: row.session_id, runId: row.run_id, runs: row.runs,
    detail: row.detail_encrypted ? JSON.parse(decryptToken(row.detail_encrypted)) as Detail : {},
    toldAt: row.told_at ? Date.parse(row.told_at) : null,
    version: row.version, updatedAt: Date.parse(row.updated_at),
  };
}

async function first(what: string, query: PromiseLike<{ data: any[] | null; error: any }>): Promise<Application | null> {
  const { data, error } = await query;
  fail(what, error);
  return data?.[0] ? read(data[0]) : null;
}

const applications = () => serviceClient.from('reel_applications');

export const databaseStore: Store = {
  async account() {
    const { data, error } = await serviceClient.from('reel_agent')
      .select('access_token_encrypted, browser_profile_id, about_encrypted').eq('ig_id', igId()).limit(1);
    fail('read the agent account', error);
    const row = data?.[0];
    return row ? {
      accessToken: decryptToken(row.access_token_encrypted),
      profileId: row.browser_profile_id,
      about: row.about_encrypted ? decryptToken(row.about_encrypted) : '',
    } : null;
  },

  async saveAccount(change) {
    const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (change.profileId) row.browser_profile_id = change.profileId;
    if (change.about !== undefined) row.about_encrypted = change.about ? encryptToken(change.about) : null;
    const { error } = await serviceClient.from('reel_agent').update(row).eq('ig_id', igId());
    fail('save the agent account', error);
  },

  async firstTime(mid) {
    const { error } = await serviceClient.from('reel_messages_seen').insert({ mid });
    if (error?.code === '23505') return false;
    fail('record a message', error);
    return true;
  },

  active: () => first('read the current application',
    applications().select(COLUMNS).in('status', ACTIVE).limit(1)),

  nextWaiting: () => first('read the queue',
    applications().select(COLUMNS).eq('status', 'waiting').order('created_at', { ascending: true }).limit(1)),

  untold: () => first('read finished applications',
    applications().select(COLUMNS).in('status', ['submitted', 'failed']).is('told_at', null)
      .order('updated_at', { ascending: false }).limit(1)),

  async add(input) {
    const { error } = await applications().insert({
      source_key: input.sourceKey, title: input.title, url: input.url,
      ...(input.skipped
        ? { status: 'failed', detail_encrypted: encryptToken(JSON.stringify({ skipped: input.skipped } satisfies Detail)) }
        : {}),
    });
    if (error?.code === '23505') return false;
    fail('save an opportunity', error);
    return true;
  },

  async move(app, change) {
    const row: Record<string, unknown> = { version: app.version + 1, updated_at: new Date().toISOString() };
    if (change.status !== undefined) row.status = change.status;
    if (change.sessionId !== undefined) row.session_id = change.sessionId;
    if (change.runId !== undefined) row.run_id = change.runId;
    if (change.runs !== undefined) row.runs = change.runs;
    if (change.detail !== undefined) row.detail_encrypted = encryptToken(JSON.stringify(change.detail));
    if (change.toldAt !== undefined) row.told_at = change.toldAt === null ? null : new Date(change.toldAt).toISOString();
    const { data, error } = await applications().update(row)
      .eq('id', app.id).eq('version', app.version).select(COLUMNS);
    // Another application is already the current one.
    if (error?.code === '23505') return null;
    fail('update an application', error);
    return data?.[0] ? read(data[0]) : null;
  },

  async passwordFor(host, fresh) {
    const { error } = await serviceClient.from('reel_site_logins')
      .insert({ host, password_encrypted: encryptToken(fresh) });
    if (!error) return fresh;
    if (error.code !== '23505') fail('save a site login', error);
    const { data, error: readError } = await serviceClient.from('reel_site_logins')
      .select('password_encrypted').eq('host', host).limit(1);
    fail('read a site login', readError);
    if (!data?.[0]) throw new Error('could not read a site login (missing)');
    return decryptToken(data[0].password_encrypted);
  },
};

/** Called by the Instagram login. Keeps what was already known about the person. */
export async function saveLogin(accountId: string, accessToken: string, expiresAt: Date): Promise<void> {
  const { error } = await serviceClient.from('reel_agent').upsert({
    ig_id: accountId,
    access_token_encrypted: encryptToken(accessToken),
    token_expires_at: expiresAt.toISOString(),
    updated_at: new Date().toISOString(),
  }, { onConflict: 'ig_id' });
  fail('save the Instagram login', error);
}

/** The login, when it runs out within `days` and can still be renewed. */
export async function loginExpiringWithin(days: number): Promise<string | null> {
  const now = Date.now();
  const { data, error } = await serviceClient.from('reel_agent').select('access_token_encrypted')
    .eq('ig_id', igId())
    .gt('token_expires_at', new Date(now).toISOString())
    .lt('token_expires_at', new Date(now + days * 86_400_000).toISOString())
    .limit(1);
  fail('read the agent account', error);
  return data?.[0] ? decryptToken(data[0].access_token_encrypted) : null;
}
