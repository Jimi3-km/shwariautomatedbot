import React, { useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { getComments, ignoreComment, sendCommentReply, setCommentAutoReply, type PostComment } from '../lib/api';
import { useAsync, useMutation, useVisiblePolling } from '../hooks';
import { relativeTime } from '../lib/format';
import { Button, Card, EmptyState, ErrorState, InlineError, LoadingState, Pill, Textarea, useToast } from './ui';

/** Comments on the business's posts: read Marketing's draft, change it, send it. */
export function CommentsTab({ isAdmin }: { isAdmin: boolean }) {
  const state = useAsync(() => getComments(), []);
  useVisiblePolling(state.reload, 45_000);
  const auto = useMutation(async (on: boolean) => {
    await setCommentAutoReply(on);
    state.reload();
  });

  if (state.loading && !state.data) return <div className="p-5"><LoadingState rows={3} /></div>;
  if (state.error && !state.data) return <ErrorState message={state.error} onRetry={state.reload} />;
  if (!state.data) return null;

  return (
    <div className="p-5" style={{ display: 'grid', gap: 10, maxWidth: 720 }}>
      {!state.data.available && (
        <InlineError message="Comment replies are not set up yet (a database update is pending)." />
      )}
      {isAdmin && state.data.available && (
        <label style={{ display: 'flex', gap: 9, alignItems: 'flex-start', fontSize: 13 }}>
          <input
            type="checkbox"
            checked={state.data.auto_reply}
            disabled={auto.busy}
            onChange={(e) => auto.run(e.target.checked)}
            style={{ marginTop: 3 }}
          />
          <span>
            Send replies automatically. Marketing answers from your catalogue only; complaints and questions it
            cannot answer still wait for you.
          </span>
        </label>
      )}
      <InlineError message={auto.error} />

      {state.data.available && !state.data.comments.length && (
        <EmptyState
          icon={<MessageSquare size={22} />}
          title="No comments yet"
          body="New comments on your Instagram and Facebook posts appear here with a suggested reply."
        />
      )}

      {state.data.comments.map((c) => (
        <CommentRow key={c.id} comment={c} isAdmin={isAdmin} onDone={state.reload} />
      ))}
    </div>
  );
}

function CommentRow({ comment, isAdmin, onDone }: { comment: PostComment; isAdmin: boolean; onDone: () => void }) {
  const toast = useToast();
  // null until the person types, so a draft that arrives later still shows.
  const [edited, setEdited] = useState<string | null>(null);
  const text = edited ?? comment.reply ?? '';
  const send = useMutation(async () => {
    await sendCommentReply(comment.id, text.trim());
    toast.push('success', 'Reply posted.');
    onDone();
  });
  const ignore = useMutation(async () => {
    await ignoreComment(comment.id);
    onDone();
  });

  return (
    <Card>
      <div style={{ display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', gap: 7, alignItems: 'center', flexWrap: 'wrap', fontSize: 12, color: 'var(--text-3)' }}>
          <strong style={{ color: 'var(--text-1)', fontSize: 13 }}>{comment.author_name || 'Someone'}</strong>
          <span>{comment.platform === 'facebook' ? 'Facebook' : 'Instagram'}</span>
          <span>{relativeTime(comment.created_at)}</span>
          {comment.status === 'replied' && <Pill tone="success" dot>Replied</Pill>}
          {comment.status === 'ignored' && <Pill tone="neutral" dot>Ignored</Pill>}
          {comment.status === 'waiting' && <Pill tone="warning" dot>Waiting</Pill>}
        </div>
        <p style={{ fontSize: 13.5, wordBreak: 'break-word' }}>{comment.body}</p>

        {comment.status === 'replied' && comment.reply && (
          <p style={{ fontSize: 13, color: 'var(--text-2)', wordBreak: 'break-word' }}>You: {comment.reply}</p>
        )}
        {comment.status === 'waiting' && isAdmin && (
          <>
            <Textarea
              rows={2}
              value={text}
              onChange={(e) => setEdited(e.target.value)}
              placeholder="Write a reply"
              aria-label="Reply"
            />
            <InlineError message={send.error || ignore.error || comment.error} />
            <div style={{ display: 'flex', gap: 8 }}>
              <Button size="sm" variant="accent" loading={send.busy} disabled={!text.trim()} onClick={() => send.run()}>
                Post reply
              </Button>
              <Button size="sm" variant="subtle" loading={ignore.busy} onClick={() => ignore.run()}>Ignore</Button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
