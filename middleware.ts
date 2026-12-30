/**
 * Business subdomains. Static files (index.html, robots.txt, sitemap.xml) win
 * over vercel.json rewrites, so this runs first and sends a business's own
 * address to the server, which answers with that business's page and files.
 *
 * A business's address holds that one page. Every other page address there, and
 * all of www, would show a second copy of Shwari's own pages, so those move to
 * the main address. /api and files (anything with a dot) are left alone.
 */
export const config = { matcher: ['/', '/sitemap.xml', '/:key.txt', '/((?!api/|assets/|landing/)[^.]*)'] };

const RESERVED = new Set(['ai', 'app', 'api', 'admin']);

export default function middleware(req: Request): Response | undefined {
  const domain = (process.env.BUSINESS_DOMAIN || '').trim().toLowerCase().replace(/^\*?\./, '');
  if (!domain) return;
  const url = new URL(req.url);
  const host = url.hostname.toLowerCase();
  if (!host.endsWith(`.${domain}`)) return;
  const slug = host.slice(0, -(domain.length + 1));
  if (!/^[a-z0-9-]+$/.test(slug) || RESERVED.has(slug)) return;
  const isFile = /^\/[^/]+\.(xml|txt)$/.test(url.pathname);
  if (slug === 'www' ? !isFile : url.pathname !== '/' && !isFile) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return;
    return new Response(null, {
      status: 308,
      headers: { location: `https://ai.${domain}${url.pathname}${url.search}` },
    });
  }
  if (slug === 'www') return;
  const file = url.pathname === '/' ? 'home' : url.pathname.slice(1);
  return new Response(null, {
    headers: { 'x-middleware-rewrite': new URL(`/api/site/${slug}/${file}`, url).toString() },
  });
}
