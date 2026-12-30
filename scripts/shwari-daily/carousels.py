"""python carousels.py [key-prefix ...]  -> car/out/<key>-<n>.jpg + car/sheets/<key>.jpg   (edu.txt = 08:00, fun.txt = 13:00)
Text format:  @title|caption hook     then one slide per line, fields split by |, items by ;;
 c title|sub|bubbles   s title|them|bad|good|why   t label|name|msgs|tip   b headline|text   l title|items(- = cross)|note
 n no|title|text   m claim|VERDICT|why   q question|a;;b;;c|right|why   x title|text to copy|note   g number|label|text   e headline|text|button"""
import asyncio, base64, datetime, html, json, pathlib, re, subprocess, sys
import reel_local as R
H = R.HERE / "car"
def esc(t): return re.sub(r"\*(.+?)\*", r'<span class="ac">\1</span>', html.escape(t.strip(), quote=False)).replace("/ ", "<br>")
CTA = ["Comment SAMPLE for a free 15-second sample ad for your shop.", "Want help with your chats? Book a free 20-minute setup call: ai.tryavora.space/b/shwari", "Shwari is a team of AI agents for shops that sell in chats. Start at ai.tryavora.space"]
def parse(*files):
    """Each file is one daily slot (am, pm); its n-th carousel goes out on 26 December + n days (edu2/fun2 carry on from 2 March)."""
    out = {}
    for tag, p in zip(("am", "pm"), files):
        i = -1
        many = [pathlib.Path(p)] + sorted(pathlib.Path(p).parent.glob(pathlib.Path(p).stem + "[2-9].txt")); i = -1; mark = ""
        for ln in "\n".join(q.read_text(encoding="utf-8") for q in many).splitlines():
            if not ln.strip(): continue
            if ln[0] == "#": mark = ln[1:6]; continue
            f = [x.strip() for x in ln[1:].split("|")]
            if ln[0] == "@":
                i += 1; k = f"{datetime.date(2026,12,26) + datetime.timedelta(i)}-{tag}"; assert not mark or k[5:10] == mark, (k, mark, f[0]); mark = ""
                out[k] = {"about": f"Carousel: {f[0]}"[:120], "caption": f"{f[0].rstrip('.')}.\n\n{f[1]}\n\n{'Save it for your next chat' if tag == 'am' else 'Tag someone who will laugh'}. {CTA[(i + (tag == 'pm')) % 3]}\n\nExample chats. Made with AI.", "slides": []}
            else: out[k]["slides"].append((ln[0], f))
    return dict(sorted(out.items()))
def msgs(t, dark):
    o = ""
    for m in t.split(";;"):
        m = m.strip()
        if m[0] == ">": o += f'<div class="b me good">{esc(m[1:])}</div>'
        elif m[0] == "~": o += f'<div class="lab" style="opacity:.6">{esc(m[1:])}</div>'
        else: o += f'<div class="b them">{esc(m)}</div>'
    return f'<div style="display:flex;flex-direction:column;gap:24px">{o}</div>'
def slide(k, f, cls, last):
    f = f + [""] * 5; ex = ""
    if k == "c":
        n = len(re.sub(r"[*/]", "", f[0])); z = 136 if n < 30 else 116 if n < 48 else 98
        b = f'<h1 style="font-size:{z}px">{esc(f[0])}</h1>' + (f'<p style="font-size:46px;max-width:820px">{esc(f[1])}</p>' if f[1] else "")
        if f[2]: b += '<div class="row" style="margin-top:50px;flex-wrap:wrap">' + "".join(f'<div class="b" style="background:{"#14151F" if cls=="lime" else "#C8F169"};color:{"#F6F5F1" if cls=="lime" else "#14151F"};font-size:52px;font-weight:700;border-bottom-left-radius:10px;transform:rotate({(-3,3,-2)[i%3]}deg)">{esc(x)}</div>' for i, x in enumerate(f[2].split(";;"))) + "</div>"
    elif k == "s":
        b = f'<h2>{esc(f[0])}</h2>{'' if f[1] in ('~', '') else '<div class="b them">' + esc(f[1]) + '</div>'}<div><div class="lab r" style="opacity:.6;margin-bottom:14px">Instead of</div><div class="b me bad" style="text-decoration:line-through;text-decoration-thickness:4px">{esc(f[2])}</div></div><div><div class="lab r ac" style="margin-bottom:14px">Try</div><div class="b me" style="background:{"#C8F169" if cls in ("dark","indigo") else "#4B3BDB"};color:{"#14151F" if cls in ("dark","indigo") else "#fff"}">{esc(f[3])}</div></div><p class="sub" style="font-size:36px">{esc(f[4])}</p>'; ex = "Example chat"
    elif k == "t": b = f'<div><div class="lab ac" style="font-size:36px;margin-bottom:12px">{esc(f[0])}</div><h1 style="font-size:{112 if len(f[1])<17 else 88}px">{esc(f[1])}</h1></div>{msgs(f[2], cls)}<div><div class="lab ac" style="margin-bottom:12px">What to do</div><p style="font-size:46px">{esc(f[3])}</p></div>'; ex = "Example chat"
    elif k == "b": n = len(f[0]); b = f'<h1 style="font-size:{150 if n<30 else 122 if n<60 else 98}px">{esc(f[0])}</h1>' + (f'<p style="font-size:54px">{esc(f[1])}</p>' if f[1] else "")
    elif k == "l":
        it = "".join(f'<div class="row"><div class="chip" style="{"opacity:.45" if x.strip()[0]=="-" else ""}">{"✕" if x.strip()[0]=="-" else "✓"}</div><p style="font-size:52px;font-weight:600">{esc(x.strip().lstrip("-"))}</p></div>' for x in f[1].split(";;"))
        b = f'<h2>{esc(f[0])}</h2><div style="display:flex;flex-direction:column;gap:36px">{it}</div>' + (f'<p class="sub">{esc(f[2])}</p>' if f[2] else "")
    elif k == "n": b = f'<div class="num ac">{esc(f[0])}</div><h1 style="font-size:{118 if len(f[1])<30 else 96}px">{esc(f[1])}</h1><p style="font-size:52px">{esc(f[2])}</p>'
    elif k == "m": b = f'<div class="card"><p style="font-size:{74 if len(f[0])<50 else 60}px;font-weight:700;line-height:1.2">{esc(f[0])}</p></div><div class="stamp ac">{esc(f[1])}</div><p style="font-size:52px">{esc(f[2])}</p>'
    elif k in "qa":
        b = f'<h2>{esc(f[0])}</h2><div style="display:flex;flex-direction:column;gap:28px">'
        for i, x in enumerate(f[1].split(";;")):
            hit = k == "a" and str(i + 1) == f[2]; st = ("background:#C8F169;color:#14151F;" if cls == "indigo" else "background:#4B3BDB;color:#fff;") if hit else "opacity:.45;" if k == "a" else ""
            b += f'<div class="card row" style="padding:32px 38px;{st}"><div class="chip" style="{("background:#14151F;color:#F6F5F1" if cls == "indigo" else "background:#C8F169;color:#14151F") if hit else ""}">{"ABC"[i]}</div><p style="font-size:44px;font-weight:600">{esc(x)}</p></div>'
        b += "</div>" + (f'<p style="font-size:44px">{esc(f[3])}</p>' if k == "a" else '<p class="sub">Pick one, then swipe.</p>')
    elif k == "x": b = f'<h2>{esc(f[0])}</h2><div class="card"><div class="lab" style="color:#4B3BDB;margin-bottom:22px">Copy this</div><p style="font-size:48px;font-weight:600">{esc(f[1])}</p></div><p class="sub">{esc(f[2])}</p>'; ex = "Example"
    elif k == "g": b = f'<div class="num ac" style="font-size:{340 if len(f[0])<4 else 220}px">{esc(f[0])}</div><h2>{esc(f[1])}</h2><p style="font-size:54px">{esc(f[2])}</p>'
    elif k == "e": b = f'<h1 style="font-size:{116 if len(f[0])<36 else 96}px">{esc(f[0])}</h1><p style="font-size:44px">{esc(f[1])}</p><div class="b" style="background:{"#14151F" if cls=="lime" else "#C8F169"};color:{"#F6F5F1" if cls=="lime" else "#14151F"};border-radius:60px;max-width:none;font-weight:700">{esc(f[2] or "Save this for later")}</div>'; ex = "ai.tryavora.space"
    else: raise ValueError(k)
    return b, ex
COVERS = ["indigo", "lime", "dark", "", "indigo", "dark", "lime"]
def page(c, i):
    S = []
    for k, f in c["slides"]:
        S.append((k, f))
        if k == "q": S.append(("a", f))
    n = len(S); assert 4 <= n <= 10, (c["about"], n); cov = COVERS[i % 7]; h = ""
    seq = {"indigo": ["", "dark"], "lime": ["dark", ""], "dark": ["", "indigo"], "": ["dark", ""]}[cov]; pos = 0
    for j, (k, f) in enumerate(S):
        cls = cov if j == 0 else ("lime" if cov in ("indigo", "dark") else "indigo") if j == n - 1 else seq[pos % 2] 
        if 0 < j and k != "q": pos += 1
        b, ex = slide(k, f, cls, j == n - 1)
        h += f'<div class="s {cls}"><div class="brand"><img src="logo-mark.svg">Shwari</div><div class="n">{j+1} of {n}</div><div class="body">{b}</div><div class="foot"><span>{ex}</span><span>{"Swipe →" if j<n-1 else ""}</span></div></div>'
    return '<!doctype html><meta charset="utf-8"><link rel=stylesheet href=base.css>' + h, n
FIT = """document.fonts.ready.then(()=>Promise.all([...document.images].map(i=>i.decode()))).then(()=>[...document.querySelectorAll('.body')].map(b=>{let z=1;const bad=()=>b.scrollHeight>b.clientHeight+2||b.scrollWidth>b.clientWidth+2||[...b.querySelectorAll('*')].some(e=>e.getBoundingClientRect().right>1040&&!e.classList.contains('stamp'));while(bad()&&z>.5){z-=.03;[...b.children].forEach(c=>c.style.zoom=z)}return +z.toFixed(2)}))"""
async def main():
    D = parse(H.parent / "edu.txt", H.parent / "fun.txt"); want = sys.argv[1:]; keys = [k for k in D if not want or any(k.startswith(w) for w in want)]
    (H / "out").mkdir(exist_ok=True); (H / "sheets").mkdir(exist_ok=True); low = []
    async with R.Browser(2) as b:
        async def work(t, ks):
            await t("Page.enable")
            for k in ks:
                h, n = page(D[k], list(D).index(k)); p = H / f"_{k}.html"; p.write_text(h, encoding="utf-8")
                await t("Emulation.setDeviceMetricsOverride", width=1080, height=1350, deviceScaleFactor=1, mobile=False); await t("Page.navigate", url=p.as_uri())
                for _ in range(80):
                    await asyncio.sleep(0.08)
                    if await t.js(f"document.readyState=='complete'&&document.querySelectorAll('.s').length=={n}&&location.href.includes('_{k}.html')"): break
                zs = await t.js(FIT); low.extend(f"{k}-{i+1}:{z}" for i, z in enumerate(zs) if z < .82)
                for i in range(n):
                    await t.js(f"window.scrollTo(0,{1350*i}),1"); r = await t("Page.captureScreenshot", format="jpeg", quality=88); (H / "out" / f"{k}-{i+1}.jpg").write_bytes(base64.b64decode(r["data"]))
                p.unlink(); await asyncio.to_thread(subprocess.run, ["ffmpeg", "-v", "error", "-y", "-start_number", "1", "-framerate", "1", "-i", str(H / "out" / f"{k}-%d.jpg"), "-vf", f"scale=270:-1,tile={n}x1:padding=6", "-frames:v", "1", str(H / "sheets" / f"{k}.jpg")], check=True)
        await asyncio.gather(*[work(t, keys[i::2]) for i, t in enumerate(b.tabs)])
    print(len(keys), "carousels; shrunk a lot:", low)
if __name__ == "__main__": sys.stdout.reconfigure(encoding="utf-8"); asyncio.run(main())
