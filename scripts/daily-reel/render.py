"""Draw a 1080x1920 Shwari reel from a script, frame by frame, with Pillow, and pipe it to ffmpeg.

Same look as the reels approved on 19 Dec 2026: navy gradient, soft indigo glow,
white caption card, phone with chat bubbles, green check, indigo call to action.
"""
import math
import os
import subprocess

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H, FPS = 1080, 1920, 24
INDIGO, NAVY, WHITE, GREEN = (79, 70, 229), (14, 16, 32), (255, 255, 255), (34, 197, 94)
LIGHT, MUTED = (232, 234, 246), (190, 195, 230)
AI_LABEL = "AI-generated visuals and voice"

FONT_DIRS = [
    ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    ("C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/segoeui.ttf"),
]
BOLD, REGULAR = next((b, r) for b, r in FONT_DIRS if os.path.exists(b) and os.path.exists(r))
_fonts = {}


def font(size, bold=True):
    key = (size, bold)
    if key not in _fonts:
        _fonts[key] = ImageFont.truetype(BOLD if bold else REGULAR, size)
    return _fonts[key]


def ease(t):
    t = max(0.0, min(1.0, t))
    return 1 - (1 - t) ** 3


def wrap(draw, text, f, width):
    lines, cur = [], ""
    for word in text.split():
        trial = (cur + " " + word).strip()
        if cur and draw.textlength(trial, font=f) > width:
            lines.append(cur)
            cur = word
        else:
            cur = trial
    if cur:
        lines.append(cur)
    return lines


_bg = None


def background(t):
    global _bg
    if _bg is None:
        img = Image.new("RGB", (W, H), NAVY)
        d = ImageDraw.Draw(img)
        for y in range(0, H, 8):
            k = y / H
            d.rectangle([0, y, W, y + 8], fill=(int(14 + 40 * k), int(16 + 20 * k), int(32 + 110 * k)))
        _bg = img
    img = _bg.copy()
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ox = int(60 * math.sin(t * 0.6))
    ImageDraw.Draw(glow).ellipse([W - 500 + ox, -200, W + 200 + ox, 500], fill=(60, 52, 170, 255))
    glow = glow.filter(ImageFilter.GaussianBlur(40))
    img.paste(glow, (0, 0), glow)
    return img


def caption(img, text, t):
    d = ImageDraw.Draw(img)
    f = font(80)
    lines = wrap(d, text, f, 860)[:4]
    wmax = max(d.textlength(line, font=f) for line in lines)
    p = ease(t / 0.35)
    y0 = 200 + int((1 - p) * -120)
    x0 = (W - wmax) / 2 - 40
    d.rounded_rectangle([x0, y0, x0 + wmax + 80, y0 + 100 * len(lines) + 50], 28, fill=WHITE)
    for k, line in enumerate(lines):
        d.text(((W - d.textlength(line, font=f)) / 2, y0 + 25 + 100 * k), line, font=f, fill=NAVY)


WHO = {"customer": "Customer", "agent": "Shwari agent", "owner": "You"}


def phone(img, bubbles, t):
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = 140, 760, 940, 1700
    d.rounded_rectangle([x0, y0, x1, y1], 70, fill=(245, 246, 252))
    d.rounded_rectangle([x0 + 20, y0 + 20, x1 - 20, y1 - 20], 55, fill=WHITE)
    d.text((x0 + 60, y0 + 50), "Chat", font=font(44), fill=NAVY)
    y, f, small = y0 + 170, font(46, False), font(30, False)
    for n, b in enumerate(bubbles[:4]):
        p = ease((t - 0.3 - 0.9 * n) / 0.4)
        if p <= 0:
            continue
        right = b.get("who") != "customer"
        lines = wrap(d, b.get("text", ""), f, 540)[:4]
        bw = max(d.textlength(line, font=f) for line in lines) + 70
        bh = 62 * len(lines) + 40
        bx = (x1 - 70 - bw) if right else x0 + 60
        by = y + int((1 - p) * 40)
        label = WHO.get(b.get("who"), "Customer")
        d.text((bx + (bw - d.textlength(label, font=small) if right else 0), by), label, font=small, fill=(110, 115, 150))
        by += 40
        d.rounded_rectangle([bx, by, bx + bw, by + bh], 36, fill=INDIGO if right else LIGHT)
        for k, line in enumerate(lines):
            d.text((bx + 35, by + 20 + 62 * k), line, font=f, fill=WHITE if right else NAVY)
        y = by + bh + 30
        if y > y1 - 120:
            break


def points(img, items, t):
    d = ImageDraw.Draw(img)
    f = font(58)
    y = 800
    for n, item in enumerate(items[:3]):
        p = ease((t - 0.3 - 0.8 * n) / 0.4)
        if p <= 0:
            continue
        lines = wrap(d, item, f, 700)[:3]
        h = 76 * len(lines) + 60
        x = 120 + int((1 - p) * 80)
        d.rounded_rectangle([x, y, x + 840, y + h], 36, fill=(38, 42, 74))
        d.ellipse([x + 40, y + h / 2 - 22, x + 84, y + h / 2 + 22], fill=GREEN)
        for k, line in enumerate(lines):
            d.text((x + 120, y + 30 + 76 * k), line, font=f, fill=WHITE)
        y += h + 40


def badge(img, label, t):
    d = ImageDraw.Draw(img)
    p = ease(t / 0.5)
    r, cx, cy = int(230 * p), W // 2, 1150
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=GREEN)
    if p > 0.7:
        d.line([(cx - 90, cy + 5), (cx - 25, cy + 75), (cx + 100, cy - 70)], fill=WHITE, width=34, joint="curve")
    if label and p > 0.9:
        f = font(60)
        for k, line in enumerate(wrap(d, label, f, 900)[:2]):
            d.text(((W - d.textlength(line, font=f)) / 2, 1440 + 80 * k), line, font=f, fill=WHITE)


def cta(img, label, t):
    d = ImageDraw.Draw(img)
    p = ease(t / 0.5)
    f = font(84)
    lines = wrap(d, label, f, 760)[:3]
    h = 110 * len(lines) + 80
    w = int(900 * p)
    d.rounded_rectangle([W // 2 - w // 2, 1000, W // 2 + w // 2, 1000 + h], 50, fill=INDIGO)
    if p > 0.9:
        for k, line in enumerate(lines):
            d.text(((W - d.textlength(line, font=f)) / 2, 1040 + 110 * k), line, font=f, fill=WHITE)


def frame(scene, t, global_t):
    img = background(global_t)
    mode = scene.get("mode")
    if mode == "chat":
        phone(img, scene.get("bubbles") or [], t)
    elif mode == "points":
        points(img, scene.get("points") or [], t)
    elif mode == "badge":
        badge(img, scene.get("label", ""), t)
    else:
        cta(img, scene.get("label") or "Comment SAMPLE", t)
    caption(img, scene["caption"], t)
    ImageDraw.Draw(img).text((60, H - 90), AI_LABEL, font=font(34, False), fill=MUTED)
    return img


def render_silent(scenes, frame_counts, out):
    """Write a silent H.264 video; frame_counts[i] frames for scene i."""
    p = subprocess.Popen(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
         "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "14", "-preset", "veryfast", out],
        stdin=subprocess.PIPE,
    )
    g = 0
    for scene, n in zip(scenes, frame_counts):
        for k in range(n):
            p.stdin.write(frame(scene, k / FPS, g / FPS).tobytes())
            g += 1
    p.stdin.close()
    if p.wait() != 0:
        raise RuntimeError("ffmpeg could not encode the frames")
