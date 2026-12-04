"""Generate crisp 16x16, 48x48, and 128x128 PNG icons using Python stdlib only."""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def _write_rgba_png(path: Path, width: int, height: int, pixels: bytearray) -> None:
    raw_rows = bytearray()
    stride = width * 4
    for y in range(height):
        raw_rows.append(0)  # Filter type 0 (None)
        row_start = y * stride
        raw_rows.extend(pixels[row_start : row_start + stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    compressed = zlib.compress(bytes(raw_rows), level=9)
    png_bytes = (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", compressed)
        + _png_chunk(b"IEND", b"")
    )
    path.write_bytes(png_bytes)


def _sdf_rounded_rect(x: float, y: float, half_w: float, half_h: float, radius: float) -> float:
    qx = abs(x) - half_w + radius
    qy = abs(y) - half_h + radius
    outside = math.hypot(max(qx, 0.0), max(qy, 0.0))
    inside = min(max(qx, qy), 0.0)
    return outside + inside - radius


def _sparkle_alpha(nx: float, ny: float) -> float:
    """4-point Gemini-style sparkle centered at (0, 0) in normalized [-1, 1] space."""
    ax = abs(nx)
    ay = abs(ny)
    reach = 0.54
    if ax > reach or ay > reach:
        return 0.0
    # Curved concave diamond: (ax/reach)^0.58 + (ay/reach)^0.58 <= 1
    val = (ax / reach) ** 0.58 + (ay / reach) ** 0.58
    edge = 0.08
    if val <= 1.0 - edge:
        return 1.0
    if val >= 1.0 + edge:
        return 0.0
    return (1.0 + edge - val) / (2.0 * edge)


def render_icon(size: int, out_path: Path) -> None:
    pixels = bytearray(size * size * 4)
    center = (size - 1) / 2.0
    half_box = size * 0.45
    corner_r = size * 0.22

    for py in range(size):
        for px in range(size):
            dx = px - center
            dy = py - center

            dist = _sdf_rounded_rect(dx, dy, half_box, half_box, corner_r)
            bg_alpha = max(0.0, min(1.0, 0.5 - dist))

            idx = (py * size + px) * 4
            if bg_alpha <= 0.0:
                pixels[idx : idx + 4] = b"\x00\x00\x00\x00"
                continue

            # Subtle diagonal blue-to-indigo gradient (#1A73E8 -> #4F46E5)
            t = max(0.0, min(1.0, ((px + py) / max(1.0, (2.0 * (size - 1))))))
            bg_r = round(26 * (1.0 - t) + 67 * t)
            bg_g = round(115 * (1.0 - t) + 76 * t)
            bg_b = round(232 * (1.0 - t) + 230 * t)

            nx = dx / half_box
            ny = dy / half_box
            sp_a = _sparkle_alpha(nx, ny)

            r = round(bg_r * (1.0 - sp_a) + 255 * sp_a)
            g = round(bg_g * (1.0 - sp_a) + 255 * sp_a)
            b = round(bg_b * (1.0 - sp_a) + 255 * sp_a)
            a = round(bg_alpha * 255)

            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = a

    _write_rgba_png(out_path, size, size, pixels)


def main() -> None:
    icons_dir = Path(__file__).resolve().parent.parent / "icons"
    icons_dir.mkdir(parents=True, exist_ok=True)
    for dim in (16, 48, 128):
        target = icons_dir / f"icon-{dim}.png"
        render_icon(dim, target)
        print(f"Generated {target.name} ({dim}x{dim}px, {target.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
