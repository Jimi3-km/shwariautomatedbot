# Contact sheet of stills, labelled with their times, to review many frames in one image.
# python sheet.py out/stills out/sheet.png [cols]
import glob, sys
from PIL import Image, ImageDraw

src, dst = sys.argv[1], sys.argv[2]
cols = int(sys.argv[3]) if len(sys.argv) > 3 else 6
fs = sorted(glob.glob(src + '/still_*.png'), key=lambda f: float(f.rsplit('_', 1)[-1][:-4]))
if not fs: raise SystemExit('no stills in ' + src)
w0, h0 = Image.open(fs[0]).size
W = 480 if w0 >= h0 else 270
H = round(W * h0 / w0)
rows = (len(fs) + cols - 1) // cols
sheet = Image.new('RGB', (cols * W, rows * (H + 22)), '#444')
d = ImageDraw.Draw(sheet)
for i, f in enumerate(fs):
    im = Image.open(f).convert('RGB').resize((W, H), Image.LANCZOS)
    x, y = (i % cols) * W, (i // cols) * (H + 22)
    sheet.paste(im, (x, y + 22))
    d.text((x + 4, y + 5), f.rsplit('_', 1)[-1][:-4].lstrip('0') or '0', fill='white')
sheet.save(dst)
print(len(fs), 'stills ->', dst)
