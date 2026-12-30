"""Put Shwari's colours into one reel's copy of the engine: indigo on light, lime on dark (never the other way round)."""
import json, pathlib, sys

f = pathlib.Path(sys.argv[1]) / "src" / "film.src.html"
s = f.read_text()
EDITS = [
    ('const ORANGE = "#f26b1d";', 'const INDIGO = "#4b3bdb", LIME = "#c8f169"; const accent = (th) => (th.g === "dark" ? LIME : INDIGO); let ORANGE = INDIGO;'),
    ("CUR = { id, el: host,", "ORANGE = accent(THEMES[g]); CUR = { id, el: host,"),
    ("const settled = w.k ? ORANGE : th.ink", "const settled = w.k ? accent(th) : th.ink"),
    ("col = mix(w.k ? ORANGE : th.ink", "col = mix(w.k ? accent(th) : th.ink"),
    ("const h = w.hero, b = h.big;", "const h = w.hero, b = h.big; b.style.color = accent(th);"),
    ("rgba(242, 107, 29, 0.26) 0%, rgba(62, 30, 12, 0.18) 45%, rgba(62, 30, 12, 0) 72%", "rgba(75, 59, 219, 0.34) 0%, rgba(30, 24, 88, 0.2) 45%, rgba(30, 24, 88, 0) 72%"),
    ('top: "#2c2c2e", bot: "#161618"', 'top: "#1f2030", bot: "#0d0e16"'),
    ('top: "#f8f4f2", bot: "#fcf8f6"', 'top: "#f6f5f1", bot: "#fbfaf7"'),
]
for old, new in EDITS:
    if old not in s:
        sys.exit(f"brand.py: the engine changed, could not find: {old}")
    s = s.replace(old, new)
f.write_text(s.replace("rgba(242,107,29,", "rgba(75,59,219,"))

# Leave room to breathe after each sentence; the engine's default trims almost every pause.
p = pathlib.Path(sys.argv[1]) / "project.json"
cfg = json.loads(p.read_text())
cfg["pace"] = {"keep": 0.2, "keep_long": 0.45, "min_stop": 0.45, "min_comma": 0.2}
p.write_text(json.dumps(cfg, indent=2))
