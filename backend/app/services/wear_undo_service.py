"""Undoing a wear logged today: the reverse of ItemService.record_wears for one outfit."""

import logging
from collections import defaultdict
from datetime import datetime
from uuid import UUID

from sqlalchemy import and_, delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.item import ClothingItem, ItemHistory, WashHistory
from app.models.learning import UserLearningProfile
from app.models.outfit import (
    FamilyOutfitRating,
    Outfit,
    OutfitItem,
    OutfitSource,
    OutfitStatus,
    UserFeedback,
)
from app.models.user import User
from app.services.learning_service import _HAS_PROFILE_SIGNAL, LearningService
from app.utils.garment_vocabulary import DEFAULT_WASH_INTERVALS
from app.utils.timezone import get_user_today

logger = logging.getLogger(__name__)


class WearNotTodayError(ValueError):
    pass


async def undo_wear_today(db: AsyncSession, user: User, outfit_id: UUID) -> Outfit:
    # Read up front: a rollback after a learning failure expires the user.
    user_id, user_today = user.id, get_user_today(user)

    outfit = await db.scalar(
        select(Outfit).where(and_(Outfit.id == outfit_id, Outfit.user_id == user_id))
    )
    if outfit is None:
        raise LookupError("outfit not found")

    # The lock makes a double tap wait, then find nothing left to undo.
    feedback = await db.scalar(
        select(UserFeedback)
        .where(UserFeedback.outfit_id == outfit_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if feedback is not None and feedback.worn_at is not None:
        if feedback.worn_at != user_today:
            raise WearNotTodayError("only a wear logged today can be undone")

        await _remove_wears(db, outfit_id)
        feedback.worn_at = None
        feedback.actually_worn = None
        feedback.accepted = None
        outfit.status = OutfitStatus.pending if _is_own_look(outfit) else OutfitStatus.skipped
        await db.commit()
        await _relearn_safely(db, outfit_id, user_id)

    return await _load_outfit(db, outfit_id)


def _is_own_look(outfit: Outfit) -> bool:
    # Skipped outfits are hidden from the lists. A look the user built and named has no other
    # copy, unlike a proposal, pieces picked for the day, or a saved look worn again (a clone).
    return (
        outfit.source == OutfitSource.manual
        and bool(outfit.name)
        and outfit.cloned_from_outfit_id is None
    )


async def _remove_wears(db: AsyncSession, outfit_id: UUID) -> None:
    removed = await db.execute(
        delete(ItemHistory)
        .where(ItemHistory.outfit_id == outfit_id)
        .returning(ItemHistory.item_id, ItemHistory.created_at)
    )
    logged_at: dict[UUID, list[datetime]] = defaultdict(list)
    for item_id, created_at in removed.all():
        logged_at[item_id].append(created_at)

    # Locked in a fixed order, so that two undos sharing pieces cannot deadlock.
    items = await db.execute(
        select(ClothingItem.id, ClothingItem.type, ClothingItem.wash_interval)
        .where(ClothingItem.id.in_(logged_at))
        .order_by(ClothingItem.id)
        .with_for_update()
    )
    for item_id, item_type, wash_interval in items.all():
        last_washed = await db.scalar(
            select(func.max(WashHistory.created_at)).where(WashHistory.item_id == item_id)
        )
        # A wash logged after the wear already reset the tracking, so that wear is not in it.
        unwashed = sum(
            last_washed is None or last_washed <= created_at for created_at in logged_at[item_id]
        )
        values = {
            "wear_count": func.greatest(ClothingItem.wear_count - len(logged_at[item_id]), 0),
            "last_worn_at": select(func.max(ItemHistory.worn_at))
            .where(ItemHistory.item_id == item_id)
            .scalar_subquery(),
        }
        if unwashed:
            interval = (
                wash_interval
                if wash_interval is not None
                else DEFAULT_WASH_INTERVALS.get(item_type, 3)
            )
            wears_since_wash = func.greatest(ClothingItem.wears_since_wash - unwashed, 0)
            values["wears_since_wash"] = wears_since_wash
            values["needs_wash"] = wears_since_wash >= interval
        await db.execute(
            update(ClothingItem)
            .where(ClothingItem.id == item_id)
            .values(values)
            .execution_options(synchronize_session=False)
        )


async def _relearn_safely(db: AsyncSession, outfit_id: UUID, user_id: UUID) -> None:
    try:
        await LearningService(db).process_feedback(outfit_id, user_id)
        # The profile is not recomputed once no outfit carries a signal, so it would keep what the
        # undone wear taught. Without a row, readers fall back to "nothing learned yet".
        has_signal = await db.scalar(
            select(Outfit.id).where(Outfit.user_id == user_id, _HAS_PROFILE_SIGNAL).limit(1)
        )
        if has_signal is None:
            await db.execute(
                delete(UserLearningProfile).where(UserLearningProfile.user_id == user_id)
            )
            await db.commit()
    except Exception as e:
        logger.exception("learning process_feedback failed for outfit %s: %s", outfit_id, e)
        await db.rollback()


async def _load_outfit(db: AsyncSession, outfit_id: UUID) -> Outfit:
    result = await db.execute(
        select(Outfit)
        .where(Outfit.id == outfit_id)
        .options(
            selectinload(Outfit.items).selectinload(OutfitItem.item),
            selectinload(Outfit.feedback),
            selectinload(Outfit.family_ratings).selectinload(FamilyOutfitRating.user),
        )
        .execution_options(populate_existing=True)
    )
    return result.scalar_one()
