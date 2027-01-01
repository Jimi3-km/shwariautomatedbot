import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { addMusicToContent, deleteTrack, getMusic, uploadTrack } from '../lib/api';
import type { ContentItem } from '../types';
import { useAsync, useMutation } from '../hooks';
import { Button, Checkbox, Field, InlineError, Input, Modal, Select } from './ui';

const MAX_TRACK = 15 * 1024 * 1024;

/**
 * Makes a copy of one library item with one of the business's own tracks in it.
 * The copy is a draft: it is played and approved before it can be posted.
 */
export function AddMusic({ item, isAdmin, onClose, onMade }: {
  item: ContentItem; isAdmin: boolean; onClose: () => void; onMade: () => void;
}) {
  const music = useAsync(getMusic, []);
  const tracks = music.data?.tracks ?? [];
  const [chosen, setChosen] = useState('');
  const track = tracks.find((t) => t.id === chosen) ?? tracks[0];
  const [file, setFile] = useState<File | null>(null);
  const [rights, setRights] = useState(false);
  const [seconds, setSeconds] = useState('15');
  const [keepSound, setKeepSound] = useState(false);
  const slides = [item.media_type, ...(item.extra_media ?? []).map((m) => m.type)];
  const carousel = slides.length > 1;
  const hasPhoto = slides.includes('image');
  const hasVideo = slides.includes('video');

  const upload = useMutation(async () => {
    if (!file) return;
    if (file.size > MAX_TRACK) throw new Error('That track is too large. Tracks can be up to 15 MB.');
    await uploadTrack(file, rights);
    setFile(null);
    setRights(false);
    setChosen('');
    music.reload();
  });

  const remove = useMutation(async () => {
    if (!track) return;
    await deleteTrack(track.id);
    setChosen('');
    music.reload();
  });

  const make = useMutation(async () => {
    if (!track) return;
    await addMusicToContent(item.id, {
      track: track.id,
      ...(hasPhoto ? { seconds: Number(seconds) } : {}),
      ...(hasVideo ? { keep_sound: keepSound } : {}),
    });
    onMade();
  });

  return (
    <Modal
      open onClose={onClose} title="Add music" width={540}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="accent" loading={make.busy} disabled={!track} onClick={() => make.run()}>
            Make the video
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 13 }}>
        <InlineError message={make.error || upload.error || remove.error || music.error} />
        <p style={{ fontSize: 12.5, color: 'var(--text-2)', lineHeight: 1.55 }}>
          {carousel
            ? 'It stays a carousel: each slide becomes a video with the track, and the song starts again on every swipe. The copy is for Instagram only, because Facebook Pages and TikTok cannot take it.'
            : item.media_type === 'video'
              ? 'A copy of this video is saved with the track as its sound.'
              : 'The photo becomes a short video with the track, and is posted as a reel.'}{' '}
          The copy is a draft: play it, then approve it. The original is not changed.
        </p>

        {tracks.length > 0 && (
          <>
            <Field label="Track">
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Select
                    value={track?.id ?? ''} onChange={(e) => setChosen(e.target.value)}
                    options={tracks.map((t) => ({ value: t.id, label: t.name }))}
                  />
                </div>
                {isAdmin && (
                  <Button
                    size="sm" variant="subtle" icon={<Trash2 size={12} />} aria-label="Remove this track"
                    loading={remove.busy} onClick={() => remove.run()}
                  />
                )}
              </div>
            </Field>
            {track && <audio key={track.id} src={track.url} controls preload="none" style={{ width: '100%' }} />}
          </>
        )}

        {hasVideo && (
          <Checkbox
            label="Keep the video's own sound, with the music quietly underneath"
            checked={keepSound} onChange={(e) => setKeepSound(e.target.checked)}
          />
        )}
        {hasPhoto && (
          <Field label={carousel ? 'How long is each photo, in seconds?' : 'How long, in seconds?'} hint="Between 5 and 60.">
            <Input type="number" min={5} max={60} value={seconds} onChange={(e) => setSeconds(e.target.value)} />
          </Field>
        )}

        {isAdmin ? (
          <div style={{ display: 'grid', gap: 8, borderTop: '1px solid var(--border)', paddingTop: 13 }}>
            <Field label={tracks.length ? 'Upload another track' : 'Upload your first track'} hint="MP3, M4A or WAV, up to 15 MB.">
              <input
                key={music.data ? tracks.length : 0}
                type="file" className="field" accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,.mp3,.m4a,.wav"
                style={{ height: 'auto', padding: 8 }}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </Field>
            {file && (
              <>
                <Checkbox
                  label="I own this music, or have a licence that lets my business use it in posts"
                  checked={rights} onChange={(e) => setRights(e.target.checked)}
                />
                <div>
                  <Button size="sm" loading={upload.busy} disabled={!rights} onClick={() => upload.run()}>Upload track</Button>
                </div>
              </>
            )}
          </div>
        ) : (
          !tracks.length && music.data && (
            <p style={{ fontSize: 12.5, color: 'var(--text-2)' }}>No music yet. Ask an owner or manager to upload a track.</p>
          )
        )}
      </div>
    </Modal>
  );
}
