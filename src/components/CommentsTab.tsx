import React, { useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { getComments, ignoreComment, saveCommentSettings, sendCommentReply, type CommentDmSettings, type PostComment } from '../lib/api';
import { useAsync, useMutation, useVisiblePolling } from '../hooks';
import { relativeTime } from '../lib/format';
import { Button, Card, EmptyState, ErrorState, InlineError, LoadingState, Pill, Textarea, useToast } from './ui';

/** Comments on the business's posts: read Marketing's draft, change it, send it. */
export function CommentsTab({ isAdmin }: { isAdmin: boolean }) {
  const state = useAsync(() => getComments(), []);
  useVisiblePolling(state.reload, 45_000);
  const auto = useMutation(async (on: boolean) => {
    await saveCommentSettings({ auto_reply: on });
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
      {isAdmin && state.data.dm && <DmSettingsCard settings={state.data.dm} onSaved={state.reload} />}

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

function DmSettingsCard({ settings, onSaved }: { settings: CommentDmSettings; onSaved: () => void }) {
  const toast = useToast();
  const [edited, setEdited] = useState<string | null>(null);
  const words = edited ?? settings.keywords.join(', ');
  const toggle = useMutation(async (on: boolean) => {
    await saveCommentSettings({ dm: on });
    onSaved();
  });
  const save = useMutation(async () => {
    await saveCommentSettings({ keywords: words.split(',').map((w) => w.trim()).filter(Boolean) });
    toast.push('success', 'Keywords saved.');
    setEdited(null);
    onSaved();
  });

  return (
    <Card>
      <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
        <label style={{ display: 'flex', gap: 9, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={settings.enabled} disabled={toggle.busy}
            onChange={(e) => toggle.run(e.target.checked)} style={{ marginTop: 3 }} />
          <span>
            Send a private message to anyone whose comment uses a keyword or asks about a product or service.
            It is sent without waiting for you; a complaint gets an apology and is left to you.
          </span>
        </label>
        <Textarea rows={2} value={words} onChange={(e) => setEdited(e.target.value)}
          placeholder="Keywords, separated by commas, e.g. price, info, menu" aria-label="Keywords" />
        <p style={{ fontSize: 12, color: 'var(--text-3)' }}>
          Instagram and Facebook allow one private message per comment, within 7 days, and no more until the person
          replies. People who do not follow you find it in message requests.
        </p>
        <InlineError message={toggle.error || save.error} />
        <div>
          <Button size="sm" variant="subtle" loading={save.busy} disabled={edited === null} onClick={() => save.run()}>
            Save keywords
          </Button>
        </div>
      </div>
    </Card>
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
        {comment.dm_status && (
          <div style={{ fontSize: 13, color: 'var(--text-2)', wordBreak: 'break-word' }}>
            {comment.dm_status === 'sent' && <>Private message sent: {comment.dm_text}</>}
            {comment.dm_status === 'sending' && <>Private message not confirmed: {comment.dm_text}</>}
            {comment.dm_status === 'failed' && <InlineError message={`Private message not sent: ${comment.dm_error}`} />}
            {comment.dm_status === 'skipped' && <>Private message: {comment.dm_error}</>}
          </div>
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
