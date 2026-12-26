"""All dated reels: REELS[key] = {scenes, title, caption}; key = the day it goes out."""
import datetime, pathlib, runpy
D = pathlib.Path(__file__).parent; ALL = []
for f in ("reels_a.py", "reels_b.py", "reels_c.py", "reels_d.py"):
    if (D / f).exists(): ALL += runpy.run_path(str(D / f))["A"]
REELS = {}
for i, (title, cap, sc) in enumerate(ALL):
    k = (datetime.date(2026, 12, 26) + datetime.timedelta(i)).isoformat() + "-reel"
    REELS[k] = {"title": title, "caption": cap, "g": "ld"[i % 2], "ms": (i * 7) % 28, "scenes": [(t, v, {n.rstrip("_"): x for n, x in p.items()}) for t, v, p in sc]}
# 2 Jun - 31 Dec 2027: going-viral scripts, one file a month: (title, goal, caption, scenes)
for f, d0 in (("reels_e.py", (2027, 6, 2)), ("reels_f.py", (2027, 7, 1)), ("reels_g.py", (2027, 8, 1)), ("reels_h.py", (2027, 9, 1)), ("reels_i.py", (2027, 10, 1)), ("reels_j.py", (2027, 11, 1)), ("reels_k.py", (2027, 12, 1))):
    if not (D / f).exists(): continue
    for i, (title, goal, cap, sc) in enumerate(runpy.run_path(str(D / f))["V"]):
        k = (datetime.date(*d0) + datetime.timedelta(i)).isoformat() + "-reel"; assert k not in REELS, k
        REELS[k] = {"title": title, "goal": goal, "caption": cap, "viral": 1, "g": "ld"[i % 2], "ms": (i * 7) % 28, "scenes": [(t, v, {n.rstrip("_"): x for n, x in p.items()}) for t, v, p in sc]}
