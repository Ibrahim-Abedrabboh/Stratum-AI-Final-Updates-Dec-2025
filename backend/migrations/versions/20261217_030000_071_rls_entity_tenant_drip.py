"""Add drip executions and WhatsApp messages to the entity-tenant lookup.

The drip open/click tracking routes address a ``drip_execution_logs`` row by
its id, and Meta's signed WhatsApp status webhook names a message by its
``wamid``; neither has a signed-in user. Under row-level security they need
that row's tenant, so ``rls_entity_tenant`` gains the kinds
``drip_execution`` and ``drip_enrollment`` (string ids, for the tracking
routes and for advance tasks queued before they carried a tenant) and
``whatsapp_message`` (wamid). ``wamid`` is not unique, so that kind answers
only when every matching row belongs to one tenant and returns NULL when
the wamid is ambiguous across tenants. Everything else about the function is unchanged from 070:
identifiers only, an allow-list of kinds, NULL for anything else,
SECURITY DEFINER with schema-qualified tables and search_path
``pg_catalog, pg_temp``, EXECUTE revoked from PUBLIC.

Production safety: replaces one function. No table is locked or rewritten.
``downgrade`` restores the 070 definition.

Revision ID: 071_rls_entity_tenant_drip
Revises: 070_rls_entity_tenant_lookup
Create Date: 2026-12-17 03:00:00.000000
"""

from alembic import op

# revision identifiers
revision = "071_rls_entity_tenant_drip"
down_revision = "070_rls_entity_tenant_lookup"
branch_labels = None
depends_on = None

SIGNATURE = "rls_entity_tenant(text, text)"

_HEAD = """
    CREATE OR REPLACE FUNCTION rls_entity_tenant(p_kind text, p_id text)
    RETURNS integer
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path = pg_catalog, pg_temp
    AS $$
    BEGIN
        IF p_kind = 'action' THEN
            RETURN (SELECT tenant_id FROM public.fact_actions_queue
                    WHERE id = p_id::uuid);
        ELSIF p_kind = 'campaign_draft' THEN
            RETURN (SELECT tenant_id FROM public.campaign_draft
                    WHERE id = p_id::uuid);
        ELSIF p_kind = 'publish_log' THEN
            RETURN (SELECT tenant_id FROM public.campaign_publish_log
                    WHERE id = p_id::uuid);
        ELSIF p_kind = 'newsletter_campaign' THEN
            RETURN (SELECT tenant_id FROM public.newsletter_campaigns
                    WHERE id = p_id::integer);
"""

_DRIP = """
        ELSIF p_kind = 'drip_execution' THEN
            RETURN (SELECT tenant_id FROM public.drip_execution_logs
                    WHERE id = p_id);
        ELSIF p_kind = 'drip_enrollment' THEN
            RETURN (SELECT tenant_id FROM public.drip_enrollments
                    WHERE id = p_id);
        ELSIF p_kind = 'whatsapp_message' THEN
            -- wamid is not unique: answer only when every match belongs to
            -- one tenant; ambiguous across tenants returns NULL (fail closed).
            RETURN (SELECT min(tenant_id) FROM public.whatsapp_messages
                    WHERE wamid = p_id
                    HAVING count(DISTINCT tenant_id) = 1);
"""

_TAIL = """
        END IF;
        RETURN NULL;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        RETURN NULL;
    END;
    $$;
"""


def upgrade() -> None:
    """Replace the lookup with drip_execution and whatsapp_message added."""
    op.execute(_HEAD + _DRIP + _TAIL)
    op.execute(f"REVOKE ALL ON FUNCTION {SIGNATURE} FROM PUBLIC")


def downgrade() -> None:
    """Restore the 070 definition (without the kinds added here)."""
    op.execute(_HEAD + _TAIL)
    op.execute(f"REVOKE ALL ON FUNCTION {SIGNATURE} FROM PUBLIC")
