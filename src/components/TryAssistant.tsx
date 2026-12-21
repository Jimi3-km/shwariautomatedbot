import React from 'react';
import { ExternalLink } from 'lucide-react';
import { getBookingWebsite } from '../lib/api';
import { useAsync } from '../hooks';

/**
 * A way to talk to the assistant before owning a website: the business's own
 * booking page already carries the web chat.
 */
export function TryAssistant() {
  const { data } = useAsync(() => getBookingWebsite(), []);
  // Shown only once there is a page to open; a failed read just hides it.
  if (!data?.booking_slug) return null;
  const url = `${window.location.origin}/b/${data.booking_slug}`;

  return (
    <div className="card p-4">
      <h2 style={{ fontSize: 14.5, fontWeight: 600 }}>Try your assistant</h2>
      <p style={{ fontSize: 12.5, color: 'var(--text-2)', margin: '4px 0 10px' }}>
        Open your page, press the chat button and ask it a price. No website needed, and you can
        send the link to a friend to play customer. Replies arrive in your Inbox.
      </p>
      <a href={url} target="_blank" rel="noreferrer"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 550 }}>
        {url} <ExternalLink size={13} />
      </a>
    </div>
  );
}
