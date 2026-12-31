from alembic import command
from alembic.config import Config
from sqlalchemy import text

from workwise.core.paths import ROOT_DIR


def test_email_schema_upgrade_preserves_legacy_external_records(db_connection):
    config = Config(str(ROOT_DIR / "alembic.ini"))
    config.attributes["connection"] = db_connection
    command.downgrade(config, "0016")
    owner = db_connection.scalar(text("INSERT INTO users(username,password_hash) VALUES ('email_migration','fixture') RETURNING id"))
    db_connection.execute(text("INSERT INTO external_applications(user_id,identity,company,role,job_url,source,notes) "
                               "VALUES (:owner,'email-legacy','Legacy Studio','Backend','https://example.test/job','manual','Keep this note')"), {"owner": owner})
    query = text("SELECT id,user_id,identity,company,role,job_url,source,status,version,notes,created_at,updated_at FROM external_applications ORDER BY id")
    before = list(db_connection.execute(query))
    command.upgrade(config, "head")
    assert list(db_connection.execute(query)) == before
    assert db_connection.scalar(text("SELECT count(*) FROM email_imports")) == 0
    assert db_connection.scalar(text("SELECT last_email_at FROM external_applications WHERE user_id=:owner"), {"owner": owner}) is None
    command.downgrade(config, "0016")
    assert list(db_connection.execute(query)) == before
    command.upgrade(config, "head")
