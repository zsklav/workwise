"""Private, deduplicated off-platform application tracker."""
from alembic import op
import sqlalchemy as sa

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.create_table("external_applications",
        sa.Column("id", sa.Integer(), sa.Identity(always=True), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("public.users.id", name="fk_external_user", ondelete="CASCADE"), nullable=False),
        sa.Column("identity", sa.String(64), nullable=False),
        sa.Column("company", sa.String(200), nullable=False),
        sa.Column("role", sa.String(200), nullable=False),
        sa.Column("location", sa.String(200)),
        sa.Column("job_url", sa.String(2048), nullable=False),
        sa.Column("source", sa.String(20), nullable=False),
        sa.Column("submission_detected", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("status", sa.String(20), nullable=False, server_default=sa.text("'saved'")),
        sa.Column("applied_on", sa.Date()),
        sa.Column("notes", sa.Text()),
        sa.Column("version", sa.Integer(), nullable=False, server_default=sa.text("1")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("user_id", "identity", name="uq_external_user_identity"),
        sa.CheckConstraint("status IN ('saved','applied','assessment','interview','offer','rejected','withdrawn')", name="ck_external_status"),
        sa.CheckConstraint("source IN ('browser_capture','manual')", name="ck_external_source"),
        sa.CheckConstraint("version > 0", name="ck_external_version_positive"),
        sa.CheckConstraint("length(btrim(company)) > 0 AND length(btrim(role)) > 0", name="ck_external_labels"), schema="public")
    op.create_index("ix_external_user_id_id", "external_applications", ["user_id", "id"], schema="public")


def downgrade():
    op.drop_table("external_applications", schema="public")
