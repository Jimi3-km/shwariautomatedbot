import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { PUBLIC_PAGES, PAGES_UPDATED, FREE_BETA, TEST_DATA_NOTICE } from '../src/shared/publicPages.ts';

const ORIGIN = 'https://ai.tryavora.space';
const DIST = path.resolve(process.cwd(), 'dist');
const PUBLIC = path.resolve(process.cwd(), 'public');

// Who runs the service: a registered business name, not a limited company.
const LEGAL_OPERATOR = 'Koikashua Ventures';
const LEGAL_ADDRESS = 'Nairobi, Kenya';
const LEGAL_EMAIL = 'kimiinvestske@gmail.com';
const LEGAL_PHONE = '+254783235082';
const GOVERNING_LAW = 'the laws of Kenya';

const EMAIL_LINK = `<a href="mailto:${LEGAL_EMAIL}">${LEGAL_EMAIL}</a>`;
const PHONE_LINK = `<a href="tel:${LEGAL_PHONE}">${LEGAL_PHONE}</a>`;

const ORG_LD = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'Shwari Agents',
  url: ORIGIN,
  logo: `${ORIGIN}/icon-512.png`,
  description: 'AI agents that answer customers on WhatsApp, Instagram and Facebook, and take bookings and orders for small businesses.',
  address: { '@type': 'PostalAddress', addressLocality: 'Nairobi', addressCountry: 'KE' },
  sameAs: ['https://www.instagram.com/shwari.agents/'],
};

// Tells Google what to call the site in results.
const SITE_LD = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'Shwari Agents',
  url: ORIGIN,
};

const APP_LD = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'Shwari Agents',
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Web browser',
  url: ORIGIN,
  ...(FREE_BETA ? { offers: { '@type': 'Offer', price: '0', priceCurrency: 'KES' } } : {}),
};

const faqLd = (faq) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faq.map(([name, text]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } })),
});

const crumbLd = (p) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: `${ORIGIN}/` },
    { '@type': 'ListItem', position: 2, name: p.nav, item: `${ORIGIN}${p.path}` },
  ],
});

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const PAGES = [
  ...PUBLIC_PAGES.map((p) => ({
    route: p.path,
    title: esc(p.title),
    desc: esc(p.desc),
    landing: true,
    ld: [SITE_LD, ORG_LD, APP_LD, ...(p.path === '/' ? [] : [crumbLd(p)]), ...(p.path === '/faq' ? [faqLd(p.faq)] : [])],
  })),
  {
    // The app shows its home page here, so search engines are kept out.
    noindex: true,
    route: '/about',
    title: 'About — Shwari Agents',
    desc: `About Shwari Agents, operated by ${LEGAL_OPERATOR}.`,
    h1: 'About Shwari Agents',
    body: `<p>Operated by ${LEGAL_OPERATOR}, ${LEGAL_ADDRESS}.</p>`,
    ld: [ORG_LD],
  },
  {
    noindex: true,
    route: '/contact',
    title: 'Contact — Shwari Agents',
    desc: 'Contact Shwari Agents support and privacy team.',
    h1: 'Contact Us',
    body: `<p>Support and privacy requests: ${EMAIL_LINK} or ${PHONE_LINK}.</p>`,
    ld: [ORG_LD],
  },
  {
    route: '/privacy',
    title: 'Privacy Policy (DRAFT) — Shwari Agents',
    desc: 'Privacy Policy — DRAFT for lawyer review.',
    h1: 'Privacy Policy (DRAFT for lawyer review)',
    body: `<p>Controller: ${LEGAL_OPERATOR}, ${LEGAL_ADDRESS}. Contact: ${EMAIL_LINK}. AI-provider disclosure: messages sent to AI agents are processed by configured LLM inference providers (e.g. NVIDIA NIM) to generate responses and are not sold.${FREE_BETA ? ` ${TEST_DATA_NOTICE}` : ''} CCPA: California residents may opt out via our <a href="/cookies">Cookie &amp; Privacy choices</a>.</p>`,
    ld: [ORG_LD],
  },
  {
    route: '/terms',
    title: 'Terms of Service (DRAFT) — Shwari Agents',
    desc: 'Terms of Service — DRAFT for lawyer review.',
    h1: 'Terms of Service (DRAFT for lawyer review)',
    body: `<p>DRAFT for lawyer review. Governed by ${GOVERNING_LAW}.</p>`,
    ld: [ORG_LD],
  },
  {
    noindex: true,
    route: '/data-deletion',
    title: 'Delete your data — Shwari Agents',
    desc: 'How to ask Shwari Agents to delete your information.',
    h1: 'Delete your data',
    body: `<p>To ask for your information to be deleted, use the form on this page or write to ${EMAIL_LINK} or ${PHONE_LINK}.</p>`,
    ld: [ORG_LD],
  },
  {
    route: '/cookies',
    title: 'Cookie Policy (DRAFT) — Shwari Agents',
    desc: 'Cookie Policy and CCPA Opt-Out — DRAFT for lawyer review.',
    h1: 'Cookie Policy &amp; Privacy Choices (DRAFT for lawyer review)',
    body: '<p>Essential cookies only unless you opt in. CCPA "Do Not Sell or Share My Personal Information" opt-out is supported via our consent banner.</p>',
    ld: [ORG_LD],
  },
  {
    route: '/dpa',
    title: 'Data Processing Addendum (DRAFT) — Shwari Agents',
    desc: 'DPA — DRAFT for lawyer review.',
    h1: 'Data Processing Addendum (DRAFT for lawyer review)',
    body: `<p>DRAFT for lawyer review. Covers GDPR Art. 28 processor obligations for ${LEGAL_OPERATOR}.</p>`,
    ld: [ORG_LD],
  },
  {
    route: '/subprocessors',
    title: 'Subprocessors (DRAFT) — Shwari Agents',
    desc: 'Authorized subprocessors — DRAFT for lawyer review.',
    h1: 'Subprocessors (DRAFT for lawyer review)',
    body: '<p>DRAFT for lawyer review: Supabase (database/auth/storage), Vercel (hosting), Brevo (transactional email), NVIDIA NIM (LLM inference), Meta (WhatsApp/Instagram).</p>',
    ld: [ORG_LD],
  },
];

// Generate sitemap.xml
const listed = PAGES.filter((p) => !p.noindex && !/PLACEHOLDER|DRAFT/.test(p.title + (p.body ?? '')));
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${listed.map(
  (p) => `  <url><loc>${ORIGIN}${p.route}</loc><lastmod>${PAGES_UPDATED}</lastmod></url>`
).join('\n')}\n</urlset>\n`;
fs.writeFileSync(path.join(PUBLIC, 'sitemap.xml'), sitemap);

/**
 * Render the real landing page, so search engines read what people read.
 * The page asks the browser where it is, so give it the little it needs.
 */
async function landingRenderer() {
  const outDir = path.resolve(process.cwd(), 'node_modules/.cache/landing-ssr');
  await build({
    configFile: false,
    logLevel: 'warn',
    plugins: [react()],
    build: { ssr: 'src/landing-ssr.tsx', outDir, emptyOutDir: true, copyPublicDir: false, rollupOptions: { output: { entryFileNames: 'landing.mjs' } } },
  });
  globalThis.document = { documentElement: { setAttribute() {} }, querySelector: () => null };
  globalThis.window = { location: { pathname: '/', search: '', hash: '', origin: ORIGIN } };
  const { renderLanding } = await import(pathToFileURL(path.join(outDir, 'landing.mjs')).href);
  return (route) => {
    window.location.pathname = route;
    const html = renderLanding();
    if (!html.includes('<h1')) throw new Error(`Landing page ${route} rendered without a heading`);
    return html;
  };
}

// The home page's file also answers every dashboard address, so hide the
// ready-made page from people who are signed in or going somewhere else.
const HIDE_STATIC = `<script>try{if(location.pathname!=='/'||localStorage.getItem('shwari-dashboard-auth'))document.documentElement.classList.add('no-static')}catch(e){}</script><style>.no-static [data-static]{display:none}</style>`;

if (fs.existsSync(path.join(DIST, 'index.html'))) {
  const renderRoute = await landingRenderer();
  const baseHtml = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  fs.writeFileSync(path.join(DIST, 'sitemap.xml'), sitemap);

  for (const p of PAGES) {
    const canonical = `${ORIGIN}${p.route}`;
    const ldScripts = p.ld.map((obj) => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`).join('\n    ');
    const headInject = `
    <title>${p.title}</title>
    ${listed.includes(p) ? '' : '<meta name="robots" content="noindex" />'}
    <meta name="description" content="${p.desc}" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:title" content="${p.title}" />
    <meta property="og:description" content="${p.desc}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:type" content="website" />
    <meta property="og:image" content="${ORIGIN}/og-image.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:image" content="${ORIGIN}/og-image.png" />
    ${ldScripts}${p.route === '/' ? `\n    ${HIDE_STATIC}` : ''}`;

    let html = baseHtml
      .replace(/<meta\s+name="description"[^>]*>/gi, '')
      .replace(/<meta\s+(?:property|name)="(?:og|twitter):[^"]*"[^>]*>/gi, '')
      .replace(/<link\s+rel="canonical"[^>]*>/gi, '')
      .replace(/<noscript>\s*<main[\s\S]*?<\/noscript>/i, '')
      .replace(/<title>.*?<\/title>/i, () => headInject);
    html = html.replace(
      '<div id="root"></div>',
      () => p.landing
        ? `<div id="root"><div data-static>${renderRoute(p.route)}</div></div>`
        : `<div id="root"><main style="max-width:780px;margin:0 auto;padding:40px 20px;font-family:sans-serif"><h1>${p.h1}</h1>${p.body}</main></div>`
    );

    const outDir = p.route === '/' ? DIST : path.join(DIST, p.route.slice(1));
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'index.html'), html);
  }

  // The dashboard's addresses, and every address that does not exist, used to
  // answer with a copy of the home page. Both start the app but stay out of
  // search results; the host sends 404.html with a real "not found" status, so
  // an app address missing from vercel.json still opens.
  const shell = baseHtml.replace(/<title>.*?<\/title>/i, '<title>Shwari Agents</title>\n    <meta name="robots" content="noindex" />')
    .replace(/<link\s+rel="canonical"[^>]*>/gi, '')
    .replace(/<noscript>\s*<main[\s\S]*?<\/noscript>/i, '');
  for (const f of ['dashboard.html', '404.html']) fs.writeFileSync(path.join(DIST, f), shell);
  console.log(`Prerendered ${PAGES.length} public routes + sitemap.xml`);
} else {
  console.log('Generated public/sitemap.xml (dist/index.html not built yet)');
}
