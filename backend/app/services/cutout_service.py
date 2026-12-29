"""Fork: a garment without its background, cropped to its own edges."""

from pathlib import Path

from PIL import Image

from app.services import background_removal

MAX_SIDE = 800
# Below this the pixel is a halo or a shadow, not the garment.
VISIBLE_ALPHA = 40


def photo_signature(root: Path, image_path: str) -> str:
    """Changes whenever the photo's file is rewritten. Raises OSError when it is missing."""
    stat = (root / image_path).stat()
    return f"{image_path}:{stat.st_mtime_ns}:{stat.st_size}"


def make_cutout(image: Image.Image) -> Image.Image | None:
    """The garment on a transparent background, or None when nothing is left of it."""
    image = image.convert("RGB")
    image.thumbnail((MAX_SIDE, MAX_SIDE))
    cut = background_removal.get_provider().remove(image)
    box = cut.getchannel("A").point(lambda a: 255 if a > VISIBLE_ALPHA else 0).getbbox()
    return cut.crop(box) if box else None
