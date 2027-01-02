"""Generate PWA PNG icons (192/512) using only the Python standard library.

Usage: python tools/make_icons.py
"""
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "icons"
BG = (11, 11, 18)
BARS = [0.12, 0.26, 0.42, 0.26, 0.12]  # relative heights of the 5 equalizer bars


def inside_round_rect(px, py, x0, y0, x1, y1, r):
    if px < x0 or px > x1 or py < y0 or py > y1:
        return False
    cx = min(max(px, x0 + r), x1 - r)
    cy = min(max(py, y0 + r), y1 - r)
    return (px - cx) ** 2 + (py - cy) ** 2 <= r * r


def pixel(size, x, y):
    """Supersampled (3x3) colour of one pixel."""
    acc = [0, 0, 0]
    c = size / 2
    radius = size * 0.33
    bar_w = size * 0.05
    for sy in range(3):
        for sx in range(3):
            px = x + (sx + 0.5) / 3
            py = y + (sy + 0.5) / 3
            col = BG
            if (px - c) ** 2 + (py - c) ** 2 <= radius * radius:
                t = (px + py) / (2 * size)
                col = (int(124 + (25 - 124) * t), int(92 + (230 - 92) * t), int(255 + (180 - 255) * t))
                for i, h in enumerate(BARS):
                    cx = c + (i - 2) * size * 0.09
                    hh = size * h
                    if inside_round_rect(px, py, cx - bar_w / 2, c - hh / 2, cx + bar_w / 2, c + hh / 2, bar_w / 2):
                        col = BG
                        break
            acc[0] += col[0]; acc[1] += col[1]; acc[2] += col[2]
    return tuple(v // 9 for v in acc)


def write_png(path, size):
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            raw.extend(pixel(size, x, y))

    def chunk(tag, data):
        body = tag + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    path.write_bytes(png)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for sz in (192, 512):
        write_png(OUT / f"icon-{sz}.png", sz)
        print("wrote", OUT / f"icon-{sz}.png")
