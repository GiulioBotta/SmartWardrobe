"""Fork: the user's garments without their background (GARMENT_CUTOUTS_ENABLED).

One map for the whole wardrobe instead of a field on every response that carries an item.
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select

from app.config import get_settings
from app.database import DbSession
from app.models.cutout import ItemCutout
from app.models.item import ClothingItem
from app.models.user import User
from app.utils.auth import get_current_user
from app.utils.signed_urls import sign_image_url


def _require_enabled() -> None:
    if not get_settings().garment_cutouts_enabled:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")


router = APIRouter(
    prefix="/item-cutouts", tags=["Item cutouts"], dependencies=[Depends(_require_enabled)]
)

CurrentUser = Annotated[User, Depends(get_current_user)]


class CutoutOut(BaseModel):
    url: str
    use_photo: bool


class CutoutList(BaseModel):
    cutouts: dict[UUID, CutoutOut]


class CutoutPatch(BaseModel):
    use_photo: bool


@router.get("", response_model=CutoutList)
async def list_cutouts(db: DbSession, current_user: CurrentUser) -> CutoutList:
    rows = await db.execute(
        select(ItemCutout)
        .join(ClothingItem, ClothingItem.id == ItemCutout.item_id)
        .where(ClothingItem.user_id == current_user.id, ItemCutout.path.is_not(None))
    )
    return CutoutList(
        cutouts={
            c.item_id: CutoutOut(url=sign_image_url(c.path), use_photo=c.use_photo)
            for c in rows.scalars()
        }
    )


@router.patch("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def choose_picture(
    item_id: UUID, data: CutoutPatch, db: DbSession, current_user: CurrentUser
) -> None:
    cutout = await db.scalar(
        select(ItemCutout)
        .join(ClothingItem, ClothingItem.id == ItemCutout.item_id)
        .where(ItemCutout.item_id == item_id, ClothingItem.user_id == current_user.id)
    )
    if cutout is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cutout not found")
    cutout.use_photo = data.use_photo
    await db.commit()
