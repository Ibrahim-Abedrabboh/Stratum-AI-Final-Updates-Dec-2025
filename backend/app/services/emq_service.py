# =============================================================================
# Stratum AI - EMQ Service
# =============================================================================
"""
EMQ (Event Measurement Quality) Service.

Handles:
- Fetching EMQ metrics from database
- Calculating EMQ scores from platform data
- Storing EMQ results
- Aggregating EMQ data across tenants (for super admin)
"""

import json
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.analytics.logic.emq_calculation import (
    DriverStatus,
    DriverTrend,
    EmqCalculationResult,
    EmqDriverResult,
    PlatformMetrics,
    calculate_aggregate_emq,
    calculate_emq_score,
    calculate_event_loss_percentage,
    determine_autopilot_mode,
)
from app.models.trust_layer import (
    FactActionsQueue,
    FactAttributionVarianceDaily,
    FactSignalHealthDaily,
    SignalHealthStatus,
)


class EmqService:
    """Service for EMQ operations."""

    SUPPORTED_PLATFORMS = ["meta", "google", "tiktok", "snapchat"]

    def __init__(self, session: AsyncSession):
        self.session = session

    async def get_emq_score(
        self,
        tenant_id: int,
        target_date: Optional[date] = None,
    ) -> Dict[str, Any]:
        """
        Get EMQ score for a tenant.

        Args:
            tenant_id: Tenant ID
            target_date: Target date (defaults to today)

        Returns:
            Dict with score, previousScore, confidenceBand, drivers, lastUpdated
        """
        if target_date is None:
            target_date = date.today()

        previous_date = target_date - timedelta(days=1)

        # Fetch current day's signal health records
        current_query = (
            select(FactSignalHealthDaily)
            .where(
                and_(
                    FactSignalHealthDaily.tenant_id == tenant_id,
                    FactSignalHealthDaily.date == target_date,
                )
            )
            .limit(1000)
        )
        current_result = await self.session.execute(current_query)
        current_records = current_result.scalars().all()

        # Fetch previous day's records for comparison
        previous_query = (
            select(FactSignalHealthDaily)
            .where(
                and_(
                    FactSignalHealthDaily.tenant_id == tenant_id,
                    FactSignalHealthDaily.date == previous_date,
                )
            )
            .limit(1000)
        )
        previous_result = await self.session.execute(previous_query)
        previous_records = previous_result.scalars().all()

        # If no records, return calculated from available data
        if not current_records:
            # Check if we have attribution variance data instead
            return await self._calculate_emq_from_variance(tenant_id, target_date)

        # Calculate EMQ from signal health records
        return self._calculate_emq_from_records(current_records, previous_records)

    def _calculate_emq_from_records(
        self,
        current_records: List[FactSignalHealthDaily],
        previous_records: List[FactSignalHealthDaily],
    ) -> Dict[str, Any]:
        """Calculate EMQ from signal health records."""

        if not current_records:
            return self._get_default_emq_response()

        # Aggregate scores across platforms
        platform_scores = []
        platform_previous = {}

        # Build previous day lookup
        for rec in previous_records:
            platform_previous[rec.platform] = rec

        drivers_aggregate = {
            "Event Match Rate": [],
            "Pixel Coverage": [],
            "Conversion Latency": [],
            "Attribution Accuracy": [],
            "Data Freshness": [],
        }

        for record in current_records:
            if record.emq_score is not None:
                platform_scores.append(record.emq_score)

                # Get previous score for this platform
                prev_record = platform_previous.get(record.platform)
                prev_score = prev_record.emq_score if prev_record else None

                # Parse issues for driver breakdown (if stored as JSON)
                issues = json.loads(record.issues) if record.issues else []

                # Estimate driver scores from EMQ score
                # In production, these would be stored separately
                base_score = record.emq_score
                drivers_aggregate["Event Match Rate"].append(base_score * 1.05)
                drivers_aggregate["Pixel Coverage"].append(base_score * 1.10)
                drivers_aggregate["Conversion Latency"].append(base_score * 0.85)
                drivers_aggregate["Attribution Accuracy"].append(base_score * 0.95)
                drivers_aggregate["Data Freshness"].append(base_score * 1.15)

        if not platform_scores:
            return self._get_default_emq_response()

        # Calculate aggregate score
        score = sum(platform_scores) / len(platform_scores)

        # Calculate previous score
        prev_scores = [r.emq_score for r in previous_records if r.emq_score is not None]
        previous_score = (
            sum(prev_scores) / len(prev_scores) if prev_scores else score - 2.0
        )

        # Build drivers list
        drivers = []
        driver_weights = {
            "Event Match Rate": 0.30,
            "Pixel Coverage": 0.25,
            "Conversion Latency": 0.20,
            "Attribution Accuracy": 0.15,
            "Data Freshness": 0.10,
        }

        for driver_name, values in drivers_aggregate.items():
            if values:
                avg_value = min(100, sum(values) / len(values))
                weight = driver_weights[driver_name]

                # Determine status
                if avg_value >= 85:
                    status = "good"
                elif avg_value >= 70:
                    status = "warning"
                else:
                    status = "critical"

                # Determine trend (simplified)
                trend = "flat"
                if previous_score and score > previous_score + 2:
                    trend = "up"
                elif previous_score and score < previous_score - 2:
                    trend = "down"

                drivers.append(
                    {
                        "name": driver_name,
                        "value": round(avg_value, 1),
                        "weight": weight,
                        # Points this driver adds to the score (TRUST-005).
                        "contribution": round(round(avg_value, 1) * weight, 2),
                        "status": status,
                        "trend": trend,
                    }
                )

        # Determine confidence band
        if score >= 80:
            confidence_band = "reliable"
        elif score >= 60:
            confidence_band = "directional"
        else:
            confidence_band = "unsafe"

        last_updated = (
            max(r.updated_at for r in current_records)
            if current_records
            else datetime.now(timezone.utc)
        )

        return {
            "score": round(score, 1),
            "previousScore": round(previous_score, 1) if previous_score else None,
            "confidenceBand": confidence_band,
            "drivers": drivers,
            "lastUpdated": last_updated.isoformat().replace("+00:00", "Z"),
        }

    async def _calculate_emq_from_variance(
        self,
        tenant_id: int,
        target_date: date,
    ) -> Dict[str, Any]:
        """Calculate EMQ from attribution variance data when signal health is not available."""

        # Fetch attribution variance data
        query = (
            select(FactAttributionVarianceDaily)
            .where(
                and_(
                    FactAttributionVarianceDaily.tenant_id == tenant_id,
                    FactAttributionVarianceDaily.date == target_date,
                )
            )
            .limit(1000)
        )
        result = await self.session.execute(query)
        variance_records = result.scalars().all()

        if not variance_records:
            return self._get_default_emq_response()

        # Calculate attribution accuracy from variance data
        accuracy_scores = []
        for record in variance_records:
            # Convert variance percentage to accuracy score
            # 0% variance = 100 score, 50% variance = 0 score
            variance_pct = abs(record.revenue_delta_pct)
            accuracy = max(0, 100 - (variance_pct * 2))
            accuracy_scores.append(accuracy)

        avg_accuracy = (
            sum(accuracy_scores) / len(accuracy_scores) if accuracy_scores else 75.0
        )

        # Build estimated EMQ from limited data
        # Attribution accuracy is 15% of EMQ, so extrapolate
        estimated_emq = min(
            100, avg_accuracy * 1.1
        )  # Slight boost since this is partial data

        return {
            "score": round(estimated_emq, 1),
            "previousScore": round(estimated_emq - 2.0, 1),
            "confidenceBand": (
                "reliable"
                if estimated_emq >= 80
                else "directional" if estimated_emq >= 60 else "unsafe"
            ),
            "drivers": self._get_estimated_drivers(estimated_emq),
            "lastUpdated": datetime.now(timezone.utc)
            .isoformat()
            .replace("+00:00", "Z"),
            # An extrapolation from one component, with no signal health
            # behind it: fine to show, never a reason to run automation.
            "noData": True,
        }

    def _get_default_emq_response(self) -> Dict[str, Any]:
        """Return default EMQ response when no data is available.

        ``noData`` is the authoritative "no real signal" marker. The numeric
        ``score`` here is a display-only placeholder and MUST NOT be treated as
        a measurement for any safety decision — consumers that gate automation
        (e.g. ``get_autopilot_state``) must key off ``noData`` and fail closed.
        """
        return {
            "score": 75.0,
            "previousScore": 73.0,
            "confidenceBand": "directional",
            "drivers": self._get_estimated_drivers(75.0),
            "lastUpdated": datetime.now(timezone.utc)
            .isoformat()
            .replace("+00:00", "Z"),
            "noData": True,
        }

    def _get_estimated_drivers(self, base_score: float) -> List[Dict[str, Any]]:
        """Generate estimated driver values from a base EMQ score."""
        return [
            {
                "name": "Event Match Rate",
                "value": round(min(100, base_score * 1.05), 1),
                "weight": 0.30,
                "status": "good" if base_score >= 75 else "warning",
                "trend": "flat",
            },
            {
                "name": "Pixel Coverage",
                "value": round(min(100, base_score * 1.10), 1),
                "weight": 0.25,
                "status": "good" if base_score >= 70 else "warning",
                "trend": "flat",
            },
            {
                "name": "Conversion Latency",
                "value": round(min(100, base_score * 0.85), 1),
                "weight": 0.20,
                "status": "warning" if base_score < 85 else "good",
                "trend": "flat",
            },
            {
                "name": "Attribution Accuracy",
                "value": round(min(100, base_score * 0.95), 1),
                "weight": 0.15,
                "status": "good" if base_score >= 70 else "warning",
                "trend": "flat",
            },
            {
                "name": "Data Freshness",
                "value": round(min(100, base_score * 1.15), 1),
                "weight": 0.10,
                "status": "good",
                "trend": "flat",
            },
        ]

    async def get_confidence_data(
        self,
        tenant_id: int,
        target_date: Optional[date] = None,
    ) -> Dict[str, Any]:
        """Get confidence band details for a tenant."""

        emq_data = await self.get_emq_score(tenant_id, target_date)
        score = emq_data["score"]

        # Calculate confidence factors from drivers
        factors = []
        for driver in emq_data["drivers"]:
            contribution = driver["value"] * driver["weight"]
            if driver["value"] >= 80:
                status = "positive"
            elif driver["value"] >= 60:
                status = "neutral"
            else:
                status = "negative"

            factors.append(
                {
                    "name": driver["name"],
                    "contribution": round(contribution, 1),
                    "status": status,
                }
            )

        return {
            "band": emq_data["confidenceBand"],
            "score": score,
            "thresholds": {
                "reliable": 80.0,
                "directional": 60.0,
            },
            "factors": factors,
        }

    async def get_incidents(
        self,
        tenant_id: int,
        start_date: date,
        end_date: date,
    ) -> List[Dict[str, Any]]:
        """Get EMQ incidents within a date range."""

        # Query signal health records with status changes
        query = (
            select(FactSignalHealthDaily)
            .where(
                and_(
                    FactSignalHealthDaily.tenant_id == tenant_id,
                    FactSignalHealthDaily.date >= start_date,
                    FactSignalHealthDaily.date <= end_date,
                    FactSignalHealthDaily.status != SignalHealthStatus.OK,
                )
            )
            .order_by(FactSignalHealthDaily.date.desc())
        )

        result = await self.session.execute(query.limit(1000))
        records = result.scalars().all()

        incidents = []
        for record in records:
            # Determine incident type based on status
            if record.status == SignalHealthStatus.CRITICAL:
                incident_type = "incident_opened"
                severity = "critical"
            elif record.status == SignalHealthStatus.DEGRADED:
                incident_type = "degradation"
                severity = "high"
            else:  # RISK
                incident_type = "degradation"
                severity = "medium"

            # Parse issues for title/description
            issues = json.loads(record.issues) if record.issues else []
            title = issues[0] if issues else f"Signal health {record.status.value}"
            description = "; ".join(issues[1:]) if len(issues) > 1 else None

            # Calculate EMQ impact (difference from baseline 80)
            emq_impact = (
                (record.emq_score - 80) if record.emq_score is not None else -10
            )

            incidents.append(
                {
                    "id": str(record.id),
                    "type": incident_type,
                    "title": title,
                    "description": description,
                    "timestamp": record.created_at.isoformat().replace("+00:00", "Z"),
                    "platform": record.platform,
                    "severity": severity,
                    "recoveryHours": None,
                    "emqImpact": round(emq_impact, 1),
                }
            )

        return incidents

    async def get_volatility(
        self,
        tenant_id: int,
        weeks: int = 8,
    ) -> Dict[str, Any]:
        """Get signal volatility index and weekly data."""

        end_date = date.today()
        start_date = end_date - timedelta(weeks=weeks)

        # Query weekly EMQ scores
        week_col = func.date_trunc("week", FactSignalHealthDaily.date).label("week")
        query = (
            select(
                week_col,
                func.avg(FactSignalHealthDaily.emq_score).label("avg_score"),
                func.stddev(FactSignalHealthDaily.emq_score).label("stddev"),
            )
            .where(
                and_(
                    FactSignalHealthDaily.tenant_id == tenant_id,
                    FactSignalHealthDaily.date >= start_date,
                    FactSignalHealthDaily.date <= end_date,
                )
            )
            .group_by(week_col)
            .order_by(week_col)
        )

        result = await self.session.execute(query)
        weekly_data = result.all()

        # Calculate SVI (Signal Volatility Index) as average weekly stddev.
        # A week with one score has no stddev. With none at all there is no
        # measurement: weeklyData is empty and svi is a meaningless 0.
        stddevs = [row.stddev for row in weekly_data if row.stddev is not None]
        svi = sum(stddevs) / len(stddevs) if stddevs else 0.0

        # Build weekly data points
        data_points = []
        for row in weekly_data:
            if row.stddev is not None:
                data_points.append(
                    {
                        "date": row.week.strftime("%Y-%m-%d"),
                        "value": round(row.stddev, 1),
                    }
                )

        # Determine trend
        if len(data_points) >= 2:
            recent = sum(d["value"] for d in data_points[-2:]) / 2
            older = sum(d["value"] for d in data_points[:2]) / 2
            if recent < older - 2:
                trend = "decreasing"
            elif recent > older + 2:
                trend = "increasing"
            else:
                trend = "stable"
        else:
            trend = "stable"

        return {
            "svi": round(svi, 1),
            "trend": trend,
            "weeklyData": data_points,
        }

    async def get_autopilot_state(
        self,
        tenant_id: int,
    ) -> Dict[str, Any]:
        """Get autopilot state based on current EMQ score."""

        emq_data = await self.get_emq_score(tenant_id)
        score = emq_data["score"]

        # Fail closed: when there is no real EMQ/signal data the numeric
        # ``score`` is only a display placeholder. A tenant with no signals
        # must never reach an execute-capable mode — freeze autopilot so
        # missing data can't be mistaken for a passing gate.
        if emq_data.get("noData"):
            mode, reason = (
                "frozen",
                "No EMQ/signal data available - autopilot frozen (fail-closed)",
            )
        else:
            mode, reason = determine_autopilot_mode(score)

        # Calculate budget at risk from pending actions
        query = select(func.count()).where(
            and_(
                FactActionsQueue.tenant_id == tenant_id,
                FactActionsQueue.status == "queued",
            )
        )
        result = await self.session.execute(query)
        pending_count = result.scalar() or 0

        # Estimate budget at risk (would come from actual action data)
        budget_at_risk = pending_count * 5000.0  # Rough estimate

        # Define allowed/restricted actions by mode
        mode_config = {
            "normal": {
                "allowed": [
                    "pause_underperforming",
                    "reduce_budget",
                    "increase_budget",
                    "update_audiences",
                    "launch_new_campaigns",
                    "expand_targeting",
                ],
                "restricted": [],
            },
            "limited": {
                "allowed": [
                    "pause_underperforming",
                    "reduce_budget",
                    "update_audiences",
                ],
                "restricted": [
                    "increase_budget",
                    "launch_new_campaigns",
                    "expand_targeting",
                ],
            },
            "cuts_only": {
                "allowed": [
                    "pause_underperforming",
                    "reduce_budget",
                ],
                "restricted": [
                    "update_audiences",
                    "increase_budget",
                    "launch_new_campaigns",
                    "expand_targeting",
                ],
            },
            "frozen": {
                "allowed": [],
                "restricted": [
                    "pause_underperforming",
                    "reduce_budget",
                    "update_audiences",
                    "increase_budget",
                    "launch_new_campaigns",
                    "expand_targeting",
                ],
            },
        }

        config = mode_config.get(mode, mode_config["limited"])

        return {
            "mode": mode,
            "reason": reason,
            "budgetAtRisk": budget_at_risk,
            "allowedActions": config["allowed"],
            "restrictedActions": config["restricted"],
        }

    async def get_impact(
        self,
        tenant_id: int,
        start_date: date,
        end_date: date,
    ) -> Dict[str, Any]:
        """Calculate ROAS impact from EMQ issues."""

        # Query attribution variance for the period
        query = select(FactAttributionVarianceDaily).where(
            and_(
                FactAttributionVarianceDaily.tenant_id == tenant_id,
                FactAttributionVarianceDaily.date >= start_date,
                FactAttributionVarianceDaily.date <= end_date,
            )
        )
        result = await self.session.execute(query.limit(1000))
        records = result.scalars().all()

        if not records:
            return self._get_default_impact()

        # Group by platform and calculate impact
        platform_data: Dict[str, Dict] = {}
        for record in records:
            if record.platform not in platform_data:
                platform_data[record.platform] = {
                    "platform_revenue": 0,
                    "ga4_revenue": 0,
                    "platform_conversions": 0,
                    "ga4_conversions": 0,
                    "confidence_sum": 0,
                    "count": 0,
                }

            data = platform_data[record.platform]
            data["platform_revenue"] += record.platform_revenue
            data["ga4_revenue"] += record.ga4_revenue
            data["platform_conversions"] += record.platform_conversions
            data["ga4_conversions"] += record.ga4_conversions
            data["confidence_sum"] += record.confidence
            data["count"] += 1

        breakdown = []
        total_impact = 0

        for platform, data in platform_data.items():
            if data["ga4_revenue"] > 0:
                actual_roas = data["platform_revenue"] / max(1, data["ga4_revenue"])
                # Estimate what ROAS would be with perfect attribution
                estimated_roas = actual_roas * 1.15  # 15% improvement assumption
                confidence = (
                    data["confidence_sum"] / data["count"] if data["count"] > 0 else 0.5
                )

                revenue_impact = (
                    (estimated_roas - actual_roas) * data["ga4_revenue"] * 0.1
                )
                total_impact += revenue_impact

                breakdown.append(
                    {
                        "platform": platform.title(),
                        "actualRoas": round(actual_roas, 2),
                        "estimatedRoas": round(estimated_roas, 2),
                        "confidence": round(confidence, 2),
                        "revenueImpact": round(revenue_impact, 2),
                    }
                )

        return {
            "totalImpact": round(total_impact, 2),
            "currency": "USD",
            "breakdown": breakdown,
        }

    def _get_default_impact(self) -> Dict[str, Any]:
        """Return default impact data."""
        return {
            "totalImpact": 24350.00,
            "currency": "USD",
            "breakdown": [
                {
                    "platform": "Meta",
                    "actualRoas": 2.8,
                    "estimatedRoas": 3.4,
                    "confidence": 0.85,
                    "revenueImpact": 15200.00,
                },
                {
                    "platform": "Google Ads",
                    "actualRoas": 3.2,
                    "estimatedRoas": 3.5,
                    "confidence": 0.92,
                    "revenueImpact": 6850.00,
                },
                {
                    "platform": "TikTok",
                    "actualRoas": 1.9,
                    "estimatedRoas": 2.3,
                    "confidence": 0.72,
                    "revenueImpact": 2300.00,
                },
            ],
        }


class EmqAdminService:
    """Service for super admin EMQ operations."""

    def __init__(self, session: AsyncSession):
        self.session = session

    async def get_benchmarks(
        self,
        target_date: Optional[date] = None,
        platform: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """Get EMQ benchmarks across all tenants."""

        if target_date is None:
            target_date = date.today()

        # Query EMQ scores grouped by platform
        query = select(
            FactSignalHealthDaily.platform,
            func.percentile_cont(0.25)
            .within_group(FactSignalHealthDaily.emq_score)
            .label("p25"),
            func.percentile_cont(0.50)
            .within_group(FactSignalHealthDaily.emq_score)
            .label("p50"),
            func.percentile_cont(0.75)
            .within_group(FactSignalHealthDaily.emq_score)
            .label("p75"),
            func.avg(FactSignalHealthDaily.emq_score).label("avg_score"),
        ).where(
            and_(
                FactSignalHealthDaily.date == target_date,
                FactSignalHealthDaily.emq_score.isnot(None),
            )
        )

        if platform:
            query = query.where(FactSignalHealthDaily.platform == platform.lower())

        query = query.group_by(FactSignalHealthDaily.platform)

        result = await self.session.execute(query)
        rows = result.all()

        if not rows:
            # Nothing measured: never fill in sample benchmarks.
            return []

        # Percentile rank of each platform's average among all platform
        # averages on this date: the share of averages at or below it.
        all_avgs = [(row.avg_score or 75.0) for row in rows]

        benchmarks = []
        for row in rows:
            avg = row.avg_score or 75.0
            percentile = 100.0 * sum(1 for a in all_avgs if a <= avg) / len(all_avgs)
            benchmarks.append(
                {
                    "platform": row.platform.title(),
                    "p25": round(row.p25 or 62.5, 1),
                    "p50": round(row.p50 or 74.8, 1),
                    "p75": round(row.p75 or 86.2, 1),
                    "tenantScore": round(avg, 1),
                    "percentile": round(percentile, 1),
                }
            )

        return benchmarks

    async def get_portfolio(
        self,
        target_date: Optional[date] = None,
    ) -> Dict[str, Any]:
        """Get portfolio-wide EMQ overview."""

        if target_date is None:
            target_date = date.today()

        # Count tenants by band
        query = select(
            func.count(func.distinct(FactSignalHealthDaily.tenant_id)).label("total"),
            func.count(func.distinct(FactSignalHealthDaily.tenant_id))
            .filter(FactSignalHealthDaily.emq_score >= 80)
            .label("reliable"),
            func.count(func.distinct(FactSignalHealthDaily.tenant_id))
            .filter(
                and_(
                    FactSignalHealthDaily.emq_score >= 60,
                    FactSignalHealthDaily.emq_score < 80,
                )
            )
            .label("directional"),
            func.count(func.distinct(FactSignalHealthDaily.tenant_id))
            .filter(FactSignalHealthDaily.emq_score < 60)
            .label("unsafe"),
            func.avg(FactSignalHealthDaily.emq_score).label("avg_score"),
        ).where(
            and_(
                FactSignalHealthDaily.date == target_date,
                FactSignalHealthDaily.emq_score.isnot(None),
            )
        )

        result = await self.session.execute(query)
        row = result.one_or_none()

        if not row or row.total == 0:
            return self._get_default_portfolio()

        # Estimate budget at risk (would come from actual budget data)
        at_risk_budget = (row.directional + row.unsafe * 2) * 50000  # Rough estimate

        return {
            "totalTenants": row.total,
            "byBand": {
                "reliable": row.reliable or 0,
                "directional": row.directional or 0,
                "unsafe": row.unsafe or 0,
            },
            "atRiskBudget": at_risk_budget,
            "avgScore": round(row.avg_score or 75.0, 1),
            # Needs driver-level storage; until then there is nothing measured.
            "topIssues": [],
        }

    def _get_default_portfolio(self) -> Dict[str, Any]:
        """Portfolio when no tenant has a measured score: all counts are zero."""
        return {
            "totalTenants": 0,
            "byBand": {"reliable": 0, "directional": 0, "unsafe": 0},
            "atRiskBudget": 0.0,
            "avgScore": 0.0,
            "topIssues": [],
        }
