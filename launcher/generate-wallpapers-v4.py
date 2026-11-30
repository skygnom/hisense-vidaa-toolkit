#!/usr/bin/env python3
"""Generate the V4 wallpaper set for the Free My TV 65U7KQ launcher.

Four original procedurally rendered 1920x1080 backgrounds (no third-party
photos, no licensing surface): dark, low-contrast, bright areas kept away
from the bottom dock and the top tab bar so tiles and glass buttons stay
readable. Output: JPEG q84 in out/wallpapers-v4/ plus wallpapers-v4.json
with data URIs for the bundle builder.
"""
import json
import base64
import io
import os

import numpy as np
from PIL import Image, ImageFilter

W, H = 1920, 1080
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out", "wallpapers-v4")

yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
xn = xx / W          # 0..1
yn = yy / H          # 0..1


def glow(cx, cy, radius, strength):
    d = np.sqrt(((xx - cx * W) / (radius * W)) ** 2 +
                ((yy - cy * H) / (radius * W)) ** 2)
    fall = np.clip(1 - d, 0, 1) ** 2
    return fall * strength


def vgn(amount=0.32):
    vx = (xx - W / 2) / (W / 2)
    vy = (yy - H / 2) / (H / 2)
    return 1 - amount * np.clip(np.sqrt(vx * vx + vy * vy), 0, 1)


def grain(seed, amp=1.6):
    rng = np.random.default_rng(seed)
    return rng.integers(0, 4, size=(H, W)) - amp


def to_img(rgb, seed, vign=0.32):
    a = np.clip(rgb * vgn(vign)[..., None] + grain(seed)[..., None], 0, 255).astype(np.uint8)
    return Image.fromarray(a, "RGB")


def base_color(top, bottom):
    t = yn[..., None]
    return np.array(top, dtype=np.float64) * (1 - t) + np.array(bottom, dtype=np.float64) * t


def scene_nebula():
    """Deep indigo-teal dome, cool glow top-right, calm dark bottom."""
    rgb = base_color((10, 12, 22), (6, 8, 14))
    for color, cx, cy, r, s in [
        ((56, 128, 224), 0.70, -0.10, 0.95, 0.20),   # sapphire dome
        ((45, 190, 200), 0.30, 0.10, 0.55, 0.10),    # teal rim left
        ((99, 102, 241), 0.18, 0.75, 0.70, 0.13),    # indigo horizon
        ((30, 60, 120), 0.92, 0.95, 0.65, 0.10),     # deep corner
    ]:
        g = glow(cx, cy, r, s)[..., None]
        rgb += g * np.array(color, dtype=np.float64)
    return to_img(rgb, seed=41, vign=0.30)


def scene_ember():
    """Warm copper dusk: dark umber base, low amber horizon band."""
    rgb = base_color((14, 9, 10), (5, 4, 6))
    band = np.exp(-((yn - 0.66) / 0.16) ** 2)        # soft horizontal band
    rgb += band[..., None] * np.array((150, 70, 26), dtype=np.float64) * 0.55
    for color, cx, cy, r, s in [
        ((212, 120, 60), 0.62, 0.60, 0.60, 0.16),    # copper core
        ((120, 50, 40), 0.15, 0.85, 0.55, 0.12),     # ember left
        ((40, 20, 30), 0.85, -0.05, 0.80, 0.10),     # cool top-right
    ]:
        g = glow(cx, cy, r, s)[..., None]
        rgb += g * np.array(color, dtype=np.float64)
    return to_img(rgb, seed=42, vign=0.34)


def scene_aurora():
    """Green-teal aurora curtains over near-black blue."""
    rgb = base_color((6, 10, 16), (4, 6, 10))
    phase = xn * 6.0
    curtain1 = np.exp(-((yn - (0.30 + 0.10 * np.sin(phase))) / 0.09) ** 2)
    curtain2 = np.exp(-((yn - (0.42 + 0.08 * np.sin(phase + 1.7))) / 0.06) ** 2)
    fade = np.clip(1.15 - yn, 0, 1)                   # die out before the dock
    rgb += (curtain1 * fade)[..., None] * np.array((26, 150, 110), dtype=np.float64) * 0.50
    rgb += (curtain2 * fade)[..., None] * np.array((20, 90, 140), dtype=np.float64) * 0.40
    g = glow(0.80, 0.05, 0.70, 0.10)[..., None]
    rgb += g * np.array((60, 90, 160), dtype=np.float64)
    return to_img(rgb, seed=43, vign=0.30)


def scene_ridge():
    """Layered midnight mountain silhouettes under a steel-blue sky."""
    sky = base_color((16, 22, 34), (8, 10, 16))
    g = glow(0.55, 0.30, 0.60, 0.14)[..., None]
    sky = sky + g * np.array((70, 100, 150), dtype=np.float64)

    def ridge(level, amp, freq, phase):
        edge = level + amp * (np.sin(xn * freq + phase) * 0.6 +
                              np.sin(xn * freq * 2.3 + phase * 1.7) * 0.3 +
                              np.sin(xn * freq * 5.1 + phase * 0.4) * 0.1)
        return np.clip((yn - edge) * H / 6, 0, 1)     # 6px anti-aliased alpha

    rgb = sky
    for level, amp, freq, phase, color in [
        (0.52, 0.05, 4.0, 0.5, (22, 28, 42)),
        (0.60, 0.06, 3.0, 2.2, (15, 19, 30)),
        (0.70, 0.07, 2.2, 4.4, (12, 15, 24)),
        (0.82, 0.05, 1.6, 1.1, (8, 10, 16)),
    ]:
        alpha = ridge(level, amp, freq, phase)[..., None]
        rgb = rgb * (1 - alpha) + np.array(color, dtype=np.float64) * alpha
    return to_img(rgb, seed=44, vign=0.26)


SCENES = [
    ("nebula", "Midnight Nebula", scene_nebula),
    ("copper", "Copper Dusk", scene_ember),
    ("veil", "Aurora Veil", scene_aurora),
    ("ridge", "Midnight Ridge", scene_ridge),
]


def main():
    os.makedirs(OUT, exist_ok=True)
    items = {}
    for wid, label, fn in SCENES:
        img = fn().filter(ImageFilter.GaussianBlur(0.4))
        path = os.path.join(OUT, f"wallpaper-{wid}.jpg")
        img.save(path, "JPEG", quality=84, optimize=True)
        with open(path, "rb") as fh:
            items[wid] = "data:image/jpeg;base64," + base64.b64encode(fh.read()).decode("ascii")
        print(f"{wid}: {label} -> {path} ({os.path.getsize(path) // 1024} KB)")
    with open(os.path.join(OUT, "wallpapers-v4.json"), "w") as fh:
        json.dump(items, fh)
    # contact sheet for a quick eyeball
    sheet = Image.new("RGB", (W, H), (0, 0, 0))
    for i, (wid, _, _) in enumerate(SCENES):
        thumb = Image.open(os.path.join(OUT, f"wallpaper-{wid}.jpg")).resize((960, 540))
        sheet.paste(thumb, ((i % 2) * 960, (i // 2) * 540))
    sheet_path = os.path.join(OUT, "contact-sheet.jpg")
    sheet.save(sheet_path, "JPEG", quality=88)
    print("contact sheet:", sheet_path)


if __name__ == "__main__":
    main()
