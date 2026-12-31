"""add_glossary_terms: add the old static page's terms to the CMS glossary

The public ``/glossary`` page renders the CMS copy, so terms added to the code
alone never appear. This adds the 28 terms that only ``public/glossary.html``
had, before the website release that removes that file.

Production safety: touches one row of ``cms_pages``. The content changes only
while it still equals the seeded glossary exactly, so anything an editor has
written since stays. Unseeded databases have nothing to change.

Rollback: downgrade restores the previous terms where they are unchanged. Both
versions are in ``migrations/data/080_glossary_terms.json``.

Revision ID: 080_add_glossary_terms
Revises: 079_remove_unconfirmed_cms_claims
Create Date: 2026-12-31
"""

import json
from pathlib import Path
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "080_add_glossary_terms"
down_revision = "079_remove_unconfirmed_cms_claims"
branch_labels = None
depends_on = None

_DATA_FILE = Path(__file__).parent.parent / "data" / "080_glossary_terms.json"

_pages = sa.table(
    "cms_pages",
    sa.column("slug", sa.String),
    sa.column("content_json", postgresql.JSONB),
)
_is_glossary = _pages.c.slug == "glossary"


def _swap(
    content: Any, old: list[dict[str, Any]], new: list[dict[str, Any]]
) -> dict[str, Any] | None:
    """Return the content with ``new`` categories, or None if they are not ``old``."""
    if not isinstance(content, dict) or content.get("categories") != old:
        return None
    return {**content, "categories": new}


def _apply(source: str, target: str) -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    data = json.loads(_DATA_FILE.read_text(encoding="utf-8"))
    bind = op.get_bind()
    content = bind.execute(
        sa.select(_pages.c.content_json).where(_is_glossary).with_for_update()
    ).scalar_one_or_none()
    updated = _swap(content, data[source], data[target])
    if updated is not None:
        bind.execute(sa.update(_pages).where(_is_glossary).values(content_json=updated))


def upgrade() -> None:
    _apply("old", "new")


def downgrade() -> None:
    _apply("new", "old")
