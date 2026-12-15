import React from 'react';
import { AbsoluteFill, Sequence, continueRender, delayRender, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig, Easing } from 'remotion';

// Shwari Agents brand reel, 1080x1920. Sound-off first: every idea is on screen as type.
// Everything is driven by the frame number. Keep text out of the top 250 and bottom 340 px,
// where Instagram and Facebook draw their own controls.
const F = '"Space Grotesk", Arial, sans-serif';
const INK = '#14151F', INDIGO = '#4B3BDB', PAPER = '#F6F5F1', LIME = '#C8F169', MIST = '#A9ACC4';
const ease = Easing.bezier(0.16, 1, 0.3, 1);
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' };
const FPS = 30;
const S_PATH = 'M63 31 A13 13 0 1 0 50 44 A13 13 0 1 1 42.5 67.65';

const useIn = (delay = 0, damping = 20) => { const f = useCurrentFrame(); return spring({ frame: f - delay, fps: FPS, config: { damping, stiffness: 120, mass: 0.9 } }); };

const Backdrop = () => {
  const f = useCurrentFrame();
  const drift = Math.sin(f / 70), rot = -8 + f * 0.05;
  return <AbsoluteFill style={{ background: INK }}>
    <AbsoluteFill style={{ background: `radial-gradient(70% 45% at ${72 + drift * 8}% 16%, ${INDIGO}cc, transparent 70%)` }} />
    <AbsoluteFill style={{ background: `radial-gradient(60% 40% at ${20 - drift * 6}% 92%, ${INDIGO}66, transparent 72%)` }} />
    <svg viewBox="0 0 100 100" style={{ position: 'absolute', width: 1500, height: 1500, left: -210, top: 170, opacity: 0.07, transform: `rotate(${rot}deg) scale(${1 + f / 2400})` }}>
      <path d={S_PATH} fill="none" stroke={PAPER} strokeWidth="8.5" strokeLinecap="round" />
    </svg>
    <AbsoluteFill style={{ background: 'radial-gradient(120% 90% at 50% 45%, transparent 55%, rgba(0,0,0,.55) 100%)' }} />
  </AbsoluteFill>;
};

// A line that rises out from behind a mask.
const Line = ({ text, size, delay = 0, color = PAPER, weight = 700 }) => {
  const s = useIn(delay);
  return <div style={{ overflow: 'hidden', paddingBottom: size * 0.14 }}>
    <div style={{ fontFamily: F, fontWeight: weight, fontSize: size, lineHeight: 1.04, letterSpacing: -size * 0.025, color, transform: `translateY(${(1 - s) * 120}%)`, opacity: Math.min(1, s * 2) }}>{text}</div>
  </div>;
};

const Scene = ({ kicker, lines, hi = [], sub, index }) => {
  const f = useCurrentFrame();
  const longest = Math.max(...lines.map(l => l.length));
  const size = Math.max(92, Math.min(172, Math.floor(880 / (longest * 0.56))));
  const rule = interpolate(f, [10, 32], [0, 1], { ...clamp, easing: ease });
  return <AbsoluteFill style={{ justifyContent: 'center', padding: '0 84px' }}>
    <div style={{ width: 150 * rule, height: 8, background: LIME, borderRadius: 4, marginBottom: 44, boxShadow: `0 0 34px ${LIME}88` }} />
    {kicker && <div style={{ fontFamily: F, fontWeight: 700, fontSize: 40, letterSpacing: 9, color: MIST, marginBottom: 30, opacity: interpolate(f, [12, 26], [0, 1], clamp) }}>{kicker.toUpperCase()}</div>}
    {lines.map((l, i) => <Line key={i} text={l} size={size} delay={12 + i * 6} color={hi.includes(i) ? LIME : PAPER} />)}
    {sub && <div style={{ marginTop: 40, fontFamily: F, fontWeight: 500, fontSize: 46, lineHeight: 1.3, color: MIST, maxWidth: 860, opacity: interpolate(f, [30, 48], [0, 1], clamp), transform: `translateY(${interpolate(f, [30, 48], [24, 0], clamp)}px)` }}>{sub}</div>}
  </AbsoluteFill>;
};

// An indigo panel that sweeps across the cut, so the type changes behind it.
const Wipe = () => {
  const f = useCurrentFrame();
  const x = interpolate(f, [0, 16], [-105, 105], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  if (f > 17) return null;
  return <AbsoluteFill style={{ background: INDIGO, transform: `translateX(${x}%) skewX(-8deg)` }} />;
};

const Mark = ({ size = 330 }) => {
  const f = useCurrentFrame();
  const pop = spring({ frame: f - 6, fps: FPS, config: { damping: 14, stiffness: 140 } });
  const draw = interpolate(f, [12, 44], [1, 0], { ...clamp, easing: ease });
  const dot = spring({ frame: f - 46, fps: FPS, config: { damping: 9, stiffness: 160 } });
  return <svg viewBox="0 0 100 100" width={size} height={size} style={{ transform: `scale(${0.6 + pop * 0.4})`, opacity: Math.min(1, pop * 2), overflow: 'visible' }}>
    <rect x="8" y="6" width="84" height="76" rx="26" fill={INDIGO} />
    <polygon points="26,74 19,95 47,79" fill={INDIGO} />
    <path d={S_PATH} fill="none" stroke={PAPER} strokeWidth="8.5" strokeLinecap="round" pathLength="1" strokeDasharray="1" strokeDashoffset={draw} />
    <circle cx="36.5" cy="57" r={4.9 * dot} fill={LIME} />
  </svg>;
};

const End = ({ tag, url, cta }) => {
  const f = useCurrentFrame();
  const t = (a, b) => interpolate(f, [a, b], [0, 1], { ...clamp, easing: ease });
  return <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
    <Mark />
    <div style={{ fontFamily: F, fontWeight: 700, fontSize: 112, letterSpacing: -3, color: PAPER, marginTop: 36, opacity: t(20, 38), transform: `translateY(${(1 - t(20, 38)) * 30}px)` }}>Shwari</div>
    <div style={{ fontFamily: F, fontWeight: 700, fontSize: 34, letterSpacing: 18, color: MIST, marginTop: 4, marginLeft: 18, opacity: t(26, 44) }}>AGENTS</div>
    <div style={{ fontFamily: F, fontWeight: 700, fontSize: 60, color: LIME, marginTop: 60, opacity: t(40, 58) }}>{tag}</div>
    {cta && <div style={{ fontFamily: F, fontWeight: 500, fontSize: 40, color: PAPER, marginTop: 26, opacity: t(50, 68) }}>{cta}</div>}
    <div style={{ marginTop: 30, padding: '18px 38px', borderRadius: 60, background: 'rgba(246,245,241,.1)', border: '2px solid rgba(246,245,241,.28)', fontFamily: F, fontWeight: 500, fontSize: 40, color: PAPER, opacity: t(58, 76) }}>{url}</div>
  </AbsoluteFill>;
};

const Progress = ({ total }) => {
  const f = useCurrentFrame();
  return <div style={{ position: 'absolute', left: 84, right: 84, top: 262, height: 6, borderRadius: 3, background: 'rgba(246,245,241,.16)' }}>
    <div style={{ width: `${Math.min(100, (f / total) * 100)}%`, height: '100%', borderRadius: 3, background: LIME }} />
  </div>;
};

export const reelLength = (p) => Math.round((p.scenes.reduce((a, s) => a + s.len, 0) + (p.end?.len ?? 3.4)) * FPS);

export const Reel = (p) => {
  const [handle] = React.useState(() => delayRender('font'));
  React.useEffect(() => {
    Promise.all([700, 500].map((w) => new FontFace('Space Grotesk', `url(${staticFile(`sg-${w}.woff2`)})`, { weight: String(w) }).load().then((f) => document.fonts.add(f))))
      .catch((e) => console.warn('font', e)).finally(() => continueRender(handle));
  }, [handle]);
  let at = 0;
  const total = reelLength(p);
  const end = p.end || {};
  return <AbsoluteFill style={{ background: INK }}>
    <Backdrop />
    <Progress total={total} />
    {p.scenes.map((s, i) => { const from = at, len = Math.round(s.len * FPS); at += len;
      return <Sequence key={i} from={from} durationInFrames={len + 4}><Scene {...s} index={i} />{i > 0 && <Wipe />}</Sequence>; })}
    <Sequence from={at} durationInFrames={Math.round((end.len ?? 3.4) * FPS)}><End tag={end.tag || 'Ads that get answered.'} url={end.url || 'ai.tryavora.space/b/shwari'} cta={end.cta} /><Wipe /></Sequence>
  </AbsoluteFill>;
};
