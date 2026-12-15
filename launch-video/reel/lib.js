// Motion kit for HTML reels. Every frame is a pure function of t: render(t) sets every style, nothing animates by itself.
// The page defines REEL = {w, h, duration, fonts, music, pulses, shakes, under, always} before loading this file,
// registers scenes, dot keys and captions, then calls start(buildKeys).
const Q = new URLSearchParams(location.search);
const RENDER = Q.has('render');
const stage = document.getElementById('stage');
const DURATION = REEL.duration;
window.DURATION = DURATION;
// Spoken-word anchors written by vo.py ({name} marks in the narration). mark('logo', 6.5) falls back when there is no voice yet.
const MARKS = window.MARKS || {};
// Captions: voice-timed from vo/narration.js when it exists, else the narration in timing.js at reading pace.
const MARK_RE = /^\{\w+\}$/;
window.NARRATION = window.NARRATION || ((window.TIMING && TIMING.narration) || [])
  .map(([a, b, text]) => [a, b, text.split(' ').filter(w => !MARK_RE.test(w)).join(' ')]);
const mark = (name, fallback) => (name in MARKS ? MARKS[name] : fallback);

for (const id of ['black', 'hud']) if (!document.getElementById(id)) {
  const e = document.createElement('div'); e.id = id;
  (id === 'hud' ? document.body : stage).appendChild(e);
}
const blackEl = document.getElementById('black');
Object.assign(blackEl.style, { position: 'absolute', inset: '0', background: '#000', zIndex: 70, opacity: 0, pointerEvents: 'none' });
const hudEl = document.getElementById('hud');
Object.assign(hudEl.style, { position: 'fixed', left: '10px', bottom: '8px', font: '14px monospace', color: '#777', zIndex: 99 });
const dotEl = document.getElementById('dot');

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const E = {
  lin: t => t,
  inC: t => t * t * t,
  outC: t => 1 - Math.pow(1 - t, 3),
  ioC: t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
  inE: t => t <= 0 ? 0 : Math.pow(2, 10 * t - 10),
  outE: t => t >= 1 ? 1 : 1 - Math.pow(2, -10 * t),
  ioE: t => t <= 0 ? 0 : t >= 1 ? 1 : t < .5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2,
  outB: t => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
};
// Progress of t through [a, b], eased.
const P = (t, a, b, e = E.lin) => e(clamp((t - a) / (b - a)));
// Seeded random, so a frame looks the same in every render.
function rng(seed = 1) {   // mulberry32
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function el(tag, cls, parent, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  (parent || stage).appendChild(e);
  return e;
}
function css(e, o) { for (const k in o) e.style[k] = o[k]; return e; }
function at(e, x, y, w, h) {
  e.style.left = x + 'px'; e.style.top = y + 'px';
  if (w != null) e.style.width = w + 'px';
  if (h != null) e.style.height = h + 'px';
  return e;
}
function words(e, text) {
  e.innerHTML = text.split(' ').map(w => `<span class="w">${esc(w)}</span>`).join(' ');
  return [...e.querySelectorAll('.w')];
}
function chars(e, text) {
  e.innerHTML = [...text].map(ch => `<span class="c">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('');
  return [...e.querySelectorAll('.c')];
}
// Staggered entry: each item rises, unblurs and fades in.
function rise(list, t, start, gap, dur = .6, dist = 40) {
  list.forEach((s, i) => {
    const p = P(t, start + i * gap, start + i * gap + dur, E.outE);
    s.style.opacity = p;
    s.style.transform = `translateY(${(1 - p) * dist}px)`;
    s.style.filter = p < 1 ? `blur(${(1 - p) * 10}px)` : 'none';
  });
}
function show(e, p, dy = 24) {
  e.style.opacity = p;
  e.style.transform = `translateY(${(1 - p) * dy}px)`;
}
function typed(e, text, p) { e.textContent = text.slice(0, Math.round(text.length * clamp(p))); }
// Count up a number: counter(e, 0, 45, p) shows an integer, digits pass 1 for one decimal.
function counter(e, from, to, p, digits = 0) { e.textContent = lerp(from, to, clamp(p)).toFixed(digits); }
// Position in stage pixels from layout at rest (ignores transforms). Call it inside s.measure.
function box(e) {
  let x = 0, y = 0, n = e;
  while (n && n !== stage) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
  return { x, y, w: e.offsetWidth, h: e.offsetHeight, cx: x + e.offsetWidth / 2, cy: y + e.offsetHeight / 2, r: x + e.offsetWidth, b: y + e.offsetHeight };
}
const SVGNS = 'http://www.w3.org/2000/svg';
function svg(parent, x, y, w, h, vb) {
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('width', w); s.setAttribute('height', h);
  s.setAttribute('viewBox', vb || `0 0 ${w} ${h}`);
  s.style.position = 'absolute'; s.style.left = x + 'px'; s.style.top = y + 'px'; s.style.overflow = 'visible';
  parent.appendChild(s);
  return s;
}
function path(s, d, stroke = '#fff', width = 3, fill = 'none') {
  const p = document.createElementNS(SVGNS, 'path');
  p.setAttribute('d', d); p.setAttribute('pathLength', '1');
  p.setAttribute('fill', fill); p.setAttribute('stroke', stroke); p.setAttribute('stroke-width', width);
  p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
  p.setAttribute('vector-effect', 'non-scaling-stroke');
  p.style.strokeDasharray = '1';
  s.appendChild(p);
  return p;
}
// Draw a path on: k = 0 hidden, 1 complete.
function draw(p, k) { p.style.strokeDashoffset = 1 - clamp(k); p.style.opacity = k > 0 ? 1 : 0; }
function rect(s, x, y, w, h, stroke = '#fff', width = 2) { return path(s, `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`, stroke, width); }

// Transitions. Enter and exit go through one call so they never overwrite each other's transform.
// slide(): enter from below over [a0, a1], leave upward over [b0, b1]; null skips a side. Reads like a phone scroll.
function slide(root, t, a0, a1, b0, b1, dy = 700) {
  const pi = a0 == null ? 1 : P(t, a0, a1, E.outE);
  const po = b0 == null ? 0 : P(t, b0, b1, E.inE);
  const off = (1 - pi) - po;
  root.style.transform = off ? `translateY(${off * dy}px)` : 'none';
  const bl = ((1 - pi) + po) * 24;
  root.style.filter = bl > .05 ? `blur(${bl}px)` : 'none';
  root.style.opacity = (a0 == null ? 1 : P(t, a0, a0 + .12)) * (b1 == null ? 1 : 1 - P(t, b1 - .12, b1));
  return po > 0;
}
// Same idea sideways (dx > 0 enters from the right and leaves to the left).
function slideX(root, t, a0, a1, b0, b1, dx = 900) {
  const pi = a0 == null ? 1 : P(t, a0, a1, E.outE);
  const po = b0 == null ? 0 : P(t, b0, b1, E.inE);
  const off = (1 - pi) - po;
  root.style.transform = off ? `translateX(${off * dx}px)` : 'none';
  const bl = ((1 - pi) + po) * 24;
  root.style.filter = bl > .05 ? `blur(${bl}px)` : 'none';
  root.style.opacity = (a0 == null ? 1 : P(t, a0, a0 + .12)) * (b1 == null ? 1 : 1 - P(t, b1 - .12, b1));
  return po > 0;
}
// Page scroll: the outgoing and incoming scenes share one curve and move as one strip, so they never overlap and the
// cut never shows an empty frame. Give both scenes the same window [a, b]; dist is one screen (REEL.h by default).
function page(root, t, inA, inB, outA, outB, dist = REEL.h) {
  const pi = inA == null ? 1 : P(t, inA, inB, E.ioE);
  const po = outA == null ? 0 : P(t, outA, outB, E.ioE);
  const off = (1 - pi) - po;
  root.style.transform = off ? `translateY(${off * dist}px)` : 'none';
  const v = Math.max(inA == null ? 0 : Math.sin(Math.PI * pi), outA == null ? 0 : Math.sin(Math.PI * po));
  root.style.filter = v > .02 ? `blur(${v * 10}px)` : 'none';   // motion blur, strongest mid-move
  root.style.opacity = 1;
  return po > 0;
}
// Camera push through a scene: scale up, blur, fade.
function pushOut(root, t, a, b, s = .35) {
  const p = P(t, a, b, E.inE);
  root.style.transform = p > 0 ? `scale(${1 + p * s})` : 'none';
  root.style.filter = p > 0 ? `blur(${p * 16}px)` : 'none';
  root.style.opacity = 1 - p;
}

const scenes = [];
const A = {};   // anchors measured once fonts and images are ready
// scene(t0, t1, build): build(root, s) creates elements once and returns update(t, D). Set s.measure to read layout.
function scene(t0, t1, build) {
  const root = el('div', 'scene', stage);
  const s = { t0, t1, root, measure: null };
  s.update = build(root, s);
  scenes.push(s);
  return s;
}

// The through-line: one element (#dot) that travels through every scene, keyed in stage pixels.
// k(t, x, y, w, h, opacity, ease) adds a key; the ease shapes the move that arrives at this key.
let KEYS = [];
function k(t, x, y, w, h = w, o = 1, e = E.ioC) { KEYS.push({ t, x, y, w, h, o, e }); }
function dotAt(t) {
  if (!KEYS.length) return { x: 0, y: 0, w: 0, h: 0, o: 0 };
  if (t <= KEYS[0].t) return KEYS[0];
  for (let i = 1; i < KEYS.length; i++) {
    const b = KEYS[i];
    if (t <= b.t) {
      const a = KEYS[i - 1], p = b.e(clamp((t - a.t) / (b.t - a.t || 1)));
      return { x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p), w: lerp(a.w, b.w, p), h: lerp(a.h, b.h, p), o: lerp(a.o, b.o, p) };
    }
  }
  return KEYS[KEYS.length - 1];
}

// Narration captions: one block at a time. Each entry is [start, end, text, wordTimes?]; with word times
// (written by vo.py) a word appears when the voice says it, without them at reading pace.
const CAP = { list: [], els: [] };
function captions(list, x, y, w, size) {
  CAP.list = list || [];
  CAP.els = CAP.list.map(([, , text]) => {
    const e = at(el('div', 'a b cap', stage), x, y, w);
    css(e, { fontSize: size + 'px', fontWeight: 500, lineHeight: 1.32, zIndex: 40, opacity: 0 });
    return { e, ws: words(e, text) };
  });
}
function renderCaptions(t) {
  CAP.list.forEach(([a, b, , times], i) => {
    const { e, ws } = CAP.els[i];
    const on = t >= a - .05 && t < b;
    e.style.opacity = on ? 1 - P(t, b - .18, b) : 0;
    if (!on) return;
    const gap = Math.min(.19, Math.max(.05, (b - a - .8) / ws.length));
    ws.forEach((w, j) => {
      const w0 = times ? times[j] - .04 : a + j * gap;
      const p = P(t, w0, w0 + .22, E.outE);
      w.style.opacity = p;
      w.style.transform = `translateY(${(1 - p) * 14}px)`;
    });
  });
}

function render(t) {
  t = clamp(t, 0, DURATION);
  if (dotEl) {
    const D = dotAt(t);
    let pulse = 1;   // beat pulse on small dots
    for (const p of REEL.pulses || []) if (t >= p && t < p + .6) pulse += .45 * Math.exp(-(t - p) * 9);
    let sx = 0;      // decaying horizontal shake, e.g. a refused action
    for (const s0 of REEL.shakes || []) if (t > s0 && t < s0 + .8) sx += 16 * Math.sin((t - s0) * 55) * Math.exp(-(t - s0) * 6);
    const w = D.w * (D.w < 60 ? pulse : 1), h = D.h * (D.h < 60 ? pulse : 1);
    css(dotEl, { left: (D.x - w / 2 + sx) + 'px', top: (D.y - h / 2) + 'px', width: w + 'px', height: h + 'px', opacity: D.o, borderRadius: Math.min(w, h) / 2 + 'px' });
    dotEl.style.zIndex = (REEL.under || []).some(([a, b]) => t > a && t < b) ? 5 : 50;
    render.D = D;
  }
  for (const s of scenes) {
    const on = t >= s.t0 && t < s.t1;
    s.root.style.display = on ? 'block' : 'none';
    if (on) s.update(t, render.D);
  }
  if (REEL.always) REEL.always(t, render.D);
  renderCaptions(t);
  blackEl.style.opacity = P(t, DURATION - (REEL.fadeOut ?? 1), DURATION, E.inC);
  if (!RENDER) hudEl.textContent = t.toFixed(2) + ' s';
}
window.render = render;

async function start(buildKeys = () => {}) {
  window.ready = (async () => {
    await Promise.all((REEL.fonts || []).map(f => document.fonts.load(f)));
    await document.fonts.ready;
    await Promise.all([...document.images].map(i => i.decode().catch(() => {})));
    // Measure every scene at rest, then build the dot keys from the measured anchors.
    for (const s of scenes) { s.root.style.display = 'block'; s.root.style.transform = 'none'; }
    for (const s of scenes) if (s.measure) s.measure();
    KEYS = []; buildKeys();
    render(0);
    return true;
  })();
  if (RENDER) return;
  // Preview: real time. ?t=12 starts there, ?still holds, space pauses, arrows step 1 s, click plays with sound.
  const fit = () => { const s = Math.min(innerWidth / REEL.w, innerHeight / REEL.h); stage.style.transform = `scale(${s})`; };
  addEventListener('resize', fit); fit();
  let t = Number(Q.get('t') || 0), playing = !Q.has('still'), last = null;
  const audio = new Audio(REEL.music || 'audio/mix.wav');
  await window.ready;
  const loop = now => {
    if (playing && last != null) t += (now - last) / 1000;
    last = now;
    if (t > DURATION) { t = 0; audio.currentTime = 0; }
    render(t);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  addEventListener('keydown', e => {
    if (e.code === 'Space') { playing = !playing; playing ? audio.play().catch(() => {}) : audio.pause(); }
    if (e.code === 'ArrowRight') t += 1;
    if (e.code === 'ArrowLeft') t = Math.max(0, t - 1);
    audio.currentTime = t;
  });
  addEventListener('click', () => { audio.currentTime = t; playing = true; audio.play().catch(() => {}); });
}
