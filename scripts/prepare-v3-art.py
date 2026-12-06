"""Prepare game-specific art: one hero and eight landscape thumbnails."""
from pathlib import Path
import sys

from PIL import Image


def encode(img, output, max_width=1672):
    img = img.convert("RGB")
    if img.width > max_width:
        img.thumbnail((max_width, round(img.height * max_width / img.width)), Image.Resampling.LANCZOS)
    img.save(output, "WEBP", quality=88, method=6)


def main():
    hero, *sheets = [Path(filename) for filename in sys.argv[1:4]]
    assets = Path(__file__).resolve().parents[1] / "dist" / "assets"
    with Image.open(hero) as art:
        encode(art, assets / "v3-hero.webp")
    for sheet_number, filename in enumerate(sheets):
        with Image.open(filename) as art:
            w, h = art.size
            # The two independent 2x2 sheets have a shared boundary; preserve
            # the landscape composition and crop the boundary by a few pixels.
            for row in range(2):
                for column in range(2):
                    left, right = column * w // 2, (column + 1) * w // 2
                    top, bottom = row * h // 2, (row + 1) * h // 2
                    crop = art.crop((left + 3, top + 3, right - 3, bottom - 3))
                    i = sheet_number * 4 + row * 2 + column + 1
                    encode(crop, assets / f"v3-stage-{i:02}.webp", 1000)


if __name__ == "__main__":
    main()
