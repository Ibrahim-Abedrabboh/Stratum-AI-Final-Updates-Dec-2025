"""Allow-listed tenant lookup for tasks keyed by an entity id.

RLS activation plan, pre-cutover wiring (``audit/RLS-ACTIVATION-PLAN.md``).

Some Celery tasks receive only an entity id: an approved action to apply or
roll back, a campaign draft to publish, a publish log to retry. Under
row-level security a task with no tenant context cannot read that row, so it
could never run. ``rls_entity_tenant(kind, id)`` answers one question, the
tenant that owns the entity, for a fixed allow-list of kinds, and returns
nothing else. The task then sets that tenant as its context and reads the
row through the normal RLS-enforced path. An unknown kind returns NULL, so
the task finds nothing (fail closed).

Allowed kinds (each table's ``id`` is a UUID):

* ``action``: ``fact_actions_queue``
* ``campaign_draft``: ``campaign_draft``
* ``publish_log``: ``campaign_publish_log``

Hardened like migration 069: tables schema-qualified, ``search_path`` set to
``pg_catalog, pg_temp``, ``EXECUTE`` revoked from ``PUBLIC``. A malformed id
returns NULL instead of raising. The function owner must hold ``BYPASSRLS``
once the app leaves the superuser (phase 4).

Production safety: creates one function. No table is locked or rewritten.
``downgrade`` drops it.

Revision ID: 070_rls_entity_tenant_lookup
Revises: 069_rls_auth_lookup_functions
Create Date: 2026-12-17 02:00:00.000000
"""

from alembic import op

# revision identifiers
revision = "070_rls_entity_tenant_lookup"
down_revision = "069_rls_auth_lookup_functions"
branch_labels = None
depends_on = None

SIGNATURE = "rls_entity_tenant(text, text)"


def upgrade() -> None:
    """Create the allow-listed entity-tenant lookup."""
    op.execute(
        """
        CREATE OR REPLACE FUNCTION rls_entity_tenant(p_kind text, p_id text)
        RETURNS integer
        LANGUAGE plpgsql STABLE SECURITY DEFINER
        SET search_path = pg_catalog, pg_temp
        AS $$
        DECLARE
            v_id uuid;
        BEGIN
            BEGIN
                v_id := p_id::uuid;
            EXCEPTION WHEN invalid_text_representation THEN
                RETURN NULL;
            END;
            IF p_kind = 'action' THEN
                RETURN (SELECT tenant_id FROM public.fact_actions_queue WHERE id = v_id);
            ELSIF p_kind = 'campaign_draft' THEN
                RETURN (SELECT tenant_id FROM public.campaign_draft WHERE id = v_id);
            ELSIF p_kind = 'publish_log' THEN
                RETURN (SELECT tenant_id FROM public.campaign_publish_log WHERE id = v_id);
            END IF;
            RETURN NULL;
        END;
        $$;
        """
    )
    op.execute(f"REVOKE ALL ON FUNCTION {SIGNATURE} FROM PUBLIC")


def downgrade() -> None:
    """Drop the lookup."""
    op.execute(f"DROP FUNCTION IF EXISTS {SIGNATURE}")
