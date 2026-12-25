import { useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import type { ScheduledPost } from '../types';
import { Button, Modal, Pill } from './ui';
import type { PillTone } from './ui';

export interface PreviewChannel {
  id: string;
  label: string;
  status: string;
  tone: PillTone;
  permalink?: string | null;
}

/**
 * One calendar post, seen as it will go out: the media, the caption, the time
 * and where it goes. It only reads; nothing here changes the post.
 */
export function PostPreview({ post, when, zone, channels, onClose }: {
  post: ScheduledPost; when: string; zone?: string; channels: PreviewChannel[]; onClose: () => void;
}) {
  const slides = [{ url: post.media_url, type: post.media_type }, ...(post.extra_media ?? [])];
  const [at, setAt] = useState(0);
  const slide = slides[at] ?? slides[0];
  const kind = slides.length > 1 ? `Carousel of ${slides.length}` : slide.type === 'video' ? 'Reel' : 'Photo';

  return (
    <Modal open onClose={onClose} title="Preview" width={760}>
      <div className="post-preview">
        <div className="post-preview-media">
          <div className="post-preview-stage">
            {slide.type === 'video'
              ? <video key={slide.url} src={slide.url} controls autoPlay playsInline preload="metadata" />
              : <img key={slide.url} src={slide.url} alt={post.about ?? 'Post photo'} />}
          </div>
          {slides.length > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginTop: 10 }}>
              <Button size="sm" icon={<ChevronLeft size={14} />} aria-label="Previous slide" disabled={at === 0} onClick={() => setAt(at - 1)} />
              <span style={{ fontSize: 12.5, color: 'var(--text-2)' }} aria-live="polite">{at + 1} of {slides.length}</span>
              <Button size="sm" icon={<ChevronRight size={14} />} aria-label="Next slide" disabled={at === slides.length - 1} onClick={() => setAt(at + 1)} />
            </div>
          )}
        </div>

        <div style={{ display: 'grid', gap: 14, alignContent: 'start', minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {channels.map((c) => <Pill key={c.id} tone={c.tone} dot>{c.label} · {c.status}</Pill>)}
            <Pill tone="neutral">{kind}</Pill>
          </div>
          <div>
            <div style={{ fontSize: 17, fontWeight: 600 }}>{when}</div>
            <div style={{ fontSize: 12, color: 'var(--text-3)' }}>Business time{zone ? ` (${zone})` : ''}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 6 }}>Caption</div>
            <p style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
              {post.caption || <em style={{ color: 'var(--text-3)' }}>No caption</em>}
            </p>
          </div>
          {channels.filter((c) => c.permalink).map((c) => (
            <a key={c.id} href={c.permalink!} target="_blank" rel="noreferrer"
              style={{ fontSize: 12.5, color: 'var(--accent-text)', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
              <ExternalLink size={12} /> View on {c.label}
            </a>
          ))}
        </div>
      </div>
    </Modal>
  );
}
