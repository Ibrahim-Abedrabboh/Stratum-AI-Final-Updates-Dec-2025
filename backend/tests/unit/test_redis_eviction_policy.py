# =============================================================================
# Stratum AI - Redis must never evict keys silently
# =============================================================================
"""Redis holds session revocations, the token blacklist, webhook replay
markers, the Celery queues and the audit-log queue. With an evicting
``maxmemory-policy`` (the compose files used ``allkeys-lru``) memory pressure
dropped any of them without an error: revoked sessions worked again, a webhook
could be processed twice, queued tasks and audit entries vanished.
"""

from pathlib import Path
from unittest.mock import AsyncMock

import pytest
import redis.exceptions

REPO_ROOT = Path(__file__).resolve().parents[3]


def _compose_files() -> list[Path]:
    files = sorted(REPO_ROOT.glob("docker-compose*.yml"))
    files += sorted(REPO_ROOT.glob("editions/*/docker-compose.yml"))
    return files


def test_compose_files_are_found():
    assert len(_compose_files()) >= 4


@pytest.mark.parametrize("path", _compose_files(), ids=lambda p: p.name)
def test_every_compose_redis_uses_noeviction(path):
    text = path.read_text()
    for line in text.splitlines():
        if "maxmemory-policy" in line:
            assert "--maxmemory-policy noeviction" in line, f"{path}: {line.strip()}"


@pytest.mark.parametrize(
    "info, expected_level",
    [
        ({"maxmemory": 268435456, "maxmemory_policy": "allkeys-lru"}, "error"),
        ({"maxmemory": 268435456, "maxmemory_policy": "volatile-ttl"}, "error"),
        ({"maxmemory": 268435456, "maxmemory_policy": "noeviction"}, None),
        # No memory limit: Redis never evicts, whatever the policy says.
        ({"maxmemory": 0, "maxmemory_policy": "allkeys-lru"}, None),
    ],
    ids=["allkeys-lru", "volatile-ttl", "noeviction", "unlimited"],
)
async def test_startup_check_reports_an_evicting_policy(
    info, expected_level, monkeypatch
):
    from app.core import redis_policy

    logged: list[tuple[str, str]] = []
    for level in ("error", "warning", "info"):
        monkeypatch.setattr(
            redis_policy.logger,
            level,
            lambda event, _lvl=level, **_kw: logged.append((_lvl, event)),
        )

    client = AsyncMock()
    client.info.return_value = info
    policy = await redis_policy.check_redis_eviction_policy(client)

    assert policy == info["maxmemory_policy"]
    client.info.assert_awaited_once_with("memory")
    errors = [event for lvl, event in logged if lvl == "error"]
    if expected_level == "error":
        assert errors == ["redis_eviction_policy_unsafe"]
    else:
        assert errors == []


async def test_startup_check_survives_an_unreachable_redis(monkeypatch):
    from app.core import redis_policy

    client = AsyncMock()
    client.info.side_effect = redis.exceptions.ConnectionError("down")
    assert await redis_policy.check_redis_eviction_policy(client) is None
