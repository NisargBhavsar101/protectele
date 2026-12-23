"""Create a WebP copy next to every JPG/PNG under public/products and public/brands.

The website serves the .webp (about a third of the size) to browsers that
support it and falls back to the original file otherwise, so the original
.jpg/.png must stay. Catalogue records keep pointing at the .jpg path.

Run after adding or replacing images in those folders:

    python scripts/optimize-images.py            # only new or changed images
    python scripts/optimize-images.py --force    # redo every image

Needs Pillow:  pip install Pillow
"""

import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent / "public"
FOLDERS = ["products", "brands"]
QUALITY = 80
MAX_EDGE = 1600  # longest side; larger photos are scaled down


def convert(src: Path, force: bool) -> tuple[int, int] | None:
    dst = src.with_suffix(".webp")
    if not force and dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime:
        return None
    with Image.open(src) as im:
        im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
        if max(im.size) > MAX_EDGE:
            im.thumbnail((MAX_EDGE, MAX_EDGE), Image.LANCZOS)
        im.save(dst, "WEBP", quality=QUALITY, method=6)
    return src.stat().st_size, dst.stat().st_size


def main() -> None:
    force = "--force" in sys.argv
    before = after = count = 0
    for folder in FOLDERS:
        for src in sorted((ROOT / folder).rglob("*")):
            if src.suffix.lower() not in (".jpg", ".jpeg", ".png"):
                continue
            result = convert(src, force)
            if result:
                before += result[0]
                after += result[1]
                count += 1
    if count == 0:
        print("All WebP copies are up to date.")
    else:
        print(f"Converted {count} images: {before / 1e6:.2f} MB -> {after / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
