"""Private .eml review receipts and an application-level email time watermark."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column("external_applications", sa.Column("last_email_at", sa.DateTime(timezone=True)), schema="public")
    op.create_table("email_imports",
        sa.Column("id", sa.Integer(), sa.Identity(always=True), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("public.users.id", name="fk_email_import_user", ondelete="CASCADE"), nullable=False),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("subject", sa.String(500), nullable=False),
        sa.Column("sender", sa.String(320), nullable=False),
        sa.Column("message_key", sa.String(64)),
        sa.Column("thread_keys", postgresql.JSONB(), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True)),
        sa.Column("preview", sa.Text(), nullable=False),
        sa.Column("extracted_company", sa.String(200)),
        sa.Column("extracted_role", sa.String(200)),
        sa.Column("application_reference", sa.String(120)),
        sa.Column("job_urls", postgresql.JSONB(), nullable=False),
        sa.Column("suggested_status", sa.String(20)),
        sa.Column("warnings", postgresql.JSONB(), nullable=False),
        sa.Column("state", sa.String(20), nullable=False, server_default=sa.text("'pending'")),
        sa.Column("version", sa.Integer(), nullable=False, server_default=sa.text("1")),
        sa.Column("application_id", sa.Integer(), sa.ForeignKey("public.external_applications.id", name="fk_email_import_application", ondelete="SET NULL")),
        sa.Column("before_status", sa.String(20)),
        sa.Column("confirmed_status", sa.String(20)),
        sa.Column("application_version", sa.Integer()),
        sa.Column("confirmed_request", postgresql.JSONB()),
        sa.Column("reviewed_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("user_id", "fingerprint", name="uq_email_import_owner_fingerprint"),
        sa.CheckConstraint("state IN ('pending','confirmed','dismissed')", name="ck_email_import_state"),
        sa.CheckConstraint("version > 0", name="ck_email_import_version_positive"),
        sa.CheckConstraint("suggested_status IS NULL OR suggested_status IN ('saved','applied','assessment','interview','offer','rejected','withdrawn')", name="ck_email_import_suggested_status"),
        sa.CheckConstraint("length(preview) <= 6000", name="ck_email_import_preview_length"),
        schema="public",
    )
    op.create_index("ix_email_import_owner_id", "email_imports", ["user_id", "id"], schema="public")
    op.create_index("ix_email_import_owner_message", "email_imports", ["user_id", "message_key"], schema="public")


def downgrade():
    op.drop_table("email_imports", schema="public")
    op.drop_column("external_applications", "last_email_at", schema="public")
