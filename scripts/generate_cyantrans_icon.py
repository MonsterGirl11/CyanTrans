#!/usr/bin/env python3
"""Render the redrawn CyanTrans orb as native 1024px application icons.

This intentionally does not consume the old 153x130 reference image. The icon
is redrawn from the same vocabulary as the CSS orb: dark navy glass, a
cyan->emerald rim, five rounded waveform bars and a gray status dot.
"""

from __future__ import annotations

import math
import struct
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
SIZE = 2048
MASTER = 1024
CENTER = SIZE // 2
RADIUS = int(SIZE * 0.415)


def lerp(a: int, b: int, t: float) -> int:
    return round(a + (b - a) * t)


def gradient_color(t: float) -> tuple[int, int, int]:
    return (
        lerp(6, 16, t),
        lerp(182, 185, t),
        lerp(212, 129, t),
    )


def gradient_bar(height: int, width: int) -> Image.Image:
    top = (103, 232, 249)
    bottom = (52, 211, 153)
    image = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    for y in range(height):
        t = y / max(1, height - 1)
        draw.line(
            (0, y, width, y),
            fill=(lerp(top[0], bottom[0], t), lerp(top[1], bottom[1], t), lerp(top[2], bottom[2], t), 255),
        )
    return image


def main() -> None:
    ASSETS.mkdir(parents=True, exist_ok=True)
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))

    # Soft cyan/emerald halo outside the glass disc.
    glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    glow_draw = ImageDraw.Draw(glow)
    for inset, alpha in ((16, 44), (34, 34), (62, 24)):
        glow_draw.ellipse(
            (CENTER - RADIUS - inset, CENTER - RADIUS - inset,
             CENTER + RADIUS + inset, CENTER + RADIUS + inset),
            fill=(6, 182, 212, alpha),
        )
    glow = glow.filter(ImageFilter.GaussianBlur(34))
    canvas = Image.alpha_composite(canvas, glow)

    # Main dark-navy glass disc.
    disc = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    disc_draw = ImageDraw.Draw(disc)
    disc_draw.ellipse(
        (CENTER - RADIUS, CENTER - RADIUS, CENTER + RADIUS, CENTER + RADIUS),
        fill=(15, 30, 45, 242),
    )
    # A quieter inner falloff keeps the center from looking flat.
    inner = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    inner_draw = ImageDraw.Draw(inner)
    inner_draw.ellipse(
        (CENTER - RADIUS + 40, CENTER - RADIUS + 40,
         CENTER + RADIUS - 40, CENTER + RADIUS - 40),
        fill=(9, 22, 35, 92),
    )
    inner = inner.filter(ImageFilter.GaussianBlur(55))
    disc = Image.alpha_composite(disc, inner)
    canvas = Image.alpha_composite(canvas, disc)

    # Cyan -> emerald rim, drawn as short arcs so the hue follows the circle.
    ring = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ring_draw = ImageDraw.Draw(ring)
    ring_width = 14
    for degree in range(0, 360, 2):
        start = degree - 90
        end = start + 2.4
        t = (degree / 360.0 + 0.18) % 1.0
        color = gradient_color(t)
        ring_draw.arc(
            (CENTER - RADIUS, CENTER - RADIUS,
             CENTER + RADIUS, CENTER + RADIUS),
            start=start,
            end=end,
            fill=(*color, 255),
            width=ring_width,
        )
    ring = ring.filter(ImageFilter.GaussianBlur(2))
    canvas = Image.alpha_composite(canvas, ring)

    # Five rounded waveform bars, each with its own cyan->emerald fill.
    heights = (0.19, 0.32, 0.47, 0.27, 0.15)
    bar_width = 24
    gap = 21
    total = len(heights) * bar_width + (len(heights) - 1) * gap
    left = CENTER - total // 2
    bar_glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    bar_glow_draw = ImageDraw.Draw(bar_glow)
    for index, ratio in enumerate(heights):
        height = int(SIZE * ratio)
        x = left + index * (bar_width + gap)
        y = CENTER - height // 2
        bar_glow_draw.rounded_rectangle(
            (x + 4, y + 6, x + bar_width + 8, y + height + 10),
            radius=bar_width // 2,
            fill=(16, 185, 129, 34),
        )
        bar = gradient_bar(height, bar_width)
        mask = Image.new("L", (bar_width, height), 0)
        ImageDraw.Draw(mask).rounded_rectangle(
            (0, 0, bar_width - 1, height - 1),
            radius=bar_width // 2,
            fill=255,
        )
        canvas.paste(bar, (x, y), mask)
    bar_glow = bar_glow.filter(ImageFilter.GaussianBlur(24))
    canvas = Image.alpha_composite(bar_glow, canvas)

    # Gray status dot at roughly 4 o'clock.
    dot_x = CENTER + int(RADIUS * 0.79)
    dot_y = CENTER + int(RADIUS * 0.79)
    dot_radius = 25
    dot = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    dot_draw = ImageDraw.Draw(dot)
    dot_draw.ellipse(
        (dot_x - dot_radius - 7, dot_y - dot_radius - 7,
         dot_x + dot_radius + 7, dot_y + dot_radius + 7),
        fill=(9, 22, 35, 235),
    )
    dot_draw.ellipse(
        (dot_x - dot_radius, dot_y - dot_radius,
         dot_x + dot_radius, dot_y + dot_radius),
        fill=(148, 163, 184, 255),
    )
    canvas = Image.alpha_composite(canvas, dot)

    master = canvas.resize((MASTER, MASTER), Image.Resampling.LANCZOS)
    png_path = ASSETS / "cyantrans.png"
    master.save(png_path, "PNG")
    master.save(ROOT / "app-icon.png", "PNG")

    tray = canvas.resize((128, 128), Image.Resampling.LANCZOS)
    # The artwork is already circular; trim the transparent border for the tray.
    tray_path = ASSETS / "cyantrans-tray.png"
    tray.save(tray_path, "PNG")

    ico_path = ASSETS / "cyantrans.ico"
    master.save(
        ico_path,
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )

    icns_sizes = {"ic07": 128, "ic08": 256, "ic09": 512, "ic10": 1024}
    entries = b""
    for icon_type, size in icns_sizes.items():
        temp = ASSETS / f".cyantrans-{size}.png"
        master.resize((size, size), Image.Resampling.LANCZOS).save(temp, "PNG")
        payload = temp.read_bytes()
        entries += icon_type.encode("ascii") + struct.pack(">I", len(payload) + 8) + payload
        temp.unlink(missing_ok=True)
    icns_path = ASSETS / "cyantrans.icns"
    icns_path.write_bytes(b"icns" + struct.pack(">I", len(entries) + 8) + entries)

    print(f"app-icon.png / cyantrans.png: {master.size}")
    print(f"tray: {tray.size}")
    print(png_path)
    print(tray_path)
    print(ico_path)
    print(icns_path)


if __name__ == "__main__":
    main()
