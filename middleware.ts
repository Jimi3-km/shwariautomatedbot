/**
 * Business subdomains. Static files (index.html, robots.txt, sitemap.xml) win
 * over vercel.json rewrites, so this runs first and sends a business's own
 * address to the server, which answers with that business's page and files.
 */
export const config = { matcher: ['/', '/sitemap.xml', '/:key.txt'] };

const RESERVED = new Set(['www', 'ai', 'app', 'api', 'admin']);

export default function middleware(req: Request): Response | undefined {
  const domain = (process.env.BUSINESS_DOMAIN || '').trim().toLowerCase().replace(/^\*?\./, '');
  if (!domain) return;
  const url = new URL(req.url);
  const host = url.hostname.toLowerCase();
  if (!host.endsWith(`.${domain}`)) return;
  const slug = host.slice(0, -(domain.length + 1));
  if (!/^[a-z0-9-]+$/.test(slug) || RESERVED.has(slug)) return;
  const file = url.pathname === '/' ? 'home' : url.pathname.slice(1);
  return new Response(null, {
    headers: { 'x-middleware-rewrite': new URL(`/api/site/${slug}/${file}`, url).toString() },
  });
}
