"""Stored daily campaign scores (table created by migration 008)."""

from sqlalchemy import (
    BigInteger,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB

from app.db.base_class import Base


class FactScalingScore(Base):
    """One campaign's scaling and health score for one day.

    Written nightly by ``calculate_daily_scores`` (yesterday's metrics
    against the 7 days before) and read by the Command Center. RLS-scoped
    by tenant_id (migration 068).
    """

    __tablename__ = "fact_scaling_scores"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    date = Column(Date, nullable=False)
    tenant_id = Column(Integer, nullable=False)
    platform = Column(String(20))
    entity_level = Column(String(50), nullable=False)
    entity_id = Column(String(100), nullable=False)
    entity_name = Column(String(255))

    score = Column(Float, nullable=False)  # -1 to +1
    action = Column(String(20))  # scale / watch / fix / pause
    roas_delta = Column(Float)
    cpa_delta = Column(Float)
    cvr_delta = Column(Float)
    ctr_delta = Column(Float)
    freq_penalty = Column(Float)
    emq_penalty = Column(Float)
    vol_penalty = Column(Float)
    health_score = Column(Float)  # 0-100
    recommendations = Column(JSONB)
    computed_at = Column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        Index("ix_fact_scaling_scores_date", "date", "tenant_id"),
        Index("ix_fact_scaling_scores_entity", "entity_id", "date"),
        Index(
            "uq_fact_scaling_scores_entity_day",
            "tenant_id",
            "date",
            "entity_level",
            "entity_id",
            unique=True,
        ),
    )


class CommandCenterDismissal(Base):
    """A user's dismissal of one campaign's Command Center recommendation.

    The campaign stays hidden while its nightly recommendation
    (``FactScalingScore.action``) stays ``dismissed_action`` and shows again
    once it changes (owner decision). Kept apart from ``fact_actions_queue``
    because a dismissal is not an automation action. RLS-scoped by
    tenant_id (migration 074).
    """

    __tablename__ = "command_center_dismissals"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    tenant_id = Column(
        Integer, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    campaign_id = Column(
        Integer, ForeignKey("campaigns.id", ondelete="CASCADE"), nullable=False
    )
    dismissed_action = Column(String(20), nullable=False)
    score_date = Column(Date, nullable=False)
    scaling_score = Column(Float, nullable=True)
    dismissed_by_user_id = Column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at = Column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        Index(
            "ix_command_center_dismissals_tenant_campaign", "tenant_id", "campaign_id"
        ),
    )
