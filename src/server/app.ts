import express from 'express';
import cors from 'cors';
import { rejectClientTenantId } from './auth.js';
import { assertSupabaseConfigured, SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase.js';
import { accountRouter } from './routes/account.js';
import { catalogRouter } from './routes/catalog.js';
import { inboxRouter } from './routes/inbox.js';
import { commerceRouter } from './routes/commerce.js';
import { channelsRouter } from './routes/channels.js';
import { receiptsRouter } from './routes/receipts.js';
import { notificationsRouter } from './routes/notifications.js';
import { goRouter } from './routes/go.js';
import { analyticsRouter } from './routes/analytics.js';
import { onboardingRouter } from './routes/onboarding.js';
import { setupRouter } from './routes/setup.js';
import { metaWebhookRouter } from './routes/webhooks/meta.js';
import { telegramWebhookRouter } from './routes/webhooks/telegram.js';
import { brevoWebhookRouter } from './routes/webhooks/brevo.js';
import { shwariRouter } from './routes/shwari.js';
import { guideRouter } from './routes/guide.js';
import { operationsRouter } from './routes/operations.js';
import { googleRouter, googleCallbackRouter } from './routes/google.js';
import { driveRouter, driveMediaRouter } from './routes/drive.js';
import { tiktokRouter, tiktokCallbackRouter } from './routes/tiktok.js';
import { reelLoginRouter } from './routes/reelLogin.js';
import { reelChatRouter } from './routes/reelChat.js';
import { internalRouter } from './routes/internal.js';
import { webchatRouter } from './routes/webchat.js';
import { instagramAuthRouter } from './routes/auth/instagram.js';
import { adminRouter } from './routes/admin.js';
import { marketingRouter } from './routes/marketing.js';
import { teamRouter } from './routes/team.js';
import { publicBookingRouter, bookingWebsiteRouter } from './routes/bookingWebsite.js';
import { seoRouter } from './routes/seo.js';
import { gdprPublicRouter, gdprRouter } from './routes/gdpr.js';
import { platformRouter } from './routes/platform.js';
import { alertsRouter } from './routes/alerts.js';
import { receiptSettingsRouter } from './routes/receiptSettings.js';
import { activityRouter } from './routes/activity.js';
import { invoicesRouter } from './routes/invoices.js';
import { billingRouter } from './routes/billing.js';
import { collectionRouter, publicPayRouter } from './routes/collection.js';
import { paystackWebhookRouter } from './routes/webhooks/paystack.js';
import { dataDeletionRouter, metaRemovalRouter } from './routes/dataDeletion.js';
import { recordActivity } from './security/activity.js';
import { getRates } from './services/rates.js';

export function createApp() {
  const app = express();

  /**
   * The Meta webhook is parsed as a raw Buffer, and only on its own path.
   *
   * Meta signs the exact bytes it sent. Re-serialising a parsed object does not
   * reproduce them — key order and whitespace both differ — so the signature can
   * only be checked against the original buffer. A `verify` hook on the JSON
   * parser also captures that buffer, but it depends on this process being the
   * first thing to read the request stream, which is not true everywhere: some
   * serverless runtimes, Vercel's Node runtime among them, parse the body
   * before the handler runs, leaving the hook with nothing and every delivery
   * failing signature verification.
   *
   * Taking the raw body explicitly on this one route removes that dependency.
   * The route JSON-parses it itself, after the signature has been checked —
   * which is the right order anyway: nothing should interpret an unverified
   * payload.
   */
  app.use('/api/webhooks/meta', express.raw({ type: '*/*', limit: '1mb' }));
  // Paystack signs the exact bytes too.
  app.use('/api/webhooks/paystack', express.raw({ type: '*/*', limit: '1mb' }));

  /** Everything else is ordinary JSON. */
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request).rawBody = buf;
      },
    })
  );
  /**
   * CORS, in two tiers.
   *
   * Web chat is embedded on our customers' own websites, so its routes must
   * answer any origin. They carry no dashboard session: a visitor is
   * authenticated by a signed token scoped to one conversation.
   *
   * Everything else is the dashboard API. It is served from the same origin as
   * the SPA, so it needs no CORS at all; other origins are allowed only if
   * listed in CORS_ORIGIN. In production an unset CORS_ORIGIN means "same
   * origin only" rather than "reflect whoever asks". Development stays
   * permissive so a separately-served frontend works without ceremony.
   */
  const openCors = cors({ origin: true, credentials: false });
  const allowed = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const production = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const dashboardCors = cors({
    origin: allowed.length ? allowed : production ? false : true,
    credentials: false,
  });

  app.use((req, res, next) => {
    if (req.path.startsWith('/api/webchat/')) return openCors(req, res, next);
    return dashboardCors(req, res, next);
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  // Where the visitor is, as the host reports it, to show prices in their money.
  app.get('/api/geo', (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ country: req.get('x-vercel-ip-country') ?? null });
  });

  // Daily exchange rates, so a booking page can show prices in another currency.
  app.get('/api/rates', async (_req, res) => {
    const rates = await getRates();
    res.setHeader('Cache-Control', rates ? 'public, max-age=3600, s-maxage=43200' : 'no-store');
    if (!rates) return res.status(503).json({ error: 'Rates are not available.' });
    res.json({ rates });
  });

  // Search-engine view of each public booking page, and its sitemap.
  app.use(seoRouter);

  /**
   * The only configuration the browser is given: the project URL and the
   * publishable anon key, which are safe by design because RLS governs what
   * that key can reach. The service-role key is never exposed here.
   */
  app.get('/api/public-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({
      supabase_url: SUPABASE_URL,
      supabase_anon_key: SUPABASE_ANON_KEY,
      // A public id. With it, Google sign-in runs on this domain.
      google_signin_client_id: process.env.GOOGLE_SIGNIN_CLIENT_ID || '',
      // Who operates the service and how to reach them, for the public
      // privacy, terms and data-deletion pages. Not secrets.
      legal: {
        operator: (process.env.LEGAL_OPERATOR_NAME ?? '').trim() || null,
        contact_email: (process.env.LEGAL_CONTACT_EMAIL ?? '').trim() || null,
        contact_phone: (process.env.LEGAL_CONTACT_PHONE ?? '').trim() || null,
      },
    });
  });

  // Instagram OAuth is a pre-authentication browser redirect flow: there is no
  // session yet and no tenant to steer, so it is mounted ahead of the tenancy
  // guard and of the routers that require a bearer token.
  app.use('/api', instagramAuthRouter);
  // Google's redirect back is the same kind of request.
  app.use('/api', googleCallbackRouter);
  // Library files kept in a business's Drive, opened by signed address.
  app.use('/api', driveMediaRouter);
  app.use('/api', tiktokCallbackRouter);
  // The reel agent's own Instagram login. Ahead of channelsRouter, whose
  // callback address it shares.
  app.use('/api', reelLoginRouter);
  app.use('/api', reelChatRouter);

  /**
   * Machine callers, mounted ahead of the tenancy guard and the JWT routers.
   *
   * Meta's webhook authenticates with an HMAC over the raw body; Telegram with
   * the secret header it echoes back to us; n8n with a shared secret. None has
   * a dashboard session, and none may be reached by a browser, so each does its
   * own check rather than borrowing requireAuth.
   */
  // Meta's "this person removed your app" and "delete this person's data"
  // calls. Signed by Meta; mounted here so the body arrives as raw bytes.
  app.use('/api', metaRemovalRouter);
  app.use('/api', metaWebhookRouter);
  app.use('/api', telegramWebhookRouter);
  app.use('/api', brevoWebhookRouter);
  app.use('/api', paystackWebhookRouter);
  app.use('/api', publicPayRouter);
  app.use('/api', internalRouter);

  /**
   * Web chat is called by anonymous visitors on our customers' websites, so it
   * is public by design. It authenticates a visitor with a signed token issued
   * against the channel's own secret, and rate-limits every route.
   */
  app.use('/api', webchatRouter);
  app.use('/api', publicBookingRouter);
  app.use('/api', gdprPublicRouter);

  // Asking for data to be deleted, and following such a request, are open to
  // anyone: the person asking may have no account here at all.
  app.use('/api', dataDeletionRouter);

  // Applied before every router: a client that tries to steer tenancy gets a
  // 400 rather than having the field quietly ignored.
  app.use('/api', rejectClientTenantId);

  // Every change a signed-in person makes is written to the activity log of
  // the business it was made in.
  app.use('/api', recordActivity);

  app.use('/api', platformRouter);
  app.use('/api', teamRouter);
  app.use('/api', bookingWebsiteRouter);
  app.use('/api', gdprRouter);
  app.use('/api', alertsRouter);
  app.use('/api', receiptSettingsRouter);
  app.use('/api', activityRouter);
  app.use('/api', invoicesRouter);
  app.use('/api', billingRouter);
  app.use('/api', collectionRouter);
  app.use('/api', accountRouter);
  app.use('/api', catalogRouter);
  app.use('/api', inboxRouter);
  app.use('/api', commerceRouter);
  app.use('/api', channelsRouter);
  app.use('/api', receiptsRouter);
  app.use('/api', notificationsRouter);
  app.use('/api', goRouter);
  app.use('/api', analyticsRouter);
  app.use('/api', onboardingRouter);
  app.use('/api', setupRouter);
  app.use('/api', shwariRouter);
  app.use('/api', guideRouter);
  app.use('/api', operationsRouter);
  app.use('/api', googleRouter);
  app.use('/api', driveRouter);
  app.use('/api', tiktokRouter);
  app.use('/api', adminRouter);
  app.use('/api', marketingRouter);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  return app;
}

export { assertSupabaseConfigured };
