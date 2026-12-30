"""vsheet.py <suffix> <month> : join contact sheets (6 a page) into out/sheets/pg-<month>-N.jpg"""
import glob, subprocess, sys
suf, mon = sys.argv[1], sys.argv[2]; F = sorted(f for f in glob.glob(f"out/sheets/{mon}-*-reel{suf}.jpg") if suf or "-still" not in f); F = [f for f in F if f[11:21] > "2027-06-01"]
for i in range(0, len(F), 6):
    g = F[i:i+6]; a = sum((["-i", f] for f in g), [])
    fc = "".join(f"[{k}]scale=-1:300,pad=1360:300[v{k}];" for k in range(len(g))) + "".join(f"[v{k}]" for k in range(len(g))) + (f"vstack={len(g)}" if len(g) > 1 else "copy")
    subprocess.run(["ffmpeg", "-v", "error", "-y", *a, "-filter_complex", fc, "-q:v", "3", f"out/sheets/pg-{mon}-{i//6}.jpg"], check=True)
print(len(F), "sheets")
