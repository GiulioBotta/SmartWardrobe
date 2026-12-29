"""Garment cutouts: the image itself, the job that keeps them current, the API."""

import os
from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import pytest
from PIL import Image, ImageDraw

from app.config import get_settings
from app.models.cutout import ItemCutout
from app.models.item import ClothingItem, ItemStatus
from app.models.user import User
from app.services import cutout_service
from app.services.cutout_service import make_cutout
from app.workers import cutouts as cutout_jobs
from app.workers.image_worker import ImageWorkerSettings
from tests.identity_helpers import add_users_with_identities


class _Provider:
    """Stands in for rembg: everything that is not white is the garment."""

    def __init__(self):
        self.calls = 0
        self.down = False
        # Width of a photo it always fails on.
        self.chokes_on = None

    def remove(self, image: Image.Image) -> Image.Image:
        self.calls += 1
        if self.down or image.width == self.chokes_on:
            # What a failed model download raises; an OSError, like an unreadable photo.
            raise ConnectionError("provider unreachable")
        mask = image.convert("L").point(lambda v: 0 if v > 240 else 255)
        out = image.convert("RGBA")
        out.putalpha(mask)
        return out


def _photo(path: Path, box=(100, 200, 300, 600), size=(400, 800), color="navy") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image = Image.new("RGB", size, "white")
    if box:
        ImageDraw.Draw(image).ellipse(box, fill=color)
    image.save(path, quality=95)


@pytest.fixture
def provider():
    fake = _Provider()
    with patch.object(cutout_service.background_removal, "get_provider", return_value=fake):
        yield fake


@pytest.fixture
def storage(tmp_path):
    return tmp_path


async def _noop():
    return None


@pytest.fixture
def run(db_session, storage, provider):
    settings = get_settings().model_copy(
        update={"garment_cutouts_enabled": True, "storage_path": str(storage)}
    )

    async def _run(job=cutout_jobs.cut_pending_items_job, ctx=None, **kwargs):
        with (
            patch.object(cutout_jobs, "get_settings", return_value=settings),
            patch.object(cutout_jobs, "get_db_session", return_value=db_session),
            patch.object(db_session, "close", new=_noop),
        ):
            return await job({} if ctx is None else ctx, **kwargs)

    return _run


async def _item(db_session, user, storage, photo=True, **photo_args) -> ClothingItem:
    path = f"{user.id}/{uuid4().hex}.jpg"
    if photo:
        _photo(storage / path, **photo_args)
    item = ClothingItem(user_id=user.id, type="sweater", image_path=path, status=ItemStatus.ready)
    db_session.add(item)
    await db_session.commit()
    return item


async def _touch(db_session, item):
    """Any write to the item, like the one that counts a wear."""
    item.wear_count = (item.wear_count or 0) + 1
    await db_session.commit()


class TestMakeCutout:
    def test_is_cropped_to_the_garment(self, provider):
        image = Image.new("RGB", (400, 800), "white")
        ImageDraw.Draw(image).rectangle((100, 200, 299, 599), fill="navy")
        out = make_cutout(image)
        assert out.mode == "RGBA"
        assert out.size == (200, 400)

    def test_is_never_larger_than_800(self, provider):
        out = make_cutout(Image.new("RGB", (2400, 1200), "navy"))
        assert max(out.size) <= 800

    def test_nothing_left_is_none(self, provider):
        assert make_cutout(Image.new("RGB", (400, 400), "white")) is None


@pytest.mark.asyncio
class TestCutoutJob:
    async def test_disabled_does_nothing(self, provider):
        settings = get_settings().model_copy(update={"garment_cutouts_enabled": False})
        with patch.object(cutout_jobs, "get_settings", return_value=settings):
            assert await cutout_jobs.cut_pending_items_job({}) == {"status": "disabled"}
            assert await cutout_jobs.sweep_cutout_files_job({}) == {"status": "disabled"}

    async def test_stores_a_transparent_file_and_leaves_the_photo_alone(
        self, db_session, test_user, storage, run
    ):
        item = await _item(db_session, test_user, storage)
        before = (storage / item.image_path).read_bytes()
        await run()
        cutout = await db_session.get(ItemCutout, item.id)
        with Image.open(storage / cutout.path) as image:
            assert image.format == "WEBP" and image.mode == "RGBA"
        assert cutout.path.startswith(f"{test_user.id}/")
        assert (storage / item.image_path).read_bytes() == before

    async def test_a_wear_does_not_cut_again(self, db_session, test_user, storage, run, provider):
        item = await _item(db_session, test_user, storage)
        await run()
        path = (await db_session.get(ItemCutout, item.id)).path
        await _touch(db_session, item)
        await run()
        assert provider.calls == 1
        assert (await db_session.get(ItemCutout, item.id)).path == path

    async def test_a_rewritten_photo_is_cut_again_under_a_new_name(
        self, db_session, test_user, storage, run, provider
    ):
        item = await _item(db_session, test_user, storage)
        await run()
        cutout = await db_session.get(ItemCutout, item.id)
        old = cutout.path
        cutout.use_photo = True
        await db_session.commit()

        _photo(storage / item.image_path, box=(200, 100, 600, 300), size=(800, 400))
        await _touch(db_session, item)
        await run()

        await db_session.refresh(cutout)
        assert provider.calls == 2
        assert cutout.path != old
        assert cutout.use_photo is True
        assert not (storage / old).exists()
        assert (storage / cutout.path).exists()

    async def test_an_unreadable_photo_does_not_block_the_others(
        self, db_session, test_user, storage, run
    ):
        good = await _item(db_session, test_user, storage)
        broken = await _item(db_session, test_user, storage, photo=False)
        ctx: dict = {}
        await run(ctx=ctx, limit=1)
        await run(ctx=ctx, limit=1)
        assert await db_session.get(ItemCutout, broken.id) is None
        assert (await db_session.get(ItemCutout, good.id)).path

    async def test_an_outage_of_the_provider_is_tried_again(
        self, db_session, test_user, storage, run, provider, monkeypatch
    ):
        items = [await _item(db_session, test_user, storage) for _ in range(3)]
        clock = [1000.0]
        # The module's own name for it: the event loop needs the real clock.
        monkeypatch.setattr(cutout_jobs, "time", SimpleNamespace(monotonic=lambda: clock[0]))
        ctx: dict = {}
        provider.down = True
        await run(ctx=ctx)
        assert provider.calls == 1, "the others would fail in the same way"

        provider.down = False
        await run(ctx=ctx)
        clock[0] += cutout_jobs.RETRY_AFTER_SECONDS + 1
        await run(ctx=ctx)
        for item in items:
            assert (await db_session.get(ItemCutout, item.id)).path

    async def test_a_photo_the_provider_fails_on_does_not_block_the_others(
        self, db_session, test_user, storage, run, provider
    ):
        good = await _item(db_session, test_user, storage)
        bad = await _item(db_session, test_user, storage, size=(500, 800))
        provider.chokes_on = 500
        ctx: dict = {}
        await run(ctx=ctx, limit=1)
        await run(ctx=ctx, limit=1)
        assert await db_session.get(ItemCutout, bad.id) is None
        assert (await db_session.get(ItemCutout, good.id)).path

    async def test_an_empty_cutout_is_remembered(
        self, db_session, test_user, storage, run, provider
    ):
        item = await _item(db_session, test_user, storage, box=None)
        await run()
        await run()
        assert provider.calls == 1
        assert (await db_session.get(ItemCutout, item.id)).path is None

    async def test_the_sweep_removes_only_old_cutouts_nobody_owns(
        self, db_session, test_user, storage, run
    ):
        kept = await _item(db_session, test_user, storage)
        gone = await _item(db_session, test_user, storage)
        await run()
        kept_path = storage / (await db_session.get(ItemCutout, kept.id)).path
        gone_path = storage / (await db_session.get(ItemCutout, gone.id)).path
        photo = storage / gone.image_path
        await db_session.delete(gone)
        await db_session.commit()

        await run(cutout_jobs.sweep_cutout_files_job)
        assert gone_path.exists(), "a file this recent may still be on its way into the table"

        long_ago = (datetime.now() - timedelta(hours=2)).timestamp()
        for path in (kept_path, gone_path, photo):
            os.utime(path, (long_ago, long_ago))
        await run(cutout_jobs.sweep_cutout_files_job)
        assert not gone_path.exists()
        assert kept_path.exists()
        assert photo.exists()


def test_the_image_worker_runs_both_jobs():
    names = {job.name for job in ImageWorkerSettings.cron_jobs}
    assert {"cron:cut_pending_items_job", "cron:sweep_cutout_files_job"} <= names


async def _someone_else(db_session) -> User:
    unique = uuid4()
    user = User(external_id=f"cutout-{unique}", email=f"{unique}@example.com", display_name="Other")
    await add_users_with_identities(db_session, user)
    return user


@pytest.fixture
def cutouts_on():
    settings = get_settings()
    with patch.object(settings, "garment_cutouts_enabled", True):
        yield


@pytest.mark.asyncio
class TestCutoutApi:
    async def _cut(self, db_session, user, path="x/y_cut00000000.webp") -> ClothingItem:
        item = ClothingItem(
            user_id=user.id,
            type="sweater",
            image_path=f"{user.id}/{uuid4().hex}.jpg",
            status=ItemStatus.ready,
        )
        db_session.add(item)
        await db_session.flush()
        db_session.add(ItemCutout(item_id=item.id, path=path, source="s"))
        await db_session.commit()
        return item

    async def test_lists_only_my_usable_cutouts(
        self, client, db_session, test_user, auth_headers, cutouts_on
    ):
        mine = await self._cut(db_session, test_user)
        empty = await self._cut(db_session, test_user, path=None)
        theirs = await self._cut(db_session, await _someone_else(db_session))
        response = await client.get("/api/v1/item-cutouts", headers=auth_headers)
        assert response.status_code == 200
        cutouts = response.json()["cutouts"]
        assert cutouts[str(mine.id)]["use_photo"] is False
        assert cutouts[str(mine.id)]["url"].startswith("/api/v1/images/x/y_cut00000000.webp?")
        assert str(empty.id) not in cutouts
        assert str(theirs.id) not in cutouts

    async def test_choosing_the_photo_is_remembered(
        self, client, db_session, test_user, auth_headers, cutouts_on
    ):
        item = await self._cut(db_session, test_user)
        url = f"/api/v1/item-cutouts/{item.id}"
        response = await client.patch(url, json={"use_photo": True}, headers=auth_headers)
        assert response.status_code == 204
        listed = (await client.get("/api/v1/item-cutouts", headers=auth_headers)).json()
        assert listed["cutouts"][str(item.id)]["use_photo"] is True

    async def test_someone_elses_or_a_missing_cutout_is_404(
        self, client, db_session, auth_headers, cutouts_on
    ):
        theirs = await self._cut(db_session, await _someone_else(db_session))
        for item_id in (theirs.id, uuid4()):
            response = await client.patch(
                f"/api/v1/item-cutouts/{item_id}", json={"use_photo": True}, headers=auth_headers
            )
            assert response.status_code == 404

    async def test_off_by_default(self, client, auth_headers):
        response = await client.get("/api/v1/item-cutouts", headers=auth_headers)
        assert response.status_code == 404
        features = (await client.get("/api/v1/health/features")).json()
        assert features["garment_cutouts"] is False
