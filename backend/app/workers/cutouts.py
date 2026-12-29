"""Image-worker jobs that keep item_cutouts in step with the photos (GARMENT_CUTOUTS_ENABLED).

cut_pending_items_job runs on a cron, so existing garments are filled in and new, rotated or
re-cut ones follow without hooks in the upload and image jobs.
"""

import asyncio
import logging
import re
import time
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID, uuid4

from PIL import Image
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models.cutout import ItemCutout
from app.models.item import ClothingItem, ItemStatus
from app.services.cutout_service import make_cutout, photo_signature
from app.workers.db import get_db_session

logger = logging.getLogger(__name__)

BATCH_SIZE = 8
CUTOUT_FILE = re.compile(r"_cut[0-9a-f]{8}\.webp$")
# A file is written before its row, so a new one without a row is not an orphan yet.
ORPHAN_AFTER_SECONDS = 3600


async def _pending(
    db: AsyncSession, limit: int, exclude: set[UUID]
) -> list[tuple[ClothingItem, ItemCutout | None]]:
    query = (
        select(ClothingItem, ItemCutout)
        .outerjoin(ItemCutout, ItemCutout.item_id == ClothingItem.id)
        .where(
            ClothingItem.status == ItemStatus.ready,
            ClothingItem.is_archived.is_(False),
            or_(
                ItemCutout.item_id.is_(None),
                ClothingItem.updated_at > ItemCutout.checked_at,
            ),
        )
        .order_by(ClothingItem.updated_at.desc())
        .limit(limit)
    )
    if exclude:
        query = query.where(ClothingItem.id.not_in(exclude))
    return [(item, cutout) for item, cutout in (await db.execute(query)).all()]


def _cut_file(root: Path, image_path: str) -> str | None:
    """Writes the cutout next to its photo, under a new name so no cached copy is shown."""
    with Image.open(root / image_path) as image:
        cutout = make_cutout(image)
    if cutout is None:
        return None
    path = f"{image_path.rsplit('.', 1)[0]}_cut{uuid4().hex[:8]}.webp"
    cutout.save(root / path, format="WEBP", quality=86)
    return path


async def cut_pending_items_job(ctx: dict, limit: int = BATCH_SIZE) -> dict:
    settings = get_settings()
    if not settings.garment_cutouts_enabled:
        return {"status": "disabled"}
    root = Path(settings.storage_path)
    # Photos that cannot be read wait for the next restart instead of being tried every run
    # ahead of everything else.
    failed: set[UUID] = ctx.setdefault("cutout_failed", set())
    made = 0
    db = get_db_session(ctx)
    try:
        # Before the query, so a photo changed while this runs is looked at again next time.
        checked_at = datetime.now(UTC)
        for item, cutout in await _pending(db, limit, failed):
            try:
                source = photo_signature(root, item.image_path)
                if cutout and cutout.source == source:
                    cutout.checked_at = checked_at
                    await db.commit()
                    continue
                path = await asyncio.to_thread(_cut_file, root, item.image_path)
            except Exception as e:
                logger.warning(f"Cannot cut out item {item.id}: {e}")
                failed.add(item.id)
                continue
            replaced = cutout.path if cutout else None
            if cutout is None:
                cutout = ItemCutout(item_id=item.id)
                db.add(cutout)
            cutout.path, cutout.source, cutout.checked_at = path, source, checked_at
            await db.commit()
            if replaced:
                (root / replaced).unlink(missing_ok=True)
            made += 1
        return {"status": "success", "made": made}
    finally:
        await db.close()


def _old_cutout_files(root: Path) -> dict[str, Path]:
    before = time.time() - ORPHAN_AFTER_SECONDS
    return {
        str(path.relative_to(root)): path
        for path in root.glob("*/*.webp")
        if CUTOUT_FILE.search(path.name) and path.stat().st_mtime < before
    }


async def sweep_cutout_files_job(ctx: dict) -> dict:
    """Removes the files left behind by deleted items, whose rows go by cascade."""
    settings = get_settings()
    if not settings.garment_cutouts_enabled:
        return {"status": "disabled"}
    files = await asyncio.to_thread(_old_cutout_files, Path(settings.storage_path))
    if not files:
        return {"status": "success", "removed": 0}
    db = get_db_session(ctx)
    try:
        rows = await db.execute(select(ItemCutout.path).where(ItemCutout.path.is_not(None)))
        owned = set(rows.scalars())
    finally:
        await db.close()
    orphans = [path for name, path in files.items() if name not in owned]
    for path in orphans:
        path.unlink(missing_ok=True)
    return {"status": "success", "removed": len(orphans)}
