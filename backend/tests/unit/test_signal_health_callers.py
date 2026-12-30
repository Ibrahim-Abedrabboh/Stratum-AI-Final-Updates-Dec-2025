# =============================================================================
# Stratum AI - callers of the signal health calculator
# =============================================================================
"""The autopilot runner, TrustGatedAutopilot and data sync passed the calculator arguments
it does not accept, so every call raised TypeError.

Beyond not crashing, both must keep failing closed: estimated match quality,
missing metrics and inactive or old data are not evidence of a healthy signal.
"""

import asyncio
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from app.stratum.core.autopilot import TrustGatedAutopilot
from app.stratum.core.trust_gate import GateDecision
from app.stratum.models import (
    AutomationAction,
    EMQScore,
    EntityStatus,
    PerformanceMetrics,
    Platform,
    UnifiedCampaign,
)
from app.stratum.workers import automation_runner, data_sync

pytestmark = pytest.mark.unit


def _emq(score=9.0, estimated=False):
    return EMQScore(
        platform=Platform.META,
        event_name="Purchase",
        score=score,
        is_estimated=estimated,
    )


def _metrics(days_ago=1.0, **values):
    start = datetime.now(UTC) - timedelta(days=days_ago)
    fields = {"impressions": 1000, "clicks": 50, "spend": 100.0, "conversions": 5}
    fields.update(values)
    return PerformanceMetrics(
        date_start=start, date_end=start + timedelta(days=1), **fields
    )


def _action():
    return AutomationAction(
        platform=Platform.META,
        account_id="act_1",
        entity_type="campaign",
        entity_id="c-1",
        action_type="update_budget",
        parameters={"daily_budget": 120},
    )


def _can_execute(emq_scores, recent_metrics):
    return asyncio.run(
        TrustGatedAutopilot().can_execute(_action(), emq_scores, recent_metrics)
    )


class TestTrustGatedAutopilot:
    def test_passes_on_measured_recent_healthy_data(self):
        allowed, result = _can_execute([_emq(9.0)], [_metrics()])

        assert allowed is True
        assert result.decision == GateDecision.PASS
        assert result.signal_health.emq_score == 90.0

    @pytest.mark.parametrize(
        ("emq_scores", "recent_metrics"),
        [
            pytest.param([], [_metrics()], id="no match quality"),
            pytest.param([_emq(9.0, True)], [_metrics()], id="only estimated quality"),
            pytest.param([_emq()], [], id="no metrics"),
            pytest.param(
                [_emq()],
                [_metrics(impressions=0, clicks=0, spend=0.0, conversions=0)],
                id="no activity in the period",
            ),
            pytest.param(
                [_emq()], [PerformanceMetrics(impressions=1000)], id="undated metrics"
            ),
        ],
    )
    def test_missing_evidence_blocks(self, emq_scores, recent_metrics):
        allowed, result = _can_execute(emq_scores, recent_metrics)

        assert allowed is False
        assert result.decision == GateDecision.BLOCK
        assert result.signal_health.overall_score == 0.0

    def test_old_data_does_not_count_as_fresh(self):
        _, result = _can_execute([_emq()], [_metrics(days_ago=5)])

        assert result.signal_health.freshness_score == 0.0

    def test_estimated_quality_is_left_out_of_the_score(self):
        _, result = _can_execute([_emq(9.0), _emq(2.0, True)], [_metrics()])

        assert result.signal_health.emq_score == 90.0

    def test_an_unusual_latest_period_lowers_the_score(self):
        history = [_metrics(days_ago=d, spend=100.0 + d) for d in range(9, 1, -1)]
        _, normal = _can_execute([_emq()], [*history, _metrics(spend=103.0)])
        _, spike = _can_execute([_emq()], [_metrics(spend=9000.0), *history])

        assert normal.signal_health.anomaly_score == 100.0
        assert spike.signal_health.anomaly_score < 100.0


class TestRunAutopilotForAccount:
    @pytest.fixture
    def run(self, monkeypatch):
        import app.stratum.adapters.registry as registry

        seen = SimpleNamespace(health=[], dispatched=[])
        real_evaluate = automation_runner.AutopilotEngine.evaluate_campaign

        async def spy(self, **kwargs):
            seen.health.append(kwargs["signal_health"])
            return await real_evaluate(self, **kwargs)

        monkeypatch.setattr(automation_runner.AutopilotEngine, "evaluate_campaign", spy)
        monkeypatch.setattr(
            automation_runner.execute_action,
            "delay",
            lambda **kwargs: seen.dispatched.append(kwargs),
        )

        def _run(emq_scores):
            campaign = UnifiedCampaign(
                platform=Platform.META,
                account_id="act_1",
                campaign_id="c-1",
                campaign_name="Campaign",
                status=EntityStatus.ACTIVE,
                daily_budget=100.0,
            )

            class FakeAdapter:
                async def get_campaigns(self, account_id):
                    return [campaign]

                async def get_emq_scores(self, account_id):
                    return emq_scores

                async def get_metrics(self, date_start, date_end, **kwargs):
                    metrics = _metrics()
                    metrics.date_start, metrics.date_end = date_start, date_end
                    return {"c-1": metrics}

                async def get_adsets(self, account_id, campaign_id):
                    return []

                async def cleanup(self):
                    return None

            async def fake_get_adapter(platform, credentials):
                return FakeAdapter()

            monkeypatch.setattr(registry, "get_adapter", fake_get_adapter)
            result = automation_runner.run_autopilot_for_account.run(
                "meta", "act_1", {}, {}
            )
            return result, seen

        return _run

    def test_scores_the_campaign_instead_of_crashing(self, run):
        result, seen = run([_emq(9.0)])

        assert "error" not in result
        assert result["rules_evaluated"] > 0
        assert [h.emq_score for h in seen.health] == [90.0]
        assert seen.health[0].status == "healthy"

    def test_estimated_quality_blocks_and_dispatches_nothing(self, run):
        result, seen = run([_emq(9.0, True)])

        assert "error" not in result
        assert seen.health[0].overall_score == 0.0
        assert seen.dispatched == []


class TestDataSyncTasks:
    """The tasks exchange plain dicts, so evidence must survive that trip."""

    @staticmethod
    def _score(emq_scores, recent_metrics):
        return data_sync.calculate_signal_health.run(
            "meta", "act_1", emq_scores, recent_metrics
        )

    @staticmethod
    def _dated_metrics(**values):
        return _metrics(**values).model_dump(mode="json")

    def test_scores_measured_recent_data(self):
        result = self._score(
            [{"event_name": "Purchase", "score": 9.0, "is_estimated": False}],
            [self._dated_metrics()],
        )

        assert result["emq_score"] == 90.0
        assert result["score"] >= 70
        assert result["status"] == "healthy"
        assert result["autopilot_allowed"] is True

    @pytest.mark.parametrize(
        "emq",
        [
            pytest.param({"is_estimated": True}, id="estimated"),
            pytest.param({}, id="provenance unknown"),
        ],
    )
    def test_quality_not_known_to_be_measured_blocks(self, emq):
        result = self._score(
            [{"event_name": "Purchase", "score": 9.0, **emq}], [self._dated_metrics()]
        )

        assert result["score"] == 0.0
        assert result["status"] == "critical"
        assert result["autopilot_allowed"] is False

    def test_metrics_with_missing_values_do_not_crash(self):
        result = self._score(
            [{"event_name": "Purchase", "score": 9.0, "is_estimated": False}],
            [{"impressions": None, "clicks": None, "spend": None}],
        )

        assert result["score"] == 0.0

    @pytest.mark.parametrize("estimated", [True, False])
    def test_refreshed_scores_and_metrics_feed_the_calculation(
        self, monkeypatch, estimated
    ):
        import app.stratum.adapters.registry as registry

        class FakeAdapter:
            async def get_emq_scores(self, account_id):
                return [_emq(9.0, estimated)]

            async def get_metrics(self, date_start, date_end, **kwargs):
                metrics = _metrics()
                metrics.date_start, metrics.date_end = date_start, date_end
                return {"c-1": metrics}

            async def cleanup(self):
                return None

        async def fake_get_adapter(platform, credentials):
            return FakeAdapter()

        monkeypatch.setattr(registry, "get_adapter", fake_get_adapter)
        emq = data_sync.refresh_emq.run("meta", "act_1", {})
        metrics = data_sync.update_metrics.run("meta", "act_1", "campaign", ["c-1"], {})

        result = self._score(emq["emq_scores"], list(metrics["metrics"].values()))

        assert result["autopilot_allowed"] is not estimated
