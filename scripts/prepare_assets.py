#!/usr/bin/env python3
"""
Elabora logo_ISVF.png usando esclusivamente la libreria standard Python (zlib + struct):
1. Decodifica il PNG originale (qualsiasi filtro PNG 0..4, RGB o RGBA).
2. Rimuove lo sfondo bianco con anti-aliasing morbido (nessun alone bianco su sfondo blu navy).
3. Ritaglia i margini superflui generando:
   - assets/logo-isvf-transparent.png (logo orizzontale trasparente ad alta nitidezza)
   - assets/favicon.png (icona quadrata su badge blu navy ISVF per tab browser e smartphone)
"""

from pathlib import Path
import struct
import zlib

ROOT = Path(__file__).resolve().parent.parent
SRC_LOGO = ROOT / "logo_ISVF.png"
ASSETS_DIR = ROOT / "assets"


def _paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa = abs(p - a)
    pb = abs(p - b)
    pc = abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def read_png_rgba(path: Path) -> tuple[int, int, list[list[tuple[int, int, int, int]]]]:
    raw = path.read_bytes()
    if raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"{path} non è un file PNG valido")

    pos = 8
    width = height = bit_depth = color_type = 0
    palette: list[tuple[int, int, int]] = []
    trns: bytes = b""
    idat_chunks: list[bytes] = []

    while pos < len(raw):
        length = struct.unpack(">I", raw[pos : pos + 4])[0]
        chunk_type = raw[pos + 4 : pos + 8]
        chunk_data = raw[pos + 8 : pos + 8 + length]
        pos += 12 + length

        if chunk_type == b"IHDR":
            width, height, bit_depth, color_type, comp, filt, interlace = struct.unpack(
                ">IIBBBBB", chunk_data
            )
            if bit_depth != 8 or interlace != 0:
                raise ValueError(
                    f"Formato PNG non supportato: bit_depth={bit_depth}, interlace={interlace}"
                )
        elif chunk_type == b"PLTE":
            palette = [
                (chunk_data[i], chunk_data[i + 1], chunk_data[i + 2])
                for i in range(0, len(chunk_data), 3)
            ]
        elif chunk_type == b"tRNS":
            trns = chunk_data
        elif chunk_type == b"IDAT":
            idat_chunks.append(chunk_data)
        elif chunk_type == b"IEND":
            break

    channels_map = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}
    bpp = channels_map[color_type]
    stride = width * bpp
    decompressed = zlib.decompress(b"".join(idat_chunks))

    prev_row = bytearray(stride)
    pixels: list[list[tuple[int, int, int, int]]] = []
    offset = 0

    for _ in range(height):
        ftype = decompressed[offset]
        offset += 1
        cur = bytearray(decompressed[offset : offset + stride])
        offset += stride

        if ftype == 1:  # Sub
            for i in range(bpp, stride):
                cur[i] = (cur[i] + cur[i - bpp]) & 0xFF
        elif ftype == 2:  # Up
            for i in range(stride):
                cur[i] = (cur[i] + prev_row[i]) & 0xFF
        elif ftype == 3:  # Average
            for i in range(stride):
                left = cur[i - bpp] if i >= bpp else 0
                up = prev_row[i]
                cur[i] = (cur[i] + ((left + up) >> 1)) & 0xFF
        elif ftype == 4:  # Paeth
            for i in range(stride):
                left = cur[i - bpp] if i >= bpp else 0
                up = prev_row[i]
                up_left = prev_row[i - bpp] if i >= bpp else 0
                cur[i] = (cur[i] + _paeth(left, up, up_left)) & 0xFF

        prev_row = cur
        row_rgba: list[tuple[int, int, int, int]] = []
        if color_type == 2:  # RGB
            for x in range(width):
                idx = x * 3
                row_rgba.append((cur[idx], cur[idx + 1], cur[idx + 2], 255))
        elif color_type == 6:  # RGBA
            for x in range(width):
                idx = x * 4
                row_rgba.append((cur[idx], cur[idx + 1], cur[idx + 2], cur[idx + 3]))
        elif color_type == 3:  # Indexed
            for x in range(width):
                pidx = cur[x]
                r, g, b = palette[pidx]
                a = trns[pidx] if pidx < len(trns) else 255
                row_rgba.append((r, g, b, a))
        elif color_type == 0:  # Grayscale
            for x in range(width):
                v = cur[x]
                row_rgba.append((v, v, v, 255))
        elif color_type == 4:  # Grayscale + Alpha
            for x in range(width):
                idx = x * 2
                row_rgba.append((cur[idx], cur[idx], cur[idx], cur[idx + 1]))
        pixels.append(row_rgba)

    return width, height, pixels


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def write_png_rgba(
    path: Path, width: int, height: int, pixels: list[list[tuple[int, int, int, int]]]
) -> None:
    raw_rows = bytearray()
    for row in pixels:
        raw_rows.append(0)  # Filter 0 (None)
        for r, g, b, a in row:
            raw_rows.extend((r, g, b, a))

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    compressed = zlib.compress(bytes(raw_rows), level=9)
    out = (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", compressed)
        + _png_chunk(b"IEND", b"")
    )
    path.write_bytes(out)


def write_png_rgb(
    path: Path, width: int, height: int, pixels: list[list[tuple[int, int, int, int]]]
) -> None:
    """Scrive un PNG RGB a 24-bit puro (color_type=2, zero canale alpha) per iOS/PWA."""
    raw_rows = bytearray()
    for row in pixels:
        raw_rows.append(0)  # Filter 0 (None)
        for r, g, b, _ in row:
            raw_rows.extend((r, g, b))

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    compressed = zlib.compress(bytes(raw_rows), level=9)
    out = (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", compressed)
        + _png_chunk(b"IEND", b"")
    )
    path.write_bytes(out)


def resize_rgba_bilinear(
    pixels: list[list[tuple[int, int, int, int]]], src_w: int, src_h: int, dst_w: int, dst_h: int
) -> list[list[tuple[int, int, int, int]]]:
    out: list[list[tuple[int, int, int, int]]] = []
    for y in range(dst_h):
        sy = (y + 0.5) * src_h / dst_h - 0.5
        y0 = max(0, min(src_h - 1, int(sy)))
        y1 = max(0, min(src_h - 1, y0 + 1))
        wy = sy - y0
        if sy < 0:
            wy = 0.0
        row: list[tuple[int, int, int, int]] = []
        for x in range(dst_w):
            sx = (x + 0.5) * src_w / dst_w - 0.5
            x0 = max(0, min(src_w - 1, int(sx)))
            x1 = max(0, min(src_w - 1, x0 + 1))
            wx = sx - x0
            if sx < 0:
                wx = 0.0

            p00 = pixels[y0][x0]
            p10 = pixels[y0][x1]
            p01 = pixels[y1][x0]
            p11 = pixels[y1][x1]

            vals = []
            for c in range(4):
                top = p00[c] * (1 - wx) + p10[c] * wx
                bot = p01[c] * (1 - wx) + p11[c] * wx
                vals.append(int(max(0, min(255, round(top * (1 - wy) + bot * wy)))))
            row.append((vals[0], vals[1], vals[2], vals[3]))
        out.append(row)
    return out


def extract_transparent_logo() -> None:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    width, height, pixels = read_png_rgba(SRC_LOGO)

    # Rimozione sfondo bianco con deconvoluzione morbida del bordo argento
    cleaned: list[list[tuple[int, int, int, int]]] = []
    min_x, min_y = width, height
    max_x, max_y = 0, 0

    for y in range(height):
        new_row: list[tuple[int, int, int, int]] = []
        for x in range(width):
            r, g, b, a = pixels[y][x]
            c_min = min(r, g, b)
            c_max = max(r, g, b)
            sat = c_max - c_min

            # I pixel bianchi puri o quasi-bianchi neutri sfumano verso alpha 0
            if sat <= 20 and c_min >= 246:
                new_a = 0
                nr, ng, nb = 0, 0, 0
            elif sat <= 22 and c_min > 215:
                # Transizione morbida tra il bordo argento (~165..215) e il bianco (255)
                ratio = (246.0 - c_min) / (246.0 - 215.0)
                ratio = max(0.0, min(1.0, ratio))
                new_a = int(round(a * ratio))
                if new_a > 0:
                    # Rimuove la componente bianca dal pixel semi-trasparente (un-premultiply)
                    alpha_f = new_a / 255.0
                    nr = int(max(0, min(255, round((r - 255 * (1 - alpha_f)) / alpha_f))))
                    ng = int(max(0, min(255, round((g - 255 * (1 - alpha_f)) / alpha_f))))
                    nb = int(max(0, min(255, round((b - 255 * (1 - alpha_f)) / alpha_f))))
                else:
                    nr = ng = nb = 0
            else:
                nr, ng, nb, new_a = r, g, b, a

            if new_a > 8:
                min_x = min(min_x, x)
                min_y = min(min_y, y)
                max_x = max(max_x, x)
                max_y = max(max_y, y)

            new_row.append((nr, ng, nb, new_a))
        cleaned.append(new_row)

    # Aggiunge un piccolo margine trasparente pulito intorno al logo ritagliato
    pad = 10
    x0 = max(0, min_x - pad)
    y0 = max(0, min_y - pad)
    x1 = min(width - 1, max_x + pad)
    y1 = min(height - 1, max_y + pad)

    cropped = [row[x0 : x1 + 1] for row in cleaned[y0 : y1 + 1]]
    cw = x1 - x0 + 1
    ch = y1 - y0 + 1

    transparent_path = ASSETS_DIR / "logo-isvf-transparent.png"
    write_png_rgba(transparent_path, cw, ch, cropped)

    # 1. Master quadrato pieno (100% opaco #071E46, zero trasparenza e zero angoli tagliati)
    #    Richiesto da iOS (apple-touch-icon 180x180) e da Android/PWA maskable (192x192, 512x512)
    size = max(cw, ch) + 48
    radius = int(size * 0.18)
    navy_bg = (7, 30, 70)
    offset_x = (size - cw) // 2
    offset_y = (size - ch) // 2

    fullbleed_pixels: list[list[tuple[int, int, int, int]]] = []
    favicon_pixels: list[list[tuple[int, int, int, int]]] = []
    for fy in range(size):
        full_row: list[tuple[int, int, int, int]] = []
        fav_row: list[tuple[int, int, int, int]] = []
        cy = fy + 0.5
        for fx in range(size):
            cx = fx + 0.5
            br, bg_g, bb = navy_bg
            lx = fx - offset_x
            ly = fy - offset_y
            if 0 <= lx < cw and 0 <= ly < ch:
                lr, lg, lb, la = cropped[ly][lx]
                if la > 0:
                    af = la / 255.0
                    br = int(round(lr * af + br * (1 - af)))
                    bg_g = int(round(lg * af + bg_g * (1 - af)))
                    bb = int(round(lb * af + bb * (1 - af)))

            full_row.append((br, bg_g, bb, 255))

            # Maschera arrotondata (usata SOLO per la favicon delle tab browser desktop)
            dx = max(radius - cx, 0.0, cx - (size - radius))
            dy = max(radius - cy, 0.0, cy - (size - radius))
            dist = (dx * dx + dy * dy) ** 0.5
            if dist >= radius + 0.5:
                fav_row.append((0, 0, 0, 0))
            else:
                bg_alpha = 255 if dist <= radius - 0.5 else int(round(255 * (radius + 0.5 - dist)))
                fav_row.append((br, bg_g, bb, bg_alpha))

        fullbleed_pixels.append(full_row)
        favicon_pixels.append(fav_row)

    favicon_path = ASSETS_DIR / "favicon.png"
    write_png_rgba(favicon_path, size, size, favicon_pixels)

    # Genera apple-touch-icon.png (180x180) e icone PWA (192x192, 512x512) come RGB puro 24-bit senza alpha
    apple_resized = resize_rgba_bilinear(fullbleed_pixels, size, size, 180, 180)
    apple_icon_path = ASSETS_DIR / "apple-touch-icon.png"
    write_png_rgb(apple_icon_path, 180, 180, apple_resized)

    for pwa_size in (192, 512):
        resized = resize_rgba_bilinear(fullbleed_pixels, size, size, pwa_size, pwa_size)
        write_png_rgb(ASSETS_DIR / f"icon-{pwa_size}.png", pwa_size, pwa_size, resized)

    print(f"Logo trasparente generato: {transparent_path} ({cw}x{ch}px)")
    print(
        f"Icone generate: {favicon_path.name} ({size}x{size} RGBA), "
        f"{apple_icon_path.name} (180x180 RGB opaco), icon-192.png, icon-512.png"
    )


if __name__ == "__main__":
    extract_transparent_logo()
