import { Router } from 'express';
import type { Request, Response } from 'express';
import { verifyMetaSignature, verifyChallenge } from '../../channels/meta/signature.js';
import { parseMetaWebhook, parseWhatsAppReceipts } from '../../channels/meta/parsers.js';
import { recordAlertReceipts } from '../../services/alerts.js';
import { parseMetaComments } from '../../channels/meta/comments.js';
import { handleComment } from '../../services/comments.js';
import { splitReels } from '../../channels/meta/forwardReels.js';
import { resolveChannel, normalize, isClientAccount } from '../../services/inbound.js';
import { processInbound } from '../../services/pipeline.js';
import { runInBackground } from '../../services/background.js';
import { housekeeping } from '../../services/followUps.js';
import { forScript, hearReelChat } from '../../services/reels/index.js';

export const metaWebhookRouter = Router();

/**
 * Meta's inbound webhook, for WhatsApp, Instagram and Facebook Pages (Messenger).
 *
 * Deliberately unauthenticated in the dashboard sense: Meta has no session and
 * no bearer token. Its credential is the HMAC signature over the raw body,
 * which is checked before the payload is parsed or looked at.
 *
 * Everything here answers 200 to Meta once the signature passes, including
 * events we ignore. A non-200 makes Meta retry the same delivery for hours and
 * eventually disable the subscription, so a message we cannot place is logged
 * and acked rather than rejected.
 */

// ---------------------------------------------------------------------------
// GET — subscription handshake
// ---------------------------------------------------------------------------
metaWebhookRouter.get('/webhooks/meta', (req: Request, res: Response) => {
  const challenge = verifyChallenge(req.query as Record<string, unknown>);
  if (challenge === null) {
    console.warn('[webhooks/meta] verification challenge rejected');
    return res.sendStatus(403);
  }
  console.log('[webhooks/meta] verification challenge accepted');
  // Meta requires the raw challenge as the body, not JSON.
  res.status(200).type('text/plain').send(challenge);
});

// ---------------------------------------------------------------------------
// POST — inbound events
// ---------------------------------------------------------------------------
metaWebhookRouter.post('/webhooks/meta', (req: Request, res: Response) => {
  /**
   * express.raw() leaves the exact bytes on req.body. Falling back to rawBody
   * keeps this working if the route is ever mounted behind the JSON parser
   * instead.
   */
  const raw: Buffer | undefined = Buffer.isBuffer(req.body) ? req.body : req.rawBody;
  const signature = verifyMetaSignature(raw, req.headers['x-hub-signature-256']);

  if (signature !== 'ok') {
    if (signature === 'not_configured') {
      console.error('[webhooks/meta] rejected: the app secret is not configured on this server');
      return res.sendStatus(503);
    }
    console.warn(`[webhooks/meta] rejected: signature ${signature}`);
    return res.sendStatus(401);
  }

  // Only now is the payload worth interpreting: parsing before the signature
  // check would mean acting on bytes anyone could have sent.
  let payload: unknown;
  try {
    payload = Buffer.isBuffer(req.body) ? JSON.parse(raw!.toString('utf8')) : req.body;
  } catch {
    // A verified but unparseable body is Meta's problem, not a retry candidate.
    console.warn('[webhooks/meta] verified delivery was not valid JSON; ignoring');
    return res.sendStatus(200);
  }

  // Ack immediately, then do the work. Meta's timeout is short, and a slow
  // AI turn must not turn into a retried delivery. The work is registered with
  // the platform so a serverless function is kept alive until it finishes.
  res.sendStatus(200);

  void runInBackground('webhooks/meta', async () => {
    const { rest, sending, mine } = await splitReels(payload, isClientAccount, forScript);
    const chatting = hearReelChat(mine);
    try {
      await handleEvents(rest);
    } finally {
      await Promise.all([sending, chatting]);
    }
    await housekeeping();
  });
});

async function handleEvents(body: unknown): Promise<void> {
  const { provider, events } = parseMetaWebhook(body);

  if (!provider) {
    console.log('[webhooks/meta] ignoring a delivery for an unrecognised product');
    return;
  }
  for (const sent of parseWhatsAppReceipts(body)) {
    const channel = await resolveChannel('whatsapp', sent.accountId);
    if (channel) await recordAlertReceipts(channel.tenantId, sent.receipts);
  }

  for (const comment of parseMetaComments(body)) {
    const channel = await resolveChannel(comment.platform, comment.accountId);
    if (channel?.status === 'active') await handleComment(channel.tenantId, channel.id, comment);
  }

  if (!events.length) {
    // Status receipts, read notifications and reactions land here. Normal,
    // not an error.
    return;
  }

  for (const parsed of events) {
    const channel = await resolveChannel(provider, parsed.accountId);

    if (!channel) {
      // Someone else's account, or one disconnected since the event was sent.
      console.warn(`[webhooks/meta] no ${provider} channel is connected for that account; ignoring`);
      continue;
    }
    if (channel.status !== 'active') {
      console.log(`[webhooks/meta] channel ${channel.id} is disabled; ignoring the message`);
      continue;
    }

    for (const event of normalize(parsed, channel)) {
      await processInbound(event, channel, 'webhooks/meta');
    }
  }
}
