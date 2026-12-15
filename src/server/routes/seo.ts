import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { serviceClient } from '../supabase.js';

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

/** The one public address pages are canonical on. */
export const SITE_ORIGIN = (process.env.SITE_URL || 'https://ai.tryavora.space').trim().replace(/\/+$/, '');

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
}): { head: Head; body: string } {
  const { slug, businessName, site, serviceNames } = args;
  const name = squash(site.business_name) || squash(businessName) || 'Booking page';
  const headline = squash(site.headline);
  const tagline = squash(site.tagline);
  const canonical = `${SITE_ORIGIN}/b/${encodeURIComponent(slug)}`;
  const image = squash(site.hero_image_url) || squash(site.logo_url) || undefined;

  const title = clip(headline && headline.toLowerCase() !== name.toLowerCase() ? `${headline} | ${name}` : `${name} – book online`, 70);
  // The tagline is the description. Services are added only when the whole sentence fits,
  // so the snippet never ends mid-word.
  const servicesLine = serviceNames.length ? `Services: ${serviceNames.slice(0, 5).join(', ')}.` : '';
  const withServices = [tagline, servicesLine].filter(Boolean).join(' ');
  const desc = withServices && withServices.length <= 155
    ? withServices
    : clip(tagline || servicesLine || `Book ${name} online.`, 155);

  const ld: Record<string, unknown> = { '@context': 'https://schema.org', '@type': 'LocalBusiness', name, url: canonical, description: desc };
  if (image) ld.image = image;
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
    + (serviceNames.length ? `<h2>Services</h2><ul>${serviceNames.slice(0, 20).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '')
    + `</main>`;

  return { head: { title, description: desc, canonical, image, ld: [ld] }, body };
}

seoRouter.get('/b/:slug', async (req, res, next) => {
  const shell = await appShell();
  if (!shell) return next(); // no built shell here (local dev): the app's own router handles it

  const slug = sanitizeSlug(req.params.slug || '');
  let tenant: { id: string; business_name: string | null; booking_slug: string | null; booking_site: unknown } | null = null;
  if (slug) {
    const { data } = await serviceClient
      .from('tenants')
      .select('id, business_name, booking_slug, booking_site')
      .ilike('booking_slug', slug)
      .maybeSingle();
    tenant = data ?? null;
  }

  res.setHeader('Content-Type', 'text/html; charset=utf-8');

  if (!tenant || !tenant.booking_slug) {
    res.status(404).setHeader('Cache-Control', 'public, max-age=60, s-maxage=60');
    return res.send(render(shell, {
      title: 'Page not found',
      description: 'This booking page does not exist.',
      canonical: `${SITE_ORIGIN}/`,
      robots: 'noindex',
    }, '<main style="max-width:780px;margin:0 auto;padding:40px 20px;font-family:sans-serif"><h1>Page not found</h1></main>'));
  }

  const site = (tenant.booking_site && typeof tenant.booking_site === 'object') ? tenant.booking_site as Record<string, any> : {};
  const { data: services } = await serviceClient
    .from('services')
    .select('name')
    .eq('tenant_id', tenant.id)
    .eq('active', true)
    .order('name', { ascending: true })
    .limit(20);

  const { head, body } = buildBookingHead({
    slug: tenant.booking_slug,
    businessName: tenant.business_name || '',
    site,
    serviceNames: (services ?? []).map((s: { name: string }) => squash(s.name)).filter(Boolean),
  });

  // Fresh enough for a change to show within minutes, cheap enough for a crawler to hit.
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=3600');
  res.send(render(shell, head, body));
});

seoRouter.get('/sitemap-booking.xml', async (_req, res) => {
  const { data } = await serviceClient
    .from('tenants')
    .select('booking_slug')
    .not('booking_slug', 'is', null)
    .order('booking_slug', { ascending: true })
    .limit(5000);
  const urls = (data ?? [])
    .map((t: { booking_slug: string | null }) => sanitizeSlug(t.booking_slug || ''))
    .filter(Boolean)
    .map((s) => `  <url><loc>${esc(`${SITE_ORIGIN}/b/${encodeURIComponent(s)}`)}</loc></url>`);
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
  res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
});
