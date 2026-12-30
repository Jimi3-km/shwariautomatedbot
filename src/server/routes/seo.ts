import { Router, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { serviceClient } from '../supabase.js';
import { SITE_ORIGIN, BUSINESS_DOMAIN, RESERVED_SLUGS, publicSiteUrl } from '../seo/hosts.js';

/**
 * Search-engine view of each business's public booking page.
 *
 * Every /b/<slug> address used to answer with the same app shell as the home
 * page, so Google read the home page's title, description and canonical link
 * on every business's page and treated them all as duplicates of it. These
 * routes answer /b/<slug> with that same shell, but with the head and a
 * no-script fallback written from the business's own booking-page settings,
 * and list every booking page in /sitemap-booking.xml. The page itself is
 * unchanged: the browser still loads the app and shows the live page.
 */
export const seoRouter = Router();

const esc = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const squash = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const clip = (v: unknown, n: number) => {
  const s = squash(v);
  return s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`;
};
/** JSON for an inline script: "<" is escaped so the text can never close the tag. */
const jsonLd = (obj: unknown) => JSON.stringify(obj).replace(/</g, '\\u003c');

function sanitizeSlug(raw: string): string {
  return raw.toLowerCase().trim().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

let cachedTemplate: { html: string; at: number } | null = null;
const TEMPLATE_TTL_MS = 5 * 60 * 1000;

/**
 * The built app shell (dist/index.html). Read from disk where the build output
 * ships with the function or the server, otherwise fetched once from the
 * official site and kept for a few minutes. Returns null when neither works.
 */
async function appShell(): Promise<string | null> {
  if (cachedTemplate && Date.now() - cachedTemplate.at < TEMPLATE_TTL_MS) return cachedTemplate.html;
  let html: string | null = null;
  try {
    html = fs.readFileSync(path.resolve(process.cwd(), 'dist', 'index.html'), 'utf8');
  } catch { /* not on disk here */ }
  if (!html) {
    try {
      const r = await fetch(`${SITE_ORIGIN}/index.html`, { signal: AbortSignal.timeout(5000) });
      if (r.ok) html = await r.text();
    } catch { /* try next */ }
  }
  if (!html || !/<div id="root"/.test(html)) return null;
  cachedTemplate = { html, at: Date.now() };
  return html;
}

type Head = { title: string; description: string; canonical: string; image?: string; robots?: string; ld?: unknown[] };

/** Replace the shell's generic head tags with this page's own, and its body fallback. */
function render(shell: string, head: Head, bodyHtml: string): string {
  const stripped = shell
    .replace(/<title>[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\s+name="description"[^>]*>/gi, '')
    .replace(/<meta\s+name="robots"[^>]*>/gi, '')
    .replace(/<link\s+rel="canonical"[^>]*>/gi, '')
    .replace(/<meta\s+(?:property|name)="(?:og|twitter):[^"]*"[^>]*>/gi, '')
    // Shwari's own no-script text and links do not belong on a business's page.
    .replace(/<noscript>\s*<main[\s\S]*?<\/noscript>/gi, '')
    .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, '');
  const tags = [
    `<title>${esc(head.title)}</title>`,
    `<meta name="description" content="${esc(head.description)}" />`,
    head.robots ? `<meta name="robots" content="${esc(head.robots)}" />` : '',
    `<link rel="canonical" href="${esc(head.canonical)}" />`,
    `<meta property="og:title" content="${esc(head.title)}" />`,
    `<meta property="og:description" content="${esc(head.description)}" />`,
    `<meta property="og:url" content="${esc(head.canonical)}" />`,
    `<meta property="og:type" content="website" />`,
    head.image ? `<meta property="og:image" content="${esc(head.image)}" />` : '',
    `<meta name="twitter:card" content="${head.image ? 'summary_large_image' : 'summary'}" />`,
    ...(head.ld ?? []).map((o) => `<script type="application/ld+json">${jsonLd(o)}</script>`),
  ].filter(Boolean).join('\n    ');
  return stripped
    .replace(/<\/head>/i, `    ${tags}\n  </head>`)
    .replace(/<div id="root">[\s\S]*?<\/div>\s*(?=<\/body>|<script|$)/i, `<div id="root">${bodyHtml}</div>\n`);
}

/** Business page head for GET /b/:slug. Exported for tests. */
export function buildBookingHead(args: {
  slug: string;
  businessName: string;
  site: Record<string, any>;
  serviceNames: string[];
  productNames?: string[];
}): { head: Head; body: string } {
  const { slug, businessName, site, serviceNames, productNames = [] } = args;
  const name = squash(site.business_name) || squash(businessName) || 'Booking page';
  const headline = squash(site.headline);
  const tagline = squash(site.tagline);
  const canonical = publicSiteUrl(slug);
  const image = squash(site.hero_image_url) || squash(site.logo_url) || undefined;

  const city = squash(site.city);
  const address = squash(site.address);
  const label = city ? `${name}, ${city}` : name;
  const title = clip(headline && headline.toLowerCase() !== name.toLowerCase() ? `${headline} | ${label}` : `${label} – book online`, 70);
  // The tagline is the description. Services are added only when the whole sentence fits,
  // so the snippet never ends mid-word.
  const servicesLine = serviceNames.length ? `Services: ${serviceNames.slice(0, 5).join(', ')}.`
    : productNames.length ? `Products: ${productNames.slice(0, 5).join(', ')}.` : '';
  const withServices = [tagline, servicesLine].filter(Boolean).join(' ');
  const desc = withServices && withServices.length <= 155
    ? withServices
    : clip(tagline || servicesLine || `Book ${name} online.`, 155);

  const ld: Record<string, unknown> = { '@context': 'https://schema.org', '@type': 'LocalBusiness', name, url: canonical, description: desc };
  if (image) ld.image = image;
  if (city || address) {
    ld.address = { '@type': 'PostalAddress', ...(address ? { streetAddress: address } : {}), ...(city ? { addressLocality: city } : {}) };
  }
  if (squash(site.contact_phone)) ld.telephone = squash(site.contact_phone);
  if (squash(site.contact_email)) ld.email = squash(site.contact_email);
  if (serviceNames.length) {
    ld.hasOfferCatalog = {
      '@type': 'OfferCatalog',
      name: `${name} services`,
      itemListElement: serviceNames.slice(0, 20).map((n) => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name: n } })),
    };
  }

  const body = `<main style="max-width:780px;margin:0 auto;padding:40px 20px;font-family:sans-serif">`
    + `<h1>${esc(headline || name)}</h1>`
    + (tagline ? `<p>${esc(tagline)}</p>` : '')
    + (address || city ? `<p>${esc([address, city].filter(Boolean).join(', '))}</p>` : '')
    + (squash(site.contact_phone) ? `<p>${esc(site.contact_phone)}</p>` : '')
    + (serviceNames.length ? `<h2>Services</h2><ul>${serviceNames.slice(0, 20).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '')
    + (productNames.length ? `<h2>Products</h2><ul>${productNames.slice(0, 20).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '')
    + `</main>`;

  return { head: { title, description: desc, canonical, image, ld: [ld] }, body };
}

// On a business subdomain the server is handed the address the visitor asked
// for ("/", not the path middleware.ts rewrote to), so map it from the host.
seoRouter.use((req, _res, next) => {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0].toLowerCase();
  if (!BUSINESS_DOMAIN || !host.endsWith(`.${BUSINESS_DOMAIN}`)) return next();
  const slug = host.slice(0, -(BUSINESS_DOMAIN.length + 1));
  const [path, query] = req.url.split('?');
  if (/^[a-z0-9-]+$/.test(slug) && !RESERVED_SLUGS.has(slug) && /^\/($|sitemap\.xml$|[A-Za-z0-9-]+\.txt$)/.test(path)) {
    req.url = `/api/site/${slug}/${path === '/' ? 'home' : path.slice(1)}${query ? `?${query}` : ''}`;
  }
  next();
});

async function findTenant(slug: string) {
  if (!slug) return null;
  const { data } = await serviceClient
    .from('tenants')
    .select('id, business_name, booking_slug, booking_site')
    .ilike('booking_slug', slug)
    .maybeSingle();
  return data?.booking_slug ? data : null;
}

/** The line a site shows until its owner writes one, so it says nothing about the business. */
const DEFAULT_TAGLINE = 'Choose a service and pick a time that works for you.';

/** What a business offers, and whether its page says enough to be worth a search result. */
async function offerings(tenantId: string, site: Record<string, any>) {
  const [s, p] = await Promise.all([
    serviceClient.from('services').select('name').eq('tenant_id', tenantId).eq('active', true).order('name', { ascending: true }).limit(20),
    serviceClient.from('products').select('name').eq('tenant_id', tenantId).eq('in_stock', true).order('name', { ascending: true }).limit(20),
  ]);
  const names = (rows: { name: string }[] | null) => (rows ?? []).map((r) => squash(r.name)).filter(Boolean);
  const serviceNames = names(s.data);
  const productNames = names(p.data);
  const tagline = squash(site.tagline);
  // A failed lookup must not drop a real business out of search results.
  const indexable = Boolean(s.error || p.error || serviceNames.length || productNames.length
    || squash(site.headline) || (tagline && tagline !== DEFAULT_TAGLINE));
  return { serviceNames, productNames, indexable };
}

const siteOf = (tenant: { booking_site?: unknown }) =>
  (tenant.booking_site && typeof tenant.booking_site === 'object' ? tenant.booking_site : {}) as Record<string, any>;

/** A business's page: its own head and readable body inside the app shell. */
async function sendBusinessPage(res: Response, shell: string, slug: string, onSubdomain: boolean) {
  const tenant = await findTenant(slug);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // The platform's app manifest and service worker do not belong on a business's
  // own address: the worker would answer "/" with the Shwari home page.
  const page = onSubdomain
    ? shell
        .replace(/<script\b[^>]*vite-plugin-pwa[^>]*><\/script>/gi, '')
        .replace(/<link\s+rel="manifest"[^>]*>/gi, '')
        .replace(/<\/head>/i, `  <meta name="shwari-site" content="${esc(slug)}" />\n  </head>`)
    : shell;

  if (!tenant) {
    res.status(404).setHeader('Cache-Control', 'public, max-age=60, s-maxage=60');
    return res.send(render(page, {
      title: 'Page not found',
      description: 'This booking page does not exist.',
      canonical: `${SITE_ORIGIN}/`,
      robots: 'noindex',
    }, '<main style="max-width:780px;margin:0 auto;padding:40px 20px;font-family:sans-serif"><h1>Page not found</h1></main>'));
  }

  const site = siteOf(tenant);
  const { serviceNames, productNames, indexable } = await offerings(tenant.id, site);

  const { head, body } = buildBookingHead({
    slug: tenant.booking_slug!,
    businessName: tenant.business_name || '',
    site,
    serviceNames,
    productNames,
  });
  // An empty shell of a site would count against the whole domain: keep it out
  // of search results until it has something to say.
  head.robots = indexable ? 'index, follow, max-image-preview:large' : 'noindex';

  // Fresh enough for a change to show within minutes, cheap enough for a crawler to hit.
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=3600');
  res.send(render(page, head, body));
}

const sitemap = (urls: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`
  + urls.map((u) => `  <url><loc>${esc(u)}</loc></url>`).join('\n')
  + `\n</urlset>\n`;

seoRouter.get('/b/:slug', async (req, res, next) => {
  const slug = sanitizeSlug(req.params.slug || '');
  // One address per site, so search engines do not see two copies.
  if (BUSINESS_DOMAIN && !publicSiteUrl(slug).startsWith(SITE_ORIGIN) && await findTenant(slug)) {
    return res.redirect(301, publicSiteUrl(slug));
  }
  const shell = await appShell();
  if (!shell) return next(); // no built shell here (local dev): the app's own router handles it
  await sendBusinessPage(res, shell, slug, false);
});

// The next routes serve <slug>.<BUSINESS_DOMAIN>; middleware.ts points there.
seoRouter.get('/api/site/:slug/home', async (req, res, next) => {
  const shell = await appShell();
  if (!shell) return next();
  await sendBusinessPage(res, shell, sanitizeSlug(req.params.slug || ''), true);
});

seoRouter.get('/api/site/:slug/robots.txt', (req, res) => {
  const url = publicSiteUrl(sanitizeSlug(req.params.slug || ''));
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/webchat/\n\nSitemap: ${new URL('/sitemap.xml', url)}\n`);
});

seoRouter.get('/api/site/:slug/sitemap.xml', async (req, res) => {
  const tenant = await findTenant(sanitizeSlug(req.params.slug || ''));
  if (!tenant || !(await offerings(tenant.id, siteOf(tenant))).indexable) return res.status(404).type('text/plain').send('Not found');
  res.type('application/xml').send(sitemap([publicSiteUrl(sanitizeSlug(tenant.booking_slug!))]));
});

// IndexNow asks each host to prove the key is its own.
seoRouter.get(['/api/site/:slug/:file', '/:file'], (req, res, next) => {
  const key = (process.env.INDEXNOW_KEY || '').trim();
  if (!key || req.params.file !== `${key}.txt`) return next();
  res.type('text/plain').send(key);
});

seoRouter.get('/sitemap-booking.xml', async (_req, res) => {
  const { data } = await serviceClient
    .from('tenants')
    .select('id, booking_slug, booking_site')
    .not('booking_slug', 'is', null)
    .order('booking_slug', { ascending: true })
    .limit(5000);
  // List only pages that ask to be indexed: a listed page marked noindex is
  // reported as an error in Search Console.
  const urls = (await Promise.all((data ?? []).map(async (t) => {
    const slug = sanitizeSlug(t.booking_slug || '');
    return slug && (await offerings(t.id, siteOf(t))).indexable ? publicSiteUrl(slug) : '';
  }))).filter(Boolean);
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
  res.send(sitemap(urls));
});
