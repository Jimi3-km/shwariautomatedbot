import fs from 'node:fs';
import path from 'node:path';
import { PUBLIC_PAGES } from '../src/shared/publicPages.ts';

const ORIGIN = 'https://ai.tryavora.space';
const DIST = path.resolve(process.cwd(), 'dist');
const PUBLIC = path.resolve(process.cwd(), 'public');

// Who runs the service. Tryavora Technologies is not an incorporated company,
// so it is named as a trading name, without "Ltd".
const LEGAL_OPERATOR = 'Tryavora Technologies, a trading name of James Koikai';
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
  operatingSystem: 'Web, iOS, Android',
  url: ORIGIN,
};

const FAQ_LD = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: [
    {
      '@type': 'Question',
      name: 'What channels does Shwari Agents support?',
      acceptedAnswer: { '@type': 'Answer', text: 'WhatsApp Business, Instagram DMs, Telegram, Email (Brevo), and Webchat.' },
    },
    {
      '@type': 'Question',
      name: 'How does the booking website work?',
      acceptedAnswer: { '@type': 'Answer', text: 'Each business gets a customizable public page at /b/your-slug with services, products, galleries, and embedded AI webchat.' },
    },
  ],
};

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nav = PUBLIC_PAGES.map((p) => `<a href="${p.path}">${p.nav}</a>`).join(' ');

const PAGES = [
  ...PUBLIC_PAGES.map((p) => ({
    route: p.path,
    title: esc(p.title),
    desc: esc(p.desc),
    h1: esc(p.h1),
    body: `<p>${esc(p.intro)}</p><ul>${p.points.map((t) => `<li>${esc(t)}</li>`).join('')}</ul><nav>${nav}</nav>`,
    ld: [SITE_LD, ORG_LD, APP_LD],
  })),
  {
    route: '/faq',
    title: 'FAQ — Shwari Agents',
    desc: 'Frequently asked questions about Shwari Agents.',
    h1: 'Frequently Asked Questions',
    body: '<p>Find answers on channels, booking websites, AI agents, and data protection.</p>',
    ld: [ORG_LD, FAQ_LD],
  },
  {
    route: '/about',
    title: 'About — Shwari Agents',
    desc: `About Shwari Agents, operated by ${LEGAL_OPERATOR}.`,
    h1: 'About Shwari Agents',
    body: `<p>Operated by ${LEGAL_OPERATOR}, ${LEGAL_ADDRESS}.</p>`,
    ld: [ORG_LD],
  },
  {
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
    body: `<p>Controller: ${LEGAL_OPERATOR}, ${LEGAL_ADDRESS}. Contact: ${EMAIL_LINK}. AI-provider disclosure: messages sent to AI agents are processed by configured LLM inference providers (e.g. NVIDIA NIM) solely to generate responses and are not sold. CCPA: California residents may opt out via our <a href="/cookies">Cookie &amp; Privacy choices</a>.</p>`,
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
const listed = PAGES.filter((p) => !/PLACEHOLDER|DRAFT/.test(p.title + p.body));
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${listed.map(
  (p) => `  <url><loc>${ORIGIN}${p.route}</loc></url>`
).join('\n')}\n</urlset>\n`;
fs.writeFileSync(path.join(PUBLIC, 'sitemap.xml'), sitemap);

if (fs.existsSync(path.join(DIST, 'index.html'))) {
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
    ${ldScripts}`;

    let html = baseHtml
      .replace(/<meta\s+name="description"[^>]*>/gi, '')
      .replace(/<meta\s+(?:property|name)="(?:og|twitter):[^"]*"[^>]*>/gi, '')
      .replace(/<link\s+rel="canonical"[^>]*>/gi, '')
      .replace(/<noscript>\s*<main[\s\S]*?<\/noscript>/i, '')
      .replace(/<title>.*?<\/title>/i, headInject);
    html = html.replace(
      '<div id="root"></div>',
      `<div id="root"><main style="max-width:780px;margin:0 auto;padding:40px 20px;font-family:sans-serif"><h1>${p.h1}</h1>${p.body}</main></div>`
    );

    const outDir = p.route === '/' ? DIST : path.join(DIST, p.route.slice(1));
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'index.html'), html);
  }
  console.log(`Prerendered ${PAGES.length} public routes + sitemap.xml`);
} else {
  console.log('Generated public/sitemap.xml (dist/index.html not built yet)');
}
