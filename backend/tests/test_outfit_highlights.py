"""The AI sometimes nests each highlight in its own list: one such outfit must not break the rest."""

from datetime import UTC, datetime
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.models.outfit import Outfit, OutfitSource, OutfitStatus
from app.services.notification_service import NotificationDispatcher

NESTED = [["Navy and cream balance"], ["Wool keeps you warm"]]
FLAT = ["Navy and cream balance", "Wool keeps you warm"]


async def _outfit(db_session, user_id, highlights, source=OutfitSource.on_demand):
    outfit = Outfit(
        id=uuid4(),
        user_id=user_id,
        occasion="casual",
        scheduled_for=datetime.now(UTC).date(),
        source=source,
        status=OutfitStatus.pending,
        ai_raw_response={"headline": "Navy coat", "highlights": highlights},
    )
    db_session.add(outfit)
    await db_session.commit()
    return outfit


async def _listed_highlights(client, auth_headers, path, key):
    response = await client.get(path, headers=auth_headers)
    assert response.status_code == 200, response.text
    return {row["id"]: row["highlights"] for row in response.json()[key]}


@pytest.mark.asyncio
async def test_nested_highlights_do_not_break_the_outfit_list(
    client, db_session, test_user, auth_headers
):
    nested = await _outfit(db_session, test_user.id, NESTED)
    regular = await _outfit(db_session, test_user.id, FLAT)

    listed = await _listed_highlights(client, auth_headers, "/api/v1/outfits", "outfits")

    assert listed == {str(nested.id): FLAT, str(regular.id): FLAT}


@pytest.mark.asyncio
async def test_nested_highlights_do_not_break_the_pairing_list(
    client, db_session, test_user, auth_headers
):
    pairing = await _outfit(db_session, test_user.id, NESTED, source=OutfitSource.pairing)

    listed = await _listed_highlights(client, auth_headers, "/api/v1/pairings", "pairings")

    assert listed == {str(pairing.id): FLAT}


@pytest.mark.parametrize(
    ("highlights", "expected"),
    [
        (
            ["Kept", None, 3, {"text": "no"}, "", "  ", [["Deep"], "Shallow"]],
            ["Kept", "Deep", "Shallow"],
        ),
        ([[], [None]], None),
        ("not a list", None),
        (None, None),
    ],
)
@pytest.mark.asyncio
async def test_only_non_empty_texts_are_listed(
    client, db_session, test_user, auth_headers, highlights, expected
):
    outfit = await _outfit(db_session, test_user.id, highlights)

    listed = await _listed_highlights(client, auth_headers, "/api/v1/outfits", "outfits")

    assert listed == {str(outfit.id): expected}


def test_notification_shows_nested_highlights_as_plain_text():
    outfit = SimpleNamespace(
        id=uuid4(),
        occasion="casual",
        scheduled_for=datetime.now(UTC).date(),
        weather_data=None,
        reasoning="Navy coat",
        style_notes=None,
        ai_raw_response={"highlights": NESTED},
    )
    user = SimpleNamespace(display_name="Sam", timezone="UTC")

    message = NotificationDispatcher(None)._build_outfit_message(outfit, user)

    assert message.highlights == FLAT
    assert "[" not in message.body
