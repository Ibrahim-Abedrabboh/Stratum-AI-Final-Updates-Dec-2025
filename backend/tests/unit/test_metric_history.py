"""Only days that had ended for an account when it last synced are complete."""

from datetime import UTC, date, datetime

import pytest

from app.models.trust_layer import SignalHealthStatus
from app.quality.metric_history import last_complete_day
from app.tasks.signal_health_rollup import (
    determine_status,
    generate_actions,
    generate_issues,
)

pytestmark = pytest.mark.unit

ROLLUP_TIME = datetime(2026, 12, 30, 2, 0, tzinfo=UTC)


@pytest.mark.parametrize(
    ("timezone", "expected"),
    [
        ("UTC", date(2026, 12, 29)),
        ("Asia/Amman", date(2026, 12, 29)),
        ("America/Los_Angeles", date(2026, 12, 28)),
        ("not a timezone", date(2026, 12, 28)),
    ],
)
def test_last_complete_day_follows_the_account_timezone(timezone, expected):
    assert last_complete_day(ROLLUP_TIME, timezone) == expected


def test_naive_sync_times_are_utc():
    assert last_complete_day(ROLLUP_TIME.replace(tzinfo=None), "UTC") == date(
        2026, 12, 29
    )


HEALTHY = (95.0, 1.0, 10, 0.1)
ANOMALY = ["Anomaly detected in spend: z-score=9.00"]


def test_anomalies_degrade_an_otherwise_healthy_platform():
    assert determine_status(*HEALTHY) == SignalHealthStatus.OK
    assert determine_status(*HEALTHY, anomalies=ANOMALY) == SignalHealthStatus.DEGRADED


def test_anomalies_never_soften_a_critical_status():
    assert (
        determine_status(None, 1.0, 10, 0.1, anomalies=ANOMALY)
        == SignalHealthStatus.CRITICAL
    )


def test_anomalies_are_explained():
    assert ANOMALY[0] in " ".join(generate_issues(*HEALTHY, anomalies=ANOMALY))
    assert generate_actions(*HEALTHY, "meta", anomalies=ANOMALY)
    assert generate_actions(*HEALTHY, "meta") == []
