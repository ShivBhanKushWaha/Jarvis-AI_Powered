"""Jarvis app icon in the family style: jewel-tone background, gold double ring broken by a
sparkle (top right) and a small accent (bottom left); the emblem is a sound wave.
Run:  python scripts/icon.py   -> resources/icon.png, resources/tray.png, build/icon.*"""
import math
import os

from PIL import Image, ImageDraw

CENTER, EDGE = (30, 74, 112), (7, 19, 34)
LIGHT, DARK = (244, 220, 150), (196, 152, 66)
S = 2048


def blend(a, b, t):
    return tuple(round(x + (y - x) * t) for x, y in zip(a, b))


def gradient(size, at):
    small = Image.new("RGB", (256, 256))
    small.putdata([at(x / 255, y / 255) for y in range(256) for x in range(256)])
    return small.resize((size, size), Image.BICUBIC)


def art():
    m = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(m)
    c, r = S / 2, S * 0.385
    for radius, width in ((r, S * 0.014), (r * 0.93, S * 0.005)):
        box = (c - radius, c - radius, c + radius, c + radius)
        for a, b in ((-32, 122), (148, 302)):
            d.arc(box, a, b, fill=255, width=int(width))
    sx, sy = c + r * math.cos(math.radians(-45)), c + r * math.sin(math.radians(-45))
    h, w, k = S * 0.085, S * 0.06, 0.18
    d.polygon([(sx, sy - h), (sx + w * k, sy - h * k), (sx + w, sy), (sx + w * k, sy + h * k),
               (sx, sy + h), (sx - w * k, sy + h * k), (sx - w, sy), (sx - w * k, sy - h * k)], fill=255)
    ax, ay, ar = c - r * 0.707, c + r * 0.707, S * 0.022
    d.ellipse((ax - ar, ay - ar, ax + ar, ay + ar), fill=255)
    bar, gap = S * 0.05, S * 0.088
    for i, height in enumerate((0.13, 0.27, 0.42, 0.27, 0.13)):
        x, half = c + (i - 2) * gap, S * height / 2
        d.rounded_rectangle((x - bar / 2, c - half, x + bar / 2, c + half), radius=bar / 2, fill=255)
    return m


def main():
    os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    back = gradient(S, lambda x, y: blend(CENTER, EDGE, min(math.hypot(x - 0.42, y - 0.38) / 0.88, 1) ** 1.2))
    gold = gradient(S, lambda x, y: blend(LIGHT, DARK, (x + y) / 2))
    back.paste(gold, (0, 0), art())
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, S - 1, S - 1), radius=S * 0.22, fill=255)
    icon = back.convert("RGBA")
    icon.putalpha(mask)
    icon = icon.resize((1024, 1024), Image.LANCZOS)
    icon.resize((512, 512), Image.LANCZOS).save("resources/icon.png")
    icon.resize((32, 32), Image.LANCZOS).save("resources/tray.png")
    icon.save("build/icon.png")
    icon.save("build/icon.ico", sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
    icon.save("build/icon.icns")


main()
