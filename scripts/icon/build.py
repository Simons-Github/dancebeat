"""Builds the app icons in public/ from scripts/icon/icon.png.

Run: python3 scripts/icon/build.py (needs Pillow)
"""

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ICONS = ROOT / "public" / "icons"
YELLOW = (255, 196, 0)  # page color of the yellow song scene, #FFC400
# Head and buns only, so the face still reads at 16 px: left, top, size (share of the edge).
TAB_CROP = (0.136, 0.098, 0.74)
# Android masks cut everything outside a centred circle of 80 %.
MASKABLE_SCALE = 0.8


def resize(image: Image.Image, size: int) -> Image.Image:
    return image.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    master = Image.open(Path(__file__).with_name("icon.png")).convert("RGB")
    edge = master.width

    for name, size in {"icon-192": 192, "icon-512": 512, "apple-touch-icon": 180}.items():
        resize(master, size).save(ICONS / f"{name}.png", optimize=True)

    # The jacket has to keep touching the bottom edge.
    small = resize(master, round(512 * MASKABLE_SCALE))
    maskable = Image.new("RGB", (512, 512), YELLOW)
    maskable.paste(small, ((512 - small.width) // 2, 512 - small.height))
    maskable.save(ICONS / "icon-maskable-512.png", optimize=True)

    left, top, size = (round(v * edge) for v in TAB_CROP)
    tab = master.crop((left, top, left + size, top + size))
    resize(tab, 96).save(ROOT / "public" / "favicon-96.png", optimize=True)
    sizes = [16, 32, 48]
    resize(tab, 48).save(
        ROOT / "public" / "favicon.ico",
        sizes=[(s, s) for s in sizes],
        append_images=[resize(tab, s) for s in sizes[:-1]],
    )


if __name__ == "__main__":
    main()
