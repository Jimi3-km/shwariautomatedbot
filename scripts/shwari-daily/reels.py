"""All dated reels: REELS[key] = {scenes, title, caption}; key = the day it goes out."""
import datetime, pathlib, runpy
D = pathlib.Path(__file__).parent; ALL = []
for f in ("reels_a.py", "reels_b.py", "reels_c.py", "reels_d.py"):
    if (D / f).exists(): ALL += runpy.run_path(str(D / f))["A"]
REELS = {}
for i, (title, cap, sc) in enumerate(ALL):
    k = (datetime.date(2026, 12, 26) + datetime.timedelta(i)).isoformat() + "-reel"
    REELS[k] = {"title": title, "caption": cap, "g": "ld"[i % 2], "ms": (i * 7) % 28, "scenes": [(t, v, {n.rstrip("_"): x for n, x in p.items()}) for t, v, p in sc]}
