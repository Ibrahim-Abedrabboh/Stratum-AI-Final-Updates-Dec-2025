#!/usr/bin/env python3
"""pip-audit gate with expiring, reasoned waivers.

Backend mirror of ``frontend/scripts/audit-gate.mjs``. A waiver is a decision
with a reason and an expiry, not a mute button:

- every active waiver in ``.pip-audit-waivers.json`` becomes ``--ignore-vuln``;
- an expired or malformed waiver fails the gate before pip-audit runs, so it
  gets re-reviewed instead of quietly accumulating;
- everything else is passed to ``pip-audit --strict --desc on`` unchanged.

Usage (from backend/): ``python scripts/pip_audit_gate.py``
"""

from __future__ import annotations

import json
import subprocess  # nosec B404 - runs the fixed pip-audit command only
import sys
from datetime import date
from pathlib import Path
from typing import Any

WAIVERS_FILE = Path(__file__).resolve().parents[1] / ".pip-audit-waivers.json"
REQUIRED_FIELDS = ("id", "package", "expires", "reason")


def evaluate_waivers(
    waivers: list[dict[str, Any]], today: date
) -> tuple[list[str], list[str]]:
    """Return (ids to ignore, problems). Any problem must fail the gate."""
    ignore: list[str] = []
    problems: list[str] = []
    for index, waiver in enumerate(waivers):
        missing = [field for field in REQUIRED_FIELDS if not waiver.get(field)]
        if missing:
            problems.append(f"waiver #{index} is missing {', '.join(missing)}")
            continue
        try:
            expires = date.fromisoformat(str(waiver["expires"]))
        except ValueError:
            problems.append(f"{waiver['id']}: unparseable expiry {waiver['expires']!r}")
            continue
        if today > expires:
            problems.append(
                f"{waiver['id']} ({waiver['package']}) waiver expired on {expires}; "
                "re-review it or upgrade the package"
            )
            continue
        ignore.append(str(waiver["id"]))
    return ignore, problems


def main() -> int:
    waivers = json.loads(WAIVERS_FILE.read_text())["waivers"]
    ignore, problems = evaluate_waivers(waivers, date.today())
    for problem in problems:
        print(f"::error::pip-audit waiver: {problem}")
    if problems:
        return 1

    for waiver_id in ignore:
        print(f"pip-audit waiver active: {waiver_id}")
    command = ["pip-audit", "--strict", "--desc", "on"]
    for waiver_id in ignore:
        command += ["--ignore-vuln", waiver_id]
    return subprocess.call(command)  # nosec B603 - fixed argv, no shell


if __name__ == "__main__":
    sys.exit(main())
