"""Migration 080 adds the moved glossary terms and never overwrites an edit."""

import copy
import importlib.util
import json
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

pytestmark = pytest.mark.unit

_BACKEND = Path(__file__).resolve().parents[2]
_MIGRATION = _BACKEND / "migrations/versions/20261231_120000_080_add_glossary_terms.py"
_DATA = json.loads(
    (_BACKEND / "migrations/data/080_glossary_terms.json").read_text(encoding="utf-8")
)


def _terms(categories: list[dict[str, Any]]) -> dict[str, str]:
    return {t["term"]: t["definition"] for c in categories for t in c["terms"]}


@pytest.fixture(scope="module")
def migration() -> ModuleType:
    spec = importlib.util.spec_from_file_location("migration_080", _MIGRATION)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_only_adds_terms() -> None:
    old, new = _terms(_DATA["old"]), _terms(_DATA["new"])
    assert len(new) - len(old) == 28
    assert {term: new[term] for term in old} == old


def test_adds_the_terms_and_restores_the_original(migration: ModuleType) -> None:
    original = {"kept": 1, "categories": copy.deepcopy(_DATA["old"])}

    updated = migration._swap(original, _DATA["old"], _DATA["new"])
    assert updated == {"kept": 1, "categories": _DATA["new"]}
    assert original["categories"] == _DATA["old"]

    assert migration._swap(updated, _DATA["new"], _DATA["old"]) == original


@pytest.mark.parametrize(
    "content",
    [
        None,
        {},
        {"categories": []},
        {"categories": [*_DATA["old"][1:]]},
        {"categories": _DATA["new"]},
    ],
    ids=["no-content", "no-categories", "emptied", "edited", "already-updated"],
)
def test_leaves_anything_else_alone(
    migration: ModuleType, content: dict[str, Any] | None
) -> None:
    assert migration._swap(content, _DATA["old"], _DATA["new"]) is None


def test_matches_the_seed_for_new_databases() -> None:
    seed = json.loads(
        (_BACKEND / "scripts/data/marketing_seed.json").read_text(encoding="utf-8")
    )
    glossary = next(page for page in seed if page["slug"] == "glossary")
    assert glossary["content_json"]["categories"] == _DATA["new"]
