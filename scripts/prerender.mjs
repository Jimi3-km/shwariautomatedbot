import fs from 'node:fs';
import path from 'node:path';

const ORIGIN = 'https://ai.tryavora.space';
const DIST = path.resolve(process.cwd(), 'dist');
const PUBLIC = path.resolve(process.cwd(), 'public');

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

const PAGES = [
  {
    route: '/',
    title: 'Shwari Agents — AI Sales, Booking & Customer Operations',
    desc: 'Automate customer conversations, bookings, orders, invoices, and marketing across WhatsApp, Instagram, Telegram, Email, and Webchat.',
    h1: 'AI Sales, Booking & Customer Operations',
    body: '<p>Shwari Agents connects your business channels to specialized AI agents for sales, support, bookings, orders, and marketing.</p>',
    ld: [SITE_LD, ORG_LD, APP_LD],
  },
  {
    route: '/features',
    title: 'Features — Shwari Agents',
    desc: 'Omnichannel AI inbox, customizable booking websites, product & service galleries, automated invoicing, and marketing.',
    h1: 'Platform Features',
    body: '<p>Manage WhatsApp, Instagram, Telegram, Email, and Webchat from one inbox. Launch a public booking website with product orders and appointment scheduling.</p>',
    ld: [SITE_LD, ORG_LD, APP_LD],
  },
  {
    route: '/pricing',
    title: 'Pricing — Shwari Agents',
    desc: 'Simple plans for growing businesses.',
    h1: 'Pricing',
    body: '<p>Contact [SALES_EMAIL_PLACEHOLDER] for current plan details.</p>',
    ld: [ORG_LD],
  },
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
    desc: 'About [COMPANY_LEGAL_NAME_PLACEHOLDER].',
    h1: 'About Shwari Agents',
    body: '<p>Operated by [COMPANY_LEGAL_NAME_PLACEHOLDER], [COMPANY_ADDRESS_PLACEHOLDER].</p>',
    ld: [ORG_LD],
  },
  {
    route: '/contact',
    title: 'Contact — Shwari Agents',
    desc: 'Contact Shwari Agents support and privacy team.',
    h1: 'Contact Us',
    body: '<p>Support: [SUPPORT_EMAIL_PLACEHOLDER]. Privacy / DPO: [PRIVACY_EMAIL_PLACEHOLDER].</p>',
    ld: [ORG_LD],
  },
  {
    route: '/privacy',
    title: 'Privacy Policy (DRAFT) — Shwari Agents',
    desc: 'Privacy Policy — DRAFT for lawyer review.',
    h1: 'Privacy Policy (DRAFT for lawyer review)',
    body: '<p>Controller: [COMPANY_LEGAL_NAME_PLACEHOLDER]. AI-provider disclosure: messages sent to AI agents are processed by configured LLM inference providers (e.g. NVIDIA NIM) solely to generate responses and are not sold. CCPA: California residents may opt out via our <a href="/cookies">Cookie &amp; Privacy choices</a>.</p>',
    ld: [ORG_LD],
  },
  {
    route: '/terms',
    title: 'Terms of Service (DRAFT) — Shwari Agents',
    desc: 'Terms of Service — DRAFT for lawyer review.',
    h1: 'Terms of Service (DRAFT for lawyer review)',
    body: '<p>DRAFT for lawyer review. Governed by [GOVERNING_LAW_PLACEHOLDER].</p>',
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
    body: '<p>DRAFT for lawyer review. Covers GDPR Art. 28 processor obligations for [COMPANY_LEGAL_NAME_PLACEHOLDER].</p>',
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
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${PAGES.map(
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

    let html = baseHtml.replace(/<title>.*?<\/title>/i, headInject);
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
