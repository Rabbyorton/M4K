#!/usr/bin/env python3
"""Regenerate every m4k-<size>.png + m4k.ico from the m4k-1024.png master.

Taskbar pixelation fix (Rabby screenshot 20 Dec): the old ICO had no
20/30/36/40px entries, so Windows scaled the nearest entry itself at
125/150% display scaling, and the small entries were plain Lanczos
resizes of a soft-shadowed, alpha-feathered master — mush at 24px.
Now:
- Exact entries for every common DPI: 16/20/24/30/32/36/40/48/64
  (taskbar = 24px @100%, 30 @125%, 36 @150%, 48 @200%) + 128/256.
- Small sizes (<=64) use a tighter crop (faint drop shadow dropped),
  premultiplied-alpha stepwise Lanczos downscale (no transparent-black
  bleed), steepened alpha curve (crisp silhouette), and mild
  contrast/saturation + unsharp mask after resize.
- Classic ICO layout kept: BMP/DIB entries <=64px, PNG for 128/256.
"""
import struct
from pathlib import Path
from PIL import Image, ImageEnhance, ImageFilter

HERE = Path(__file__).parent
MASTER = HERE / "m4k-1024.png"
SIZES = [16, 20, 24, 30, 32, 36, 40, 48, 64, 128, 256]
SMALL = 64  # sizes <= this get the crisp small-icon treatment


def premultiply(img: Image.Image) -> Image.Image:
    px = img.load()
    out = Image.new("RGBA", img.size)
    op = out.load()
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = px[x, y]
            op[x, y] = (r * a // 255, g * a // 255, b * a // 255, a)
    return out


def unpremultiply(img: Image.Image) -> Image.Image:
    px = img.load()
    out = Image.new("RGBA", img.size)
    op = out.load()
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = px[x, y]
            if a < 16:
                op[x, y] = (0, 0, 0, 0)
            else:
                op[x, y] = (min(255, r * 255 // a), min(255, g * 255 // a),
                            min(255, b * 255 // a), a)
    return out


def downscale(img: Image.Image, size: int) -> Image.Image:
    """Premultiplied stepwise Lanczos: halve until near target, then final."""
    cur = premultiply(img)
    while cur.width > size * 2:
        cur = cur.resize((cur.width // 2, cur.height // 2), Image.LANCZOS)
    cur = cur.resize((size, size), Image.LANCZOS)
    return unpremultiply(cur)


def small_source(master: Image.Image) -> Image.Image:
    """Tighter crop for small sizes: drop the faint soft shadow (it eats
    pixels and greys the silhouette at 24px), keep ~1.5% padding."""
    alpha = master.split()[3]
    bbox = alpha.point(lambda v: 255 if v > 110 else 0).getbbox()
    icon = master.crop(bbox)
    side = max(icon.size)
    pad = round(side * 0.015)
    canvas = Image.new("RGBA", (side + pad * 2, side + pad * 2), (0, 0, 0, 0))
    canvas.paste(icon, (pad + (side - icon.width) // 2,
                        pad + (side - icon.height) // 2))
    return canvas


def crisp(img: Image.Image, size: int) -> Image.Image:
    """Steepen alpha (crisp edge), mild contrast/saturation, unsharp.

    All colour work happens premultiplied: enhancing/sharpening straight
    RGBA turns the RGB of transparent pixels into a visible grey fringe.
    """
    r, g, b, a = img.split()
    a = a.point(lambda v: 0 if v < 24 else min(255, round(v * 1.18)))
    img = premultiply(Image.merge("RGBA", (r, g, b, a)))
    rgb = ImageEnhance.Contrast(img.convert("RGB")).enhance(1.02)
    rgb = ImageEnhance.Color(rgb).enhance(1.05)
    img = rgb.convert("RGBA")
    img.putalpha(a)
    radius = 0.7 if size <= 32 else 1.0
    img = img.filter(ImageFilter.UnsharpMask(radius=radius, percent=35, threshold=1))
    return unpremultiply(img)


def dib_entry(img: Image.Image) -> bytes:
    w, h = img.size
    rgba = img.convert("RGBA")
    # BITMAPINFOHEADER: height doubled (XOR + AND masks), 32bpp BGRA bottom-up
    header = struct.pack("<IiiHHIIiiII", 40, w, h * 2, 1, 32, 0, w * h * 4, 0, 0, 0, 0)
    px = rgba.load()
    xor = bytearray()
    for y in range(h - 1, -1, -1):
        for x in range(w):
            r, g, b, a = px[x, y]
            xor += bytes((b, g, r, a))
    and_row = ((w + 31) // 32) * 4  # 1bpp mask rows padded to 32 bits
    and_mask = bytes(and_row * h)   # all zero: alpha channel decides
    return header + bytes(xor) + and_mask


def main() -> None:
    master = Image.open(MASTER).convert("RGBA")
    small = small_source(master)
    entries = []
    for size in SIZES:
        if size <= SMALL:
            img = crisp(downscale(small, size), size)
        else:
            img = downscale(master, size)
        img.save(HERE / f"m4k-{size}.png")
        if size >= 128:
            import io
            buf = io.BytesIO()
            img.save(buf, format="PNG", optimize=True)
            data, kind = buf.getvalue(), "PNG"
        else:
            data, kind = dib_entry(img), "BMP"
        entries.append((size, data))
        print(size, kind, len(data))
    header = struct.pack("<HHH", 0, 1, len(entries))
    offset = len(header) + 16 * len(entries)
    directory, blobs = b"", b""
    for size, data in entries:
        directory += struct.pack(
            "<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(data), offset)
        blobs += data
        offset += len(data)
    out = HERE / "m4k.ico"
    out.write_bytes(header + directory + blobs)
    print("wrote", out, out.stat().st_size)


if __name__ == "__main__":
    main()
