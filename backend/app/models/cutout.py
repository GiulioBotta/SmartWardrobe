import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class ItemCutout(Base):
    """Fork: a garment's photo without its background.

    A table of its own rather than a column of clothing_items: a write there moves updated_at,
    which would have the item embedded again.
    """

    __tablename__ = "item_cutouts"

    item_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("clothing_items.id", ondelete="CASCADE"),
        primary_key=True,
    )
    # Null when nothing was left after removing the background.
    path: Mapped[str | None] = mapped_column(String(500))
    # The photo file it was cut from, with its time and size: rotating or re-cutting a photo
    # rewrites the file under the same name.
    source: Mapped[str] = mapped_column(String(600), nullable=False)
    # The user prefers the whole photo, because the cutout lost a piece of the garment.
    use_photo: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    checked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
