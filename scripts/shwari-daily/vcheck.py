"""vcheck.py <month...>: format, length, size, loudness and freeze check on finished reels, 3 at a time"""
import glob, json, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor as T
def one(f):
    p = json.loads(subprocess.run(["ffprobe","-v","error","-show_entries","stream=codec_name,width,height,r_frame_rate,pix_fmt:format=duration,size","-of","json",f],capture_output=True,text=True).stdout)
    v = p["streams"][0]; d = float(p["format"]["duration"]); s = int(p["format"]["size"])/1e6
    e = subprocess.run(["ffmpeg","-hide_banner","-i",f,"-vf","fps=6,scale=180:-1,freezedetect=n=0.0005:d=1.2","-af","ebur128,silencedetect=n=-45dB:d=2.5","-f","null","-"],capture_output=True,text=True).stderr
    I = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", e)[-1]); fr = len(re.findall("freeze_start", e)); si = len(re.findall("silence_start", e))
    bad = [n for n, b in (("format", (v["codec_name"],v["width"],v["height"],v["pix_fmt"],len(p["streams"])) != ("h264",1080,1920,"yuv420p",2)), ("length", not 8 < d < 30), ("size", s > 9.5), ("loud", not -19 < I < -11), ("freeze", fr), ("silence", si)) if b]
    return f[4:14], round(d,1), round(s,1), I, bad
F = sorted(sum((glob.glob(f"out/2027-{m}-*-reel.mp4") for m in sys.argv[1:]), [])); F = [f for f in F if f[4:14] > "2027-06-01"]
with T(3) as t: R = list(t.map(one, F))
print(len(R), "checked; length", min(r[1] for r in R), "to", max(r[1] for r in R), "s; total MB", round(sum(r[2] for r in R))); [print("PROBLEM", r) for r in R if r[4]]
