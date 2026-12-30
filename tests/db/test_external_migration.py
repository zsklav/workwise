from alembic import command
from alembic.config import Config
from sqlalchemy import text

from workwise.core.paths import ROOT_DIR


def test_external_migration_preserves_business_rows_and_adds_private_table(db_connection):
    config = Config(str(ROOT_DIR / "alembic.ini"))
    config.attributes["connection"] = db_connection
    command.downgrade(config, "0015")
    db_connection.execute(text("INSERT INTO users(username,password_hash) VALUES ('external_migration','fixture')"))
    before = list(db_connection.execute(text("SELECT id,username,password_hash FROM users ORDER BY id")))
    command.upgrade(config, "head")
    assert list(db_connection.execute(text("SELECT id,username,password_hash FROM users ORDER BY id"))) == before
    assert db_connection.scalar(text("SELECT count(*) FROM external_applications")) == 0
    command.downgrade(config, "0015")
    assert list(db_connection.execute(text("SELECT id,username,password_hash FROM users ORDER BY id"))) == before
    command.upgrade(config, "head")
