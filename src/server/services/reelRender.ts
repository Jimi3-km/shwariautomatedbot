/**
 * Puts a soundtrack into a video file, before it is ever sent to a platform.
 *
 * Instagram's publishing API (with Instagram Login, which this app uses) cannot
 * attach a song to a post, and no photo post can carry sound at all. So the
 * sound has to be inside the file: a photo becomes a short video of itself,
 * and a video gets the track on its sound channel.
 *
 * The output follows Meta's reel specification: MP4, H.264, AAC at 48 kHz, the
 * index at the front and no edit lists.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
// A plain import, so the deployment bundler takes the package with it.
import ffmpegStatic from 'ffmpeg-static';

/** How long a photo stays on screen, in seconds. */
export const PHOTO_SECONDS = { min: 5, max: 60, default: 15 };

/** Longer videos than this cannot be done inside one request. */
const MAX_VIDEO_SECONDS = 15 * 60;
const TIMEOUT_MS = 45_000;
const FADE_SECONDS = 1;

export class RenderError extends Error {}

export function ffmpegPath(): string {
  const own = (process.env.FFMPEG_PATH ?? '').trim();
  if (own) return own;
  const found = ffmpegStatic as unknown as string | null;
  if (!found) throw new RenderError('Adding music is not available on this server.');
  return found;
}

function run(args: string[], timeoutMs: number): Promise<{ code: number | null; log: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath(), args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let log = '';
    let late = false;
    const timer = setTimeout(() => { late = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stderr.on('data', (d) => { log = (log + d).slice(-20_000); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (late) return reject(new RenderError('That took too long to make. Try a shorter video.'));
      resolve({ code, log });
    });
  });
}

/** What ffmpeg says is inside a file. Only local files are ever opened. */
async function probe(file: string, format: string): Promise<{ seconds: number; audio: boolean }> {
  const { log } = await run(['-hide_banner', '-protocol_whitelist', 'file', '-f', format, '-i', file], 15_000);
  const m = /Duration: (\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(log);
  return {
    seconds: m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0,
    audio: /Stream #\d+:\d+.*: Audio:/.test(log),
  };
}

/** The ffmpeg reader for each kind of sound file, so a file cannot pose as a playlist. */
const AUDIO_FORMAT = { mp3: 'mp3', m4a: 'mov', wav: 'wav' } as const;
export type AudioExt = keyof typeof AUDIO_FORMAT;

export interface RenderInput {
  media: Buffer;
  mediaType: 'image' | 'video';
  track: Buffer;
  trackExt: AudioExt;
  /** For a photo: how long the video lasts. */
  seconds?: number;
  /** For a video: keep its own sound, with the music quietly underneath. */
  keepSound?: boolean;
}

export async function renderWithMusic(input: RenderInput): Promise<Buffer> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'shwari-reel-'));
  try {
    // ffmpeg reads a picture by its extension, and never finishes on an unknown one.
    const ext = input.mediaType === 'video' ? 'mp4' : input.media[0] === 0x89 ? 'png' : 'jpg';
    const media = path.join(dir, `media.${ext}`);
    const track = path.join(dir, `track.${input.trackExt}`);
    const out = path.join(dir, 'out.mp4');
    await Promise.all([writeFile(media, input.media), writeFile(track, input.track)]);

    const audioFormat = AUDIO_FORMAT[input.trackExt];
    const song = await probe(track, audioFormat);
    if (!song.audio || song.seconds <= 0) throw new RenderError('That music file could not be read. Upload it again as an MP3.');

    const safe = ['-protocol_whitelist', 'file'];
    const encode = async (args: string[]) => {
      const { code, log } = await run(['-hide_banner', '-y', ...args], TIMEOUT_MS);
      if (code !== 0) {
        console.error('[music] ffmpeg failed:', log.split('\n').slice(-6).join(' | '));
        throw new RenderError('The video with music could not be made from these files.');
      }
    };
    let seconds: number;
    let args: string[];

    if (input.mediaType === 'image') {
      const wanted = Math.round(input.seconds ?? PHOTO_SECONDS.default);
      seconds = Math.min(PHOTO_SECONDS.max, Math.max(PHOTO_SECONDS.min, wanted || PHOTO_SECONDS.default));
      // One second of picture is encoded and then repeated, so a long video of
      // a still photo costs no more than a short one. A carousel needs that.
      const still = path.join(dir, 'still.mp4');
      await encode([
        ...safe, '-f', 'image2', '-loop', '1', '-framerate', '30', '-i', media,
        // The photo keeps its own shape: nothing is cropped off or painted in.
        '-vf', "scale='min(1080,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,format=yuv420p",
        '-frames:v', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-crf', '20',
        '-bf', '0', '-g', '30',
        still,
      ]);
      args = [
        ...safe, '-stream_loop', '-1', '-f', 'mov', '-i', still,
        // A track shorter than the video starts again.
        ...safe, '-stream_loop', '-1', '-f', audioFormat, '-i', track,
        '-map', '0:v:0', '-map', '1:a:0',
        '-af', fade(seconds),
        '-c:v', 'copy',
      ];
    } else {
      const clip = await probe(media, 'mov');
      if (clip.seconds <= 0) throw new RenderError('That video could not be read.');
      if (clip.seconds > MAX_VIDEO_SECONDS) throw new RenderError('Music can be added to videos of up to 15 minutes.');
      seconds = clip.seconds;
      const mix = input.keepSound && clip.audio;
      args = [
        ...safe, '-f', 'mov', '-i', media,
        ...safe, '-stream_loop', '-1', '-f', audioFormat, '-i', track,
        ...(mix
          ? ['-filter_complex', `[1:a]volume=0.25,${fade(seconds)}[m];[0:a][m]amix=inputs=2:duration=first:normalize=0,alimiter[a]`,
             '-map', '0:v:0', '-map', '[a]']
          : ['-map', '0:v:0', '-map', '1:a:0', '-af', fade(seconds)]),
        // The picture is not touched, only the sound.
        '-c:v', 'copy',
      ];
    }

    await encode([
      ...args,
      '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
      '-t', seconds.toFixed(3),
      '-movflags', '+faststart', '-use_editlist', '0',
      out,
    ]);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

const fade = (seconds: number) =>
  `afade=t=out:st=${Math.max(0, seconds - FADE_SECONDS).toFixed(3)}:d=${FADE_SECONDS}`;
