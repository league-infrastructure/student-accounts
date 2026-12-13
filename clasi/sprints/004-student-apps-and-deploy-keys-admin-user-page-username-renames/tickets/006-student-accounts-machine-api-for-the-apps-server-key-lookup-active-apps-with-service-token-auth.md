---
id: '006'
title: 'Student Accounts: machine API for the apps server (key lookup, active apps)
  with service-token auth'
status: in-progress
use-cases:
- SUC-005
- SUC-006
depends-on:
- '005'
github-issue: ''
issue: student-apps-and-deploy-keys-in-student-accounts.md
completes_issue: false
repo: student-accounts
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Student Accounts: machine API for the apps server (key lookup, active apps) with service-token auth

**Repo: `/Users/eric/proj/league/infrastructure/student-accounts`.**

## Description

Expose the two questions the apps server asks — "whose key is this and which apps may they deploy?" and "which apps should be running?" — as a small JSON API behind a shared bearer token. This replaces the brief's separate `authorize(user, app, action)` endpoint: the key lookup returns the deployable app list, which the apps server bakes into the forced SSH command (see architecture-update.md, "key lookup returns the user's deployable apps"). The API must be fast and fail closed.

## Acceptance Criteria

- [ ] **`server/src/middleware/appsServerTokenAuth.ts`** (new), modelled on `middleware/mcpAuth.ts` but reading `getConfig('APPS_SERVER_TOKEN')` on each request: unset/empty → 503 `{ error: 'apps server API not configured' }`; missing/non-`Bearer` header → 401; wrong token → 401 `{ error: 'invalid token' }`; comparison with `crypto.timingSafeEqual` over SHA-256 digests of both values (equal-length buffers); the token is never logged.
- [ ] **`server/src/routes/apps-server.ts`** (new) exporting `appsServerRouter`, mounted in `server/src/app.ts` next to the fleet router: `app.use('/api/apps-server', appsServerRouter)` (public mount, no session; the router applies `appsServerTokenAuth` to every route). Responses set `Cache-Control: no-store`.
  - `GET /api/apps-server/keys/lookup?fingerprint=SHA256:<b64>` → 200 `{ allowed: true, username, apps: ["blog", …] }` or 200 `{ allowed: false, reason }` (reasons from `DeployKeyService.lookupForServer`). 400 `{ allowed: false, reason: 'bad_request' }` when `fingerprint` is missing or does not match `^SHA256:[A-Za-z0-9+/]{43}$`. Any thrown error → 500 `{ allowed: false, reason: 'error' }` (never `allowed: true` on an exception path).
  - `GET /api/apps-server/apps` → 200 `{ apps: [{ name, owner }], generatedAt }` from `AppService.listActiveForServer()`.
  - Optional convenience for the operator: `GET /api/apps-server/health` → 200 `{ ok: true }` (token-protected; lets the runbook test the token).
- [ ] No audit rows for lookups (hot path); a `debug`-level log line with fingerprint prefix and result reason only.
- [ ] Lookup is a single indexed query on `DeployKey.fingerprint` with the user (and their active apps) included; no N+1.
- [ ] **Tests** (`tests/server/routes/apps-server.test.ts`, `tests/server/middleware/appsServerTokenAuth.test.ts`):
  - 503 when token unset; 401 without header, with `Basic`, with wrong token; 200 with the right token.
  - Lookup: unknown key, revoked key, inactive user, user without username, user with flag off (non-admin), admin without flag (allowed), allowed user with two active apps and one disabled (disabled omitted), bad fingerprint format → 400; `last_used_at` set after an allowed lookup.
  - Apps list: excludes disabled apps and owners who lost access; includes admin-owned apps; `owner` is the username.
  - A forced service error (stub `req.services.deployKeys.lookupForServer` to throw) returns 500 with `allowed: false`.

## Testing

- **Existing tests to run**: full server suite (`app.test.ts` mount ordering, fleet tests).
- **New tests to write**: the two files above.
- **Verification command**: `npm run test:server && (cd server && npx tsc --noEmit)`

## Conventions for this sprint (student-accounts)

- Server: TypeScript, Express, Prisma (SQLite in tests). `npm run test:server` from the repo root (~4 min; not concurrently with other suites). `cd server && npx tsc --noEmit` clean. `cd server && npm run lint` has 12 pre-existing errors; add none.
- Client: React + Vite; `npm run test:client` (~20 s); `cd client && npx tsc --noEmit` clean.
- Baseline failures (may stay red, nothing else may go red): `tests/server/auth-flows.integration.test.ts`, `schema-t005.test.ts`, `services/claude-provisioning.service.test.ts`, `services/workspace-provisioning.service.test.ts`, `services/auth/google-admin-directory.client.test.ts`; plus rare single-test 404/ECONNRESET flakes under full-suite load (re-run the file in isolation before concluding).
- Services are constructor-injected and wired in `server/src/services/service.registry.ts`; routes read `req.services`. Audit through `AuditService`.
- Prisma schema changes: edit `server/prisma/schema.prisma`, `cd server && npx prisma migrate dev --name <slug>`, `npx prisma generate`, and `npx prisma db push --url file:./data/test.db` for the local test DB.
- Commit on the sprint branch `sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames` when the ticket's tests pass, message starting with `[004-NNN]`, ending with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not bump the version.
- The issue files this sprint serves are in `clasi/issues/`.
