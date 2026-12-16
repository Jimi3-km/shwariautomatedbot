/**
 * Where each business's site lives. With BUSINESS_DOMAIN set (and a wildcard
 * DNS record for it) every business gets <slug>.<domain>; without it the site
 * stays at /b/<slug> on the app's own address.
 */
export const SITE_ORIGIN = (process.env.SITE_URL || 'https://ai.tryavora.space').trim().replace(/\/+$/, '');
export const BUSINESS_DOMAIN = (process.env.BUSINESS_DOMAIN || '').trim().toLowerCase().replace(/^\*?\./, '');

/** Names the platform keeps for itself, never handed to a business. */
export const RESERVED_SLUGS = new Set(['www', 'ai', 'app', 'api', 'admin', 'mail', 'smtp', 'ftp', 'blog', 'help', 'support', 'status', 'docs', 'cdn', 'dev', 'staging', 'test']);

export function publicSiteUrl(slug: string): string {
  return BUSINESS_DOMAIN && !RESERVED_SLUGS.has(slug)
    ? `https://${slug}.${BUSINESS_DOMAIN}/`
    : `${SITE_ORIGIN}/b/${encodeURIComponent(slug)}`;
}

/** Tell Bing and other IndexNow engines a page changed. Google has no such ping. */
export async function pingSearchEngines(url: string): Promise<void> {
  const key = (process.env.INDEXNOW_KEY || '').trim();
  if (!key) return;
  try {
    const { host, origin } = new URL(url);
    await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ host, key, keyLocation: `${origin}/${key}.txt`, urlList: [url] }),
      signal: AbortSignal.timeout(3000),
    });
  } catch { /* a missed ping only delays crawling; the sitemap still lists the page */ }
}
