"""montage.py <name> <rows per image> <width> <files...>: stack contact sheets for a quick look"""
import sys; from PIL import Image
n, r, w, fs = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4:]
for i in range(0, len(fs), r):
    im = [Image.open(f).convert("RGB") for f in fs[i:i+r]]; m = max(x.width for x in im); k = w / m
    im = [x.resize((int(x.width*k), int(x.height*k)), Image.LANCZOS) for x in im]
    o = Image.new("RGB", (w, sum(x.height+6 for x in im)), "gray"); y = 0
    for x in im: o.paste(x, (0, y)); y += x.height + 6
    o.save(f"review/{n}-{i//r:02d}.jpg", quality=82)
print(-(-len(fs)//r))
