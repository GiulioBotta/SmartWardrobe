"""add item_cutouts for garments without their background

Revision ID: a4c8e2f6b1d3
Revises: e7a1c3d5f9b2
Create Date: 2026-12-24

"""

from collections.abc import Sequence

from alembic import op

revision: str = "a4c8e2f6b1d3"
down_revision: str | None = "e7a1c3d5f9b2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Filled by the image worker (GARMENT_CUTOUTS_ENABLED), existing items included.
    op.execute(
        """
        CREATE TABLE item_cutouts (
            item_id UUID PRIMARY KEY REFERENCES clothing_items(id) ON DELETE CASCADE,
            path VARCHAR(500),
            source VARCHAR(600) NOT NULL,
            use_photo BOOLEAN NOT NULL DEFAULT false,
            checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS item_cutouts")
