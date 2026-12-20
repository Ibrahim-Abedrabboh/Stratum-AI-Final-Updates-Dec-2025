# Audit backlog — December 2026

Branch `sweetclaude-audit`, cut from `origin/main` at `b7fa210` on 2026-12-16.
Audit only: nothing in this file has been fixed yet.

Severity scale: **S1** security or tenant isolation · **S2** crash or wrong result ·
**S3** everything else (hygiene, maintainability, low-risk advisories).

## Environment used

| Item           | Value                                                                                                                                | Matches CI?                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Python         | 3.12.3 venv, `pip install -r backend/requirements.txt`                                                                               | Yes (CI `PYTHON_VERSION` 3.12)                                                                                                                                        |
| Node           | 22.23.5                                                                                                                              | **No**: CI uses Node 24; Node 24 is not installed in this sandbox                                                                                                     |
| Postgres       | `backend/Dockerfile.postgres`, run with CI's `docker run` flags                                                                      | Built from a scratchpad copy that adds two lines so `git clone` trusts the sandbox's HTTPS proxy CA (`COPY proxy-ca.crt`, `ENV GIT_SSL_CAINFO`). Otherwise identical. |
| Redis          | `redis:7-alpine` on 6379                                                                                                             | Yes                                                                                                                                                                   |
| Playwright     | Repo pins 1.62.1 (expects Chromium build 1234). The sandbox has build 1243; it was aliased under the 1234 path, with no repo change. | Browser build differs slightly                                                                                                                                        |
| Frontend build | Run with `VITE_API_URL=http://localhost:8000/api/v1`, as CI's frontend job sets it                                                   | Yes                                                                                                                                                                   |

## Gate results (step 3a)

| Gate                      | Result             | Notes                                                                                  |
| ------------------------- | ------------------ | -------------------------------------------------------------------------------------- |
| ruff                      | PASS               | `All checks passed!`                                                                   |
| black --check             | PASS               | 806 files unchanged                                                                    |
| isort --check-only        | PASS               |                                                                                        |
| mypy                      | PASS               | Only notes about unused `mypy.ini` sections                                            |
| bandit `-ll -ii`          | PASS               | 0 High; 32 Medium/85 Low exist but are below the CI filter                             |
| pip-audit `--strict`      | **FAIL**           | 37 advisories in 4 packages; see B-001–B-004                                           |
| unit tests                | _pending_          |                                                                                        |
| integration tests         | _pending_          |                                                                                        |
| frontend lint             | PASS               | `eslint --max-warnings 0`                                                              |
| frontend tsc --noEmit     | PASS               |                                                                                        |
| frontend test:coverage    | PASS               | 71 files, 1042 tests                                                                   |
| frontend build            | PASS (with CI env) | Without `VITE_API_URL` it fails closed by design (config guard), which is not a defect |
| frontend npm audit gate   | **FAIL**           | `scripts/audit-gate.mjs --audit-level=high --omit=dev`: 14 unwaived; see B-005         |
| Playwright e2e (chromium) | PASS               | 52 passed, 1 skipped                                                                   |

## Status after step 5 (fixes) — 2026-12-16

Fixed on this branch, one commit per issue, each with a failing test first:

| ID | Fix | Commit |
|---|---|---|
| B-039 | COGS write checks product ownership | b53057d |
| B-036 | CDP segment profiles scoped to tenant | 0de9b46 |
| B-037 | Pacing history scoped to tenant | 6ba28bf |
| B-038 | COGS history and point reads scoped to tenant | 6574312 |
| B-025 | Admin or manager role on autopilot and enforcement mutations | 746b370 |
| B-040 | Admin role on feature flags; tenant cannot raise above plan | 1c7d727 |
| B-057 | Compliance routes admin-only | 12d584f |
| B-058 | Audit-services roles, plan ownership, superadmin for shared config | 4da588e |
| B-041 | Newsletter send/schedule/count superadmin-only | 8062fc0 |
| B-059 | OTP guess cap and per-recipient send limits | 8b95647 |
| B-046 | SSRF guard in competitor scraper | 87f8f5a |
| B-006 | Audit redaction of codes and nested secrets | 8f11cd3 |
| B-007 | Production refuses template or short secrets | 8d15ee1 |
| B-060 | /ws/stats superadmin-only | 785dfab |
| B-048 | sync-all scoped to the caller's tenant | 4a0c828 |
| B-024 | Missing signal data blocks in every calculator | 15d4304 |
| B-026 | execute_action_batch gated per item (gate before claim: df8ffb3) | becfad7 |
| B-014 | Refresh token in sessionStorage only | 9d081a1 |
| B-018 | Views use the resolved API base URL | 62a079a |
| B-001 | PyJWT 2.15.1 | 1a1631d |
| B-005 | Frontend production advisories patched (lockfile) | 24f031d |
| B-002 | aiohttp 3.14.4 (added on request after CI) | df8f6b3 |
| B-004 | black 26.10.1, no reformat needed (added on request) | 73512ed |
| B-071 | UI hides actions a role cannot perform and shows refused requests (autopilot, newsletter, compliance) | see next commit |
| B-003 | orjson: 30-day reasoned waiver, expires 2027-01-15, enforced by `scripts/pip_audit_gate.py` (removed from requirements-prod.txt, so production no longer installs it; the waiver now covers only the dev/test environment) | see next commit |

Partial fixes, with the remainder still open:
- B-006: email and phone are still logged in clear, because an existing test asserts that; needs your decision.
- B-059: per-IP strict limits for the OTP routes are not added, because the rate-limit middleware is active in tests and would make the existing OTP suite flaky.
- B-018: the nine views still use fetch() rather than apiClient, so they miss the 401 refresh and the tenant header.

Decisions still needed: B-021/B-022 (RLS activation), B-047 (synthetic rollup), B-028 (60 conservative threshold), B-068 (role policy for remaining mutations), B-006 PII redaction.

### Found during verification (step 7)

#### B-071 · S2 · UI shows no error when the newly restricted actions return 403
- `frontend/src/views/newsletter/NewsletterCampaignEditor.tsx:150-168,532-586`: Send Now and Schedule are shown to all roles, and the 403 is swallowed.
- `frontend/src/components/AutopilotPanel.tsx:267-330`: Approve, Approve-all and Dismiss are shown to viewers and analysts, and the 403 is silent.
- `frontend/src/views/ComplianceDashboard.tsx`: raw fetch with `catch {}` shows an empty table on 403 or an expired token.
- Fix: hide the actions by role and render mutation errors in `role="alert"`.

#### B-072 · S2 · Audit-services plan routes always return 404
- `backend/app/api/v1/endpoints/audit_services.py`: create, approve, execute and rollback each build a fresh `BudgetReallocationService()`, so a plan never survives between requests. This was broken before this work (it returned 400); the new ownership check now returns 404.
- Needs a shared plan store before the ownership check can matter.

#### B-073 · S3 · Smaller follow-ups from the fix reviews
- `features/flags.py` `_entitlement_rank`: a NaN limit raises ValueError, so the endpoint returns 500 instead of 403.
- OTP send limits: the count is read and then INCRed (not atomic); `incr`+`expire` can leave a key with no TTL; a slot is consumed even when delivery fails.
- Audit redaction misses `sms_code`, `auth_code`, `reset_code`, `passcode`, `passphrase`, `credential`, `bearer` and `session_id`.
- `sync_tenant_campaigns`: no retry policy, no per-tenant lock or dedupe, and no `is_deleted` check.
- `execute_action_batch`: the gate decision is cached per batch, so a freeze applied mid-batch takes effect late.
- Feature-flag PUT now returns 403 to a superadmin without a tenant claim; superadmins use the superadmin routes.
- Legacy `services/api.ts` and `tenantStore.logout` clear only the localStorage refresh token; the main logout path already clears the sessionStorage copy.

#### B-074 · S3 · Non-hermetic unit test
- `tests/unit/test_deep_features_10_12.py::TestStripeWebhook::test_stripe_webhook_valid_event` uses a fixed event id against shared Redis, so it fails on a second run against the same Redis instance ("already_processed"). CI is unaffected because each job gets a fresh Redis.

> Every test gate is green, yet the reviewers found confirmed cross-tenant reads, missing role checks and fail-open trust paths. The suites do not exercise these paths. Each fix in step 5 starts with the failing test that should have existed.

## Triage (step 4) — proposed fix order

The order is security and tenant isolation first, then crashes and wrong results, then the rest. Within each tier, items come first if they are exploitable by an ordinary authenticated user today, small and independently testable. Items marked **DECISION** need your call before any code is written. Items marked **DEP** are dependency upgrades: test-first does not apply to them in the usual way, so the gates are the test.

### Tier 1 — Security and tenant isolation

| # | ID | What | Size | Notes |
|---|---|---|---|---|
| 1 | B-039 | Cross-tenant COGS write end-dates another tenant's margins | S | Write path, so first |
| 2 | B-036 | Cross-tenant CDP segment profile read | S | |
| 3 | B-037 | Cross-tenant pacing history read | S | |
| 4 | B-038 | Cross-tenant COGS history read | S | |
| 5 | B-025 | No role check on autopilot enforcement and approval routes (kill switch, settings, approve-all, rollback) | M | Needs the role matrix: proposed admin+ for enforcement, manager+ for approve |
| 6 | B-040 | Feature flags and plan limits writable by any member | S | tenant_admin+, clamp to plan |
| 7 | B-057 | Compliance routes (audit log, user export, retention) open to any member | S | admin+ |
| 8 | B-058 | Audit-services execute/approve/rollback open to any member, `plan_id` not tenant-scoped, no gate | M | |
| 9 | B-041 | Any tenant user can email the global subscriber list | S | Restrict to superadmin; **DECISION** if tenants are meant to have lists |
| 10 | B-059 | OTP brute force (no attempt counter) and OTP bombing | M | Attempt counter + invalidate, per-recipient cooldown, add the auth routes to the strict limits |
| 11 | B-046 | SSRF in the competitor scraper | S | Reuse `app.core.ssrf.is_safe_outbound_url`, re-check redirects |
| 12 | B-006 | Audit middleware stores live OTPs and PII in plaintext | S | Broaden redaction, recurse into lists |
| 13 | B-007 | Production accepts published placeholder secrets | S | Fail closed in production and staging |
| 14 | B-060 | `/ws/stats` shows connection counts for all tenants | S | superadmin only |
| 15 | B-048 | `sync-all` lets any tenant user fan out a sync across all tenants | S | superadmin, or scope to the caller's tenant |
| 16 | B-024 | Missing signal data fails open to HEALTHY/PASS (three calculators) | M | Strengthens the trust gate: missing → BLOCK |
| 17 | B-026 | `execute_action_batch` skips the gate, claim, tenant and audit | S | Gate each item, or remove the unused task |
| 18 | B-014 | Refresh token in localStorage, and refresh after a tenant switch reverts the tenant | S | Frontend |
| 19 | B-018 | Nine views fall back to the hardcoded production API host | S | Frontend; use the shared client |
| 20 | B-001 | PyJWT 2.13.0 → 2.15.0 | S | **DEP** |
| 21 | B-005 | Frontend production advisories (follow-redirects, react-router, zod…) | M | **DEP** |
| 22 | B-021 / B-022 | RLS never activated; 25 tables without policies | L | **DECISION**: app DB role and per-request `set_config`. New forward migration only |
| 23 | B-047 | Signal-health rollup feeding the gate is synthetic | L | **DECISION**: needs real collectors; an interim option is to treat synthetic rows as unknown → BLOCK |
| 24 | B-027 | Automated-action audit is a log line only; failures and rollbacks unaudited | M | Write `AuditLog` rows |
| 25 | B-028 | `conservative_threshold=60` and tenant thresholds below 70 | S | **DECISION**: the CLAUDE.md policy says 40–69 is HOLD |
| 26 | B-008 | Standalone webhook app fails open (TikTok/internal) | S | Low priority if not deployed |

### Tier 2 — Crashes and wrong results

| # | ID | What |
|---|---|---|
| 27 | B-029 | Rounding makes a 69.95 score PASS |
| 28 | B-030 | Future timestamp gives freshness 100; a naive datetime crashes |
| 29 | B-031 / B-052 | Imports of missing functions abort scoring, creative, forecast, ML, attribution and CMS tasks |
| 30 | B-049 / B-050 | Actions stranded in `applying`; rollback not idempotent |
| 31 | B-051 | Rules re-fire every 15 minutes and compound budget changes |
| 32 | B-053 | Duplicate newsletter, WhatsApp and drip sends |
| 33 | B-055 | Audit queue drain loses batches |
| 34 | B-042 | Forgot-password 500s when an email exists in two tenants |
| 35 | B-061 | WhatsApp primary webhook blocked by middleware |
| 36 | B-062 | Newsletter unsubscribe and tracking return 401 |
| 37 | B-043 / B-064 | Webhook-by-id and event-types routes unreachable |
| 38 | B-063 | `/public/*` demo endpoints return 401 |
| 39 | B-032 / B-034 | Gate disagreement, staleness window, advisory semantics (**DECISION** in part) |
| 40 | B-015 | Superadmin Users page sends no auth header |
| 41 | B-016 / B-017 | Fabricated portfolio metrics; fake success on API failure |
| 42 | B-054 | Campaign-builder beat writes mock data (flag-gated) |
| 43 | B-033 | Dead autopilot runner crashes (fail-closed) |
| 44 | B-002 | aiohttp → 3.14.4 (**DEP**) |
| 45 | B-003 | orjson: no fix exists (**DECISION**: waiver or replace) |

### Tier 3 — Everything else

B-004, B-009 to B-013, B-019, B-020, B-023, B-035, B-044, B-045, B-056, B-065 to B-069. These are hygiene, defense-in-depth and role-policy decisions (B-068).

## Findings

### S1 — Security and tenant isolation

#### B-001 · S1 · PyJWT 2.13.0 has 15 advisories (fix 2.14.0 / 2.15.0)

- File: `backend/requirements.txt:38`, `backend/requirements-prod.txt:39`
- Includes PYSEC-2026-4140 (unbounded JWKS refetch on unknown `kid`), GHSA-pxh4-856f-4h89 and others; two are fixed only in 2.15.0 (PYSEC-2026-4141, PYSEC-2026-4183).
- Reproduce: `cd backend && pip install -r requirements.txt pip-audit && pip-audit --strict`
- Note: the JWT library sits on the auth path, so this is ranked S1 until each advisory is checked against how `app/core/security.py` uses PyJWT.

#### B-005 · S1 · Frontend production dependencies: 14 unwaived high-or-above advisories

- File: `frontend/package-lock.json` (audit gate `frontend/scripts/audit-gate.mjs`)
- Packages include `follow-redirects` (credential headers can follow redirects: GHSA-8r9p-f939-6h3c, GHSA-mrwp-f3q8-3g9p), `react-router` (GHSA-qhgm-jj2j-75wj prototype pollution; GHSA-2rq8-3rm6-2w8f SSR DoS), `zod` (GHSA-mrhx-c7xc-m3w5); full list in the gate output.
- Reproduce: `cd frontend && npm ci --legacy-peer-deps && node scripts/audit-gate.mjs --audit-level=high --omit=dev`

### S2 — Crashes and wrong results

#### B-002 · S2 · aiohttp 3.14.3 has 17 advisories (fix 3.14.4)

- File: `backend/requirements.txt:15`, `backend/requirements-prod.txt:16`
- DoS-class issues (for example PYSEC-2026-4367 Max-Age overflow exhausts the connection pool).
- Reproduce: as B-001.

#### B-003 · S2 · orjson 3.12.0 has 4 advisories, no fixed version published

- File: `backend/requirements.txt:68`, `backend/requirements-prod.txt:64`
- `orjson.loads()` issues (PYSEC-2026-4403…4406). No fix exists, so `pip-audit --strict` stays red until a waiver or a replacement is decided.
- Reproduce: as B-001.

### S3 — Everything else

#### B-004 · S3 · black 26.5.1 has 1 advisory (fix 26.10.1); dev-only tool

- File: `backend/requirements.txt:85`
- CVE-2026-114134. Dev tooling, not shipped in `requirements-prod.txt`. Upgrading black may reformat code, so B-004 should be done separately with a `black .` pass.
- Reproduce: as B-001.

## Reviewer-agent findings (step 3b)

Marked **[verified]** where I re-read the code myself after the agent reported it. All others are the agent's reading only and still need confirming before a fix.

### From secret-leak-reviewer

#### B-006 · S1 · Audit middleware writes live OTP codes and request-body PII in plaintext **[verified]**
- File: `backend/app/middleware/audit.py:222-243` (`_sanitize_for_audit`), `:112-128`
- The redaction denylist is matched as substrings and does not cover `otp_code`, `code`, `mfa_code`, `recovery_code`, `authorization`, `email` or `phone`. Lists are not recursed. `/auth/*` is not in `EXCLUDED_ENDPOINTS`, and unauthenticated requests are audited too.
- Effect: `POST /api/v1/auth/email/verify-otp {"email":"a@b.c","otp_code":"123456"}` puts the live OTP and the email in clear in the `audit_event` log line and in the audit write queue. This breaks CLAUDE.md's "no PII in logs" and "encrypt PII" rules.
- Reproduce: run the API, send the request above, and check the structlog output for `audit_event` with `new_values.otp_code == "123456"`. A unit test can call `AuditMiddleware._sanitize_for_audit({"otp_code": "1", "items": [{"password": "x"}]})` and observe both values unredacted.

#### B-007 · S1 · Production starts with the published placeholder secrets from `.env.example` **[verified]**
- File: `backend/app/core/config.py:605-662`; values in `.env.example` and `backend/.env.example`
- In production, only the `dev-autogen-`/`jwt-autogen-` prefixes and the dev PII key are rejected. Short keys and weak patterns only raise warnings, and the weak-pattern check covers `SECRET_KEY` only. A deploy that copied `your-jwt-secret-key-change-in-production` gets a publicly known JWT signing key, so anyone can forge tokens.
- Reproduce: `APP_ENV=production` with the three keys set to the `.env.example` values (plus the other required production values); `Settings()` constructs and only warns.

#### B-008 · S1 · Standalone webhook app fails open for TikTok and internal signatures (PLAUSIBLE, deployment unconfirmed)
- File: `backend/app/stratum/webhooks/__init__.py:191-210`, `:603`, `:738`
- The verifiers return `True` when no secret is set, and the handlers verify only if the signature header is present. The Meta and WhatsApp verifiers in the same file fail closed. No compose file, Dockerfile or workflow references `app.stratum.webhooks:app`, so it may not be deployed.
- Reproduce: run `uvicorn app.stratum.webhooks:app`, then `POST /webhooks/tiktok` with no signature header returns 200.

#### B-009 · S3 · SendGrid webhook authenticates with a `?token=` query secret, with no ECDSA signature check
- File: `backend/app/api/v1/endpoints/sendgrid_webhook.py:70-90`
- The secret ends up in proxy and access logs. Outside production, an unset token accepts unauthenticated posts.
- Reproduce: read the code; outside production with no token set, `POST` the webhook unauthenticated.

#### B-010 · S3 · Webhook verify-token compared with `==` instead of `hmac.compare_digest`
- Files: `backend/app/stratum/webhooks/__init__.py:236,398`, `backend/app/services/whatsapp_client.py:407`, `backend/app/stratum/adapters/whatsapp_adapter.py:734`
- Reproduce: read the code (timing side channel, no practical runtime repro).

#### B-011 · S3 · `backend/.env.example:190` sets `PAYMENT_GATEWAY=stripe`, contradicting the Paddle-only rule
- Reproduce: `grep -n PAYMENT_GATEWAY backend/.env.example`.

#### B-012 · S3 · Partial PII in auth logs: 6-character email and phone prefixes
- File: `backend/app/api/v1/endpoints/auth.py:341,358,436,498,513,576`. Elsewhere the code uses `mask_email` or a hash.

#### B-013 · S3 · `docker-compose.yml` publishes Postgres, Redis, API and Flower on all interfaces (PLAUSIBLE)
- Lines 25-26, 55-56, 189-190, 434-435. It was not verified whether `docker-compose.prod.yml` resets every one of them.

### From frontend-reviewer

#### B-014 · S1 · Refresh token written to localStorage, while the API client refreshes only from sessionStorage **[verified]**
- Files: `frontend/src/components/tenant/TenantSwitcher.tsx:94`, `frontend/src/api/auth.ts:306`; the reader is `frontend/src/api/client.ts:128`
- Two effects. (a) The refresh token persists in localStorage, which XSS can reach and which survives the browser closing. (b) After a tenant switch, sessionStorage still holds the old tenant's refresh token, so the next 401 refresh silently re-issues a token for the previous tenant while the UI shows the new one. After a `useLogin` login, refresh has no token at all, and the user is logged out when the access token expires.
- Reproduce: switch tenant, force a 401 (expire the access token), then compare the `tenant_id`/sub context of the refreshed JWT with the tenant shown. Or log in via `useLogin`, after which `sessionStorage.refresh_token` is empty.

#### B-015 · S2 · Superadmin Users page sends no Authorization header (reads `localStorage.access_token`, which nothing writes) **[verified]**
- File: `frontend/src/views/superadmin/Users.tsx:26`
- Raw `fetch` bypasses the shared client, so every list, edit and delete gets a 401 and the page shows empty or failed.
- Reproduce: log in as superadmin, open `/console/users`, and check the network tab for the missing `Authorization` header.

#### B-016 · S2 · AM Portfolio shows `Math.random()` values as real tenant metrics
- File: `frontend/src/views/am/Portfolio.tsx:66-80`; route `App.tsx:1554` has no role gate
- EMQ score, autopilot mode, budget at risk, spend and ROAS are random on each render.
- Reproduce: open `/dashboard/am/portfolio` and re-render; the values change.

#### B-017 · S2 · Silent fake success on API failure
- Files: `frontend/src/views/DripCampaignBuilder.tsx:257-290` (falls back to localStorage with "saved locally (demo mode)"), `PushNotifications.tsx:~100-130` (injects a mock notification), `DeveloperPortal.tsx:324` (registers a webhook client-side with an invented `whsec_` secret and `healthy` status, with no API call)
- Reproduce: make the API return 500, then save a sequence, send a push, or register a webhook.

#### B-018 · S1 · Nine views fall back to the hardcoded production API host and bypass the shared client
- Files: `DripCampaignBuilder:258`, `ComplianceDashboard:16`, `AIInsights:50`, `PushNotifications:52`, `IntegrationHub:17`, `CohortAnalysis:29`, `SQLEditor:22`, `FunnelAnalysis`, `DeveloperPortal:18` (all under `frontend/src/views/`)
- `import.meta.env.VITE_API_URL || 'https://api.stratumai.app/api/v1'` ignores `window.__RUNTIME_CONFIG__`. On a staging or self-hosted build without `VITE_API_URL` baked in, bearer tokens (and SQL editor queries) go to production. This also skips the refresh interceptor and the tenant header.
- Reproduce: build without `VITE_API_URL` but with runtime config, open the SQL editor, and check the request host.

#### B-019 · S3 · Client trusts `localStorage.stratum_auth.role` to render role-gated shells (PLAUSIBLE)
- File: `frontend/src/contexts/AuthContext.tsx:99-118,439`. The backend remains the real gate. A refresh failure in `api/client.ts:~165` redirects to `/login` without clearing `stratum_auth`, which risks a restore loop.

#### B-020 · S3 · Smaller frontend items
- `useTenantDashboard.ts:276`: `period` is missing from the query key (latent; no caller passes it yet).
- `views/tenant/Overview.tsx:67`: no error branch.
- `DeveloperPortal.tsx:56`: logs a live WebSocket payload to the console.
- `tenantStore` persists `tenantId` after logout.
- 16 clickable `div` overlays lack a role or keyboard handling (the `Overview.tsx:449` modal has no Escape).
- About 625 physical-direction Tailwind classes break RTL.
- Placeholder VAPID key in push.
- `demoLogin` writes a fake token when `VITE_ENABLE_DEMO_MODE` is on.
- Legacy `services/api.ts` logout clears localStorage only.

### From migration-auditor

#### B-021 · S1 · Row-level security is defined but never activated, so it enforces nothing **[verified]**
- Files: `backend/migrations/versions/20260120_000000_032_add_row_level_security.py:94-125`, `backend/app/db/session.py:93-215`
- The policies key on `current_tenant_id()`, which reads `app.tenant_id`. No code in `backend/app` sets `app.tenant_id`, `app.is_superadmin` or calls `set_tenant_context` (`grep -rnE "app\.tenant_id|set_config|set_tenant_context" backend/app` returns nothing). If the app role is a superuser or owner, RLS is bypassed. If it is a non-superuser, every covered query returns zero rows. Tenant isolation therefore rests entirely on application `WHERE tenant_id` filters. `app/core/launch_readiness_phases.py:307` claims RLS is enabled.
- Reproduce: run the grep above. On a migrated DB as the app role, run `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user;`.
- Fix needs a design decision: transaction-local `set_config('app.tenant_id', …, true)` per request (pgbouncer-safe), plus a non-BYPASSRLS app role.

#### B-022 · S1 · 25 tenant-scoped tables have no RLS policy at all **[verified for a sample]**
- Tables: `api_keys`, `campaign_metrics`, `client_requests`, `clients`, `drip_enrollments`, `drip_execution_logs`, `drip_sequence_versions`, `drip_sequences`, `emq_playbook_item_state`, `ml_predictions`, `newsletter_campaigns`, `newsletter_templates`, `notification_preferences`, `notifications`, `push_notification_log`, `push_subscriptions`, `rule_executions`, `slack_integrations`, `tenant_encryption_keys`, `user_tenant_memberships`, `webhooks`, `whatsapp_contacts`, `whatsapp_conversations`, `whatsapp_messages`, `whatsapp_templates`
- I verified that `tenant_encryption_keys`, `api_keys` and `whatsapp_messages` appear in none of the RLS migrations (032/034/055/056). The fix is a new forward migration, and it is meaningful only together with B-021. `newsletter_*` has a nullable `tenant_id`, so its semantics need deciding first.
- Reproduce: `grep -l "ENABLE ROW LEVEL" backend/migrations/versions/*.py`, then check the table names against those files.

#### B-023 · S3 · Migration hygiene (historic, already applied)
- 034's DO-blocks skip silently when a table is missing; a CI check comparing `pg_policies` to tenant tables is suggested.
- 047/060 create non-concurrent indexes on large tables (relevant only to fresh installs or restores).
- 065's downgrade drops AGE with CASCADE.
- 063/064 downgrades narrow VARCHAR.
- 046 and 012 are duplicated numbers.
- Clean: single head `067_add_paddle_billing_ids`, no broken chains, all 135 model tables registered and created.

### From trust-gate-reviewer

#### B-024 · S1 · Missing signal data fails open to HEALTHY/PASS **[verified, ran]**
- Files: `backend/app/stratum/core/signal_health.py:243-245,269-271,305-310,361-362`; `backend/app/tasks/signal_health_rollup.py:63-113` (`determine_status`); `backend/app/analytics/logic/signal_health.py:29-110`; `backend/app/stratum/integration.py:42-50`
- Ran in the venv:
  - `SignalHealthCalculator().calculate()` with no inputs returns `72.0 healthy` (above the 70 PASS line).
  - `determine_status(None, None, None, None)` returns `OK`; NaN also returns OK, according to the agent.
  - `signal_health(None, None)` returns `HEALTHY` with the message "automation can proceed".
- The execution gate (`autopilot/gate.py`) allows rows whose status is `OK`. CLAUDE.md requires missing or stale data to be BLOCK.
- Reproduce: the three calls above (`cd backend`, `PYTHONPATH=.`, test env vars).

#### B-025 · S1 · Autopilot enforcement and action endpoints have no role check **[verified for kill-switch]**
- Files: `backend/app/api/v1/endpoints/autopilot_enforcement.py`. Routes: PUT `/settings` (~190; the docstring says "Requires admin role" but no check exists), POST `/kill-switch` (347), `/freeze` (392), `/confirm` (302), `/rules` POST/DELETE (479, 548). Also `backend/app/api/v1/endpoints/autopilot.py` routes `/actions` (378), `/actions/{id}/approve` (438), rollback (481), `/confirm` (534), `/approve-all` (642).
- The only check is `request.state.tenant_id == tenant_id`. Any authenticated member, including an analyst (the default role), can turn off enforcement guardrails (`enforcement_enabled=false` makes `check_action` allow everything), raise budget caps, toggle the kill switch, or approve actions.
- Reproduce: as a tenant user with role `analyst`, `POST /api/v1/tenant/{id}/autopilot/enforcement/kill-switch {"enabled": false}`. Observed 200 per code reading; expected 403.

#### B-026 · S1 · `execute_action_batch` task skips the gate, idempotency, tenant check and audit
- File: `backend/app/stratum/workers/automation_runner.py:330-405` (exported in `stratum/workers/__init__.py:16`; no in-repo callers found)
- The single `execute_action` gates and claims; the batch variant calls `adapter.execute_action` directly. `rollback_action` (~700) also has no gate or tenant, and re-submits the original action type with the previous state.
- Reproduce: read the code. Enqueuing `execute_action_batch` with an action for a tenant whose rollup is CRITICAL would reach the adapter.

#### B-027 · S1 · Automated action audit is a log line only, success-only
- File: `backend/app/tasks/apply_actions_queue.py:1588-1620` (`log_action_audit`; the docstring says "in production, this would write to a dedicated audit_log table")
- Blocked, failed and rollback outcomes are not audited. The rollback path (~1860-1990) skips the gate, the freeze check and the audit. No gate decision is persisted.
- Reproduce: read the code; run an action that the gate blocks and observe that no audit record is written.

#### B-028 · S1 · Gate thresholds below the CLAUDE.md policy
- `backend/app/stratum/core/trust_gate.py:80-106`: `from_tenant_settings` clamps only to 0–100. A tenant threshold of 10 lets `update_budget` PASS at score 15 (ran by the agent). It is used today only by the preview endpoints `trust_layer.py:408-519`.
- `trust_gate.py:50,298-305`: `conservative_threshold=60` lets `reduce_budget` PASS between 60 and 69.99, against the 40–69 = HOLD rule. This is a design choice that contradicts policy, and it needs your decision.
- Reproduce: `TrustGate.from_tenant_settings(trust_threshold_autopilot=10, trust_threshold_alert=0)`, then evaluate `update_budget` at health 15.

#### B-029 · S2 · Score is rounded after the status is computed: a true score of 69.95 reports 70.0 and PASSes
- File: `backend/app/stratum/core/signal_health.py:182-194` (same pattern at 474-487)
- Agent's reproduction: `emq_scores=[8.0295]` with freshness 40h gives `overall_score=70.0, status="degraded"`. `TrustGate` uses `overall_score >= 70`, so it returns PASS.

#### B-030 · S2 · A future-dated `last_data_received` gives freshness 100; a naive datetime raises TypeError
- File: `backend/app/stratum/core/signal_health.py:273-276`
- Reproduce: pass `last_data_received = now + 30 days`; freshness becomes 100.

#### B-031 · S2 · Import of a non-existent function breaks scoring **[verified, ran]**
- Files: `backend/app/workers/tasks/scores.py:76` and `backend/app/stratum/workers/data_sync.py:575` import `calculate_signal_health` from `app.analytics.logic.signal_health`, which raises ImportError (ran).
- In `scores.py`, the ImportError is not in the caught tuple, so it aborts the scoring run. In `data_sync.py`, a broad except swallows it, so signal health is never computed there.
- Reproduce: `python -c "from app.analytics.logic.signal_health import calculate_signal_health"`.

#### B-032 · S2 · Two gates disagree, and the execution gate uses status bands instead of 70/40
- `autopilot/gate.py` decides only on the rollup `status` (EMQ <70 CRITICAL, <80 DEGRADED, <90 RISK; RISK passes). The `HEALTHY_THRESHOLD`/`DEGRADED_THRESHOLD` constants in `gate.py:44-45` are unused, so the CLAUDE.md line "gate.py uses 70 and 40 directly" is stale.
- `trust_layer.py:364-405` preview scoring ignores `event_loss_pct` and `api_error_rate`, so a CRITICAL row can preview as PASS.
- `gate.py:70-97` accepts rows up to `today-2`, looks only at the latest date (a CRITICAL Meta row is ignored if only Google reported later), and does not match the action's platform.
- `signal_health_rollup.fetch_platform_metrics` returns placeholder EMQ 85 (PLAUSIBLE).

#### B-033 · S2 · `run_autopilot_for_account` and `TrustGatedAutopilot.can_execute` always crash
- Files: `backend/app/stratum/workers/automation_runner.py:~455-510`, `backend/app/stratum/core/autopilot.py:~805`. Both call `calculate(platform=…)`, which raises TypeError. Also, the decision strings "approved"/"queued" never match "pass".
- This is dead but fail-closed.

#### B-034 · S2 · Enforcement mode semantics
- File: `backend/app/autopilot/enforcer.py:419-593`
- ADVISORY returns `allowed=True`, and `enforcement_enabled=False` allows everything.
- The idempotency claim in `automation_runner.py:239-262` is taken before the gate, so a blocked action can't retry for an hour, and a missing `action_id` hashes parameters, so identical actions collide.

#### B-035 · S3 · Smaller trust-path items
- `autopilot/service.py:97-118` queues on "unknown" health (execution re-gates).
- `enforcer.py:~700-715` `auto_pause_campaign` falls back to the Meta executor when the platform is unknown.
- `enforcer.py:604-625` deletes the confirmation token before the tenant check.
- `apply_actions_queue.py:1480-1580` can strand rows in APPLYING on uncaught SQLAlchemy errors.
- Clean: weights sum to 1.0 in both modes; `TrustGate` boundaries 39.99/40/69.99/70 behave correctly for `update_budget`; the single `execute_action` path gates, freeze-checks and fails closed on Redis failure.

### From tenancy-auditor

#### B-036 · S1 · CDP segment profiles readable across tenants **[verified]**
- Files: `backend/app/services/cdp/segment_service.py:680-709` (`get_segment_profiles`), route `backend/app/api/v1/endpoints/cdp.py:3855`
- The count and profile queries filter on `CDPSegmentMembership.segment_id` only. `self.tenant_id` is never applied and the segment's ownership is never checked.
- Reproduce: as a tenant A user, `GET /api/v1/cdp/segments/{tenant B segment UUID}/profiles`; it returns 200 with B's profiles, `profile_data`, `computed_traits` and the total.

#### B-037 · S1 · Pacing history readable across tenants **[verified]**
- Files: `backend/app/services/pacing/pacing_service.py:~496-515`, route `backend/app/api/v1/endpoints/pacing.py:399`
- Filters `PacingSummary.target_id` plus dates only.
- Reproduce: as tenant A, `GET /api/v1/pacing/history/{B target UUID}` returns B's snapshots.

#### B-038 · S1 · COGS history readable across tenants **[verified]**
- Files: `backend/app/services/profit/cogs_service.py:164-173`, route `backend/app/api/v1/endpoints/profit.py:390`
- Reproduce: as tenant A, `GET /api/v1/profit/products/{B product UUID}/cogs/history`.

#### B-039 · S1 · Cross-tenant write: setting COGS end-dates another tenant's margins **[verified]**
- Files: `backend/app/services/profit/cogs_service.py:50-125` (the update at ~84-95 filters `product_id` only), route `backend/app/api/v1/endpoints/profit.py:352`
- Effect: it end-dates B's active `ProductMargin` rows, then inserts a row with `tenant_id=A` for B's product, which corrupts B's profit results.
- Reproduce: as tenant A, `POST /api/v1/profit/products/{B product UUID}/cogs` with a later `effective_date`, then read B's margins.

#### B-040 · S1 · Feature flags and plan limits writable by any tenant member
- Files: `backend/app/api/v1/endpoints/feature_flags.py:70` (the docstring says "Requires tenant_admin role"; no check exists), `backend/app/features/service.py:68` (`merge_features` does not clamp to plan)
- Reproduce: as a viewer on a starter plan, `PUT /api/v1/tenant/{own id}/features {"autopilot_level": 2, "max_users": 9999}`.
- Same family as B-025 (autopilot RBAC). B-025 also covers the approve, approve-all and confirm routes that this agent reported independently.

#### B-041 · S1 · Any tenant user can email Stratum's global subscriber list **[verified]**
- Files: `backend/app/workers/newsletter_tasks.py:126-175` (queries `LandingPageSubscriber`, which has no `tenant_id`), `backend/app/api/v1/endpoints/newsletter.py:199-222,518-554,838`
- Send and `/subscribers/count` need only an authenticated user. The campaign row is tenant-scoped, but the audience is the platform-wide marketing list.
- Reproduce: as any tenant user, create a draft campaign with empty `audience_filters`, then `POST /api/v1/newsletter/campaigns/{id}/send`; the task mails every subscribed row. Also, `GET /api/v1/newsletter/subscribers/count` leaks the list size.
- The Celery reviewer reported this independently.

#### B-042 · S2 · Forgot-password and resend-verification return 500 once an email exists in two tenants
- Files: `backend/app/api/v1/endpoints/auth.py:1312-1320,1716-1724` (`scalar_one_or_none()` on `email_hash`; the uniqueness constraint is `(tenant_id, email_hash)`); login at `auth.py:714-725` picks the first tenant whose password matches.
- Reproduce: a tenant B admin invites an existing tenant A user's email; `POST /auth/forgot-password {"email": …}` then returns 500 (a password-reset DoS, and an enumeration oracle).

#### B-043 · S2 · Webhook CRUD by id always returns 401 (public-webhook path exemption is too broad)
- Files: `backend/app/middleware/tenant.py:~255` (`startswith("/api/v1/webhooks/")`), `backend/app/api/v1/endpoints/webhooks.py:273,389,457,493,590`
- It fails closed: GET, PATCH, DELETE, test and deliveries by id never work.
- Reproduce: `GET /api/v1/webhooks/1` with a valid JWT returns 401.

#### B-044 · S3 · Onboarding sessions not bound to user or tenant; `/complete` and `PATCH /tenants/{id}` write unbounded trust thresholds into settings
- Files: `backend/app/api/v1/endpoints/onboarding_agent.py:130,285,319,369-371`, `backend/app/api/v1/endpoints/tenants.py:299`
- Feeds B-028 (preview gate). The execution gate is unaffected.

#### B-045 · S3 · Tasks that load by primary key without a tenant
- `campaign_builder_tasks.publish_campaign/publish_retry`.
- `apply_single_action`/`rollback_action` take `tenant_id` as optional.
- `autopilot/service.mark_applied/mark_failed`.
- Current callers pass the tenant, so this is not exploitable over HTTP.

### From celery-task-reviewer

#### B-046 · S1 · SSRF via competitor domain **[verified]**
- Files: `backend/app/services/competitor_scraper.py:178,254` (`httpx.AsyncClient(follow_redirects=True)`, no `is_safe_outbound_url`), `backend/app/workers/tasks/competitors.py:~42`
- The schema's `domain` is only length-checked. The fetched page's title, description and links are stored and returned to the tenant. `app/core/ssrf.is_safe_outbound_url` exists but is not used here.
- Reproduce: `POST` a competitor with `domain="http://169.254.169.254/"` (or an internal host), trigger refresh, and read back `meta_title`.

#### B-047 · S1 · Signal-health rollup that feeds the trust gate is synthetic
- File: `backend/app/tasks/signal_health_rollup.py:~340-410` (`fetch_platform_metrics`)
- EMQ defaults to 85, and event loss and API error are constants derived only from "connected and token not expired". A tenant with a live token gets a passing status with no real event data, so the gate's PASS is not evidence of signal health. Related to B-024 and B-032.
- Reproduce: connect a platform, run `tasks.signal_health_rollup`, and read `FactSignalHealthDaily`; EMQ is about 85 regardless of traffic.

#### B-048 · S1 · `POST /campaigns/sync-all` lets any tenant user fan out a sync across ALL tenants (PLAUSIBLE)
- File: `backend/app/api/v1/endpoints/campaigns.py:~410-424`

#### B-049 · S2 · Actions stranded in `applying` forever; one bad action retries the whole cross-tenant sweep
- File: `backend/app/tasks/apply_actions_queue.py:1140-1159`, callers ~1495 and ~1776. Exceptions outside the caught tuple, the 600s kill, or worker loss leave `applying`, and no reaper exists.
- Reproduce: make an executor raise `httpx.ConnectError`; the row stays `applying` and the retry skips it.

#### B-050 · S2 · `rollback_action` has no claim or idempotency, so a duplicate dispatch applies the inverse twice
- File: `backend/app/tasks/apply_actions_queue.py:1849-1960`; the endpoint `autopilot.py:~519` dispatches without a lock.

#### B-051 · S2 · `evaluate_rules` ignores cooldown, duration, campaign and platform scope, and `last_triggered_at`
- File: `backend/app/workers/tasks/rules.py:34-130`
- An always-true `adjust_budget +10%` rule compounds every 15 minutes (×1.1⁴ per hour). Mutations are DB-only and not audited.
- `rules.py:~262`: the WhatsApp alert call has a signature mismatch, so it always fails silently.

#### B-052 · S2 · Tasks that always crash or silently do nothing
- `workers/tasks/creative.py:~40`: missing `calculate_fatigue_score`.
- `scores.py:~50`: missing `calculate_scaling_score`/`calculate_signal_health` (see B-031).
- `forecast.py:~38`: missing `PacingForecaster`.
- `ml.py:~58`: `ROASOptimizer(tenant_id)` raises TypeError, swallowed, and reports success with 0 predictions.
- `attribution_variance_rollup.py:~170,200`: missing module `app.models.tenant` and nonexistent columns; the GA4 numbers are fabricated multipliers.
- `cms.py:~59-134`: model fields don't exist, and the scheduled publish is not in beat.
- `sync.py:~100-150`: the non-mock `sync_campaign_data` returns success and does nothing.
- `cdp.py:~375-395`: count/sum traits are hard-coded 0, and the CDP tasks are not scheduled.
- `billing.py`: in-place JSONB mutation is likely not persisted, and the allocation is discarded.
- Reproduce, for each: import or call the task in the venv. For example, `python -c "from app.analytics.logic.signal_health import calculate_signal_health"` raises ImportError.

#### B-053 · S2 · Duplicate sends: newsletter, WhatsApp scheduled and drip
- `newsletter_tasks.py:~150-215`: `autoretry_for=Exception` plus acks_late, with no per-recipient sent check; a retry re-mails everyone. 25,000+ recipients exceed the 600s hard limit, which leaves the campaign stuck in SENDING.
- `whatsapp.py:~122-150`: the scheduled sweep dispatches unclaimed PENDING messages each minute, and the send doesn't check SENT.
- `drip_tasks.py`: `STALE_CLAIM_SECONDS=900` can release a live claim, and there is no unique (enrollment, step) constraint.

#### B-054 · S2 · Campaign-builder beat writes fabricated data (only when `ENABLE_CAMPAIGN_BUILDER_BEAT` is on)
- `campaign_builder_tasks.py`:
  - `sync_ad_accounts` writes mock accounts.
  - `connector_health_check` hardcodes healthy and erases real errors.
  - `publish_campaign` marks drafts PUBLISHED with a fake id, with no platform call, no gate and no audit.

#### B-055 · S2 · Audit queue drains lose entries
- File: `backend/app/workers/tasks/audit.py:~38-60`. It `lpop`s 100 entries, and one malformed entry or a DB failure drops the batch; the 100/min cap lets the backlog grow without bound.

#### B-056 · S3 · Celery hygiene
- `task_routes` keys don't match the real task names, so nothing reaches the sync, rules, intel or ml queues.
- The DLQ (`retriable_task`/`idempotent_task`) is unused.
- DB sessions are held across external calls (apply sweep, CRM sync, platform sync, drip SMTP, token refresh, audience sync).
- Some tasks don't dispose the engine after `asyncio.run`.
- Unbounded loads (`check_pipeline_health`, `evaluate_rules`); `MLPrediction` is inserted every 30 minutes with no pruning.
- Only the global 600s/540s limits exist.
- Dead second Celery app in `stratum/workers/`; `ml.retrain_models` is never registered.
- Stdlib f-string logging instead of structlog.
- `task_max_retries` is not a Celery setting.
- Bare `@shared_task` on network tasks.
- Per-tenant blast radius in the rollups, CRM writebacks, drip enrollment and knowledge-graph tasks (B-022-style one-try-for-all).

### From api-endpoint-reviewer

About 420 of 772 routes rely on `TenantMiddleware` (JWT → `request.state`) rather than a per-route auth dependency. The reviewer's probes found no unauthenticated route returning or mutating data; the gaps are authorization, allow-list mismatches and rate limits. Its autopilot RBAC finding duplicates B-025.

#### B-057 · S1 · `/api/v1/admin/compliance/*` has no role check **[verified for audit-log search]**
- File: `backend/app/api/v1/endpoints/compliance.py:178,300,373,520,579,606,625,747`; the include at `backend/app/api/v1/__init__.py:567` adds no dependency
- Any tenant member can search and summarise the audit log, which includes request bodies (see B-006), export a user's data (`export-data?user_id=`), change the retention policy and run purge previews. The RBAC and retention handlers also return hard-coded data and report success without saving (`compliance.py:533,557`).
- Reproduce: as a viewer, `POST /api/v1/admin/compliance/audit-log/search {}` returns audit rows.

#### B-058 · S1 · `/api/v1/audit-services/*` (40 routes) needs only an authenticated user
- File: `backend/app/api/v1/endpoints/audit_services.py:1083` (execute), plus rollback, approve, `:1396` models/retrain, experiments and the offline-conversions upload
- A viewer can approve, execute and roll back budget reallocation plans. `service.execute(plan_id)` runs with no tenant scoping on `plan_id`, no trust gate and no audit. 30 routes have no `response_model`.
- Reproduce: as a viewer, approve and then execute a plan id.

#### B-059 · S1 · OTP brute force and OTP bombing **[verified: no attempt counter]**
- Files: `backend/app/api/v1/endpoints/auth.py:268,371,458,526`; `backend/app/middleware/rate_limit.py:103` (strict limits cover only login, register, refresh and forgot-password)
- Verify: a 6-digit code valid for 5 minutes, one Redis lookup and `compare_digest`, with no failure counter and no invalidation. Send: no per-recipient cooldown, and WhatsApp sends cost money. `reset-password`, `accept-invite`, `verify-email` and `resend-verification` are also outside the strict limits. The OTP token gates registration.
- Reproduce: loop `POST /api/v1/auth/email/verify-otp` with sequential codes from several IPs (only the global 100 rpm per IP applies); loop `POST /api/v1/auth/whatsapp/send-otp` with a victim's number.

#### B-060 · S1 · `GET /ws/stats` returns connection counts for every tenant to any authenticated user **[verified]**
- Files: `backend/app/main.py:1019-1022`, `backend/app/core/websocket.py:454` (`connections_by_tenant`)
- Reproduce: with any tenant JWT, `GET /ws/stats`.

#### B-061 · S2 · Primary WhatsApp webhook is blocked by TenantMiddleware **[verified]**
- Routes: `GET/POST /api/v1/whatsapp/webhook` (`backend/app/api/v1/endpoints/whatsapp.py:1167,1204`); the allow-list at `backend/app/middleware/tenant.py:237` matches only `/api/v1/whatsapp/webhooks/`
- Meta's verification handshake and inbound events get 401. Only the deprecated aliases work.
- Reproduce: an anonymous `POST /api/v1/whatsapp/webhook` returns 401 "Tenant context required" (the reviewer's probe).

#### B-062 · S2 · Newsletter unsubscribe and open/click tracking return 401 anonymously
- File: `backend/app/api/v1/endpoints/newsletter.py:869,921,959`
- One-click unsubscribe (RFC 8058, required by Gmail and Yahoo) fails, which is a compliance and deliverability risk. The drip equivalent is exempt.
- Reproduce: an anonymous `GET /api/v1/newsletter/unsubscribe?...` returns 401.

#### B-063 · S2 · `/public/demo-metrics` and `/public/events/stream` return 401 although documented as public
- File: `backend/app/main.py:718,809`. If exempted, the SSE loop needs a rate limit.

#### B-064 · S2 · `/api/v1/webhooks/event-types` is unreachable even for a superadmin (PLAUSIBLE)
- Router-level `require_super_admin` (`backend/app/auth/permissions.py:727`) reads `request.state.user_id`, which the public prefix never sets. Same root cause as B-043.

#### B-065 · S3 · `POST /api/v1/webhooks/sendgrid/test` is unauthenticated outside production and writes newsletter events
- File: `backend/app/api/v1/endpoints/sendgrid_webhook.py:287`. See also B-009.

#### B-066 · S3 · Exception text returned to clients (`detail=str(e)`, 33 sites)
- `reporting.py`, `superadmin.py`, `oauth.py`, `audience_sync.py`, `integrations.py`, `mfa.py`, `cdp.py`; also `"error": str(e)` in `developer.py:550`, `outbound_integrations.py:475`, `audience_sync.py:479`.

#### B-067 · S3 · Audit is middleware-only for most mutations: 2xx only, queued to Redis and dropped on failure
- `backend/app/middleware/audit.py:80,262`. Only 30 of 383 mutation handlers write explicit audit records, and denied or failed mutations are never recorded. Related to B-027 and B-055.

#### B-068 · S3 · Mutations open to any member (needs a role-policy decision)
- campaigns create, update, delete and sync; assets; rules; WhatsApp broadcast; newsletter send; CAPI connect; Slack configure; embed widgets; developer webhooks; campaign-builder publish; `/qa-fixes/{tenant}/apply/{fix}`; `mfa/disable`.
- Roles come from the JWT and are not re-read from the DB, except in `require_super_admin`.

#### B-069 · S3 · Other API items
- 144 routes have no `response_model`, and about 60 use `APIResponse[dict]`.
- `POST /cms/contact` has only the global rate limit.
- The WebSocket `/ws` skips the Redis token-revocation check that HTTP requests get.
- Some tracking and unsubscribe endpoints mutate on GET by design.

### Found while fixing (step 5)

#### B-070 · S2 · Failed plan execute or rollback raises 500 instead of 400
- File: `backend/app/api/v1/endpoints/audit_services.py` (execute and rollback handlers) read `result.error`, but `ReallocationResult` (`backend/app/services/budget_reallocation_service.py:144`) has no `error` field (failures are in `changes_failed`).
- Reproduce: as a manager, `POST /api/v1/audit-services/budget/reallocation-plan/unknown/execute`; it raises `AttributeError: 'ReallocationResult' object has no attribute 'error'`. Surfaced by the B-058 tests before the role check was added.

## Phase 2 status (branch `sweetclaude-audit-phase2`, 2026-12-17)

Decisions from the owner: hold budget cuts below 70; hide email and phone in audit logs; enforce RLS; build real signal collectors.

| ID | Status | Commit | Note |
|---|---|---|---|
| B-028 | Fixed | `aa03098` | Conservative actions need at least 70, and a tenant can raise that bar but not lower it. Scores of 60–69 now HOLD. |
| B-006 | Fixed | `28be611` | Audit rows redact email and phone keys, and mask email addresses inside any string value. |
| B-021 / B-022 | Phases 1–2 fixed, phase 3 partial | `83a43b3`, `8a0ba52`, `3677d48`, `94f8fd0` | See `audit/RLS-ACTIVATION-PLAN.md` → Progress. Migration 068 covers 47 tables. |
| B-047 | Fixed | `4025fd8` | Signal health now comes from stored data: EMQ measurements, ad-account sync time, CAPI delivery and dead-letter logs. **Nothing writes `emq_measurements` yet, so connected platforms report CRITICAL and automation stays blocked until an EMQ collector exists (new item B-075).** |

#### B-075 · S1 · No collector stores platform EMQ measurements
- `app/services/emq_measurement_service.py` and `emq_service.py` keep measurements in process memory. Nothing writes `emq_measurements`.
- Since B-047, missing EMQ is CRITICAL. The gate blocks every connected platform until a collector stores daily measurements, either from Meta's dataset quality data or from the equivalent on each platform.
- This needs platform API access and credentials, which this environment does not have.

## Found during RLS wiring (2026-12-17)

#### B-076 · S2 · Tracking links redirect to any http(s) URL
- `app/api/v1/endpoints/newsletter.py` `track_click` and `drip_campaigns.py` `track_click` redirect to whatever `?url=` they receive. Both now accept http(s) only, but an attacker can still craft a link on our domain that redirects to their site.
- Fix: sign the destination URL (HMAC over campaign, subscriber and URL) when links are rewritten, and verify the signature before redirecting.

#### B-077 · S3 · Open/click counters can be inflated with guessed ids
- The pixel and click routes take plain integer campaign and subscriber ids, so anyone can raise the counters. Signing the tracking URLs (B-076) fixes this too.

#### Fixed on branch `sweetclaude-audit-rls-wiring`
- The SendGrid webhook raised `TypeError` on every event, so no delivery or bounce was ever recorded. It also logged the first 30 characters of each email address (`c8eadf4`).
- Newsletter tracking and unsubscribe returned 401 to every recipient (`fbfcc1d`).

#### B-078 · S2 · Connector health check is a placeholder that would hide real errors
- `app/workers/campaign_builder_tasks.py` `connector_health_check` is on the beat schedule.
- It currently raises `AttributeError` (`conn.platform.value`) before committing anything, so it does no damage today.
- Fixing only that crash would make it reset every connection's `error_count` and `last_error` to healthy on each run, without calling any platform, and hide real token failures.
- Fix: implement a real platform check, or remove it from the beat schedule.

#### Fixed on branch `sweetclaude-audit-rls-wiring-2`
- `sync_all_ad_accounts` and `refresh_expiring_tokens` crashed on `conn.platform.value`. Ad accounts were never re-synced and expiring OAuth tokens were never refreshed (`36bacc3`).
- The WhatsApp inbound webhook logged senders' full phone numbers (`87cea05`).

## Broken background tasks (B-052), branch `sweetclaude-audit-b052`, 2026-12-17

Decisions from the owner: disable tasks that have no real implementation; compute CDP count and sum traits from real events.

| Task | Status | Commit | Note |
|---|---|---|---|
| Attribution variance rollup | Fixed | `347283a` | No longer stores invented GA4 figures (platform revenue × 0.75–0.88). That variance fed EMQ, which is 40% of signal health. No GA4 collector exists, so no row is written and EMQ uses its fail-closed `noData` path. Fixed the import crash and the missing `is_connected` column, and added per-tenant RLS scope. |
| Usage rollup (`billing.py`) | Fixed | `68f755a` | In-place JSONB change was never saved. |
| Creative fatigue | Fixed | `02c806e` | Crashed every night on `CreativeAsset.is_active`. It now shares the `/assets/{id}/calculate-fatigue` heuristic and alerts once when an asset crosses 70. |
| Single-campaign sync (live mode) | Fixed | `e063dd5` | Hands off to the platform orchestrator and returns `delegated` or `unsupported_platform` instead of `success`. |
| CDP computed traits | Fixed | `a1958f7` | Runs `ComputedTraitsService` against `cdp_events`. The service's in-place JSONB bug also lost recomputed traits through the API. |
| Live predictions | Disabled | `37c6872` | `/predictions/refresh` now queues the real ROAS anomaly alerts. |
| Daily scores, daily forecasts, cost allocation, CMS publish/version | Disabled | `6142c80` | Removed from beat where scheduled. Each raises `NotImplementedError` naming B-079. |
| B-031 | Closed by the above | `6142c80` | `calculate_daily_scores` no longer imports the missing functions. |
| Reviewer follow-ups | Fixed | `f21428e`, `8aca48b`, `56ddbbc`, `0434e0f` | CDP count and sum are exact past 1,000 events, failed traits are reported, and pages are committed. Repeated campaign syncs queue one platform sync. Fatigue alerts go out after the commit, and one bad asset no longer stops the sweep. The rollup warns when GA4 is missing. |

#### B-079 · S3 · Placeholder tasks to build for real
- Daily scaling and health scores: decide where to store them (Campaign has no columns), then wire `scaling_score` and the portfolio health score.
- Daily forecasts: wire `ForecastingService` and decide forecast retention.
- Live predictions: a real model, stored in `ml_predictions` with its actual column names.
- Cost allocation: decide the output table and the consumer.
- CMS scheduled publish and versioning: rewrite against the real `CMSPost` and `CMSPostVersion` columns, add tenant scoping if CMS is tenant-scoped, and schedule it. `_invalidate_cdn_cache` in `cms.py` is now unused until this lands.

#### B-080 · S3 · Other CDP tasks are broken and unscheduled
- `compute_cdp_segment`, `compute_all_cdp_segments`, `compute_cdp_rfm`, `compute_cdp_funnel` and `compute_all_cdp_funnels` in `workers/tasks/cdp.py` filter on the nonexistent `CDPProfile.is_deleted`.
- Nothing schedules or calls them; the CDP API runs its own services. Either delete them or point them at those services.

#### B-081 · S2 · Old attribution variance rows may hold invented GA4 figures
- Before `347283a` the rollup could store estimated GA4 numbers. In practice it always crashed first (missing module and missing `is_connected` column), so the table is probably empty.
- Check `fact_attribution_variance_daily` in production. If any rows exist, they are not measurements. Removing them is a data fix that needs owner approval and a backup.

#### B-082 · S1 · No signal-health data reads as "automation allowed" on two endpoints (pre-existing)
- Found by trust-gate-reviewer during B-052 and confirmed in the code.
- `app/quality/trust_layer_service.py:~271` `_empty_response` returns `automation_blocked: False` with `status: no_data`.
- `GET /trust-status` (`app/api/v1/endpoints/trust_layer.py:~283-295`) starts from `automation_allowed: True` and only flips it for `degraded`/`critical`.
- `check_signal_health_for_autopilot` (`app/api/v1/endpoints/insights.py`) also only blocks on those two statuses.
- Scenario: a new tenant, or a day the signal-health rollup did not run, has no `FactSignalHealthDaily` rows. These endpoints then report automation as allowed.
- `/trust-gate` and `get_autopilot_state` already fail closed, so the actual enforcement depends on which endpoint a caller uses.
- Fix: treat `no_data` and `unknown` as blocked in all three places, with tests. This tightens the gate, it does not loosen it.
- Related latent issue: `StratumIntegration.calculate_signal_health_from_emq_response` (`app/stratum/integration.py:~50-62`) would score the `noData` EMQ placeholder (75) as healthy. It has no production caller today.

#### B-083 · S3 · Smaller items noted during B-052 review (pre-existing)
- `generate_roas_alerts` has no dedupe: a persisting anomaly re-alerts every 30 minutes and on each `/predictions/refresh`.
- `POST /predictions/refresh` has no role check or endpoint rate limit.
- `GET /predictions` and `/predictions/alerts` compute on read; refresh no longer implies stored predictions (see B-079).
- The usage rollup and the fatigue sweep write without audit rows. The usage rollup catches only `ValueError`/`TypeError`/`KeyError`, so one SQL error stops the run for every tenant.
- With no revenue inputs, the variance component of `stratum/core/signal_health.py` defaults to 80. GA4 variance does not influence the gate today.
- From the B-052 re-review (fixed: CDP time limit `ce198e4`, sync hand-off key release `e95dc47`, fatigue tenant and publish isolation `dcf2074`). Still open:
  - The attribution rollup returns `success` (with a warning and `skipped_no_ga4_source`) when no GA4 source exists. Consider a distinct status once a monitor reads it.
  - CDP trait paging uses OFFSET by profile id. Profiles inserted mid-run can be skipped or repeated for that run. Keyset paging would also let a retry resume.
  - CDP `sum` traits count only JSON numbers and plain decimal strings. Values like `"1e3"`, `".5"` or booleans are skipped; the old Python path accepted some of them.

## B-082 fixed (branch `sweetclaude-audit-b082`, 2026-12-17)

| Item | Commit | Note |
|---|---|---|
| Signal-health no-data response | `2f06b55` | `automation_blocked` is now true. |
| `/trust-status` | `2f06b55` | Only `ok`/`risk` allow automation; `no_data` or unknown blocks. |
| Insights autopilot check | `2f06b55` | Same rule, with a reason. |
| `StratumIntegration` EMQ placeholder | `38afa38` | A `noData` response takes the blocking path. |
| Overview trust-gate KPI | `74133f0`, `c7c45ea` | No data shows BLOCK, not HOLD, and the card reads "Block". |
| Signal-health lookup date | `87d67e6` | The service read today's date, but the rollup writes yesterday's, so it always found no data. It now uses the latest rollup within 2 days; older is stale and blocks. |
| Autopilot `queue_action` | `2f75c4d` | The execution entry point queued no_data/unknown as healthy. It now blocks them like critical. |
| `POST /autopilot/actions` | `1393612` | A trust-gate block returned 500. It now returns 409 with the reason. |
| Compact trust banner | `76f481a` | No data uses the red blocked style. |

Owner decision (2026-12-17): when a tenant does not have the `signal_health` feature, `/trust-status` reports automation as blocked (`no_data`) with a banner saying so. `test_ok_when_no_features` was renamed `test_blocked_when_no_features` and updated to match.

Still open (S3): a client-supplied `?date=` on the status endpoints can show an older day's "allowed" result. This is display only; execution always checks today (UTC).

## B-079 built (branch `sweetclaude-audit-b079`, 2026-12-17)

Owner decisions: store scores and point Command Center at them; build the forecast pipeline; keep the synthetic-model predictor disabled and store the real ROAS alerts; delete cost allocation.

| Task | Status | Commits | Note |
|---|---|---|---|
| Cost allocation | Deleted | `6ba7955` | No measured inputs or consumer. `fact_cost_allocation_daily` stays dormant; operating-cost tracking is a future feature. |
| CMS scheduled publish | Built | `e2b0f31` | Runs every minute with `SKIP LOCKED` and logs a system workflow entry. CDN purge settings were missing from `Settings`, so the purge would have crashed; added. The unused `publish_cms_post` / `create_cms_post_version` are removed. |
| ROAS alerts | Stored | `e0570cc` | Threshold and anomaly alerts are stored every 30 minutes. `/predictions/alerts` serves them if under 2 hours old, else recomputes. One-day retention. |
| Live predictions (model) | Still disabled | — | The only models are trained on synthetic data. Needs a model trained on tenant data. |
| Daily scores | Built | `5ce427a`, `57767ee` | Nightly at 04:00 UTC: yesterday vs the 7 days before, scaling plus health score, in `fact_scaling_scores` (migration 073 adds `health_score`, `recommendations` and a unique key). Command Center reads them (at most 3 days old) instead of a made-up baseline. |
| Forecasts | Built | `a7f15fc`, `ab6bd5a` | Nightly at 05:00 UTC: `daily_kpis` rollup (60 days), then 30-day forecasts for spend, revenue, conversions and ROAS per tenant and platform, kept 90 days. The three forecast routes the frontend calls now exist. |

#### B-084 · S3 · Smaller items found while building B-079
- The `CommandCenter` component and the frontend forecast hooks are not mounted in any view. The API is ready for them.
- The pacing API returns raw snake_case dicts while `frontend/src/api/pacing.ts` expects an `ApiResponse` envelope in camelCase; `/pacing/kpis/daily` (also called by the client) does not exist. Only the forecast routes were aligned.
- `GET /dashboard/campaigns` still hardcodes `scaling_score` from ROAS bands; it could read `fact_scaling_scores`.
- Forecast accuracy columns (`actual_value`, `error`, `mape`) are never filled.

## B-080 / B-084 progress (branch `sweetclaude-audit-b084`, 2026-12-20)

| Item | Status | Commit | Note |
|---|---|---|---|
| B-084 `/dashboard/campaigns` scores | Fixed | `16aec72` | Uses stored nightly scores; no score shown instead of the hard-coded 0.8 / 0.2 / -0.3. The rule-based recommendation remains as a fallback. Score lookup shared with Command Center (`app/services/campaign_scores.py`). |
| B-080 broken CDP tasks | Removed | `140853a` | Segment, RFM and funnel tasks deleted; `compute_cdp_traits` kept. |
| B-084 forecast accuracy | Built | `5cc14fe` | Nightly actual / error / MAPE on past forecast days; the API reports accuracy over the last 30 measured days. |
| B-084 Command Center not mounted | Done | PR #814 | On the Overview board. |

Still open from B-084: the pacing API's response format vs `frontend/src/api/pacing.ts` (only the forecast routes are aligned) and the missing `/pacing/kpis/daily`. Command Center's Apply and Dismiss buttons are not wired.
