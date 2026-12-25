"""Build Shwari reels on this PC with Python, Chrome and FFmpeg only (no Node).
  python reel_local.py <spec.py> build <key> [...]      voice, timing, sound, frames, final mp4 in out/
  python reel_local.py <spec.py> stills <key> [...]     one still per scene (no voice, quick layout check)
"""
import asyncio, base64, importlib.util, json, os, pathlib, re, shutil, subprocess, sys, tempfile, time
import aiohttp, edge_tts, numpy as np
HERE = pathlib.Path(__file__).resolve().parent
ENG = pathlib.Path.home() / ".claude/skills/product-launch-promo/engine"
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
WORK = pathlib.Path(os.environ.get("REEL_WORK", tempfile.gettempdir())) / "shwari-reels"
OUT = HERE / "out"; SR = 48000; FPS = 30; LEAD = 0.95; VOICE = "en-US-AndrewMultilingualNeural"
ENV = {**os.environ, "PYTHONUTF8": "1"}
BRAND = [('const ORANGE = "#f26b1d";', 'const INDIGO = "#4b3bdb", LIME = "#c8f169"; const accent = (th) => (th.g === "dark" ? LIME : INDIGO); let ORANGE = INDIGO;'),
    ("CUR = { id, el: host,", "ORANGE = accent(THEMES[g]); CUR = { id, el: host,"),
    ("const settled = w.k ? ORANGE : th.ink", "const settled = w.k ? accent(th) : th.ink"), ("col = mix(w.k ? ORANGE : th.ink", "col = mix(w.k ? accent(th) : th.ink"),
    ("rgba(242, 107, 29, 0.26) 0%, rgba(62, 30, 12, 0.18) 45%, rgba(62, 30, 12, 0) 72%", "rgba(75, 59, 219, 0.34) 0%, rgba(30, 24, 88, 0.2) 45%, rgba(30, 24, 88, 0) 72%"),
    ('top: "#2c2c2e", bot: "#161618"', 'top: "#1f2030", bot: "#0d0e16"'), ('top: "#f8f4f2", bot: "#fcf8f6"', 'top: "#f6f5f1", bot: "#fbfaf7"')]

def load(path):
    s = importlib.util.spec_from_file_location("spec", path); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m.REELS

def rows_of(text, width):
    if "/" in text: return [r.split() for r in text.split("/")]
    w = text.split(); vis = lambda r: len(" ".join(r).replace("*", ""))
    n = max(1, -(-vis(w) // width))
    while True:
        rows, goal = [[]], vis(w) / n
        for x in w:
            if rows[-1] and vis(rows[-1] + [x]) > width and len(rows) < n + 1: rows.append([])
            elif rows[-1] and len(rows) < n and vis(rows[-1]) >= goal - 2: rows.append([])
            rows[-1].append(x)
        if max(vis(r) for r in rows) <= width + 2 or n >= 5: return rows
        n += 1

def compile_spec(r):
    """scenes -> (script words, SPEC json): headline rows, emphasis and word spans."""
    words, out, g = [], [], r.get("g", "l")
    for n, s in enumerate(r["scenes"]):
        text, kind, kw = s[0], s[1], dict(s[2]) if len(s) > 2 else {}
        g = kw.pop("g", None) or (g if n == 0 else ("d" if g == "l" else "l") if n % 2 == 0 or r.get("flip") else g)
        a, phs = len(words), []
        for ph in text.split("||"):
            fs = kw.get("fs") or (100 if n == 0 and len(ph) < 60 else 84); rows = []; em = False
            for row in rows_of(ph.strip(), int(1880 / fs)):
                line = []
                for w in row:
                    on = em or w.startswith("*"); em = on and not re.search(r"\*[.,?!:;]*$", w[1:] if w.startswith("*") else w)
                    line.append([len(words), "k"] if on else len(words)); words.append(w.replace("*", ""))
                rows.append(line)
            phs.append({"rows": rows, "fs": fs})
        kw.pop("fs", None); out.append({"a": a, "b": len(words) - 1, "g": "dark" if g == "d" else "light", "k": kind, "ph": phs, **kw})
    return words, out

async def speak(words, d, hold={}):
    """edge-tts gives exact word times, so no speech recognition is needed. Trim pauses, keep a beat after sentences."""
    text = " ".join(words)
    for k in range(6):
        try:
            au, bd = b"", []
            async with asyncio.timeout(45):      # a dropped connection must not hang the whole run
                async for c in edge_tts.Communicate(text, VOICE, rate="+4%", boundary="WordBoundary").stream():
                    if c["type"] == "audio": au += c["data"]
                    elif c["type"] == "WordBoundary": bd.append((c["offset"] / 1e7, (c["offset"] + c["duration"]) / 1e7, c["text"]))
            if au and bd: break
        except Exception as e: print("  tts retry:", type(e).__name__, str(e)[:90], flush=True)
        await asyncio.sleep(4 * (k + 1))
    else: raise RuntimeError("no voice")
    (d / "vo.mp3").write_bytes(au); norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())
    spans, pos = [], 0
    for s, e, t in bd: n = len(norm(t)); spans.append((pos, pos + n, s, e)); pos += n
    tm, p = [], 0
    for w in words:
        n = max(1, len(norm(w))); hit = [q for q in spans if q[0] < p + n and q[1] > p]
        if not hit: raise RuntimeError(f"no timing for {w!r}")
        f = lambda q, c: q[2] + (q[3] - q[2]) * min(1, max(0, (c - q[0]) / max(1, q[1] - q[0])))
        tm.append((f(hit[0], p), f(hit[-1], p + n))); p += len(norm(w))
    if abs(p - pos) > 0: raise RuntimeError(f"voice text does not match the script ({pos} vs {p} letters)")
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(d / "vo.mp3"), "-af", "highpass=f=70,acompressor=threshold=-20dB:ratio=2.2:attack=8:release=120:makeup=2,loudnorm=I=-15:TP=-1.5:LRA=9", "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).reshape(-1, 2); out, new, cut, last = [], [], 0.0, max(0, tm[0][0] - 0.12); cut = last
    for i, (s, e) in enumerate(tm):
        new.append([words[i], round(s - cut, 3), round(e - cut, 3)])
        if i + 1 < len(tm):
            gap = tm[i + 1][0] - e; keep = 0.46 if words[i][-1] in ".?!:" else 0.24 if words[i][-1] in ",;" else 0.16
            if i in hold:                      # quiz: a beat to guess before the answer shows
                w = max(hold[i], gap); m = e + gap / 2; out += [x[int(last * SR):int(m * SR)], np.zeros((int((w - gap) * SR), 2), np.float32)]; last = m; cut -= w - gap
            elif gap > keep + 0.04: out.append(x[int(last * SR):int((e + keep * .55) * SR)]); last = tm[i + 1][0] - keep * .45; cut += gap - keep
    out.append(x[int(last * SR):int((tm[-1][1] + 0.35) * SR)]); y = [o.copy() for o in out]; r = np.linspace(0, 1, 240)[:, None]
    for o in y: o[:240] *= r; o[-240:] *= r[::-1]
    pcm = np.concatenate(y); subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-c:a", "pcm_s16le", str(d / "assets/audio/vo.wav")], input=pcm.tobytes(), check=True)
    return new

def lead(tm, d=None):
    """The hook moves for about a second before the voice makes the claim."""
    if d:
        p = d / "assets/audio/vo.wav"; q = p.with_name("v0.wav"); p.replace(q)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(q), "-af", f"adelay={int(LEAD*1000)}:all=1", str(p)], check=True)
    return [[w, round(a + LEAD, 3), round(b + LEAD, 3)] for w, a, b in tm]

def draft(words):
    t, o = 0.1, []
    for w in words: d = 0.12 + 0.045 * len(w); o.append([w, round(t, 2), round(t + d, 2)]); t += d + (0.5 if w[-1] in ".?!" else 0.03)
    return o

def scenes_js(r):
    s = (HERE / "sh.js").read_text(encoding="utf-8")
    if not r.get("viral"): return s
    a, b, c = "SPEC.forEach((L, n) =>", "{ g: L.g })", "CUR.el.style.display = \"block\";"
    for q in (a, b, c):
        if s.count(q) != 1: raise RuntimeError("sh.js changed: " + q)
    s = s.replace(b, "{ g: L.g, ...(n ? {} : { enter: { rx: 9, ry: -10, z: -90, y: 40 } }) })")
    s = s.replace(c, c + " if (!n && isHook(L)) { CUR.cams.push({ t: -1, d: 0.5, pose: { y: -190, s: 1.12 } }, { t: LK - 0.05, d: 0.42, pose: { y: 0, s: 1 } }); }")
    assert "Math.min(50, 620" in s; s = s.replace("Math.min(50, 620", "Math.min(62, 620")
    return s.replace(a, (HERE / "vh.js").read_text(encoding="utf-8") + "\n" + a)

def prepare(key, r, tm, spec):
    d = WORK / key
    (d / "assets").mkdir(parents=True, exist_ok=True); pj = json.load(open(ENG / "project.json", encoding="utf-8"))
    for sub in ("src/scenes", "tools", "work", "assets/audio", "assets/logos", "assets/icons"): (d / sub).mkdir(parents=True, exist_ok=True)
    for f in (ENG / "src").glob("*.*"): shutil.copy(f, d / "src")
    for f in (ENG / "tools").glob("*.py"): shutil.copy(f, d / "tools")
    shutil.copy(ENG / "src/scenes/00_kit.js", d / "src/scenes"); shutil.copytree(ENG / "assets/fonts", d / "assets/fonts", dirs_exist_ok=True)
    shutil.copy(HERE / "shwari.svg", d / "assets/logos"); shutil.copy(HERE / "gsap.min.js", d)
    for f in (HERE / "icons").glob("*.svg"): shutil.copy(f, d / "assets/icons")
    pj.update(name=key, size=[1080, 1920], tail=1.5, theme={"start": spec[0]["g"], "accent": "#4b3bdb"}, music_source=str(ENG / "assets/music/bed-steady.wav"), music_start=r.get("ms", 0), sfx_library=str(ENG / "assets/sfx"), hyperframes="", fonts={"text": "Inter"})
    pj.setdefault("music_bed", 0.2); (d / "project.json").write_text(json.dumps(pj), encoding="utf-8")
    s = (d / "src/film.src.html").read_text(encoding="utf-8")
    for a, b in BRAND:
        if a not in s: raise RuntimeError("engine changed: " + a)
        s = s.replace(a, b)
    if r.get("viral"):      # nothing on screen ever stops moving
        a = "return `translate3d(${P.x.toFixed(1)}px"; assert a in s
        s = s.replace(a, "P.y += 7 * Math.sin(T * 1.9 + s.n); P.rz += 0.3 * Math.sin(T * 1.3 + s.n); " + a)
    s = s.replace("const h = w.hero, b = h.big;", "const h = w.hero, b = h.big; b.style.color = accent(th);").replace("rgba(242,107,29,", "rgba(75,59,219,")
    (d / "src/film.src.html").write_text(s, encoding="utf-8")
    (d / "script.txt").write_text(" ".join(w[0] for w in tm), encoding="utf-8"); (d / "work/words.json").write_text(json.dumps(tm), encoding="utf-8")
    (d / "src/scenes/01_shwari.js").write_text("const SPEC=" + json.dumps(spec, ensure_ascii=False) + ";\n" + scenes_js(r), encoding="utf-8")
    run(d, "src/build.py")
    h = (d / "compositions/film.html").read_text(encoding="utf-8").replace("<template>", "").replace("</template>", "")
    (d / "page.html").write_text('<!doctype html><meta charset="utf-8"><script>window.__err=[];addEventListener("error",e=>__err.push(e.message));addEventListener("unhandledrejection",e=>__err.push(String(e.reason&&e.reason.stack||e.reason)));const _w=console.warn;console.warn=(...a)=>{const s=String(a[0]);if(s.startsWith("PRODUCT_PROMO_EVENTS:"))window.__ev=s.slice(21);_w(...a)}</script><script src="gsap.min.js"></script><style>*{margin:0;padding:0;box-sizing:border-box}html,body{width:1080px;height:1920px;overflow:hidden;background:#000}</style>' + h, encoding="utf-8")
    return d

def run(d, script, *a):
    r = subprocess.run([sys.executable, str(d / script), *a], cwd=d, env=ENV, capture_output=True, text=True, encoding="utf-8")
    if r.returncode: raise RuntimeError(f"{script}: {(r.stdout + r.stderr)[-600:]}")
    return r.stdout

class Tab:
    def __init__(s, ws): s.ws, s.n = ws, 0
    async def __call__(s, m, **p):
        s.n += 1; i = s.n; await s.ws.send_json({"id": i, "method": m, "params": p})
        while True:
            q = json.loads((await asyncio.wait_for(s.ws.receive(), 90)).data)
            if q.get("id") == i:
                if "error" in q: raise RuntimeError(str(q["error"]))
                return q["result"]
    async def js(s, e):
        r = await s("Runtime.evaluate", expression=e, returnByValue=True, awaitPromise=True)
        if "exceptionDetails" in r: raise RuntimeError(json.dumps(r["exceptionDetails"])[:500])
        return r["result"].get("value")
    async def open(s, url):
        await s("Page.enable"); await s("Emulation.setDeviceMetricsOverride", width=1080, height=1920, deviceScaleFactor=1, mobile=False); await s("Page.navigate", url=url)
        for _ in range(150):
            await asyncio.sleep(0.2); v = await s.js("[!!(window.__timelines&&window.__timelines.film),(window.__err||[]).join(' | ')]")
            if v[0] or v[1]: break
        if v[1] or not v[0]: raise RuntimeError("scene error: " + (v[1] or "did not load"))
        await s.js("Promise.all([...document.images].map(i=>i.decode().catch(()=>{__err.push('image '+i.src)}))).then(()=>1)")
        e = await s.js("__err.join(' | ')")
        if e: raise RuntimeError("page: " + e)
    async def frame(s, t, q=93):
        await s.js(f"window.__timelines.film.time({max(t, 0.002):.4f}),1"); return base64.b64decode((await s("Page.captureScreenshot", format="jpeg", quality=q, optimizeForSpeed=True))["data"])

class Browser:
    def __init__(s, tabs): s.k = tabs
    async def __aenter__(s):
        s.prof = tempfile.mkdtemp(prefix="shwari-cr-"); s.p = subprocess.Popen([CHROME, "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + s.prof, "--hide-scrollbars", "--disable-extensions", "--allow-file-access-from-files", "--no-first-run", "--mute-audio", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=0x4000)
        f = pathlib.Path(s.prof) / "DevToolsActivePort"
        for _ in range(150):
            if f.exists() and f.read_text().strip(): break
            await asyncio.sleep(0.2)
        s.port = f.read_text().split()[0]; s.http = aiohttp.ClientSession(); s.tabs = []
        v = await (await s.http.get(f"http://127.0.0.1:{s.port}/json/version")).json(); root = Tab(await s.http.ws_connect(v["webSocketDebuggerUrl"], max_msg_size=0))
        for _ in range(s.k):
            i = (await root("Target.createTarget", url="about:blank", newWindow=True, width=1080, height=1920))["targetId"]      # own window: a hidden tab never paints
            s.tabs.append(Tab(await s.http.ws_connect(f"ws://127.0.0.1:{s.port}/devtools/page/{i}", max_msg_size=0)))
        return s
    async def __aexit__(s, *a):
        try: await s.tabs[0]("Browser.close")
        except Exception: pass
        await s.http.close()
        try: s.p.wait(10)
        except Exception: s.p.kill()
        for _ in range(20):      # Windows keeps the files locked for a moment after the browser stops
            shutil.rmtree(s.prof, ignore_errors=True)
            if not os.path.exists(s.prof): break
            time.sleep(0.5)

async def build(b, key, r):
    t0 = time.time(); words, spec = compile_spec(r); (WORK / key / "assets/audio").mkdir(parents=True, exist_ok=True)
    tm = await speak(words, WORK / key, {s["b"]: 1.5 if s["k"] == "quiz" else 1.05 for s in spec if s["k"] in ("quiz", "reveal")}); tm = lead(tm, WORK / key) if r.get("viral") else tm; d = prepare(key, r, tm, spec); dur = round(tm[-1][2] + (1.2 if r.get("viral") else 1.5), 1); url = (d / "page.html").as_uri()
    for t in b.tabs: await t.open(url)
    (d / "work/events.json").write_text(await b.tabs[0].js("window.__ev"), encoding="utf-8")
    for s in ("src/music.py", "src/mix_sfx.py"): run(d, s)
    N = int(dur * FPS); OUT.mkdir(exist_ok=True); tmp, final = d / "v.mp4", OUT / f"{key}.mp4"
    ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "image2pipe", "-framerate", str(FPS), "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "20" if r.get("viral") else "22", "-maxrate", "2400k" if r.get("viral") else "1500k", "-bufsize", "4800k", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-threads", "2", str(tmp)], stdin=subprocess.PIPE, creationflags=0x4000)
    for i in range(0, N, len(b.tabs)):
        for f in await asyncio.gather(*[t.frame((i + k) / FPS) for k, t in enumerate(b.tabs) if i + k < N]): await asyncio.to_thread(ff.stdin.write, f)
    ff.stdin.close()
    if ff.wait(): raise RuntimeError("encode failed")
    a = d / "assets/audio"; tr = [p for p in (a / "vo.wav", a / "music.wav", a / "sfx.wav") if p.exists()]
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(tmp), *sum((["-i", str(p)] for p in tr), []), "-filter_complex", "".join(f"[{i+1}:a]" for i in range(len(tr))) + f"amix=inputs={len(tr)}:duration=longest:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]", "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-t", str(dur), "-movflags", "+faststart", str(final)], check=True)
    mids = ([0, 0.5] if r.get("viral") else []) + [round(min(tm[s["b"]][2] + 0.12, dur - 0.1), 2) for s in spec]; OUT.joinpath("sheets").mkdir(exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(final), "-vf", "select='" + "+".join(f"eq(n\\,{int(m*FPS)})" for m in mids) + f"',scale=216:-1,tile={len(mids)}x1", "-frames:v", "1", "-fps_mode", "passthrough", str(OUT / "sheets" / f"{key}.jpg")], check=True)
    shutil.rmtree(d, ignore_errors=True); print(f"OK {key} {dur}s {final.stat().st_size/1e6:.1f}MB in {time.time()-t0:.0f}s", flush=True)

async def stills(b, key, r):
    words, spec = compile_spec(r); tm = draft(words); tm = lead(tm) if r.get("viral") else tm; d = prepare(key, r, tm, spec); await b.tabs[0].open((d / "page.html").as_uri()); (OUT / "sheets").mkdir(parents=True, exist_ok=True)
    at = ([0, 0.5] if r.get("viral") else []) + [tm[s["b"]][2] + 0.08 for s in spec]
    for i, x in enumerate(at): (d / f"s{i:02}.jpg").write_bytes(await b.tabs[0].frame(x, 85))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", "1", "-i", str(d / "s%02d.jpg"), "-vf", f"scale=216:-1,tile={len(at)}x1", "-frames:v", "1", str(OUT / "sheets" / f"{key}-still.jpg")], check=True); shutil.rmtree(d, ignore_errors=True); print("still", key, len(words), "words", len(spec), "scenes", flush=True)

async def main():
    R, mode, keys = load(sys.argv[1]), sys.argv[2], sys.argv[3:]; keys = list(R) if keys == ["all"] else keys; bad = []
    keys = [k for k in keys if mode == "stills" or not (OUT / f"{k}.mp4").exists()]; left = list(keys)
    while left:
        async with Browser(1 if mode == "stills" else int(os.environ.get("TABS", 2))) as b:
            for k in left[:8]:
                for tries in (1, 2):
                    try: await (stills if mode == "stills" else build)(b, k, R[k]); break
                    except Exception as e:
                        print(f"FAIL {k} try {tries}: {type(e).__name__} {str(e)[:400]}", flush=True)
                        if tries == 2: bad.append(k)
                    if b.p.poll() is not None: break
        left = left[8:]
    print("ALL DONE", len(keys) - len(bad), "ok; failed:", bad, flush=True)
if __name__ == "__main__": sys.stdout.reconfigure(encoding="utf-8"); asyncio.run(main())
