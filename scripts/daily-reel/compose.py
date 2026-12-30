"""Write a reel script as a HyperFrames composition (HTML + GSAP) and render it.

HyperFrames (github.com/heygen-com/hyperframes) opens the page in headless
Chrome, seeks the GSAP timeline frame by frame and hands the frames to FFmpeg.
The page is fully deterministic: every time below is worked out here, from the
measured length of each voice line, and written into the page as a number.

The look matches the reels approved on 19 Dec 2026: navy gradient, indigo
glow, white caption card, phone with chat bubbles, green check, indigo button.
"""
import html
import json
import os
import shutil
import subprocess

W, H, FPS = 1080, 1920, 30
AI_LABEL = "AI-generated visuals and voice"
CTA_URL = "ai.tryavora.space/b/shwari"


def _cta_line(label):
    """The line under the button: the booking link, or what commenting gets you."""
    return "Free 15-second sample ad" if "SAMPLE" in (label or "") else CTA_URL
WHO = {"customer": "Customer", "agent": "Shwari agent", "owner": "You"}

CSS = """
* { box-sizing: border-box; margin: 0; padding: 0; }
body { margin: 0; background: #0e1020; }
#root { position: relative; width: 1080px; height: 1920px; overflow: hidden;
  font-family: Inter, "DejaVu Sans", "Segoe UI", sans-serif; color: #fff;
  background: linear-gradient(180deg, #0e1020 0%, #1b2257 62%, #2a2f8f 100%); }
/* Soft glows drawn as gradients: a CSS blur filter costs far more to render. */
.orb { position: absolute; border-radius: 50%; }
#orb1 { width: 1000px; height: 1000px; right: -420px; top: -400px;
  background: radial-gradient(circle, rgba(79,70,229,.85) 0%, rgba(79,70,229,.35) 40%, rgba(79,70,229,0) 70%); }
#orb2 { width: 900px; height: 900px; left: -420px; bottom: 0;
  background: radial-gradient(circle, rgba(49,46,129,.7) 0%, rgba(49,46,129,.25) 40%, rgba(49,46,129,0) 70%); }
#grid { position: absolute; inset: 0; opacity: .07;
  background-image: linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px);
  background-size: 90px 90px; }
#brand { position: absolute; left: 70px; top: 74px; display: flex; align-items: center; gap: 16px;
  font-size: 40px; font-weight: 800; letter-spacing: .5px; z-index: 5; }
#brand i { width: 22px; height: 22px; border-radius: 50%; background: #22c55e; display: block;
  box-shadow: 0 0 24px #22c55e; }
#bar { position: absolute; left: 70px; right: 70px; top: 148px; height: 8px; border-radius: 8px;
  background: rgba(255,255,255,.14); overflow: hidden; z-index: 5; }
#fill { width: 100%; height: 100%; background: linear-gradient(90deg, #22c55e, #818cf8);
  transform-origin: 0 50%; transform: scaleX(0); }
#ai { position: absolute; bottom: 52px; width: 100%; text-align: center; font-size: 28px;
  color: rgba(232,234,246,.72); z-index: 5; }
.clip { position: absolute; inset: 0; }
.cap { position: absolute; left: 70px; right: 70px; top: 230px; padding: 44px 50px; border-radius: 36px;
  background: #fff; color: #0e1020; font-size: 78px; line-height: 1.12; font-weight: 800; text-align: center;
  box-shadow: 0 30px 80px rgba(0,0,0,.35); }
.stage { position: absolute; left: 0; right: 0; top: 700px; bottom: 150px; display: flex;
  justify-content: center; align-items: flex-start; }
.phone { width: 760px; height: 960px; border-radius: 64px; background: #f4f5fb; border: 14px solid #11132a;
  box-shadow: 0 40px 120px rgba(0,0,0,.5); overflow: hidden; position: relative; }
.phone header { height: 120px; background: #4f46e5; display: flex; align-items: center; gap: 20px;
  padding: 0 40px; font-size: 36px; font-weight: 700; }
.phone header b { width: 64px; height: 64px; border-radius: 50%; background: #fff; color: #4f46e5;
  display: grid; place-items: center; font-size: 34px; }
.msgs { padding: 40px 34px; display: flex; flex-direction: column; gap: 28px; }
.msg { max-width: 82%; padding: 24px 30px; border-radius: 32px; font-size: 38px; line-height: 1.25;
  color: #0e1020; background: #fff; box-shadow: 0 8px 24px rgba(20,20,60,.12); }
.msg small { display: block; font-size: 25px; font-weight: 700; color: #6e7396; margin-bottom: 8px; }
.msg.agent { align-self: flex-end; background: #4f46e5; color: #fff; }
.msg.agent small { color: #c7caff; }
.msg.owner { align-self: flex-end; background: #dcfce7; }
.typing { align-self: flex-end; background: #4f46e5; padding: 26px 30px; border-radius: 32px;
  display: flex; gap: 12px; }
.typing span { width: 16px; height: 16px; border-radius: 50%; background: #fff; display: block; }
.points { width: 900px; display: flex; flex-direction: column; gap: 34px; margin-top: 40px; }
.pt { display: flex; align-items: center; gap: 34px; padding: 38px 44px; border-radius: 34px;
  background: rgba(255,255,255,.1); border: 2px solid rgba(255,255,255,.18); font-size: 50px; font-weight: 700; }
.pt i { flex: none; width: 74px; height: 74px; border-radius: 50%; background: #22c55e; display: grid;
  place-items: center; font-style: normal; font-size: 46px; font-weight: 900; color: #0e1020; }
.badge { display: flex; flex-direction: column; align-items: center; gap: 60px; margin-top: 60px; }
.tick { width: 360px; height: 360px; border-radius: 50%; background: #22c55e; display: grid; place-items: center;
  box-shadow: 0 0 0 30px rgba(34,197,94,.18), 0 0 120px rgba(34,197,94,.55); }
.tick svg { width: 200px; height: 200px; }
.pill { padding: 34px 54px; border-radius: 999px; background: #fff; color: #0e1020; font-size: 52px;
  font-weight: 800; text-align: center; max-width: 920px; }
.cta { display: flex; flex-direction: column; align-items: center; gap: 56px; margin-top: 120px; }
.btn { padding: 50px 80px; border-radius: 999px; background: #4f46e5; font-size: 62px; font-weight: 800;
  box-shadow: 0 0 0 0 rgba(129,140,248,.7), 0 30px 80px rgba(79,70,229,.6); text-align: center; max-width: 960px; }
.url { font-size: 46px; font-weight: 700; color: #c7caff; }
"""

TICK_SVG = ('<svg viewBox="0 0 100 100"><path class="tickpath" d="M22 52 L42 72 L80 30" fill="none" '
            'stroke="#0e1020" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" '
            'stroke-dasharray="90" stroke-dashoffset="90"/></svg>')


def _e(text):
    return html.escape(str(text or ""), quote=True)


def _visual(i, sc):
    """The middle of scene i, as HTML. Every animated element gets an id the timeline can find."""
    mode = sc.get("mode")
    if mode == "chat":
        rows = []
        for k, b in enumerate((sc.get("bubbles") or [])[:4]):
            who = b.get("who") if b.get("who") in WHO else "customer"
            if who == "agent":
                rows.append(f'<div class="typing" id="s{i}t{k}"><span></span><span></span><span></span></div>')
            rows.append(f'<div class="msg {who}" id="s{i}b{k}"><small>{WHO[who]}</small>{_e(b.get("text"))}</div>')
        return ('<div class="phone" id="s%dv"><header><b>S</b>Shwari inbox</header><div class="msgs">%s</div></div>'
                % (i, "".join(rows)))
    if mode == "points":
        rows = "".join(f'<div class="pt" id="s{i}p{k}"><i>&#10003;</i>{_e(p)}</div>'
                       for k, p in enumerate((sc.get("points") or [])[:3]))
        return f'<div class="points" id="s{i}v">{rows}</div>'
    if mode == "cta":
        return (f'<div class="cta" id="s{i}v"><div class="btn" id="s{i}btn">{_e(sc.get("label"))}</div>'
                f'<div class="url">{_cta_line(sc.get("label"))}</div></div>')
    return (f'<div class="badge" id="s{i}v"><div class="tick" id="s{i}tick">{TICK_SVG}</div>'
            f'<div class="pill" id="s{i}pill">{_e(sc.get("label") or sc.get("caption"))}</div></div>')


def _tweens(i, sc, start, dur):
    """GSAP calls for scene i. Times are absolute seconds on the one timeline."""
    t = []
    a = lambda sel, frm, to, at: t.append(  # noqa: E731
        f'tl.fromTo("{sel}", {json.dumps(frm)}, {json.dumps(to)}, {at:.3f});')
    a(f"#s{i}cap", {"y": -140, "opacity": 0, "scale": 0.92},
      {"y": 0, "opacity": 1, "scale": 1, "duration": 0.55, "ease": "back.out(1.6)"}, start)
    a(f"#s{i}v", {"y": 120, "opacity": 0}, {"y": 0, "opacity": 1, "duration": 0.6, "ease": "power3.out"}, start + 0.15)
    mode = sc.get("mode")
    if mode == "chat":
        bubbles = (sc.get("bubbles") or [])[:4]
        gap = max(0.55, min(1.4, (dur - 1.4) / max(1, len(bubbles))))
        for k, b in enumerate(bubbles):
            at = start + 0.45 + k * gap
            if b.get("who") == "agent":
                t.append(f'tl.set("#s{i}t{k}", {{display: "flex"}}, {at - 0.01:.3f});')
                t.append(f'tl.fromTo("#s{i}t{k} span", {{y: 0}}, {{y: -12, duration: 0.18, stagger: 0.09, '
                         f'yoyo: true, repeat: 3, ease: "sine.inOut"}}, {at:.3f});')
                at += min(0.75, gap * 0.5)
                t.append(f'tl.set("#s{i}t{k}", {{display: "none"}}, {at:.3f});')
            t.append(f'tl.set("#s{i}b{k}", {{display: "block"}}, {at - 0.01:.3f});')
            a(f"#s{i}b{k}", {"opacity": 0, "y": 40, "scale": 0.85},
              {"opacity": 1, "y": 0, "scale": 1, "duration": 0.4, "ease": "back.out(1.8)"}, at)
    elif mode == "points":
        pts = (sc.get("points") or [])[:3]
        gap = max(0.45, min(1.0, (dur - 1.2) / max(1, len(pts))))
        for k in range(len(pts)):
            a(f"#s{i}p{k}", {"x": -160, "opacity": 0}, {"x": 0, "opacity": 1, "duration": 0.5, "ease": "power3.out"},
              start + 0.5 + k * gap)
    elif mode == "cta":
        a(f"#s{i}btn", {"scale": 0.6}, {"scale": 1, "duration": 0.6, "ease": "elastic.out(1, 0.6)"}, start + 0.3)
        t.append(f'tl.to("#s{i}btn", {{scale: 1.06, duration: 0.45, yoyo: true, repeat: '
                 f'{max(1, int((dur - 1.2) / 0.45) // 2 * 2 - 1)}, ease: "sine.inOut"}}, {start + 1.0:.3f});')
    else:
        a(f"#s{i}tick", {"scale": 0, "rotation": -30}, {"scale": 1, "rotation": 0, "duration": 0.6,
                                                         "ease": "back.out(2)"}, start + 0.25)
        t.append(f'tl.to("#s{i}tick .tickpath", {{strokeDashoffset: 0, duration: 0.45, ease: "power2.out"}}, '
                 f'{start + 0.7:.3f});')
        a(f"#s{i}pill", {"y": 60, "opacity": 0}, {"y": 0, "opacity": 1, "duration": 0.5, "ease": "power3.out"},
          start + 0.9)
    # Ease the scene out just before the next one starts.
    t.append(f'tl.to("#s{i} .cap, #s{i}v", {{opacity: 0, y: -40, duration: 0.25, ease: "power2.in"}}, '
             f'{start + dur - 0.27:.3f});')
    return t


def write(scenes, durations, project, gsap_js):
    """Write project/index.html (and gsap.min.js) for these scenes and per-scene lengths in seconds."""
    os.makedirs(project, exist_ok=True)
    shutil.copyfile(gsap_js, os.path.join(project, "gsap.min.js"))
    total = round(sum(durations), 3)
    clips, tweens, start = [], [], 0.0
    for i, (sc, dur) in enumerate(zip(scenes, durations)):
        clips.append(
            f'<section class="clip" id="s{i}" data-start="{start:.3f}" data-duration="{dur:.3f}" '
            f'data-track-index="{i + 1}"><div class="cap" id="s{i}cap">{_e(sc.get("caption"))}</div>'
            f'<div class="stage">{_visual(i, sc)}</div></section>')
        tweens += _tweens(i, sc, start, dur)
        start += dur
    hidden = "".join(f'#s{i}b{k}, #s{i}t{k} {{ display: none; }}\n'
                     for i, sc in enumerate(scenes) for k in range(len(sc.get("bubbles") or [])))
    page = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width={W}, height={H}" />
<script src="gsap.min.js"></script>
<style>{CSS}
{hidden}</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="{total:.3f}" data-fps="{FPS}"
  data-width="{W}" data-height="{H}">
<div class="orb" id="orb1"></div><div class="orb" id="orb2"></div><div id="grid"></div>
<div id="brand"><i></i>Shwari</div><div id="bar"><div id="fill"></div></div>
{"".join(clips)}
<div id="ai">{AI_LABEL}</div>
</div>
<script>
window.__timelines = window.__timelines || {{}};
const tl = gsap.timeline({{ paused: true }});
tl.fromTo("#fill", {{scaleX: 0}}, {{scaleX: 1, duration: {total:.3f}, ease: "none"}}, 0);
tl.fromTo("#orb1", {{x: 0, y: 0}}, {{x: -180, y: 140, duration: {total:.3f}, ease: "sine.inOut"}}, 0);
tl.fromTo("#orb2", {{x: 0, y: 0}}, {{x: 160, y: -120, duration: {total:.3f}, ease: "sine.inOut"}}, 0);
tl.fromTo("#grid", {{y: 0}}, {{y: 90, duration: {total:.3f}, ease: "none"}}, 0);
{chr(10).join(tweens)}
window.__timelines.main = tl;
</script>
</body>
</html>
"""
    with open(os.path.join(project, "index.html"), "w", encoding="utf-8") as f:
        f.write(page)
    return total


def render(project, out, log=print):
    """Lint, then render the project to a silent MP4 with the HyperFrames CLI."""
    cli = os.environ.get("HYPERFRAMES_CLI", "hyperframes").split()
    lint = subprocess.run(cli + ["lint", "."], cwd=project, capture_output=True, text=True)
    log("hyperframes lint:", (lint.stdout + lint.stderr).strip()[-1500:] or "clean")
    if lint.returncode != 0:
        raise RuntimeError("hyperframes lint found errors")
    subprocess.run(cli + ["render", "-o", os.path.abspath(out), "--quality", "high", "--fps", str(FPS)],
                   cwd=project, check=True)
    if not os.path.exists(out) or os.path.getsize(out) < 10_000:
        raise RuntimeError("hyperframes produced no video")
    return out
