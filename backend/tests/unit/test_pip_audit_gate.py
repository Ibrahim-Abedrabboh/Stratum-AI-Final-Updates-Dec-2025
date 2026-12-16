# =============================================================================
# Stratum AI - pip-audit waiver gate (B-003)
# =============================================================================
"""A waiver is a decision with a reason and an expiry, not a mute button.

The backend mirror of frontend/scripts/audit-gate.mjs: an active waiver adds
`--ignore-vuln <id>` to pip-audit; an expired one fails the gate so it gets
re-reviewed. Malformed entries fail closed.
"""

import importlib.util
import json
from datetime import date
from pathlib import Path

import pytest

pytestmark = pytest.mark.unit

_SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "pip_audit_gate.py"


def _gate():
    spec = importlib.util.spec_from_file_location("pip_audit_gate", _SCRIPT)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def _waiver(**overrides):
    entry = {
        "id": "PYSEC-2026-0001",
        "package": "examplepkg",
        "expires": "2027-01-15",
        "reason": "Not reachable: the package is installed but never imported.",
    }
    entry.update(overrides)
    return entry


def test_active_waiver_becomes_ignore_flag():
    ignore, problems = _gate().evaluate_waivers([_waiver()], today=date(2026, 12, 16))

    assert ignore == ["PYSEC-2026-0001"]
    assert problems == []


def test_expired_waiver_is_a_problem_and_not_ignored():
    ignore, problems = _gate().evaluate_waivers([_waiver()], today=date(2027, 1, 16))

    assert ignore == []
    assert any("expired" in p for p in problems)


def test_expiry_day_itself_is_still_active():
    ignore, _ = _gate().evaluate_waivers([_waiver()], today=date(2027, 1, 15))
    assert ignore == ["PYSEC-2026-0001"]


@pytest.mark.parametrize("missing", ["id", "package", "expires", "reason"])
def test_malformed_waiver_fails_closed(missing):
    entry = _waiver()
    entry.pop(missing)

    ignore, problems = _gate().evaluate_waivers([entry], today=date(2026, 12, 16))

    assert ignore == []
    assert problems


def test_unparseable_expiry_fails_closed():
    ignore, problems = _gate().evaluate_waivers(
        [_waiver(expires="next month")], today=date(2026, 12, 16)
    )
    assert ignore == []
    assert problems


def test_repository_waiver_file_is_valid_today():
    """The committed waivers must parse and carry a reason of substance."""
    path = Path(__file__).resolve().parents[2] / ".pip-audit-waivers.json"
    waivers = json.loads(path.read_text())["waivers"]

    for waiver in waivers:
        assert len(waiver["reason"]) >= 80, waiver["id"]
        date.fromisoformat(waiver["expires"])
