"""enable required extensions"""
import logging

from alembic import op
from sqlalchemy.exc import DBAPIError

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

log = logging.getLogger("alembic.runtime.migration")


def _try_extension(stmt: str) -> None:
    """h3 + h3_postgis are optional — proximity queries work via h3-py at the
    app layer. Only the custom infra/postgres image ships them; managed
    Postgres (Railway plugin, GHA postgis image) doesn't. Skip if unavailable
    so the migration succeeds on any pg+postgis+vector combo.

    Wrap the attempt in a savepoint so a failed CREATE EXTENSION doesn't
    abort the surrounding migration transaction.
    """
    bind = op.get_bind()
    sp = bind.begin_nested()
    try:
        bind.exec_driver_sql(stmt)
        sp.commit()
    except DBAPIError as e:
        sp.rollback()
        log.warning("skipping optional extension: %s — %s", stmt, e.orig)


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis")
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    _try_extension("CREATE EXTENSION IF NOT EXISTS h3")
    _try_extension("CREATE EXTENSION IF NOT EXISTS h3_postgis")


def downgrade() -> None:
    op.execute("DROP EXTENSION IF EXISTS h3_postgis")
    op.execute("DROP EXTENSION IF EXISTS h3")
    op.execute("DROP EXTENSION IF EXISTS vector")
    op.execute("DROP EXTENSION IF EXISTS postgis")
