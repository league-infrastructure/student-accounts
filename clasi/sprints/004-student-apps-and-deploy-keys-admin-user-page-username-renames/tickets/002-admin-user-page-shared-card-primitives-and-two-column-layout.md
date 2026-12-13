---
id: '002'
title: 'Admin user page: shared card primitives and two-column layout'
status: in-progress
use-cases:
- SUC-010
depends-on: []
github-issue: ''
issue: admin-user-page-redesign-and-role-toggle.md
completes_issue: false
repo: student-accounts
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Admin user page: shared card primitives and two-column layout

**Repo: `/Users/eric/proj/league/infrastructure/student-accounts`.**

## Description

Replace the per-file card styling on `/users/:id` with shared components and regroup the page into a header band plus two columns, without changing what any card does. The right column is a placeholder slot that ticket 003 fills with the Access panel (Danger zone moves there now).

## Acceptance Criteria

- [ ] `client/src/pages/admin/ui/` (new): `AdminCard`, `CardTitle` (chevron collapse), `Kv`, `StatusPill`, and `useSectionState(key)` persisting open/closed in `localStorage` under `admin.userPage.sections`. Look matches the current `cardStyle`/`cardTitleStyle` (palette unchanged).
- [ ] `UserDetailPanel.tsx`, `UserCredentialsCard.tsx`, `UserLaptopCard.tsx`, `UserGroupsCard.tsx`, `UserLlmProxyCard.tsx` use the shared components; the five duplicated `cardStyle`/`cardTitleStyle` definitions are gone.
- [ ] Layout: `maxWidth` 780 removed; CSS grid `minmax(0, 1fr) 340px`, gap 20px, max width ~1440px at >= 1100px, single column below with the right column first.
- [ ] Header band (full width): name, role badge, approval pill, cohort, created date, all known emails on one wrapped line; actions Merge with..., Impersonate, Back to Users on the right.
- [ ] Left column order: Sign-in & laptop (Credentials and Laptop login merged: username, password controls, Email credentials..., laptop state pill, Push now), Accounts (one row per kind: Student Workspace, Claude, League staff, External Google, Pike13, each with identifier, status pill and its existing actions; kinds absent and not addable are hidden; read-only kinds show a muted note), LLM proxy, Groups. A named slot for the Apps card (ticket 008) sits between Accounts and LLM proxy.
- [ ] Right column is sticky (`top: 16px`) and holds the Danger zone (student only) now; ticket 003 adds the Access panel above it.
- [ ] Existing test ids (`credentials-card`, laptop card, LLM proxy card) still resolve; existing client tests pass.
- [ ] New tests: layout renders both columns, collapse state persists, Accounts rows render per kind.

## Testing

- **Existing tests to run**: `npm run test:client` (UserCredentialsCard, UserLaptopCard, UserLlmProxyCard, AdminUsersPanel suites).
- **New tests**: `tests/client/UserDetailPanel.test.tsx`, `tests/client/AdminCard.test.tsx`.
- **Verification**: `npm run test:client && (cd client && npx tsc --noEmit)`; manual check at 1600px and 900px.

## Conventions for this sprint (student-accounts)

- Server: TypeScript, Express, Prisma (SQLite in tests). `npm run test:server` from the repo root (~4 min; not concurrently with other suites). `cd server && npx tsc --noEmit` clean (after `npx prisma generate`). `cd server && npm run lint` has 12 pre-existing errors; add none.
- Client: React + Vite; `npm run test:client` (~10 s); `cd client && npx tsc --noEmit` clean.
- Baseline failures (may stay red, nothing else may go red): see sprint.md Test baseline; re-run a failing file in isolation before concluding (rare 404/ECONNRESET flakes).
- Services are constructor-injected and wired in `server/src/services/service.registry.ts`; routes read `req.services`. Audit through `AuditService`.
- Dev DB is disposable: prefer `prisma db push`. Grep existing `.env` / config keys before inventing names.
- Commit on the sprint branch `sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames` when the ticket's tests pass, message starting with `[004-NNN]`, ending with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not bump the version.
- Issue files are in `clasi/issues/`.
