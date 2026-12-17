# Row-Level Security activation plan (B-021, B-022)

Status: **phases 1 and 2 implemented** on branch `sweetclaude-audit-phase2`
(owner approval 2026-12-17: "tenant data must be separated and isolated").
Phase 3 is partly done: isolation is proven under a non-superuser role in CI,
but the full suite does not yet run as one. See "Progress" at the end.

## Goal

The database itself refuses to return or write another tenant's rows, even if
application code forgets a `WHERE tenant_id = …`. Today isolation rests only on
application filters (several of which were missing; see B-036..B-039).

## Where things stand (verified 2026-12-17)

| Fact | Evidence | Consequence |
|---|---|---|
| Policies exist on ~55 tables, keyed on `current_tenant_id()` which reads `app.tenant_id` | `migrations/versions/…032_add_row_level_security.py`, `034`, `055`, `056` | The rules are written but never fed |
| No application code sets `app.tenant_id` or `app.is_superadmin` | `grep -rn "app.tenant_id\|set_config\|set_tenant_context" backend/app` → nothing | Every request runs with tenant 0 |
| Policies use `FORCE ROW LEVEL SECURITY`, but **superusers bypass RLS entirely** | Postgres semantics | Nothing breaks today only because the app connects as a superuser |
| Production and CI connect as `POSTGRES_USER` (the image's bootstrap superuser) | `docker-compose.prod.yml:78`, `ci.yml` `POSTGRES_USER=test` | RLS is inert in production |
| PgBouncer runs in **transaction** pooling mode | `docker-compose.prod.yml` `POOL_MODE: transaction` | Tenant context must be **transaction-local** (`set_config(…, true)`); a session-level `SET` would leak between tenants on a pooled connection |
| 25 tenant tables have no policy | migration audit (B-022): `api_keys`, `tenant_encryption_keys`, `webhooks`, `slack_integrations`, `whatsapp_*` (4), `push_*` (2), `drip_*` (4), `notifications`, `notification_preferences`, `clients`, `client_requests`, `campaign_metrics`, `ml_predictions`, `rule_executions`, `user_tenant_memberships`, `emq_playbook_item_state`, `newsletter_campaigns`, `newsletter_templates` | Even once active, these stay open |
| ~28 modules open their own sessions (`async_session_factory()`, `SyncSessionLocal()`), mostly Celery tasks | grep | Workers must set context too, or they will see nothing |

**Switching to a non-superuser role before the app sets context would return
zero rows for every query: a full outage.** The order below avoids that.

## Design

1. **Two database roles**
   - `stratum_owner`: owns the schema, runs Alembic migrations. Not used at runtime.
   - `stratum_app`: runtime role for API and workers. `NOSUPERUSER NOBYPASSRLS`,
     `SELECT/INSERT/UPDATE/DELETE` on tables, `USAGE` on sequences. Not the table owner.
   - (Optional, only if a job truly must span tenants) `stratum_system` with
     `BYPASSRLS`, used by a short, reviewed allow-list of platform jobs. Preferred
     alternative: such jobs loop over tenants and set context per tenant, so no
     bypass role exists at all.

2. **Context per transaction**
   - A `contextvars.ContextVar` holds the current tenant id (and a DB-verified
     superadmin flag).
   - It is set by the existing auth path (`TenantMiddleware` / `get_current_user`).
     Never set from request input.
   - A SQLAlchemy `after_begin` event on every session runs
     `SELECT set_config('app.tenant_id', :t, true), set_config('app.is_superadmin', :s, true)`.
     `true` makes it transaction-local, which is correct under PgBouncer transaction pooling.
   - With no tenant in context, nothing is set, so the database returns no rows.
     That is fail-closed by design.
   - `app.is_superadmin` is set only after `require_super_admin`'s database
     check, never from the JWT claim alone.

3. **Workers**
   - A `tenant_scope(tenant_id)` context manager, used by every Celery task that
     touches tenant data. Tasks already take `tenant_id`, per the Celery rules.
   - Sweeps that iterate tenants open one scoped transaction per tenant.
   - Cross-tenant platform jobs (rollups, billing) are listed explicitly and each
     gets a review.

4. **Coverage**
   - A new forward migration enables RLS on the 25 uncovered tables. Existing
     migrations are not edited.
   - The two `newsletter_*` tables have a nullable `tenant_id`; platform rows
     (NULL) are visible only to superadmin.
   - A CI test fails if any table with a `tenant_id` column has no policy in
     `pg_policies`. That stops the silent-skip drift seen in 034 and 055.

## Phases

| # | Change | Proves | Risk to production |
|---|---|---|---|
| 1 | Context plumbing (contextvar, `after_begin` hook, `tenant_scope`) in API and workers. Still runs as superuser. | Unit and integration tests show `current_setting('app.tenant_id')` is set correctly for every route and task. | None: the superuser still bypasses RLS |
| 2 | Migration: policies on the 25 uncovered tables, plus the `pg_policies` coverage test. | The coverage test passes. | None (superuser) |
| 3 | **CI runs the integration suite as `stratum_app`** (non-superuser) against the pgvector + AGE image. | Every existing test passes with RLS enforced. New tests prove tenant A gets 0 rows from tenant B's tables even with the app-level filter removed. | None: CI only |
| 4 | Migration creates the `stratum_app` role and grants (idempotent; password from env/secret). Compose and deployment config gain `DATABASE_URL_APP`, with the app still on the superuser by default. | Staging boots with either URL. | None |
| 5 | **Staging cutover** to `stratum_app`; soak for 1 week with logs watched for empty-result anomalies. | Real traffic works under RLS. | Staging only |
| 6 | **Production cutover**: point API and workers at `stratum_app` via PgBouncer. | — | Rollback = switch `DATABASE_URL` back to the owner role (one config change, no data change) |
| 7 | Remove superuser credentials from app services; keep them only for migrations and break-glass. | — | — |

## Verification checklist (each phase)

- Backend unit and integration suites green. Integration runs as `stratum_app` from phase 3 onward.
- New isolation tests, per sensitive table: insert as tenant A, read as tenant B → 0 rows; update/delete as B → 0 rows affected; insert with A's `tenant_id` while scoped to B → rejected by `WITH CHECK`.
- `pg_policies` coverage test: no tenant table without a policy.
- Celery smoke run: each scheduled task completes under `stratum_app` with tenant scope.
- PgBouncer check: two concurrent requests for different tenants on one pooled connection never see each other's context.

## Decisions taken

- RLS will be enforced (owner, 2026-12-17).
- Transaction-local context (forced by PgBouncer transaction mode).
- Fail closed when no tenant context is set.

## Open questions for the owner (needed before phase 6, not before phase 1)

- Which production jobs may legitimately span tenants? Proposed allow-list: signal-health rollup, attribution-variance rollup, billing usage rollup, sync fan-out, newsletter send (platform list). Default: per-tenant loop, no bypass role.
- Who holds the `stratum_owner` password, and how break-glass access is logged.

## Rough effort

Phases 1–3 are one PR, about 2–3 days including tests. Phase 4 is a small PR. Phases 5–6 are operational and need someone with access to staging and production.


## Progress (2026-12-17)

### Done

- **Phase 1** (`83a43b3`, `94f8fd0`): `app/db/tenant_context.py`.
  - An `after_begin` listener writes `app.tenant_id` and `app.is_superadmin` transaction-locally on every transaction. It always writes them; with no tenant the value is empty, so the database sees tenant 0.
  - The tenant comes from:
    - the signed JWT tenant claim (`TenantMiddleware`);
    - the API key's tenant;
    - the user row (`get_current_user`);
    - Celery `task_prerun` (the task's `tenant_id` argument).
  - The superadmin flag is set only by `require_super_admin` after its database check. A superadmin's `X-Tenant-ID` reaches the database only at that point.
- **Phase 2** (`8a0ba52`, `3677d48`): migration 068 covers **47** tenant tables, not 25. Migration 032 had listed plural names for singular tables, so its existence check skipped them.
  - The test `test_every_tenant_table_has_rls_and_a_policy` fails on any uncovered table.
- **Phase 3, partial:** `tests/integration/test_rls_policy_coverage.py` switches to a `NOSUPERUSER NOBYPASSRLS` role with `SET LOCAL ROLE`. It proves:
  - no context means no rows;
  - tenant A cannot read, update, delete or insert tenant B's rows;
  - a verified superadmin sees all rows;
  - global changelog rows are read-only.

### Phase 3 worklist (must be done before running the full suite as `stratum_app`)

These come from the tenancy and migration reviews. Each one fails closed under RLS, which means it breaks a feature rather than leaking data.

1. **Pre-authentication lookups read RLS tables with no tenant.**
   - Login, OTP and forgot-password look users up by email hash.
   - `get_api_key_principal` looks API keys up by hash.
   - Paddle webhooks read `subscriptions` and `invoices`.
   - Proposed fix: narrow `SECURITY DEFINER` lookup functions, each returning only the id and tenant of one row. Do not use a general bypass.
2. **Cross-tenant sweeps need a tenant scope.**
   - Sweeps such as `workers/tasks/billing.py`, `ml.py` and `cdp.py` loop over tenants without `tenant_scope(tid)` plus a commit per tenant. `signal_health_rollup` already does this.
3. **Superadmin routes that use `require_role(SUPERADMIN)` from the JWT** never set the verified flag. They should depend on `require_super_admin` instead.
4. **`get_current_user` replaces the tenant chosen by a verified superadmin** with the superadmin's home tenant. Keep the chosen tenant for verified superadmins.
5. **`app.tenancy.deps.get_db` opens a second session.** Alias it to `get_async_session` so a route cannot hold two sessions with different contexts.
6. **Celery tasks whose tenant argument is not named `tenant_id`** run unscoped (fail closed). Rename those arguments or scope them explicitly.
7. **Then run the integration suite as `stratum_app`** in CI. Phase 4 creates that role.

### Not verified here

- Migration 068 `downgrade`: the sandbox refused a downgrade on the test database because of the rule against destructive database commands. Review it on a staging copy: upgrade, downgrade, then upgrade again, comparing `pg_policies`.
- That the production runtime role is a superuser. Compose says it is, but the real `.env` is not in the repository. Check before deploying:
  `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user;`

## Progress (2026-12-17, phase 3)

Branch `sweetclaude-audit-rls-phase3`.

### What changed

- **RLS-enforced test mode** (`682dd38`). With `STRATUM_TEST_RLS=1`, every integration-test request runs as `stratum_app_test`, a role with neither superuser nor BYPASSRLS. Fixtures still seed data as the superuser.
  - First run: **78 failed, 2287 passed**.
  - Latest run: **1 failed, 2369 passed**. The remaining failure was the CMS item, now decided (see "Decided and done").
- **Pre-authentication lookups** (`81efcd3`, migration 069). Four narrow `SECURITY DEFINER` functions answer one question each and return only ids:
  - the tenant of a user;
  - the (user, tenant) pairs for an email hash;
  - a user's membership tenants;
  - the tenant of an API-key hash.
  
  `search_path` is pinned and `PUBLIC` has no `EXECUTE`. **The migration owner must hold `BYPASSRLS`** (phase 4).
- **Auth wiring** (`915e045`). Login, register, MFA, refresh, password reset, invite, email verification, the tenant list and switch, API keys, `get_current_user`, `require_super_admin` and the OAuth callback now each read inside the right tenant.
  - An active superadmin confirmed by the database row gets the verified flag.
  - `tenancy.deps.get_db` is now the same session as `get_async_session`.
- **Re-scoping inside a transaction** (`5b7fbdf`). A `before_cursor_execute` hook re-applies the context whenever it changes. This covers sweeps and raw engine connections.
- **Sweeps** (`39df8d4`). Each beat sweep that loops over tenants now sets the tenant at the start of every iteration.
- **Audit queue** (`531b982`, `33b8240`). Fixed a bug that predates this work: every queued batch had been dropped with a `TypeError`. Each row is now written under its own tenant.

### Still open

- **Celery tasks keyed by something other than `tenant_id`.** Examples include `publish_campaign(draft_id)`, `rollback_action`, the newsletter, drip and WhatsApp schedulers, the CMS publisher, rule evaluation and the CRM sync-all tasks.
  - Under RLS each task must load its entity's tenant first, or be put on the cross-tenant allow-list.
  - The allow-list is the owner question already listed above.
- **CI.** Switch the integration job to `STRATUM_TEST_RLS=1` once the CMS decision below is made, so the gate enforces RLS.
- **B-052 tasks.** Tasks such as `attribution_variance_rollup` are being rewritten under B-052 and get scoped in that rewrite.

### Decided and done

- **CMS user administration** (owner, 2026-12-17). These routes require a database-verified platform superadmin (`e5ec5ab`). The CMS Users page shows its controls only to superadmins.
- **Superadmin bypass** (`1fc31f3`). It applies only on superadmin routes, through `require_super_admin` or `deps.require_superadmin()`. Ordinary routes keep the tenant safety net for superadmins too.
- **CI** (`41fe93e`). The integration step runs with `STRATUM_TEST_RLS=1`. Local result: 2383 passed, 1 skipped.

### Still to wire before the production role switch (fail closed until then)

- **Public endpoints that resolve a tenant from a signed payload or token.** These are the Paddle, Meta, WhatsApp and HubSpot webhooks, the HubSpot callback, and the drip unsubscribe and tracking routes. Scope them only from values the server has verified: a provider signature or an HMAC-signed token.
- **Celery tasks keyed by something other than `tenant_id`.** Each must resolve its entity's tenant first, or go on the cross-tenant allow-list.
- **Phase 4 checks.** The migration owner must hold `BYPASSRLS`, so that the 069 lookup functions see rows; without it every login finds no user. `EXECUTE` on the four functions must be granted to the runtime role only. Add a deployment check that asserts both.

## Progress (2026-12-17, pre-cutover wiring)

Branch `sweetclaude-audit-rls-wiring`.

### Test mode now covers more code paths
With `STRATUM_TEST_RLS=1`, the app's own engines also connect as the restricted role. This brings webhooks, Celery tasks and any code that opens its own session under the test mode.

### Fixed
- **Autopilot action worker:** single-action apply, rollback, the queue sweep and the claim step.
- **Newsletter:** tracking, the SendGrid webhook, the scheduler and the send task.
- **Campaign publish:** `publish_campaign` and `publish_retry`.
- **Lookup function:** migration 070, `rls_entity_tenant(kind, id)`, restricted to an allow-list of tables.
- **Paddle webhook:** checked, no change needed. It writes only to `tenants`, which has no RLS.

### Still to wire before the production role switch
None of these have tests that reach the database yet, so each needs a failing test first.

- **WhatsApp webhook:** HMAC-verified. Resolve the tenant from the phone-number id.
- **Drip unsubscribe and tracking:** the unsubscribe token is HMAC-signed and carries the tenant. Tracking needs an `execution` lookup kind.
- **HubSpot webhook and callback, and Meta inbound webhooks:** scope from the verified payload or the OAuth state.
- **Beat sweeps that do not take a `tenant_id`:**
  - rule evaluation;
  - scheduled WhatsApp messages;
  - drip due steps, stale claims and enrolment;
  - ad-account sync and token refresh;
  - CRM sync-all and write-backs;
  - audience auto-sync;
  - attribution rollup;
  - the stratum automation runner and data sync;
  - cleanup jobs.

  Each loops per tenant, or the owner adds it to a reviewed cross-tenant allow-list.

## Progress (2026-12-17, wiring part 2)

Branch `sweetclaude-audit-rls-wiring-2`. Every item below has a test that fails under `STRATUM_TEST_RLS=1` without the change.

### Done
- **Public routes**
  - Drip unsubscribe scopes to the tenant named in its signed token.
  - Drip open/click tracking resolves the tenant from the execution record.
  - The WhatsApp status webhook resolves the tenant from the message's `wamid`.
  - Migration 071 adds `drip_execution`, `drip_enrollment` and `whatsapp_message` to `rls_entity_tenant`.
- **Beat sweeps**, each now walking tenants one at a time:
  - drip steps, stale claims, inactivity and ROAS-drop enrolments, and the step task;
  - scheduled WhatsApp messages;
  - rule evaluation;
  - ad-account sync and token refresh;
  - CRM sync and write-backs;
  - audience auto-sync;
  - pipeline health.
- **Checked, no change needed**
  - Paddle writes only to `tenants`.
  - HubSpot OAuth goes through the OAuth callback, which was already fixed.
  - No inbound Meta webhook is mounted.
  - The Stripe webhook is migration leftover and is not extended.

### Remaining before the production role switch
- **`attribution_variance_rollup`**: broken under B-052. It gets scoped in that rewrite.
- **`connector_health_check`**: see B-078.
- **The stratum automation runner and data-sync tasks**: not on the schedule. Scope them if they are ever scheduled.
- **Phase 4**: create the `stratum_app` role and grants, give the migration owner `BYPASSRLS`, and add a deployment check for both.

## Phase 4 (2026-12-17): done on branch `sweetclaude-audit-rls-phase4`

- **Migration 072** creates `stratum_app` with no superuser, no BYPASSRLS, no CREATEDB and no CREATEROLE. It has no login until cutover.
  - Grants: `USAGE` on `public`, read/write on its tables, use of sequences, and `EXECUTE` on the five lookup functions.
  - Default privileges cover tables and sequences that future migrations add.
- **`MIGRATION_DATABASE_URL`**: Alembic uses the owner URL; the app can then use `stratum_app`. Production compose sets it to today's value, so it changes nothing yet.
- **`scripts/check_rls_readiness.py`** (built on `app.db.rls_readiness`) is a read-only check that exits non-zero on any missing prerequisite.
- **CI's RLS mode** now runs as the migration-created `stratum_app`.

## Cutover runbook (phase 5 on staging, then phase 6 in production)

Every step is reversible. Run staging first and soak it for one week.

1. **Deploy** the release that contains migration 072, with the app still on the owner role.
2. **Check readiness** as the owner:
   ```bash
   cd backend && MIGRATION_DATABASE_URL=<owner sync URL> python scripts/check_rls_readiness.py
   ```
   It must print `Ready`.
   - If the role or its privileges are missing (for example because 072 ran as a role without `CREATEROLE`), run it with `--grant`. That re-applies 072's grants idempotently and never sets a password.
   - If it reports that a lookup function's owner cannot bypass RLS, the migration owner must be a superuser or have `BYPASSRLS`.
   - `stratum_app` is a cluster-wide role, so use one database cluster per environment. Otherwise a single password applies to staging and production.
3. **Give `stratum_app` a login.** Take the password from the secret store and enter it in `psql` interactively. Never put it in a file or in shell history.
   ```sql
   ALTER ROLE stratum_app LOGIN PASSWORD :'pw';
   ```
4. **Let PgBouncer authenticate `stratum_app`.** The `edoburu/pgbouncer` image builds its user list only from `DATABASE_URL`. Before cutover, add `stratum_app` to a mounted `userlist.txt` (using the SCRAM secret from `pg_authid`), or switch to `auth_user`/`auth_query`. Verify it with:
   ```bash
   psql "postgresql://stratum_app:...@pgbouncer:6432/stratum_ai" -c 'select 1'
   ```
5. **Switch the app's URLs.** Point `DATABASE_URL` and `DATABASE_URL_SYNC` at `stratum_app` for the API, the workers and the scheduler. Keep `MIGRATION_DATABASE_URL` on the owner role. Restart.
6. **Verify:**
   - `SELECT current_user` from the app returns `stratum_app`.
   - Smoke-test the app:
     - sign-in;
     - the tenant switcher;
     - a superadmin screen;
     - a campaign list;
     - an autopilot approval;
     - newsletter open/click tracking;
     - drip unsubscribe;
     - a Paddle test webhook;
     - one run of each beat sweep.
   - Watch the logs for empty results or `row-level security` errors.
7. **Roll back** by pointing `DATABASE_URL` and `DATABASE_URL_SYNC` back at the owner role and restarting. This is a configuration change only; no data changes. Downgrading 072 revokes the grants but leaves the role in place, because it is cluster-wide. Drop it by hand only once nothing uses it, running `DROP OWNED BY stratum_app` in each database and then `DROP ROLE stratum_app`.

## Still open
- Phase 7: remove the owner credentials from the API, worker and scheduler. Keep them only for migrations and break-glass access, and decide who holds them (an owner question).
- `attribution_variance_rollup`, under B-052.
- `connector_health_check`, under B-078.
- The stratum automation runner and data-sync tasks, if they are ever scheduled.
