# =============================================================================
# Stratum AI - API v1 Router Configuration
# =============================================================================
"""
Main API router that aggregates all endpoint routers.
"""

from fastapi import APIRouter, Depends

from app.api.v1.endpoints import (  # Previously unregistered endpoints; Gap endpoints; SendGrid inbound webhook; Drip campaigns and push notifications
    advanced_analytics,
    analytics,
    analytics_ai,
    api_keys,
    assets,
    attribution,
    audience_sync,
    audit_services,
    auth,
    autopilot,
    autopilot_enforcement,
    campaign_builder,
    campaigns,
    capi,
    cdp,
    changelog,
    clients,
    cms,
    competitors,
    compliance,
    copilot,
    crm,
    dashboard,
    data_driven_attribution,
    developer,
    drip_campaigns,
    embed_widgets,
    emq_v2,
    feature_flags,
    ga4,
    gdpr,
    gdpr_deletion,
    insights,
    integrations,
    intelligence,
    knowledge_graph,
    landing_cms,
    launch_readiness,
    meta_capi,
    mfa,
    ml_training,
    newsletter,
    notifications,
    oauth,
    onboarding,
    onboarding_agent,
    outbound_integrations,
    pacing,
    paddle_webhook,
    payments,
    predictions,
    profit,
    programmatic,
    push_notifications,
    qa_fixes,
    reporting,
    rules,
    sendgrid_webhook,
    simulator,
    slack,
    stripe_webhook,
    subscription,
    superadmin,
    superadmin_analytics,
    tenant_dashboard,
    tenants,
    tier,
    trust_layer,
    users,
    webhooks,
    whatsapp,
)
from app.auth.permissions import require_super_admin
from app.core.feature_gate import FeatureGate
from app.core.tiers import Feature

api_router = APIRouter()

# Authentication
api_router.include_router(
    auth.router,
    prefix="/auth",
    tags=["Authentication"],
)

# User management
api_router.include_router(
    users.router,
    prefix="/users",
    tags=["Users"],
)

# Tenant management
api_router.include_router(
    tenants.router,
    prefix="/tenants",
    tags=["Tenants"],
)

# Campaigns (Module B)
api_router.include_router(
    campaigns.router,
    prefix="/campaigns",
    tags=["Campaigns"],
)

# Creative Assets / DAM (Module B)
api_router.include_router(
    assets.router,
    prefix="/assets",
    tags=["Digital Assets"],
)

# Automation Rules (Module C)
api_router.include_router(
    rules.router,
    prefix="/rules",
    tags=["Automation Rules"],
)

# Competitor Intelligence (Module D)
api_router.include_router(
    competitors.router,
    prefix="/competitors",
    tags=["Competitor Intelligence"],
)

# ML Simulator (Module A) — What-If Simulator is an Enterprise feature (P0-5)
api_router.include_router(
    simulator.router,
    prefix="/simulate",
    tags=["ML Simulator"],
    dependencies=[Depends(FeatureGate(Feature.WHAT_IF_SIMULATOR))],
)

# Analytics & Dashboard
api_router.include_router(
    analytics.router,
    prefix="/analytics",
    tags=["Analytics"],
)

# GDPR Compliance (Module F) — GDPR tools are an Enterprise feature (P0-5)
api_router.include_router(
    gdpr.router,
    prefix="/gdpr",
    tags=["GDPR Compliance"],
    dependencies=[Depends(FeatureGate(Feature.GDPR_TOOLS))],
)

# Deletion requests stay outside that gate: the right to erasure does not
# depend on the customer's plan.
api_router.include_router(
    gdpr_deletion.router,
    prefix="/gdpr",
    tags=["GDPR Compliance"],
)

# WhatsApp Integration (Module G)
api_router.include_router(
    whatsapp.router,
    prefix="/whatsapp",
    tags=["WhatsApp"],
)

# ML Training & Data Upload
# Model management operates on the GLOBAL, app-wide model registry (upload,
# train, delete .pkl artifacts) — a platform operation, not tenant-scoped.
# Gated to super admins (ML-003): previously every endpoint here was
# unauthenticated, letting anyone upload a pickle (arbitrary-code-execution
# risk on load) or delete production models.
api_router.include_router(
    ml_training.router,
    prefix="/ml",
    tags=["ML Training"],
    dependencies=[Depends(require_super_admin)],
)

# Live Predictions & ROAS Optimization
api_router.include_router(
    predictions.router,
    prefix="/predictions",
    tags=["Live Predictions"],
)

# Conversion API (CAPI) Integration
api_router.include_router(
    capi.router,
    prefix="/capi",
    tags=["Conversion API"],
)

# Meta CAPI QA (Event collection with quality tracking)
api_router.include_router(
    meta_capi.router,
    tags=["Meta CAPI QA"],
)

# Landing Page CMS (Multi-language content management)
api_router.include_router(
    landing_cms.router,
    tags=["Landing CMS"],
)

# EMQ One-Click Fix System
api_router.include_router(
    qa_fixes.router,
    tags=["QA Fixes"],
)

# AI-Powered Analytics (Scaling scores, fatigue, anomalies, recommendations)
api_router.include_router(
    analytics_ai.router,
    prefix="/analytics/ai",
    tags=["AI Analytics"],
)

# Super Admin Dashboard (Platform-level management)
# Gated at the router so every route inherits the DATABASE-backed superadmin
# check. The handlers each call a module-local require_superadmin(request) that
# reads request.state.role — the JWT claim — so a demoted, deactivated or
# deleted superadmin kept full platform access until their token expired.
api_router.include_router(
    superadmin.router,
    prefix="/superadmin",
    tags=["Super Admin"],
    dependencies=[Depends(require_super_admin)],
)

# Launch Readiness (Go-Live wizard)
# Same reason — it carries its own copy of the claim-based helper.
api_router.include_router(
    launch_readiness.router,
    prefix="/superadmin/launch-readiness",
    tags=["Launch Readiness"],
    dependencies=[Depends(require_super_admin)],
)

# Dashboard (Overview metrics, signal health, campaigns, settings)
# Note: dashboard.router already has prefix="/dashboard"
api_router.include_router(
    dashboard.router,
    tags=["Dashboard"],
)

# Tenant Dashboard (Tenant-scoped analytics and settings)
api_router.include_router(
    tenant_dashboard.router,
    prefix="/tenant",
    tags=["Tenant Dashboard"],
)

# Superadmin Analytics (Platform-wide analytics)
# These four routes carried two independent faults.
#
# Mounting: superadmin_analytics.router already declares prefix="/superadmin".
# Adding one here as well served every route at
# /api/v1/superadmin/analytics/superadmin/<route>, while the frontend calls
# /api/v1/superadmin/<route> — so all four endpoints 404'd.
#
# Authorization: each one inlined `getattr(request.state, "is_superadmin",
# False)`, the middleware's own copy of the JWT claim. The dependency below
# loads the User row instead, so a token minted before a demotion cannot
# outlive it.
api_router.include_router(
    superadmin_analytics.router,
    tags=["Superadmin Analytics"],
    dependencies=[Depends(require_super_admin)],
)

# Autopilot (Automated campaign optimization)
# Note: autopilot.router already declares prefix="/tenant/{tenant_id}/autopilot",
# so it must be mounted WITHOUT an extra prefix (matching autopilot_enforcement
# below). Adding "/autopilot" here double-prefixed every route and 404'd the
# frontend, which calls /tenant/{id}/autopilot/*.
api_router.include_router(
    autopilot.router,
    tags=["Autopilot"],
)

# Autopilot Enforcement (Budget/ROAS restrictions)
# Note: autopilot_enforcement.router already has prefix="/tenant/{tenant_id}/autopilot/enforcement"
api_router.include_router(
    autopilot_enforcement.router,
    tags=["Autopilot Enforcement"],
)

# Campaign Builder (Multi-platform campaign creation)
api_router.include_router(
    campaign_builder.router,
    prefix="/campaign-builder",
    tags=["Campaign Builder"],
)

# Feature Flags (Feature toggles and rollouts)
# Note: feature_flags.router already has /tenant/{tenant_id} and /superadmin prefixes
api_router.include_router(
    feature_flags.router,
    tags=["Feature Flags"],
)

# AI Insights (Intelligent recommendations)
api_router.include_router(
    insights.router,
    prefix="/insights",
    tags=["AI Insights"],
)

# Trust Layer (Data quality and signal health)
api_router.include_router(
    trust_layer.router,
    prefix="/trust",
    tags=["Trust Layer"],
)

# EMQ v2 (Event Measurement Quality - Enhanced)
api_router.include_router(
    emq_v2.router,
    tags=["EMQ v2"],
)

# Integrations (HubSpot, CRM, Attribution)
api_router.include_router(
    integrations.router,
    tags=["Integrations"],
)

# Tenant-facing CRM surface. Separate from integrations.router above, which is
# the superadmin contract (require_super_admin + ?tenant_id=). This one derives
# the tenant from the caller's token. The router declares its own
# prefix="/integrations/crm"; do NOT add one here.
api_router.include_router(
    crm.router,
)

# Pacing & Forecasting (Targets, Pacing Alerts, EOM Projections)
api_router.include_router(
    pacing.router,
    prefix="/pacing",
    tags=["Pacing & Forecasting"],
)

# Profit ROAS (Products, COGS, Profit Calculations)
api_router.include_router(
    profit.router,
    prefix="/profit",
    tags=["Profit ROAS"],
)

# Multi-Touch Attribution (MTA)
api_router.include_router(
    attribution.router,
    tags=["Attribution"],
)

# Data-Driven Attribution (ML-based)
api_router.include_router(
    data_driven_attribution.router,
    tags=["Data-Driven Attribution"],
)

# Automated Reporting (Scheduled reports, PDF generation, multi-channel delivery)
api_router.include_router(
    reporting.router,
    prefix="/reporting",
    tags=["Automated Reporting"],
)

# Audit Services (EMQ, Offline Conversions, A/B Testing, LTV, etc.)
# NOTE: audit_services.router already declares prefix="/audit-services".
# Adding "/audit" here served all 40 routes at /api/v1/audit/audit-services/…
# while the frontend calls /api/v1/audit-services/… — the entire surface 404'd.
api_router.include_router(
    audit_services.router,
    tags=["Audit Services"],
)

# Newsletter & Email Campaigns
# Note: newsletter.router already has prefix="/newsletter"
api_router.include_router(
    newsletter.router,
    tags=["Newsletter"],
)

# Multi-Factor Authentication (2FA/MFA)
# Note: mfa.router already has prefix="/mfa"
api_router.include_router(
    mfa.router,
    tags=["MFA"],
)

# Onboarding (Guided setup wizard)
# Note: onboarding.router already has prefix="/onboarding"
api_router.include_router(
    onboarding.router,
    tags=["Onboarding"],
)

# Google Analytics 4 connection. Mounted before the ad platforms: both live
# under /oauth, whose /{platform}/... routes would otherwise match "ga4".
api_router.include_router(
    ga4.router,
    tags=["Google Analytics 4"],
)

# OAuth (Platform authorization flows)
# Note: oauth.router already has prefix="/oauth"
api_router.include_router(
    oauth.router,
    tags=["OAuth"],
)

# Notifications (In-app notifications)
# Note: notifications.router already has prefix="/notifications"
api_router.include_router(
    notifications.router,
    tags=["Notifications"],
)

# API Keys Management
# Note: api_keys.router already has prefix="/api-keys"
api_router.include_router(
    api_keys.router,
    tags=["API Keys"],
)

# Programmatic API (authenticated by X-API-Key, not JWT)
# Note: programmatic.router already has prefix="/programmatic"
api_router.include_router(
    programmatic.router,
    tags=["Programmatic API"],
)

# CDP (Customer Data Platform)
# Note: cdp.router already has prefix="/cdp"
api_router.include_router(
    cdp.router,
    tags=["CDP"],
)

# Changelog
# Note: changelog.router already has prefix="/changelog"
api_router.include_router(
    changelog.router,
    tags=["Changelog"],
)

# Client Management
api_router.include_router(
    clients.router,
    prefix="/clients",
    tags=["Clients"],
)

# =============================================================================
# Previously Unregistered Endpoints
# =============================================================================

# CMS (Content Management System - Blog, Pages, Contact)
# Note: cms.router already has prefix="/cms"
api_router.include_router(
    cms.router,
    tags=["CMS"],
)

# Knowledge Graph (Insights, Analytics, Problem Detection)
api_router.include_router(
    knowledge_graph.router,
    prefix="/knowledge-graph",
    tags=["Knowledge Graph"],
)

# Tier Management (Subscription tiers and feature gates)
# Note: tier.router already has prefix="/tier"
api_router.include_router(
    tier.router,
    tags=["Tier"],
)

# Webhooks (Inbound webhook processing)
# Note: webhooks.router already has prefix="/webhooks"
api_router.include_router(
    webhooks.router,
    tags=["Webhooks"],
)

# Payments (Stripe payment processing)
# Note: payments.router already has prefix="/payments"
api_router.include_router(
    payments.router,
    tags=["Payments"],
)

# Stripe Webhooks (Stripe event processing)
api_router.include_router(
    stripe_webhook.router,
    tags=["Stripe Webhooks"],
)

# Paddle Webhooks (Paddle Billing event processing)
# Registered unconditionally alongside Stripe's: which gateway is *active* is
# decided by settings.payment_gateway at the /payments routes, but both webhook
# endpoints stay mounted so a gateway switch never strands in-flight events
# from the other one.
api_router.include_router(
    paddle_webhook.router,
    tags=["Paddle Webhooks"],
)

# Subscription Management
# Note: subscription.router already has prefix="/subscription"
api_router.include_router(
    subscription.router,
    tags=["Subscription"],
)

# Slack Integration
# Note: slack.router already has prefix="/slack"
api_router.include_router(
    slack.router,
    tags=["Slack"],
)

# Onboarding Agent (AI-powered onboarding assistant)
# Note: onboarding_agent.router already has prefix="/onboarding-agent"
api_router.include_router(
    onboarding_agent.router,
    tags=["Onboarding Agent"],
)

# Embeddable Widgets (External dashboard widgets)
# Note: embed_widgets.router already has prefix="/embed-widgets"
api_router.include_router(
    embed_widgets.router,
    tags=["Embed Widgets"],
)

# CDP Audience Sync (Push segments to ad platforms)
# Note: audience_sync.router already has prefix="/cdp/audience-sync"
api_router.include_router(
    audience_sync.router,
    tags=["CDP Audience Sync"],
)

# AI Copilot Chat (Feature #4)
# Note: copilot.router already has prefix="/copilot"
api_router.include_router(
    copilot.router,
    tags=["AI Copilot"],
)

# AI Intelligence (Gap #3)
# NOTE: intelligence.router already declares prefix="/analytics/insights".
# No frontend calls these, so nothing was visibly broken — but they were served
# at /api/v1/intelligence/analytics/insights/…, which is not a path anyone
# would write on purpose.
api_router.include_router(
    intelligence.router,
    tags=["AI Intelligence"],
)

# Advanced Analytics (Gap #4)
# NOTE: the router already declares prefix="/analytics/advanced"; do NOT add it
# again here or the routes mount at /analytics/advanced/analytics/advanced/*.
api_router.include_router(
    advanced_analytics.router,
    tags=["Advanced Analytics"],
)

# Compliance (Gap #5)
# NOTE: compliance.router already declares prefix="/admin/compliance".
# As above — no frontend callers, but the served path was
# /api/v1/compliance/admin/compliance/….
api_router.include_router(
    compliance.router,
    tags=["Compliance"],
)

# Outbound Integrations (Gap #6)
# NOTE: the router already declares prefix="/integrations/outbound"; do NOT add
# it again here or the routes mount at
# /integrations/outbound/integrations/outbound/*.
api_router.include_router(
    outbound_integrations.router,
    tags=["Outbound Integrations"],
)

# Developer Portal (Gap #8)
# NOTE: the router already declares prefix="/developer"; do NOT add it again
# here or the routes mount at /developer/developer/*.
api_router.include_router(
    developer.router,
    tags=["Developer Portal"],
)

# SendGrid Inbound Webhook (no auth — verified by URL token)
api_router.include_router(
    sendgrid_webhook.router,
    tags=["SendGrid Webhooks"],
)

# Drip Campaigns — Automated email sequences
# Note: drip_campaigns.router has prefix="/drip-campaigns"
# Open-pixel, click and unsubscribe routes.
#
# Registered BEFORE the gated router, and the order is load-bearing: routes match
# in registration order, and `/drip-campaigns/unsubscribe` has the same shape as
# `/drip-campaigns/{sequence_id}`. Included second, every unsubscribe click would
# bind to the sequence handler instead — a 503 while the feature flag is off, and
# a 404 while it is on. Registered first, the literal path wins.
#
# Separate from the gated router because these links live in emails that have
# already been delivered; turning the feature off later must not turn a
# recipient's opt-out into an error.
api_router.include_router(
    drip_campaigns.public_router,
    tags=["Drip Campaigns"],
)
api_router.include_router(
    drip_campaigns.router,
    tags=["Drip Campaigns"],
)

# Push Notifications — Web Push via VAPID
# Note: push_notifications.router has prefix="/push-notifications"
api_router.include_router(
    push_notifications.router,
    tags=["Push Notifications"],
)
