import asyncio
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text

from app.models import User
from app.models.item import ClothingItem, ItemHistory, ItemStatus
from app.models.learning import ItemPairScore, OutfitPerformance, UserLearningProfile
from app.models.outfit import Outfit, OutfitItem, OutfitSource, OutfitStatus, UserFeedback
from app.services.learning_service import LearningService
from app.services.wear_undo_service import undo_wear_today
from tests.identity_helpers import add_users_with_identities

COUNTERS = (
    ClothingItem.wear_count,
    ClothingItem.last_worn_at,
    ClothingItem.wears_since_wash,
    ClothingItem.needs_wash,
)


# The test users live in UTC.
def _today():
    return datetime.now(UTC).date()


async def _items(db_session, user_id, **overrides):
    items = [
        ClothingItem(
            id=uuid4(),
            user_id=user_id,
            type=item_type,
            image_path=f"test/{item_type}.jpg",
            status=ItemStatus.ready,
            primary_color="blue",
            **overrides,
        )
        for item_type in ("t-shirt", "jeans", "sneakers")
    ]
    db_session.add_all(items)
    await db_session.commit()
    return [item.id for item in items]


async def _suggestion(db_session, user_id, item_ids):
    outfit = Outfit(
        id=uuid4(),
        user_id=user_id,
        occasion="casual",
        scheduled_for=_today(),
        source=OutfitSource.on_demand,
        status=OutfitStatus.pending,
    )
    db_session.add(outfit)
    await db_session.flush()
    db_session.add_all(
        OutfitItem(outfit_id=outfit.id, item_id=item_id, position=position)
        for position, item_id in enumerate(item_ids)
    )
    await db_session.commit()
    return outfit.id


async def _wear(client, auth_headers, outfit_id, **feedback):
    accepted = await client.post(f"/api/v1/outfits/{outfit_id}/accept", headers=auth_headers)
    assert accepted.status_code == 200
    response = await client.post(
        f"/api/v1/outfits/{outfit_id}/feedback",
        json={"accepted": True, "worn": True, "actually_worn": True, **feedback},
        headers=auth_headers,
    )
    assert response.status_code == 200


async def _undo(client, auth_headers, outfit_id):
    return await client.delete(f"/api/v1/outfits/{outfit_id}/wear", headers=auth_headers)


async def _counters(db_session, item_ids):
    rows = await db_session.execute(
        select(ClothingItem.id, *COUNTERS).where(ClothingItem.id.in_(item_ids))
    )
    return {row[0]: tuple(row[1:]) for row in rows}


async def _history(db_session, outfit_id):
    rows = await db_session.execute(
        select(ItemHistory.item_id).where(ItemHistory.outfit_id == outfit_id)
    )
    return list(rows.scalars())


@pytest.mark.asyncio
async def test_undo_restores_the_counters_and_leaves_the_outfit_skipped(
    client: AsyncClient, db_session, test_user, auth_headers
):
    item_ids = await _items(db_session, test_user.id, wash_interval=2)
    older = _today() - timedelta(days=10)
    logged = await client.post(
        f"/api/v1/items/{item_ids[0]}/wear",
        json={"worn_at": older.isoformat()},
        headers=auth_headers,
    )
    assert logged.status_code == 200
    await db_session.commit()
    before = await _counters(db_session, item_ids)
    assert before[item_ids[0]] == (1, older, 1, False)
    assert before[item_ids[1]] == (0, None, 0, False)

    outfit_id = await _suggestion(db_session, test_user.id, item_ids)
    await _wear(client, auth_headers, outfit_id, rating=4, comment="nice")
    worn = await _counters(db_session, item_ids)
    assert worn[item_ids[0]] == (2, _today(), 2, True)
    assert worn[item_ids[1]] == (1, _today(), 1, False)

    response = await _undo(client, auth_headers, outfit_id)

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == str(outfit_id)
    assert body["status"] == "skipped"
    assert len(body["items"]) == 3
    assert body["feedback"]["worn_at"] is None
    assert body["feedback"]["actually_worn"] is None
    assert body["feedback"]["rating"] == 4
    assert body["feedback"]["comment"] == "nice"
    assert await _counters(db_session, item_ids) == before
    assert await _history(db_session, outfit_id) == []
    accepted = await db_session.scalar(
        select(UserFeedback.accepted).where(UserFeedback.outfit_id == outfit_id)
    )
    assert accepted is None


@pytest.mark.asyncio
async def test_undo_works_on_a_hand_picked_outfit(
    client: AsyncClient, db_session, test_user, auth_headers
):
    item_ids = await _items(db_session, test_user.id)
    before = await _counters(db_session, item_ids)
    created = await client.post(
        "/api/v1/outfits/studio",
        json={
            "items": [str(item_id) for item_id in item_ids],
            "occasion": "casual",
            "scheduled_for": _today().isoformat(),
            "mark_worn": True,
        },
        headers=auth_headers,
    )
    assert created.status_code == 201

    response = await _undo(client, auth_headers, created.json()["id"])

    assert response.status_code == 200
    assert response.json()["status"] == "skipped"
    assert await _counters(db_session, item_ids) == before


@pytest.mark.asyncio
async def test_undo_keeps_a_look_the_user_named(
    client: AsyncClient, db_session, test_user, auth_headers
):
    item_ids = await _items(db_session, test_user.id)
    created = await client.post(
        "/api/v1/outfits/studio",
        json={
            "items": [str(item_id) for item_id in item_ids],
            "occasion": "casual",
            "name": "Sunday lunch",
            "scheduled_for": _today().isoformat(),
            "mark_worn": True,
        },
        headers=auth_headers,
    )
    assert created.status_code == 201

    response = await _undo(client, auth_headers, created.json()["id"])

    # Skipped outfits are hidden from the Outfit list, and this is the only copy of the look.
    assert response.json()["status"] == "pending"
    assert response.json()["feedback"]["worn_at"] is None


@pytest.mark.asyncio
async def test_a_second_undo_changes_nothing(
    client: AsyncClient, db_session, test_user, auth_headers
):
    item_ids = await _items(db_session, test_user.id)
    first = await _suggestion(db_session, test_user.id, item_ids)
    second = await _suggestion(db_session, test_user.id, item_ids)
    await _wear(client, auth_headers, first)
    await _wear(client, auth_headers, second)

    responses = [await _undo(client, auth_headers, second) for _ in range(2)]

    assert [response.status_code for response in responses] == [200, 200]
    assert responses[0].json() == responses[1].json()
    counters = await _counters(db_session, item_ids)
    assert {values[:2] for values in counters.values()} == {(1, _today())}
    assert len(await _history(db_session, first)) == 3


@pytest.mark.asyncio
async def test_an_outfit_never_worn_is_returned_unchanged(
    client: AsyncClient, db_session, test_user, auth_headers
):
    item_ids = await _items(db_session, test_user.id)
    outfit_id = await _suggestion(db_session, test_user.id, item_ids)

    response = await _undo(client, auth_headers, outfit_id)

    assert response.status_code == 200
    assert response.json()["status"] == "pending"
    assert {v[0] for v in (await _counters(db_session, item_ids)).values()} == {0}


@pytest.mark.asyncio
async def test_a_double_tap_subtracts_once(
    client: AsyncClient, db_session, session_maker, test_user, auth_headers
):
    item_ids = await _items(db_session, test_user.id)
    first = await _suggestion(db_session, test_user.id, item_ids)
    second = await _suggestion(db_session, test_user.id, item_ids)
    await _wear(client, auth_headers, first)
    await _wear(client, auth_headers, second)
    await db_session.commit()

    async def tap():
        async with session_maker() as session:
            user = await session.get(User, test_user.id)
            return (await undo_wear_today(session, user, second)).status

    assert await asyncio.gather(tap(), tap()) == [OutfitStatus.skipped, OutfitStatus.skipped]
    assert {v[0] for v in (await _counters(db_session, item_ids)).values()} == {1}


@pytest.mark.asyncio
async def test_wash_tracking_only_moves_for_pieces_not_washed_since(
    client: AsyncClient, db_session, test_user, auth_headers
):
    item_ids = await _items(db_session, test_user.id, wash_interval=1)
    washed_after, washed_before, never_washed = item_ids

    async def wash(item_id):
        response = await client.post(f"/api/v1/items/{item_id}/wash", json={}, headers=auth_headers)
        assert response.status_code == 200
        await db_session.commit()

    earlier = await client.post(
        f"/api/v1/items/{washed_before}/wear", json={}, headers=auth_headers
    )
    assert earlier.status_code == 200
    await db_session.commit()
    await wash(washed_before)

    outfit_id = await _suggestion(db_session, test_user.id, item_ids)
    await _wear(client, auth_headers, outfit_id)
    await wash(washed_after)
    # A wear after the wash must survive the undo.
    again = await client.post(f"/api/v1/items/{washed_after}/wear", json={}, headers=auth_headers)
    assert again.status_code == 200
    await db_session.commit()

    assert (await _undo(client, auth_headers, outfit_id)).status_code == 200

    counters = await _counters(db_session, item_ids)
    assert counters[washed_after] == (1, _today(), 1, True)
    assert counters[washed_before] == (1, _today(), 0, False)
    assert counters[never_washed] == (0, None, 0, False)


@pytest.mark.asyncio
async def test_yesterdays_wear_cannot_be_undone(
    client: AsyncClient, db_session, test_user, auth_headers
):
    item_ids = await _items(db_session, test_user.id)
    created = await client.post(
        "/api/v1/outfits/studio",
        json={
            "items": [str(item_id) for item_id in item_ids],
            "occasion": "casual",
            "scheduled_for": (_today() - timedelta(days=1)).isoformat(),
            "mark_worn": True,
        },
        headers=auth_headers,
    )
    outfit_id = created.json()["id"]
    before = await _counters(db_session, item_ids)

    response = await _undo(client, auth_headers, outfit_id)

    assert response.status_code == 409
    assert response.json()["detail"]["error_code"] == "WEAR_NOT_TODAY"
    assert await _counters(db_session, item_ids) == before
    assert len(await _history(db_session, outfit_id)) == 3


@pytest.mark.asyncio
async def test_unknown_and_foreign_outfits_are_not_found(
    client: AsyncClient, db_session, test_user, auth_headers
):
    unique_id = uuid4()
    other = User(
        id=unique_id,
        external_id=f"other-{unique_id}",
        email=f"other-{unique_id}@example.com",
        display_name="Other",
        timezone="UTC",
        is_active=True,
    )
    await add_users_with_identities(db_session, other)
    foreign = await _suggestion(db_session, other.id, await _items(db_session, other.id))
    db_session.add(UserFeedback(outfit_id=foreign, accepted=True, worn_at=_today()))
    await db_session.commit()

    for outfit_id in (uuid4(), foreign):
        response = await _undo(client, auth_headers, outfit_id)
        assert response.status_code == 404
        assert response.json()["detail"]["error_code"] == "OUTFIT_NOT_FOUND"

    worn_at = await db_session.scalar(
        select(UserFeedback.worn_at).where(UserFeedback.outfit_id == foreign)
    )
    assert worn_at == _today()


@pytest.mark.asyncio
async def test_wearing_it_again_after_an_undo_counts_once(
    client: AsyncClient, db_session, test_user, auth_headers
):
    item_ids = await _items(db_session, test_user.id)
    outfit_id = await _suggestion(db_session, test_user.id, item_ids)
    await _wear(client, auth_headers, outfit_id)
    assert (await _undo(client, auth_headers, outfit_id)).status_code == 200

    await _wear(client, auth_headers, outfit_id)

    counters = await _counters(db_session, item_ids)
    assert {values[:3] for values in counters.values()} == {(1, _today(), 1)}
    assert sorted(await _history(db_session, outfit_id)) == sorted(item_ids)
    outfit = await client.get(f"/api/v1/outfits/{outfit_id}", headers=auth_headers)
    assert outfit.json()["status"] == "accepted"
    assert outfit.json()["feedback"]["worn_at"] == _today().isoformat()


@pytest.mark.asyncio
async def test_learning_forgets_only_the_undone_wear(
    client: AsyncClient, db_session, test_user, auth_headers
):
    item_ids = await _items(db_session, test_user.id)
    kept = await _suggestion(db_session, test_user.id, item_ids)
    undone = await _suggestion(db_session, test_user.id, item_ids)
    learned = (
        select(ItemPairScore.times_paired, ItemPairScore.times_accepted, ItemPairScore.wear_bonus)
        .where(ItemPairScore.user_id == test_user.id)
        .order_by(ItemPairScore.item1_id, ItemPairScore.item2_id)
    )
    feedback_count = select(UserLearningProfile.feedback_count).where(
        UserLearningProfile.user_id == test_user.id
    )
    await _wear(client, auth_headers, kept)
    before = (await db_session.execute(learned)).all()
    await _wear(client, auth_headers, undone)
    assert (await db_session.execute(learned)).all() != before
    assert await db_session.scalar(feedback_count) == 2

    assert (await _undo(client, auth_headers, undone)).status_code == 200

    assert (await db_session.execute(learned)).all() == before
    assert await db_session.scalar(feedback_count) == 1
    performance = await db_session.execute(
        select(OutfitPerformance.wear_score, OutfitPerformance.acceptance_score).where(
            OutfitPerformance.outfit_id == undone
        )
    )
    assert performance.one() == (None, None)


@pytest.mark.asyncio
async def test_learning_is_empty_again_when_the_only_wear_is_undone(
    client: AsyncClient, db_session, test_user, auth_headers
):
    item_ids = await _items(db_session, test_user.id)
    outfit_id = await _suggestion(db_session, test_user.id, item_ids)
    await _wear(client, auth_headers, outfit_id)

    assert (await _undo(client, auth_headers, outfit_id)).status_code == 200

    pairs = await db_session.execute(
        select(ItemPairScore.item1_id).where(ItemPairScore.user_id == test_user.id)
    )
    assert pairs.all() == []
    learning = await client.get("/api/v1/learning", headers=auth_headers)
    assert learning.status_code == 200
    profile = learning.json()["profile"]
    assert profile["has_learning_data"] is False
    assert profile["feedback_count"] == 0
    assert profile["color_preferences"] == []


@pytest.mark.asyncio
async def test_a_learning_failure_does_not_fail_the_undo(
    client: AsyncClient, db_session, test_user, auth_headers, monkeypatch
):
    item_ids = await _items(db_session, test_user.id)
    outfit_id = await _suggestion(db_session, test_user.id, item_ids)
    await _wear(client, auth_headers, outfit_id)

    async def broken(self, *_args):
        await self.db.execute(text("SELECT 1 / 0"))

    monkeypatch.setattr(LearningService, "process_feedback", broken)

    response = await _undo(client, auth_headers, outfit_id)

    assert response.status_code == 200
    assert response.json()["status"] == "skipped"
    assert {v[0] for v in (await _counters(db_session, item_ids)).values()} == {0}
