"""Migration 079 clears seeded placeholder proof and nothing else."""

import importlib.util
import json
from pathlib import Path
from types import ModuleType

import pytest

pytestmark = pytest.mark.unit

_BACKEND = Path(__file__).resolve().parents[2]
_MIGRATION = (
    _BACKEND
    / "migrations/versions/20261231_000000_079_remove_unconfirmed_cms_claims.py"
)
_CHANGES = json.loads(
    (_BACKEND / "migrations/data/079_unconfirmed_cms_claims.json").read_text(
        encoding="utf-8"
    )
)
_CONTENT_CHANGES = [c for c in _CHANGES if c["column"] == "content_json"]


@pytest.fixture(scope="module")
def migration() -> ModuleType:
    spec = importlib.util.spec_from_file_location("migration_079", _MIGRATION)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize(
    "change", _CONTENT_CHANGES, ids=lambda c: f"{c['slug']}-{c['key']}"
)
def test_removes_the_placeholder_and_restores_it(
    migration: ModuleType, change: dict
) -> None:
    original = {"content_json": {"kept": 1, change["key"]: change["old"]}}
    values = dict(original)

    migration._replace(values, change, change["old"], change["new"])
    assert values["content_json"].get(change["key"]) == change["new"]
    assert values["content_json"]["kept"] == 1

    migration._replace(values, change, change["new"], change["old"])
    assert values == original


@pytest.mark.parametrize("content", [None, {}, {"team": [{"name": "A real person"}]}])
def test_leaves_edited_or_missing_content_alone(
    migration: ModuleType, content: dict | None
) -> None:
    change = next(
        c for c in _CONTENT_CHANGES if (c["slug"], c["key"]) == ("about", "team")
    )
    values = {"content_json": content}
    migration._replace(values, change, change["old"], change["new"])
    assert values == {"content_json": content}


def test_the_seed_no_longer_publishes_the_placeholders() -> None:
    seed = {
        page["slug"]: page
        for page in json.loads(
            (_BACKEND / "scripts/data/marketing_seed.json").read_text(encoding="utf-8")
        )
    }
    for change in _CHANGES:
        page = seed[change["slug"]]
        if change["column"] == "content_json":
            assert page["content_json"].get(change["key"]) == change["new"]
        else:
            assert page[change["column"]] == change["new"]
