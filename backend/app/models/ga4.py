"""A workspace's Google Analytics 4 connection."""

from datetime import datetime, timezone

from sqlalchemy import Column, Date, DateTime, ForeignKey, Integer, String, Text

from app.db.base_class import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class GA4Connection(Base):
    """One GA4 property per tenant, read with the refresh token of the admin
    who connected it. ``status`` is ``pending_property`` until a property is
    chosen, then ``connected``, or ``error`` when Google refuses access and
    someone must reconnect."""

    __tablename__ = "tenant_ga4_connections"

    id = Column(Integer, primary_key=True, autoincrement=True)
    tenant_id = Column(
        Integer,
        ForeignKey("tenants.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )
    status = Column(String(20), nullable=False, default="pending_property")
    refresh_token_encrypted = Column(Text, nullable=False)
    property_id = Column(String(20), nullable=True)
    property_name = Column(String(255), nullable=True)
    last_error = Column(String(50), nullable=True)
    last_synced_at = Column(DateTime(timezone=True), nullable=True)
    last_synced_date = Column(Date, nullable=True)
    connected_by_user_id = Column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    created_at = Column(DateTime(timezone=True), nullable=False, default=_now)
    updated_at = Column(
        DateTime(timezone=True), nullable=False, default=_now, onupdate=_now
    )
