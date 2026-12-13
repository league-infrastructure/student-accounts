---
id: 008
title: 'Student Accounts: admin apps visibility, allows_apps switch, group column,
  passphrase grant'
status: in-progress
use-cases:
- SUC-001
- SUC-008
depends-on:
- '003'
- '005'
- '007'
github-issue: ''
issue: student-apps-and-deploy-keys-in-student-accounts.md
completes_issue: true
repo: student-accounts
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Student Accounts: admin apps visibility, allows_apps grant (user, group, passphrase)

**Repo: `/Users/eric/proj/league/infrastructure/student-accounts`.**

## Description

Give instructors the controls: turn Apps on per student, per group, or at signup through a passphrase (mirroring how `allows_llm_proxy` is granted), see every student's apps and keys, disable or delete an app, and revoke a key. All actions are audited (service-level audit from ticket 005 plus `user_permission_changed`).

## Acceptance Criteria

- [ ] **Admin routes** — `server/src/routes/admin/apps.ts` (new) exporting `adminAppsRouter`, mounted in `server/src/routes/admin/index.ts` (`adminRouter.use('/admin', adminAppsRouter)`, so it inherits `requireAuth, requireRole('admin')`):
  - `GET /api/admin/apps` → `{ apps: [{ id, name, status, url, owner: { id, username, displayName }, createdAt }] }` (all apps, sorted by name).
  - `GET /api/admin/users/:id/apps` → `{ allowsApps, enabled, problem, apps: [...], keys: [...] }` (same shapes as the student GET).
  - `PATCH /api/admin/apps/:id { status: 'active' | 'disabled' }` → 200 app (400 otherwise).
  - `DELETE /api/admin/apps/:id` → 204.
  - `DELETE /api/admin/deploy-keys/:id` → 204 (revoke).
  - Each mutation calls `adminBus.notify('users')` and `userBus.notifyUser(ownerId)`.
- [ ] **Access panel switch** — add an "Apps" switch to `UserAccessPanel.tsx` (ticket 003) calling `PATCH /api/admin/users/:id/permissions { allows_apps }`. The server side (`PERMISSION_FIELDS`, `setPermissions`) is done in ticket 005; this ticket adds `allowsApps` to the `GET /api/admin/users/:id` payload if ticket 003 did not already include it. There is no separate toggle in the Apps card.
- [ ] **User detail card** `client/src/pages/admin/UserAppsCard.tsx` (new), placed in the left column of `UserDetailPanel.tsx` between Accounts and LLM proxy, built from the shared `AdminCard` / `CardTitle` / `Kv` / `StatusPill` in `client/src/pages/admin/ui/` (ticket 002) and collapsible via the shared section state; shows the access problem when apps are not usable (e.g. "no username", or a note that Apps is off, pointing to the Access panel); apps table (name, URL link, status, created, Disable/Enable, Delete with `ConfirmDialog`); keys table (label, type, fingerprint, created, last used, revoked, Revoke).
- [ ] **All-apps page** `client/src/pages/admin/AdminAppsPanel.tsx` at route `/admin/apps` (in `client/src/App.tsx` admin routes) and nav entry `{ to: '/admin/apps', label: 'Apps' }` under the "User Management" group in `AppLayout.tsx`: table of all apps with owner link to `/users/:id`, status, URL; filter box by app or owner name.
- [ ] **Group column** — `server/src/services/repositories/group.repository.ts` member shape and `server/src/services/group.service.ts` member payload add `allows_apps` / `allowsApps`; `client/src/pages/admin/GroupDetailPanel.tsx` adds `'allowsApps'` to `PermField`, `PERM_LABEL` (`'Apps'`), the field map (`allows_apps`), the column header tri-state bulk toggle and the per-row checkbox, using the existing `patchUserPermission` / `bulkSetPermission` paths.
- [ ] **Signup passphrase** — `PassphraseService.create(scope, id, { plaintext?, grantLlmProxy, grantApps? })` stores `signup_passphrase_grant_apps` (default false) and returns `grantApps` from create/get/lookup (`server/src/services/passphrase.service.ts`); `POST/GET /api/admin/groups/:id/passphrase` and `/api/admin/cohorts/:id/passphrase` accept/return `grantApps` (boolean when present, 400 otherwise; omitted = false so old clients keep working); `server/src/services/auth/passphrase-signup.handler.ts` sets `allows_apps = true` on the new user when `grantApps` (inside the same create, plus a `user_permission_changed` audit with actor = new user, like the LLM grant path); `client/src/components/PassphraseModal.tsx` adds a checkbox "Also enable Apps when students sign up"; `PassphraseCard.tsx` shows "Apps" when on. Clearing a passphrase resets `signup_passphrase_grant_apps` to false (as `passphrase.service.ts` does for the LLM flag).
- [ ] `PATCH /api/admin/users/bulk-*` style endpoints are **not** added; group bulk uses the existing per-user PATCH loop.
- [ ] **Tests**:
  - Server `tests/server/routes/admin/apps.test.ts`: 403 for non-admin; list; per-user view; disable → absent from `GET /api/apps-server/apps` and from `lookupForServer().apps`; delete; revoke; audit rows present.
  - Server: extend `tests/server/routes/admin-passphrase.test.ts` and `tests/server/routes/auth-passphrase-signup.test.ts` for `grantApps` (create, get, signup sets `allows_apps`, default false); extend `tests/server/services/group-permissions.test.ts` / `tests/server/admin-groups.routes.test.ts` for `allowsApps` in the member payload.
  - Client `tests/client/UserAppsCard.test.tsx` (tables render, revoke/disable call the right URLs), extend the Access panel test from ticket 003 (Apps switch sends PATCH with `allows_apps`), `tests/client/AdminAppsPanel.test.tsx` (filter), extend `tests/client/GroupDetailPanel.test.tsx` (Apps column toggles `allows_apps`) and `tests/client/PassphraseModal.test.tsx` (checkbox posts `grantApps`).

## Testing

- **Existing tests to run**: full server and client suites (groups, passphrase, permissions, user detail).
- **New tests to write**: listed above.
- **Verification command**: `npm run test:server && npm run test:client && (cd server && npx tsc --noEmit) && (cd client && npx tsc --noEmit)`

## Conventions for this sprint (student-accounts)

- Server: TypeScript, Express, Prisma (SQLite in tests). `npm run test:server` from the repo root (~4 min; not concurrently with other suites). `cd server && npx tsc --noEmit` clean. `cd server && npm run lint` has 12 pre-existing errors; add none.
- Client: React + Vite; `npm run test:client` (~20 s); `cd client && npx tsc --noEmit` clean.
- Baseline failures (may stay red, nothing else may go red): `tests/server/auth-flows.integration.test.ts`, `schema-t005.test.ts`, `services/claude-provisioning.service.test.ts`, `services/workspace-provisioning.service.test.ts`, `services/auth/google-admin-directory.client.test.ts`; plus rare single-test 404/ECONNRESET flakes under full-suite load (re-run the file in isolation before concluding).
- Services are constructor-injected and wired in `server/src/services/service.registry.ts`; routes read `req.services`. Audit through `AuditService`.
- The admin page redesign (tickets 002-003) is already in place: use its shared primitives and Access panel; do not add a standalone toggle card. `UserAppsCard` fetches its own data.
- Commit on the sprint branch `sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames` when the ticket's tests pass, message starting with `[004-NNN]`, ending with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not bump the version.
- The issue files this sprint serves are in `clasi/issues/`.
