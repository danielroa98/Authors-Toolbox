"""Trims empty space below the content and reduces each screenshot to 256 colours:
`python3 finalize.py [name ...]` copies shots/*.png into ../../docs/wiki/images."""
import sys
from pathlib import Path
from PIL import Image, ImageChops

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / "docs" / "wiki" / "images"
OUT.mkdir(parents=True, exist_ok=True)
names = sys.argv[1:] or [p.stem for p in (HERE / "shots").glob("*.png")]
for n in names:
    im = Image.open(HERE / "shots" / f"{n}.png").convert("RGB")
    inner = im.crop((6, 0, im.width - 6, im.height))
    bg = Image.new("RGB", inner.size, inner.getpixel((inner.width - 3, inner.height - 3)))
    box = ImageChops.difference(inner, bg).point(lambda v: 255 if v > 12 else 0).getbbox()
    if box:
        im = im.crop((0, 0, im.width, min(im.height, box[3] + 30)))
    im.quantize(256).save(OUT / f"{n}.png", optimize=True)
    print(n, im.size)
