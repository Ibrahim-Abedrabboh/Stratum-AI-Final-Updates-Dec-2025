"""remove_unconfirmed_cms_claims: clear placeholder proof from the public pages

``scripts/seed_marketing_pages.py`` published placeholder customers, quotes,
people, results and uptime figures as CMS pages, and the public site renders
the CMS copy. This removes them from the About, Case Studies, Status, Resources
and Customer Data Platform pages.

Production safety: touches ``cms_pages`` only, at most one row per page. A value
changes only while it still equals the seeded placeholder exactly, so anything
an editor has written since stays. Unseeded databases have nothing to change.

Rollback: downgrade puts each placeholder back where its replacement is
unchanged. The originals are in ``migrations/data/079_unconfirmed_cms_claims.json``.

Revision ID: 079_remove_unconfirmed_cms_claims
Revises: 078_tenant_ga4_connections
Create Date: 2026-12-31
"""

import json
from pathlib import Path
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "079_remove_unconfirmed_cms_claims"
down_revision = "078_tenant_ga4_connections"
branch_labels = None
depends_on = None

_DATA_FILE = Path(__file__).parent.parent / "data" / "079_unconfirmed_cms_claims.json"

_pages = sa.table(
    "cms_pages",
    sa.column("slug", sa.String),
    sa.column("meta_title", sa.String),
    sa.column("meta_description", sa.String),
    sa.column("content_json", postgresql.JSONB),
)


def _replace(
    values: dict[str, Any], change: dict[str, Any], old: Any, new: Any
) -> None:
    """Swap ``old`` for ``new`` in place. ``None`` stands for a missing JSON key."""
    if change["column"] != "content_json":
        if values[change["column"]] == old:
            values[change["column"]] = new
        return
    content = values["content_json"]
    if not isinstance(content, dict) or content.get(change["key"]) != old:
        return
    content = dict(content)
    if new is None:
        content.pop(change["key"], None)
    else:
        content[change["key"]] = new
    values["content_json"] = content


def _apply(source: str, target: str) -> None:
    changes = json.loads(_DATA_FILE.read_text(encoding="utf-8"))
    bind = op.get_bind()
    for slug in dict.fromkeys(change["slug"] for change in changes):
        row = (
            bind.execute(
                sa.select(_pages).where(_pages.c.slug == slug).with_for_update()
            )
            .mappings()
            .first()
        )
        if row is None:
            continue
        before = {key: value for key, value in row.items() if key != "slug"}
        after = dict(before)
        for change in changes:
            if change["slug"] == slug:
                _replace(after, change, change[source], change[target])
        if after != before:
            bind.execute(sa.update(_pages).where(_pages.c.slug == slug).values(**after))


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    _apply("old", "new")


def downgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    _apply("new", "old")
