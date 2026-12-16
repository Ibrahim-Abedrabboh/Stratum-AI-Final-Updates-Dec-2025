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

_Pending: tenancy-auditor, trust-gate-reviewer, migration-auditor, celery-task-reviewer, api-endpoint-reviewer._
