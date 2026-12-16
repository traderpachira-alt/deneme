"""Build the "Ada" theme textures from the Tiny Swords free pack (Pixel Frog).

Only four small seamless 64x64 crops end up in the game (public/themes/ada/); the pack itself is not in the repo.
Usage: python3 make_textures.py "<path to Tiny Swords (Free Pack)/Terrain/Tileset>" <output dir>
"""
import colorsys
import os
import sys

from PIL import Image

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)


def centre(name):
    """The seamless middle grass tile of a tilemap's 3x3 block."""
    return Image.open(os.path.join(src, name)).convert('RGB').crop((64, 64, 128, 128))


def recolour(im, hue, sat, val):
    """Move the texture to a new hue, keeping its light/dark pixel detail."""
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b = (c / 255 for c in px[x, y])
            h, s, v = colorsys.rgb_to_hsv(r, g, b)
            r, g, b = colorsys.hsv_to_rgb(hue if hue is not None else h, min(1, s * sat), min(1, v * val))
            px[x, y] = tuple(round(c * 255) for c in (r, g, b))
    return im


def water():
    """Tiny Swords' flat water colour with a few pixel-art ripples (drawn here, so it tiles seamlessly)."""
    base = Image.open(os.path.join(src, 'Water Background color.png')).convert('RGB').getpixel((32, 32))
    im = Image.new('RGB', (64, 64), base)
    px = im.load()
    light = tuple(min(255, c + 34) for c in base)
    dark = tuple(max(0, c - 16) for c in base)
    # (x, y, length): short wave crests with a darker trough under them, wrapping at the tile's edges
    waves = [(4, 6, 6), (30, 3, 5), (48, 12, 7), (14, 20, 5), (38, 26, 6), (58, 33, 5),
             (6, 38, 7), (26, 44, 5), (46, 50, 6), (12, 57, 5), (34, 60, 4), (54, 58, 4)]
    for x0, y0, n in waves:
        for i in range(n):
            x = (x0 + i) % 64
            lift = 1 if 0 < i < n - 1 else 0  # a slight arch
            px[x, (y0 - lift) % 64] = light
            px[x, (y0 - lift + 1) % 64] = dark
    return im


tiles = {
    'su': water(),
    'orman': centre('Tilemap_color3.png'),
    'tarla': recolour(centre('Tilemap_color1.png'), 0.12, 1.25, 1.12),
    'toprak': recolour(centre('Tilemap_color4.png'), 0.065, 1.35, 0.92),
}
for name, im in tiles.items():
    im.save(os.path.join(out, f'{name}.png'), optimize=True)
    px = list(im.get_flattened_data())
    print(name, tuple(round(sum(p[i] for p in px) / len(px)) for i in range(3)))
