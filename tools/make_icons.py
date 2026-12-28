"""Makes the icons of the installed game from docs/icon.png. Needs pillow.

    python tools/make_icons.py

The ship is inside the circle that Android may cut out of a maskable icon (80 % of the width).
"""
from pathlib import Path

from PIL import Image

DOCS = Path(__file__).resolve().parent.parent / 'docs'

ship = Image.open(DOCS / 'icon.png').convert('RGBA')
for size in (192, 512):
    width = round(size * 0.74)
    icon = Image.new('RGBA', (size, size), '#000407')
    icon.alpha_composite(ship.resize((width, width), Image.LANCZOS), ((size - width) // 2,) * 2)
    icon.convert('RGB').save(DOCS / f'icon-{size}.png', optimize=True)
