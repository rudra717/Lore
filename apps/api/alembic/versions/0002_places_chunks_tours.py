"""create places, content_chunks, tours"""
import sqlalchemy as sa
from alembic import op
from geoalchemy2 import Geography
from pgvector.sqlalchemy import Vector
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "places",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.Text, nullable=False),
        sa.Column("slug", sa.Text, nullable=False, unique=True),
        sa.Column("location", Geography(geometry_type="POINT", srid=4326), nullable=False),
        sa.Column("h3_r7", sa.BigInteger, nullable=False),
        sa.Column("h3_r8", sa.BigInteger, nullable=False),
        sa.Column("h3_r9", sa.BigInteger, nullable=False),
        sa.Column("category", sa.Text),
        sa.Column("importance", sa.Integer, server_default="0"),
        sa.Column("hero_image_url", sa.Text),
        sa.Column("source_refs", JSONB, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("ix_places_h3_r7", "places", ["h3_r7"])
    op.create_index("ix_places_h3_r8", "places", ["h3_r8"])
    op.create_index("ix_places_h3_r9", "places", ["h3_r9"])
    op.create_index("ix_places_location", "places", ["location"], postgresql_using="gist")

    op.create_table(
        "content_chunks",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "place_id",
            UUID(as_uuid=True),
            sa.ForeignKey("places.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("source", sa.String(50), nullable=False),
        sa.Column("source_url", sa.Text, nullable=False),
        sa.Column("text", sa.Text, nullable=False),
        sa.Column("embedding", Vector(1536), nullable=False),
        sa.Column("retrieved_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("ix_content_chunks_place_id", "content_chunks", ["place_id"])
    op.execute(
        "CREATE INDEX ix_content_chunks_embedding ON content_chunks "
        "USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100)"
    )

    op.create_table(
        "tours",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "place_id",
            UUID(as_uuid=True),
            sa.ForeignKey("places.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("persona", sa.String(50), nullable=False),
        sa.Column("language", sa.String(10), nullable=False),
        sa.Column("length_seconds", sa.Integer, nullable=False),
        sa.Column("text", sa.Text, nullable=False),
        sa.Column("audio_url", sa.Text),
        sa.Column("source_refs", JSONB, server_default="[]"),
        sa.Column("generated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("cache_key", sa.Text, nullable=False, unique=True),
        sa.UniqueConstraint(
            "place_id", "persona", "language", "length_seconds", name="uq_tour_variant"
        ),
    )
    op.create_index("ix_tours_place_id", "tours", ["place_id"])


def downgrade() -> None:
    op.drop_table("tours")
    op.drop_table("content_chunks")
    op.drop_table("places")
