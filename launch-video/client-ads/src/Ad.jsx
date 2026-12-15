import React from 'react';
import { AbsoluteFill, Audio, Img, Sequence, continueRender, delayRender, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig, Easing } from 'remotion';

// Cinematic product ad, 1080x1920. Everything is driven by the frame number (no CSS animation).
// Look: graded real photos with a slow camera move, masked kinetic type, floating product card,
// counting price, light leak, vignette, film grain, wipe transitions.
const F = '"Space Grotesk", Arial, sans-serif';
const ease = Easing.bezier(0.16, 1, 0.3, 1);

const useIn = (delay = 0, damping = 18) => { const f = useCurrentFrame(), { fps } = useVideoConfig(); return spring({ frame: f - delay, fps, config: { damping, stiffness: 120, mass: 0.9 } }); };
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' };

// Slow camera move on a real photo. dir changes the move per scene so the cuts never feel repeated.
const Photo = ({ src, len, dir = 0, blur = 0, tint }) => {
  const f = useCurrentFrame(), k = interpolate(f, [0, len], [0, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const moves = [[1.08, 1.24, -30, 30, 20, -20], [1.26, 1.08, 30, -30, -10, 20], [1.1, 1.26, 20, -40, -30, 30], [1.24, 1.1, -40, 20, 30, -10]];
  const [s0, s1, x0, x1, y0, y1] = moves[dir % moves.length];
  const s = s0 + (s1 - s0) * k, x = x0 + (x1 - x0) * k, y = y0 + (y1 - y0) * k;
  return <AbsoluteFill style={{ overflow: 'hidden' }}>
    <Img src={staticFile(src)} style={{ position: 'absolute', width: '100%', height: '100%', objectFit: 'cover', transform: `translate(${x}px, ${y}px) scale(${s})`, filter: `${blur ? `blur(${blur}px) ` : ''}contrast(1.12) saturate(1.15) brightness(.82)` }} />
    {tint && <AbsoluteFill style={{ background: tint, mixBlendMode: 'multiply', opacity: 0.55 }} />}
  </AbsoluteFill>;
};

// Warm light that drifts across the frame, plus vignette and film grain.
const Finish = ({ accent, grain }) => {
  const f = useCurrentFrame();
  const lx = 20 + ((f * 0.55) % 140) - 20, pulse = 0.5 + 0.5 * Math.sin(f / 22);
  return <>
    <AbsoluteFill style={{ background: `radial-gradient(60% 38% at ${lx}% 22%, rgba(255,170,90,${0.26 + pulse * 0.1}), transparent 70%)`, mixBlendMode: 'screen' }} />
    <AbsoluteFill style={{ background: `radial-gradient(70% 45% at ${100 - lx / 1.6}% 88%, ${accent}55, transparent 70%)`, mixBlendMode: 'screen' }} />
    <AbsoluteFill style={{ background: 'radial-gradient(120% 90% at 50% 45%, transparent 55%, rgba(0,0,0,.62) 100%)' }} />
    {grain && <AbsoluteFill style={{ backgroundImage: `url(${staticFile('_grain.png')})`, backgroundSize: '256px 256px', backgroundPosition: `${(f * 53) % 256}px ${(f * 91) % 256}px`, opacity: 0.1, mixBlendMode: 'overlay' }} />}
  </>;
};

// A line that rises out from behind a mask.
const Line = ({ text, size, delay = 0, color = '#fff', align = 'center', weight = 700, track = -2 }) => {
  const s = useIn(delay, 20);
  return <div style={{ overflow: 'hidden', paddingBottom: size * 0.12, textAlign: align }}>
    <div style={{ fontFamily: F, fontWeight: weight, fontSize: size, lineHeight: 1.02, letterSpacing: track, color, transform: `translateY(${(1 - s) * 118}%)`, opacity: Math.min(1, s * 2) }}>{text}</div>
  </div>;
};

// Split a hook into balanced lines (1 word each up to 2 words, otherwise the split with the shortest longest line).
const lines = (t) => { const w = t.trim().split(/\s+/); if (w.length <= 2) return w; let best = null; const tries = w.length >= 6 ? [2, 3] : [2];
  for (const n of tries) { const per = Math.ceil(w.length / n), out = []; for (let i = 0; i < w.length; i += per) out.push(w.slice(i, i + per).join(' ')); const m = Math.max(...out.map(x => x.length)); if (!best || m < best.m - 3) best = { m, out }; }
  return best.out; };

const parsePoint = (p) => { const m = /^(.*?)[\s:–-]*([$£€]\s?[\d,]+(?:\.\d+)?)\s*$/.exec(p); return m ? { title: m[1].trim(), cur: m[2][0], n: parseFloat(m[2].slice(1).replace(/[\s,]/g, '')) } : { title: p, cur: '', n: null }; };

const Hook = ({ business, hook, accent }) => {
  const f = useCurrentFrame(), rule = interpolate(f, [4, 26], [0, 1], { ...clamp, easing: ease });
  const L = lines(hook), size = Math.max(88, Math.min(160, Math.floor(900 / (Math.max(...L.map(l => l.length)) * 0.56))));
  return <AbsoluteFill style={{ justifyContent: 'flex-end', padding: '0 80px 330px' }}>
    <div style={{ width: 150 * rule, height: 8, background: accent, borderRadius: 4, marginBottom: 40, boxShadow: `0 0 30px ${accent}` }} />
    {L.map((l, i) => <Line key={i} text={l} size={size} delay={6 + i * 6} align="left" color={i === L.length - 1 ? '#fff' : '#fff'} />)}
    <div style={{ marginTop: 34, fontFamily: F, fontWeight: 700, fontSize: 38, letterSpacing: 10, color: 'rgba(255,255,255,.78)', opacity: interpolate(f, [22, 36], [0, 1], clamp) }}>{business.toUpperCase()}</div>
  </AbsoluteFill>;
};

const Product = ({ i, total, point, photo, accent, len }) => {
  const f = useCurrentFrame(), p = parsePoint(point);
  const card = useIn(4, 16), tag = useIn(14, 12), count = interpolate(f, [16, 44], [0, 1], { ...clamp, easing: ease });
  const bob = Math.sin(f / 24) * 14, tilt = interpolate(f, [0, len], [-3, 3], clamp);
  const price = p.n === null ? null : p.cur + (p.n % 1 ? (p.n * count).toFixed(2) : Math.round(p.n * count).toLocaleString('en-US'));
  return <AbsoluteFill>
    {photo && <div style={{ position: 'absolute', left: 90, top: 250 + bob, width: 900, height: 1030, borderRadius: 44, overflow: 'hidden', boxShadow: '0 70px 120px rgba(0,0,0,.6), 0 0 0 2px rgba(255,255,255,.12)', transform: `translateY(${(1 - card) * 260}px) rotate(${tilt + (1 - card) * 5}deg) scale(${0.9 + card * 0.1})`, opacity: Math.min(1, card * 1.6) }}>
      <Photo src={photo} len={len} dir={i + 1} />
      <AbsoluteFill style={{ background: 'linear-gradient(115deg, transparent 38%, rgba(255,255,255,.22) 50%, transparent 62%)', transform: `translateX(${interpolate(f, [18, 54], [-110, 110], clamp)}%)`, mixBlendMode: 'overlay' }} />
    </div>}
    <div style={{ position: 'absolute', left: 90, right: 90, top: 1330 }}>
      <div style={{ fontFamily: F, fontWeight: 700, fontSize: 34, letterSpacing: 8, color: 'rgba(255,255,255,.85)', marginBottom: 18, opacity: Math.min(1, tag * 2) }}>{String(i + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}</div>
      <Line text={p.title.length > 28 ? p.title.slice(0, 28).replace(/\s\S*$/, '') : p.title} size={84} delay={8} align="left" />
      {p.title.length > 28 && <Line text={p.title.slice(Math.min(p.title.length, p.title.slice(0, 28).replace(/\s\S*$/, '').length)).trim()} size={84} delay={12} align="left" />}
    </div>
    {price && <div style={{ position: 'absolute', right: 70, top: 210, background: accent, color: '#fff', borderRadius: 100, padding: '24px 52px', fontFamily: F, fontWeight: 700, fontSize: 92, boxShadow: `0 20px 60px ${accent}99`, transform: `scale(${tag}) rotate(${(1 - tag) * 14 - 4}deg)`, opacity: Math.min(1, tag * 2) }}>{price}</div>}
  </AbsoluteFill>;
};

const Cta = ({ cta, contact, business, accent }) => {
  const f = useCurrentFrame(), s = useIn(18, 12), ring = (f % 40) / 40;
  return <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: 80 }}>
    <div style={{ fontFamily: F, fontWeight: 700, fontSize: 38, letterSpacing: 12, color: 'rgba(255,255,255,.75)', marginBottom: 40, opacity: Math.min(1, useIn(0) * 2) }}>{business.toUpperCase()}</div>
    {lines(cta).map((l, i) => <Line key={i} text={l} size={170} delay={4 + i * 6} />)}
    <div style={{ position: 'relative', marginTop: 90 }}>
      <div style={{ position: 'absolute', inset: -ring * 60, borderRadius: 120, border: `4px solid ${accent}`, opacity: 1 - ring }} />
      <div style={{ position: 'relative', background: '#fff', color: '#111', borderRadius: 100, padding: '36px 80px', fontFamily: F, fontWeight: 700, fontSize: 70, transform: `scale(${s})`, overflow: 'hidden' }}>
        {contact}
        <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(110deg, transparent 40%, ${accent}55 50%, transparent 60%)`, transform: `translateX(${interpolate(f % 70, [0, 70], [-130, 130])}%)` }} />
      </div>
    </div>
  </AbsoluteFill>;
};

const Captions = ({ words, accent }) => {
  const f = useCurrentFrame(), { fps } = useVideoConfig(), t = f / fps;
  if (!words.length || t > words[words.length - 1].e + 0.4) return null;
  let i = 0; while (i + 1 < words.length && words[i + 1].s <= t) i++;
  const page = words.slice(i - (i % 3), i - (i % 3) + 3);
  return <div style={{ position: 'absolute', bottom: 150, width: '100%', textAlign: 'center' }}>
    <span style={{ fontFamily: F, fontWeight: 700, fontSize: 58, textShadow: '0 4px 24px rgba(0,0,0,.9)' }}>
      {page.map((w, j) => <span key={j} style={{ color: w === words[i] ? '#fff' : 'rgba(255,255,255,.55)', background: w === words[i] ? accent : 'transparent', borderRadius: 14, padding: '2px 14px', margin: '0 4px' }}>{w.w}</span>)}
    </span>
  </div>;
};

// A colour panel sweeps across at each cut.
const Wipe = ({ accent }) => {
  const f = useCurrentFrame();
  if (f > 12) return null;
  return <AbsoluteFill style={{ background: accent, transform: `translateX(${interpolate(f, [0, 12], [0, -105], { ...clamp, easing: Easing.in(Easing.cubic) })}%)` }} />;
};

export const Ad = ({ business, accent, hook, points, cta, contact, photos, words, duration, voice, grain }) => {
  const [handle] = React.useState(() => delayRender('font'));
  React.useEffect(() => {
    new FontFace('Space Grotesk', `url(${staticFile('_font.woff2')})`, { weight: '700' }).load()
      .then(f => document.fonts.add(f)).catch(e => console.warn('font', e)).finally(() => continueRender(handle));
  }, [handle]);
  const { fps } = useVideoConfig(), total = Math.round(duration * fps), frame = useCurrentFrame();
  const hookLen = Math.round(total * 0.2), ctaLen = Math.round(total * 0.26), each = Math.floor((total - hookLen - ctaLen) / points.length);
  const ph = (i) => photos.length ? photos[i % photos.length] : null;
  const scenes = [
    { len: hookLen, photo: ph(0), dir: 0, el: <Hook business={business} hook={hook} accent={accent} /> },
    ...points.map((p, i) => ({ len: each, photo: ph(i), dir: i + 1, backdrop: true, el: <Product i={i} total={points.length} point={p} photo={ph(i)} accent={accent} len={each} /> })),
    { len: total - hookLen - each * points.length, photo: ph(1), dir: 2, el: <Cta cta={cta} contact={contact} business={business} accent={accent} /> }];
  let at = 0;
  return <AbsoluteFill style={{ background: '#08090F' }}>
    {scenes.map((s, i) => { const from = at; at += s.len; return <Sequence key={i} from={from} durationInFrames={s.len}>
      <AbsoluteFill>
        {s.photo ? <Photo src={s.photo} len={s.len} dir={s.dir} blur={s.backdrop ? 38 : 0} tint={s.backdrop ? accent : null} /> : <AbsoluteFill style={{ background: `linear-gradient(160deg, ${accent}, #08090F)` }} />}
        <AbsoluteFill style={{ background: s.backdrop ? 'rgba(6,7,12,.45)' : 'linear-gradient(180deg, rgba(6,7,12,.15) 0%, rgba(6,7,12,.35) 45%, rgba(6,7,12,.88) 100%)' }} />
        {s.el}
        {i > 0 && <Wipe accent={accent} />}
      </AbsoluteFill>
      <Audio src={staticFile(i ? '_whoosh.wav' : '_pop.wav')} volume={0.5} />
    </Sequence>; })}
    <Finish accent={accent} grain={grain} />
    <Captions words={words} accent={accent} />
    <div style={{ position: 'absolute', bottom: 0, height: 10, background: accent, width: `${interpolate(frame, [0, total], [0, 100], clamp)}%`, boxShadow: `0 0 24px ${accent}` }} />
    <Audio src={staticFile('_music.wav')} volume={voice ? 0.14 : 0.5} loop />
    {voice && <Sequence from={Math.round(0.3 * fps)}><Audio src={staticFile('vo.mp3')} volume={1} /></Sequence>}
  </AbsoluteFill>;
};
