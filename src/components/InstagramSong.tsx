import { useState } from 'react';
import { searchInstagramSongs, setInstagramSong } from '../lib/api';
import type { ContentItem, IgSongResult } from '../types';
import { useAsync, useMutation } from '../hooks';
import { Button, InlineError, Input, Modal } from './ui';

/**
 * Picks a song from Instagram's library for a reel. Nothing is uploaded or
 * copied: Instagram attaches the song when the post goes out.
 */
export function InstagramSong({ item, onClose, onSaved }: {
  item: ContentItem; onClose: () => void; onSaved: (message: string) => void;
}) {
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const songs = useAsync(() => searchInstagramSongs(query), [query]);

  const choose = useMutation(async (song: IgSongResult | null) => {
    await setInstagramSong(item.id, song);
    onSaved(song
      ? `"${song.title}" will be added when this reel is posted. Posts already on the calendar keep what they had.`
      : 'Song removed. Posts already on the calendar keep what they had.');
  });

  return (
    <Modal
      open onClose={onClose} title="Instagram song" width={540}
      footer={
        <>
          {item.ig_audio && (
            <Button variant="subtle" disabled={choose.busy} onClick={() => choose.run(null)}>Remove the song</Button>
          )}
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 12 }}>
        <p style={{ fontSize: 12.5, color: 'var(--text-2)', lineHeight: 1.55 }}>
          Instagram adds the song when the reel is posted, over the video's own sound. It applies to Instagram only:
          a Facebook Page gets the video without it. The list holds the songs Meta lets apps use, so it can differ from the Instagram app.
        </p>
        {item.ig_audio && (
          <p style={{ fontSize: 12.5, fontWeight: 600 }}>
            Chosen: {item.ig_audio.title}{item.ig_audio.artist ? `, ${item.ig_audio.artist}` : ''}
          </p>
        )}
        <form
          style={{ display: 'flex', gap: 8 }}
          onSubmit={(e) => { e.preventDefault(); setQuery(typed.trim()); }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search Instagram songs" aria-label="Search Instagram songs" />
          </div>
          <Button type="submit" loading={songs.loading}>Search</Button>
        </form>
        <InlineError message={choose.error || songs.error} />
        {!songs.error && !songs.loading && (
          <>
            <p style={{ fontSize: 11.5, color: 'var(--text-3)' }}>{query ? 'Results' : 'Trending now'}</p>
            {!songs.data?.songs.length && <p style={{ fontSize: 12.5, color: 'var(--text-2)' }}>No songs found.</p>}
            <div style={{ display: 'grid', gap: 10, maxHeight: 300, overflowY: 'auto' }}>
              {songs.data?.songs.map((s) => (
                <div key={s.audio_id} style={{ display: 'grid', gap: 5, borderBottom: '1px solid var(--border)', paddingBottom: 9 }}>
                  <div style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
                    {s.cover && <img src={s.cover} alt="" width={36} height={36} style={{ borderRadius: 6, objectFit: 'cover' }} />}
                    <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, overflowWrap: 'anywhere' }}>
                      <div style={{ fontWeight: 600 }}>{s.title}</div>
                      <div style={{ color: 'var(--text-2)' }}>
                        {[s.artist, s.seconds ? `${s.seconds}s` : ''].filter(Boolean).join(' · ')}
                        {s.link && <> · <a href={s.link} target="_blank" rel="noreferrer">Hear on Instagram</a></>}
                      </div>
                    </div>
                    <Button size="sm" disabled={choose.busy} onClick={() => choose.run(s)}>Use</Button>
                  </div>
                  {s.preview && <audio src={s.preview} controls preload="none" style={{ width: '100%', height: 32 }} />}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
