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

_Pending._
