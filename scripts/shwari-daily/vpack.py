"""vpack.py <prefix> <first day> <last day>: pack finished reels into upload/<prefix>N.bin, each under 9.6 MB"""
import datetime as D, os, subprocess, sys
p, a, b = sys.argv[1], *map(D.date.fromisoformat, sys.argv[2:4]); G = [[]]; n = 0
for i in range((b - a).days + 1):
    d = str(a + D.timedelta(i)); z = os.path.getsize(f"out/{d}-reel.mp4")
    if n + z > 9.6e6: G.append([]); n = 0
    G[-1].append(d); n += z
for i, g in enumerate(G): subprocess.run([sys.executable, "reel_batch.py", f"{p}{i}", *g], check=True)
