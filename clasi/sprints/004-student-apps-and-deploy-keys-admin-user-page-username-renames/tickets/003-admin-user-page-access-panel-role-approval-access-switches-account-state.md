---
id: '003'
title: 'Admin user page: Access panel (role, approval, access switches, account state)'
status: in-progress
use-cases:
- SUC-010
- SUC-011
depends-on:
- '002'
github-issue: ''
issue: admin-user-page-redesign-and-role-toggle.md
completes_issue: true
repo: student-accounts
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Admin user page: Access panel (role, approval, access switches, account state)

**Repo: `/Users/eric/proj/league/infrastructure/student-accounts`.**

## Description

Add the right-column Access panel and make the data it needs available. Role, approval and permission calls reuse existing routes; this ticket adds only the missing read fields.

## Acceptance Criteria

- [ ] `GET /api/admin/users/:id` additionally returns `allows_oauth_client`, `allows_llm_proxy`, `allows_league_account`, `approval_status`, `is_active`, `created_via`, `notification_email` (camel/snake style as the route already uses). Server test added.
- [ ] `client/src/pages/admin/UserAccessPanel.tsx`: **Role** segmented control Student | Staff | Admin -> `PUT /api/admin/users/:id { role }` (the call `AdminUsersPanel.setRole` uses); disabled with title "Cannot demote your own account" on the admin's own row and with a last-admin title when the user is the last active admin; confirm "Give <name> full admin access?" before changing to admin; note that Google sign-in may set staff/approved and `ADMIN_EMAILS` wins.
- [ ] **Approval**: pill + Approve / Deny -> `POST /users/:id/approve` and `/deny-approval`; approve dialog keeps the provisionWorkspace / grantLlmProxy checkboxes.
- [ ] **Access switches** -> `PATCH /api/admin/users/:id/permissions`: League account, LLM proxy, OAuth client. The switch list is data-driven so ticket 008 adds Apps with one entry. (`allows_laptop_account` is accepted-and-ignored by the route today; no laptop switch is added.) Toggling LLM proxy on grants a key and the LLM card updates without reload.
- [ ] **Account**: Active/Deactivated with existing soft delete (`DELETE /users/:id`) behind a confirm; cohort select if none is set. Danger zone remains below the panel.
- [ ] Tests: role change calls PUT after confirm; self row and last admin disabled; switches send PATCH; approve/deny call routes.

## Testing

- **Existing tests to run**: `npm run test:client`, `npm run test:server` (admin users, permissions suites).
- **New tests**: `tests/client/UserAccessPanel.test.tsx`; extend the admin user GET server test.
- **Verification**: both suites plus both `tsc`; manual: promote then view `/admin/users` ADMIN badge.

## Conventions for this sprint (student-accounts)

- Server: TypeScript, Express, Prisma (SQLite in tests). `npm run test:server` from the repo root (~4 min; not concurrently with other suites). `cd server && npx tsc --noEmit` clean (after `npx prisma generate`). `cd server && npm run lint` has 12 pre-existing errors; add none.
- Client: React + Vite; `npm run test:client` (~10 s); `cd client && npx tsc --noEmit` clean.
- Baseline failures (may stay red, nothing else may go red): see sprint.md Test baseline; re-run a failing file in isolation before concluding (rare 404/ECONNRESET flakes).
- Services are constructor-injected and wired in `server/src/services/service.registry.ts`; routes read `req.services`. Audit through `AuditService`.
- Dev DB is disposable: prefer `prisma db push`. Grep existing `.env` / config keys before inventing names.
- Commit on the sprint branch `sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames` when the ticket's tests pass, message starting with `[004-NNN]`, ending with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not bump the version.
- Issue files are in `clasi/issues/`.
