"""Enable row-level security on every tenant table that still lacks a policy.

B-022 / RLS activation plan phase 2 (``audit/RLS-ACTIVATION-PLAN.md``).

Migrations 032, 034, 055 and 056 wrapped each table in "skip if it does not
exist". Several names in those lists never matched a real table (032 lists
``campaign_drafts``, ``tenant_ad_accounts``, ``tenant_platform_connections``
and ``campaign_publish_logs``; the tables are singular), and tables added
later were never listed, so 47 tables holding a ``tenant_id`` had no policy.
This revision covers them with the same rule the earlier ones use:

    tenant_id = current_tenant_id() OR is_superadmin()

for reads and writes (``WITH CHECK``), so a row can neither be seen nor
written under another tenant's context.

``changelog_entries`` holds platform-wide entries with ``tenant_id IS NULL``;
an extra read-only policy keeps those visible to every tenant. Rows with a
NULL ``tenant_id`` in the other nullable tables (``newsletter_*``,
``rls_audit_log``) are platform rows and are visible to a verified
superadmin only.

The test ``tests/integration/test_rls_policy_coverage.py`` now fails if any
table with a ``tenant_id`` column has no policy, so a table cannot slip
through again.

Production safety:

* No data is read or rewritten. ``ENABLE``/``FORCE ROW LEVEL SECURITY`` and
  ``CREATE POLICY`` are catalog changes; each takes a brief ACCESS EXCLUSIVE
  lock on its table, held only for the catalog update.
* The application still connects as a superuser (phases 1-4 of the plan), and
  superusers bypass row-level security, so query results do not change.
  Enforcement starts only at the staging/production role cutover.
* Tables are skipped when absent, as in the earlier revisions; the coverage
  test in CI is what catches a skipped table.
* ``SET LOCAL lock_timeout = '5s'`` makes a blocked ALTER fail fast rather
  than queue traffic; rerun at a quieter moment if it times out.
* ``downgrade`` drops the policies created here and disables RLS on these
  tables, except the six that earlier revisions also list (see
  ``EARLIER_LISTED``), which keep their protection.

Revision ID: 068_rls_close_coverage_gaps
Revises: 067_add_paddle_billing_ids
Create Date: 2026-12-17 00:00:00.000000
"""

from alembic import op

# revision identifiers
revision = "068_rls_close_coverage_gaps"
down_revision = "067_add_paddle_billing_ids"
branch_labels = None
depends_on = None

TABLES = [
    "api_keys",
    "campaign_draft",
    "campaign_metrics",
    "campaign_publish_log",
    "changelog_entries",
    "client_requests",
    "clients",
    "dim_creative",
    "drip_enrollments",
    "drip_execution_logs",
    "drip_sequence_versions",
    "drip_sequences",
    "emq_playbook_item_state",
    "fact_alerts",
    "fact_budget_actions",
    "fact_cost_allocation_daily",
    "fact_creative_daily",
    "fact_ga4_daily",
    "fact_platform_daily",
    "fact_scaling_scores",
    "feature_usage",
    "invoices",
    "ml_predictions",
    "newsletter_campaigns",
    "newsletter_templates",
    "notification_preferences",
    "notifications",
    "platform_connectors",
    "platform_rate_limits",
    "push_notification_log",
    "push_subscriptions",
    "rls_audit_log",
    "rule_executions",
    "slack_integrations",
    "subscriptions",
    "tenant_ad_account",
    "tenant_encryption_keys",
    "tenant_onboarding",
    "tenant_platform_connection",
    "tenant_revenue_monthly",
    "tenant_usage_daily",
    "user_tenant_memberships",
    "webhooks",
    "whatsapp_contacts",
    "whatsapp_conversations",
    "whatsapp_messages",
    "whatsapp_templates",
]

# Earlier revisions (034, 055) list these tables too. Their existence checks
# skipped them wherever the table was created later, which is the case in a
# database built by the migration chain, but a database built another way may
# already hold their policies. For these tables 068 only adds the policy when
# it is missing and never replaces it, and downgrade leaves them untouched so
# it cannot strip protection that an earlier revision put there.
EARLIER_LISTED = {
    "campaign_draft",
    "campaign_publish_log",
    "changelog_entries",
    "tenant_ad_account",
    "tenant_onboarding",
    "tenant_platform_connection",
}

# Lock waits fail fast instead of queueing traffic behind a held lock;
# rerun the migration at a quieter moment if it times out.
LOCK_TIMEOUT = "SET LOCAL lock_timeout = '5s'"

# Tables whose NULL-tenant rows are global content every tenant may read.
GLOBAL_READ_TABLES = ["changelog_entries"]

POLICY = "tenant_isolation_policy"
GLOBAL_READ_POLICY = "global_read_policy"


def _if_table_exists(table: str, body: str) -> str:
    return f"""
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND table_name = '{table}'
                  AND column_name = 'tenant_id'
            ) THEN
                {body}
            ELSE
                RAISE NOTICE 'Table {table} has no tenant_id column, skipping RLS';
            END IF;
        END $$;
    """


def upgrade() -> None:
    """Enable and force RLS with a tenant policy on each uncovered table."""
    op.execute(LOCK_TIMEOUT)
    for table in TABLES:
        create = f"""
                    CREATE POLICY {POLICY} ON {table}
                        FOR ALL
                        USING (tenant_id = current_tenant_id() OR is_superadmin())
                        WITH CHECK (
                            tenant_id = current_tenant_id() OR is_superadmin()
                        );
        """
        if table in EARLIER_LISTED:
            policy_sql = f"""
                IF NOT EXISTS (
                    SELECT 1 FROM pg_policies
                    WHERE schemaname = 'public'
                      AND tablename = '{table}'
                      AND policyname = '{POLICY}'
                ) THEN
                    {create}
                END IF;
            """
        else:
            policy_sql = f"DROP POLICY IF EXISTS {POLICY} ON {table};\n{create}"
        op.execute(
            _if_table_exists(
                table,
                f"""
                ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
                ALTER TABLE {table} FORCE ROW LEVEL SECURITY;
                {policy_sql}
                """,
            )
        )

    for table in GLOBAL_READ_TABLES:
        op.execute(
            _if_table_exists(
                table,
                f"""
                DROP POLICY IF EXISTS {GLOBAL_READ_POLICY} ON {table};
                CREATE POLICY {GLOBAL_READ_POLICY} ON {table}
                    FOR SELECT
                    USING (tenant_id IS NULL);
                """,
            )
        )


def downgrade() -> None:
    """Remove the policies added here and turn RLS off on these tables.

    Tables in ``EARLIER_LISTED`` keep RLS and their tenant policy: an earlier
    revision may own them, and leaving protection on is the safe direction.
    """
    op.execute(LOCK_TIMEOUT)
    for table in GLOBAL_READ_TABLES:
        op.execute(
            _if_table_exists(
                table, f"DROP POLICY IF EXISTS {GLOBAL_READ_POLICY} ON {table};"
            )
        )
    for table in TABLES:
        if table in EARLIER_LISTED:
            continue
        op.execute(
            _if_table_exists(
                table,
                f"""
                DROP POLICY IF EXISTS {POLICY} ON {table};
                ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY;
                ALTER TABLE {table} DISABLE ROW LEVEL SECURITY;
                """,
            )
        )
