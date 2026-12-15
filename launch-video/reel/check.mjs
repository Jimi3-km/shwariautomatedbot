// Checks a reel before rendering: script errors anywhere on the timeline, then layout at sampled times.
// node check.mjs reel.html [--size 1080x1920] [--step 0.1] [--strict]
// Layout findings count only text at rest (same box as the previous sample) and must last >= 0.3 s, so text that
// scrolls through an edge or past another block during a transition is not reported:
//   offstage  visible text runs past the stage edge
//   clipped   text is cut by an ancestor with overflow hidden
//   overlap   two visible text blocks cover each other (mark intended overlaps with data-overlap on either block)
//   empty     nothing visible on the stage, usually a cut where the next scene enters too late
// Exit 1 on script errors, or on any finding with --strict.
import { openReel, closeReel, stageSize } from './tools.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const html = args.find((a, i) => !a.startsWith('--') && !['--size', '--step'].includes(args[i - 1]));
const [W, H] = stageSize(opt('size', null));
const step = Number(opt('step', .1));
const pageErrors = [];
const page = await openReel(html, W, H, e => pageErrors.push(e.message));

const res = await page.evaluate((W, H, step) => {
  const errors = {};
  for (let t = 0; t <= window.DURATION; t += 1 / 30) {
    try { window.render(t); } catch (e) {
      const s = Math.floor(t);
      if (!errors[s]) errors[s] = `${t.toFixed(2)} s: ${e.message} | ${(e.stack || '').split('\n')[1] || ''}`.trim();
    }
  }
  const stage = document.getElementById('stage');
  const skip = new Set(['black', 'hud', 'vig']);
  function alpha(n) {
    let a = 1;
    for (; n && n !== document.body; n = n.parentElement) {
      if (skip.has(n.id)) return 0;
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return 0;
      a *= parseFloat(cs.opacity);
      if (a < .02) return 0;
    }
    return a;
  }
  const blockOf = n => { let e = n.parentElement; while (e && e !== stage && (e.classList.contains('w') || e.classList.contains('c'))) e = e.parentElement; return e; };
  const union = (a, b) => !a ? b : { l: Math.min(a.l, b.l), t: Math.min(a.t, b.t), r: Math.max(a.r, b.r), b: Math.max(a.b, b.b) };
  const label = e => (e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 48);
  const range = document.createRange();
  const findings = [];
  let prev = new Map();
  for (let t = 0; t <= window.DURATION; t += step) {
    window.render(t);
    const blocks = new Map();
    let content = 0;
    const walker = document.createTreeWalker(stage, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode());) {
      if (!n.textContent.trim()) continue;
      const a = alpha(n.parentElement);
      if (a < .05) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width < 1 || r.height < 1) continue;
        content++;
        const blk = blockOf(n);
        const cur = blocks.get(blk) || { a: 0, box: null };
        cur.a = Math.max(cur.a, a);
        cur.box = union(cur.box, { l: r.left, t: r.top, r: r.right, b: r.bottom });
        blocks.set(blk, cur);
      }
    }
    for (const e of stage.querySelectorAll('img, svg, canvas, video, #dot, div')) {
      if (e.children.length && e.tagName === 'DIV') continue;
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.right < 0 || r.bottom < 0 || r.left > W || r.top > H) continue;
      if (e.tagName === 'DIV' && getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)' && !e.textContent.trim()) continue;
      if (alpha(e) > .05) { content++; break; }
    }
    if (!content && t > .3 && t < window.DURATION - 1.2) findings.push({ t, kind: 'empty', what: 'nothing visible' });
    const still = (e, b) => { const p = prev.get(e); return p && Math.abs(p.l - b.l) < 1 && Math.abs(p.t - b.t) < 1 && Math.abs(p.r - b.r) < 1; };
    const list = [...blocks].filter(([e, v]) => v.a > .5 && still(e, v.box));
    prev = new Map([...blocks].map(([e, v]) => [e, v.box]));
    for (const [e, { box }] of list) {
      if (box.l < -2 || box.t < -2 || box.r > W + 2 || box.b > H + 2) findings.push({ t, kind: 'offstage', what: label(e) });
      for (let p = e.parentElement; p && p !== stage; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (cs.overflow === 'visible' && cs.overflowX === 'visible') continue;
        const r = p.getBoundingClientRect();
        if (box.l < r.left - 2 || box.r > r.right + 2 || box.t < r.top - 2 || box.b > r.bottom + 2) findings.push({ t, kind: 'clipped', what: label(e) });
        break;
      }
    }
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const [ea, A] = list[i], [eb, B] = list[j];
      if (ea.contains(eb) || eb.contains(ea) || ea.closest('[data-overlap]') || eb.closest('[data-overlap]')) continue;
      const ow = Math.min(A.box.r, B.box.r) - Math.max(A.box.l, B.box.l), oh = Math.min(A.box.b, B.box.b) - Math.max(A.box.t, B.box.t);
      if (ow <= 0 || oh <= 0) continue;
      const small = Math.min((A.box.r - A.box.l) * (A.box.b - A.box.t), (B.box.r - B.box.l) * (B.box.b - B.box.t));
      if (ow * oh > .15 * small) findings.push({ t, kind: 'overlap', what: `"${label(ea)}" / "${label(eb)}"` });
    }
  }
  return { errors: Object.values(errors), findings };
}, W, H, step);
await closeReel(page);

// Merge samples into time ranges and keep the ones that last.
const runs = new Map();
for (const f of res.findings) {
  const key = f.kind + '|' + f.what;
  const r = runs.get(key) || [];
  const last = r[r.length - 1];
  if (last && f.t - last[1] <= step * 1.5) last[1] = f.t; else r.push([f.t, f.t]);
  runs.set(key, r);
}
const lasting = [];
for (const [key, r] of runs) for (const [a, b] of r) if (b - a >= .3 - 1e-6) {
  const [kind, what] = key.split('|');
  lasting.push({ a, b, kind, what });
}
lasting.sort((x, y) => x.a - y.a);
const errs = [...new Set([...pageErrors, ...res.errors])];
console.log(errs.length ? 'script errors:\n  ' + errs.slice(0, 20).join('\n  ') : 'script errors: none');
console.log(lasting.length ? `layout findings (${lasting.length}):` : 'layout findings: none');
for (const f of lasting.slice(0, 60)) console.log(`  ${f.a.toFixed(1).padStart(6)}-${f.b.toFixed(1).padEnd(6)} ${f.kind.padEnd(8)} ${f.what}`);
process.exit(errs.length || (args.includes('--strict') && lasting.length) ? 1 : 0);
