/**
 * Comments on posts, from the same Meta webhook as messages but under
 * entry[].changes[]: `feed` for a Facebook Page, `comments` for Instagram.
 * The body is public input, so nothing is assumed to exist.
 */

export interface ParsedComment {
  platform: 'instagram' | 'facebook';
  accountId: string;
  commentId: string;
  authorName: string | null;
  text: string;
}

type Json = Record<string, any>;

export function parseMetaComments(body: unknown): ParsedComment[] {
  const root = body as Json | null;
  const platform = root?.object === 'page' ? 'facebook' : root?.object === 'instagram' ? 'instagram' : null;
  if (!platform || !Array.isArray(root!.entry)) return [];

  const out: ParsedComment[] = [];
  for (const entry of root!.entry as Json[]) {
    const accountId = String(entry?.id ?? '');
    if (!accountId || !Array.isArray(entry.changes)) continue;

    for (const change of entry.changes as Json[]) {
      const v = change?.value as Json | undefined;
      if (!v) continue;
      if (platform === 'facebook') {
        // Reactions, edits and removals share the field; only a new comment counts.
        if (change.field !== 'feed' || v.item !== 'comment' || v.verb !== 'add') continue;
      } else if (change.field !== 'comments') continue;

      const commentId = String((platform === 'facebook' ? v.comment_id : v.id) ?? '');
      const authorId = String(v.from?.id ?? '');
      const text = String((platform === 'facebook' ? v.message : v.text) ?? '').trim();
      // Our own replies arrive here too; answering them would loop for ever.
      if (!commentId || !authorId || !text || authorId === accountId) continue;

      out.push({
        platform,
        accountId,
        commentId,
        authorName: String(v.from?.name ?? v.from?.username ?? '') || null,
        text,
      });
    }
  }
  return out;
}
