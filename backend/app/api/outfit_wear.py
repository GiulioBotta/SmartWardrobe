"""The fork's undo for a wear logged today; logging it is POST /outfits/{id}/feedback."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

from app.api.outfits import OutfitResponse, fetch_wore_instead_items_map, outfit_to_response
from app.database import DbSession
from app.models.user import User
from app.services.wear_undo_service import WearNotTodayError, undo_wear_today
from app.utils.auth import get_current_user

router = APIRouter(prefix="/outfits", tags=["Outfits"])


@router.delete("/{outfit_id}/wear", response_model=OutfitResponse)
async def undo_outfit_wear(
    outfit_id: UUID,
    db: DbSession,
    current_user: Annotated[User, Depends(get_current_user)],
) -> OutfitResponse:
    try:
        outfit = await undo_wear_today(db, current_user, outfit_id)
    except LookupError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error_code": "OUTFIT_NOT_FOUND", "message": "Outfit not found"},
        ) from None
    except WearNotTodayError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "error_code": "WEAR_NOT_TODAY",
                "message": "Only an outfit worn today can be undone",
            },
        ) from None
    return outfit_to_response(
        outfit, await fetch_wore_instead_items_map(db, [outfit], user_id=outfit.user_id)
    )
