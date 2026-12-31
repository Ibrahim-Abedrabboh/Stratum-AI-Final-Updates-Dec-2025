# =============================================================================
# Stratum AI - Trust Layer Endpoint Integration Tests
# =============================================================================
"""Integration tests for the Trust Layer surface under
``/api/v1/trust/tenant/{tenant_id}/...``: signal-health (+history), trust-status,
and the feature-flag / tenant-context gates.

Signal health reads ``fact_signal_health_daily``; the happy-path tests seed
a real row for today and assert the computed overall status + automation
block. The ``signal_health`` feature flag is toggled per-test via the
tenant's ``feature_flags`` JSON override so behaviour is deterministic
regardless of plan defaults.
"""

import datetime as dt

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]


def _base(tenant_id: int) -> str:
    return f"/api/v1/trust/tenant/{tenant_id}"


async def _set_features(db: AsyncSession, tenant_id: int, **flags) -> None:
    """Override the tenant's feature_flags JSON (overrides beat plan defaults)."""
    from sqlalchemy import update

    from app.base_models import Tenant

    await db.execute(
        update(Tenant).where(Tenant.id == tenant_id).values(feature_flags=flags)
    )
    await db.flush()


async def _seed_signal_health(
    db: AsyncSession,
    tenant_id: int,
    *,
    platform: str,
    status,
    emq_score: float = 95.0,
    event_loss_pct: float = 2.0,
    days_ago: int = 0,
):
    """Insert a fact_signal_health_daily row for today (or ``days_ago``)."""
    from app.models.trust_layer import FactSignalHealthDaily

    record = FactSignalHealthDaily(
        tenant_id=tenant_id,
        date=dt.date.today() - dt.timedelta(days=days_ago),
        platform=platform,
        account_id="acct_1",
        emq_score=emq_score,
        event_loss_pct=event_loss_pct,
        freshness_minutes=10,
        api_error_rate=0.5,
        status=status,
    )
    db.add(record)
    await db.flush()
    return record


# =============================================================================
# Signal health — gates
# =============================================================================
class TestSignalHealthGates:
    async def test_requires_auth(self, client: AsyncClient, test_tenant):
        resp = await client.get(f"{_base(test_tenant['id'])}/signal-health")
        assert resp.status_code in {401, 403}

    async def test_cross_tenant_forbidden(
        self, authenticated_client: AsyncClient, test_tenant
    ):
        resp = await authenticated_client.get(
            f"{_base(test_tenant['id'] + 99999)}/signal-health"
        )
        assert resp.status_code == 403

    async def test_feature_disabled_forbidden(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        await _set_features(db_session, test_tenant["id"], signal_health=False)
        resp = await authenticated_client.get(
            f"{_base(test_tenant['id'])}/signal-health"
        )
        assert resp.status_code == 403


# =============================================================================
# Signal health — data
# =============================================================================
class TestSignalHealth:
    async def test_empty_returns_no_data(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        await _set_features(db_session, test_tenant["id"], signal_health=True)
        resp = await authenticated_client.get(
            f"{_base(test_tenant['id'])}/signal-health"
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()["data"]
        assert data["status"] == "no_data"
        # B-082: missing signal data blocks automation.
        assert data["automation_blocked"] is True

    async def test_critical_record_blocks_automation(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        from app.models.trust_layer import SignalHealthStatus

        await _set_features(db_session, test_tenant["id"], signal_health=True)
        await _seed_signal_health(
            db_session,
            test_tenant["id"],
            platform="meta",
            status=SignalHealthStatus.CRITICAL,
            emq_score=55.0,
            event_loss_pct=40.0,
        )
        resp = await authenticated_client.get(
            f"{_base(test_tenant['id'])}/signal-health"
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()["data"]
        assert data["status"] == "critical"
        assert data["automation_blocked"] is True
        assert len(data["platform_rows"]) == 1
        assert data["platform_rows"][0]["platform"] == "meta"

    async def test_yesterdays_rollup_is_current(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        """The nightly rollup writes rows dated yesterday. Without a date the
        latest recent rollup is used, so a healthy tenant is not reported as
        no_data (and therefore blocked) every day."""
        from app.models.trust_layer import SignalHealthStatus

        await _set_features(db_session, test_tenant["id"], signal_health=True)
        await _seed_signal_health(
            db_session,
            test_tenant["id"],
            platform="meta",
            status=SignalHealthStatus.OK,
            days_ago=1,
        )
        resp = await authenticated_client.get(
            f"{_base(test_tenant['id'])}/signal-health"
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()["data"]
        assert data["status"] == "ok"
        assert data["automation_blocked"] is False
        yesterday = dt.date.today() - dt.timedelta(days=1)
        assert data["date"] == yesterday.isoformat()

    async def test_stale_rollup_counts_as_no_data(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        """Rows older than the allowed rollup lag are stale: blocked."""
        from app.models.trust_layer import SignalHealthStatus

        await _set_features(db_session, test_tenant["id"], signal_health=True)
        await _seed_signal_health(
            db_session,
            test_tenant["id"],
            platform="meta",
            status=SignalHealthStatus.OK,
            days_ago=3,
        )
        resp = await authenticated_client.get(
            f"{_base(test_tenant['id'])}/signal-health"
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()["data"]
        assert data["status"] == "no_data"
        assert data["automation_blocked"] is True

    async def test_history_returns_empty_envelope(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        await _set_features(db_session, test_tenant["id"], signal_health=True)
        resp = await authenticated_client.get(
            f"{_base(test_tenant['id'])}/signal-health/history", params={"days": 7}
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()["data"]
        assert data["days"] == 7
        assert data["history"] == []


# =============================================================================
# Combined trust status
# =============================================================================
class TestTrustStatus:
    async def test_requires_tenant_match(
        self, authenticated_client: AsyncClient, test_tenant
    ):
        resp = await authenticated_client.get(
            f"{_base(test_tenant['id'] + 99999)}/trust-status"
        )
        assert resp.status_code == 403

    async def test_blocked_when_no_features(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        # Both trust features off -> no signal health is checked, so
        # automation is reported blocked (owner decision, B-082). This test
        # previously asserted "ok" and automation allowed.
        await _set_features(
            db_session,
            test_tenant["id"],
            signal_health=False,
            attribution_variance=False,
        )
        resp = await authenticated_client.get(
            f"{_base(test_tenant['id'])}/trust-status"
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()["data"]
        assert data["overall_status"] == "no_data"
        assert data["automation_allowed"] is False
        assert data["signal_health"] is None
        assert data["banners"]

    async def test_blocked_when_signal_health_feature_off(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        """Attribution variance alone never unblocks automation."""
        await _set_features(
            db_session,
            test_tenant["id"],
            signal_health=False,
            attribution_variance=True,
        )
        resp = await authenticated_client.get(
            f"{_base(test_tenant['id'])}/trust-status"
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()["data"]
        assert data["automation_allowed"] is False
        assert data["overall_status"] == "no_data"

    async def test_no_signal_data_blocks_automation(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        """B-082: with signal health enabled but no rows for the day, the
        combined status must not report automation as allowed."""
        await _set_features(
            db_session,
            test_tenant["id"],
            signal_health=True,
            attribution_variance=False,
        )
        resp = await authenticated_client.get(
            f"{_base(test_tenant['id'])}/trust-status"
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()["data"]
        assert data["automation_allowed"] is False
        assert data["overall_status"] == "no_data"
        assert data["signal_health"]["status"] == "no_data"
        assert data["banners"]

    async def test_degraded_signal_health_blocks_automation(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        from app.models.trust_layer import SignalHealthStatus

        await _set_features(
            db_session,
            test_tenant["id"],
            signal_health=True,
            attribution_variance=False,
        )
        await _seed_signal_health(
            db_session,
            test_tenant["id"],
            platform="google",
            status=SignalHealthStatus.DEGRADED,
            emq_score=70.0,
            event_loss_pct=20.0,
        )
        resp = await authenticated_client.get(
            f"{_base(test_tenant['id'])}/trust-status"
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()["data"]
        assert data["overall_status"] == "degraded"
        assert data["automation_allowed"] is False
        assert data["signal_health"] is not None
        assert data["signal_health"]["status"] == "degraded"


# =============================================================================
# Trust gate preview — staleness
# =============================================================================
class TestTrustGateStaleness:
    async def test_recent_rollup_is_used(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        from app.models.trust_layer import SignalHealthStatus

        await _seed_signal_health(
            db_session,
            test_tenant["id"],
            platform="meta",
            status=SignalHealthStatus.OK,
            days_ago=1,
        )
        resp = await authenticated_client.get(f"{_base(test_tenant['id'])}/trust-gate")
        assert resp.status_code == 200, resp.text
        assert resp.json()["data"]["data_available"] is True

    async def test_stale_rollup_is_not_used(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        """B-082: a healthy row from long ago must not preview as current.
        Beyond the execution gate's freshness window the preview has no
        data and reports the blocking (critical) health."""
        from app.models.trust_layer import SignalHealthStatus

        await _seed_signal_health(
            db_session,
            test_tenant["id"],
            platform="meta",
            status=SignalHealthStatus.OK,
            days_ago=30,
        )
        resp = await authenticated_client.get(f"{_base(test_tenant['id'])}/trust-gate")
        assert resp.status_code == 200, resp.text
        data = resp.json()["data"]
        assert data["data_available"] is False
        assert data["signal_health"]["status"] == "critical"


# =============================================================================
# Trust gate — measured variance and anomaly
# =============================================================================
class TestTrustGateMeasuredComponents:
    async def _campaign(self, db: AsyncSession, tenant_id: int, name: str):
        from app.base_models import AdPlatform, Campaign, CampaignStatus

        campaign = Campaign(
            tenant_id=tenant_id,
            platform=AdPlatform.META,
            external_id=f"ext-{name}",
            account_id="acct_1",
            name=name,
            status=CampaignStatus.ACTIVE,
        )
        db.add(campaign)
        await db.flush()
        return campaign

    async def _seed_metrics(self, db: AsyncSession, campaign, spend_today: int):
        """Fifteen days of metrics ending yesterday, the rollup date."""
        from app.base_models import CampaignMetric

        for days_ago in range(1, 16):
            db.add(
                CampaignMetric(
                    tenant_id=campaign.tenant_id,
                    campaign_id=campaign.id,
                    date=dt.date.today() - dt.timedelta(days=days_ago),
                    spend_cents=(
                        spend_today if days_ago == 1 else 10_000 + days_ago % 3 * 100
                    ),
                    conversions=10 + days_ago % 2,
                    revenue_cents=40_000 + days_ago % 3 * 500,
                )
            )
        await db.flush()

    async def _gate(self, client: AsyncClient, db: AsyncSession, tenant_id: int):
        from app.models.trust_layer import SignalHealthStatus

        await _seed_signal_health(
            db,
            tenant_id,
            platform="meta",
            status=SignalHealthStatus.OK,
            days_ago=1,
        )
        resp = await client.get(f"{_base(tenant_id)}/trust-gate")
        assert resp.status_code == 200, resp.text
        return resp.json()["data"]["signal_health"]

    async def test_spend_spike_is_measured(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        campaign = await self._campaign(db_session, test_tenant["id"], "spike")
        await self._seed_metrics(db_session, campaign, spend_today=90_000)

        health = await self._gate(authenticated_client, db_session, test_tenant["id"])
        assert health["components"]["anomaly"] < 70
        # No GA4 source, so variance stays unmeasured.
        assert health["unmeasured_components"] == ["variance"]

    @pytest.mark.parametrize(("days_before", "measured"), [(1, True), (5, False)])
    async def test_newest_recent_comparison_is_used(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
        days_before,
        measured,
    ):
        """GA4 finishes a day late, so the comparison may be a little older
        than the signal health day, but not stale."""
        from app.models.trust_layer import FactAttributionVarianceDaily

        db_session.add(
            FactAttributionVarianceDaily(
                tenant_id=test_tenant["id"],
                date=dt.date.today() - dt.timedelta(days=1 + days_before),
                platform="meta",
                ga4_revenue=1000.0,
                platform_revenue=1000.0,
            )
        )
        await db_session.flush()

        health = await self._gate(authenticated_client, db_session, test_tenant["id"])
        assert ("variance" not in health["unmeasured_components"]) is measured

    async def test_attribution_variance_is_measured(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        from app.models.trust_layer import FactAttributionVarianceDaily

        db_session.add(
            FactAttributionVarianceDaily(
                tenant_id=test_tenant["id"],
                date=dt.date.today() - dt.timedelta(days=1),
                platform="meta",
                ga4_revenue=1000.0,
                platform_revenue=1500.0,
            )
        )
        await db_session.flush()

        health = await self._gate(authenticated_client, db_session, test_tenant["id"])
        assert health["components"]["variance"] == 0.0
        assert health["unmeasured_components"] == ["anomaly"]

    async def test_other_tenants_data_is_ignored(
        self,
        authenticated_client: AsyncClient,
        db_session: AsyncSession,
        test_tenant,
    ):
        from app.base_models import Tenant
        from app.models.trust_layer import FactAttributionVarianceDaily

        other = Tenant(name="Other tenant", slug="other-trust-gate-tenant")
        db_session.add(other)
        await db_session.flush()
        campaign = await self._campaign(db_session, other.id, "other")
        await self._seed_metrics(db_session, campaign, spend_today=90_000)
        db_session.add(
            FactAttributionVarianceDaily(
                tenant_id=other.id,
                date=dt.date.today() - dt.timedelta(days=1),
                platform="meta",
                ga4_revenue=1000.0,
                platform_revenue=1500.0,
            )
        )
        await db_session.flush()

        health = await self._gate(authenticated_client, db_session, test_tenant["id"])
        assert health["unmeasured_components"] == ["variance", "anomaly"]
