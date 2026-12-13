---
id: 009
title: 'Rename guard: refuse username change while the user owns apps'
status: in-progress
use-cases:
- SUC-013
depends-on:
- '004'
- '005'
- 008
github-issue: ''
issue: admin-username-rename-moves-laptop-files.md
completes_issue: true
repo: student-accounts
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Rename guard: refuse username change while the user owns apps

**Repo: `/Users/eric/proj/league/infrastructure/student-accounts`.**

## Description

Apps are bound to the username on the apps server (paths, Compose project names, volumes). Moving them is out of scope, so a username change is refused while the user owns any app. This keeps laptop-file moves (ticket 004) and apps coherent. Default is stated in the architecture rationale and is an open question for the stakeholder.

## Acceptance Criteria

- [ ] `AppService.countForUser(userId)`; `UserService.setCredentialsByAdmin` throws `ConflictError("This user owns N app(s); delete them before changing the username")` when the username would change and the count > 0 (checked before any DB, roster or bucket write). Password-only changes and setting a first username (no old username) are unaffected.
- [ ] `routes/admin/credentials.ts` returns 409 with that message; `UserCredentialsCard.tsx` shows it inline with a link to the Apps card on the same page.
- [ ] Tests: refused with apps (no roster/bucket calls, username unchanged); allowed after deleting the apps (then ticket 004 flow runs); password change with apps allowed.

## Testing

- **Existing tests to run**: credentials route and service suites.
- **New tests**: server service and route tests; client card test for the message.
- **Verification**: `npm run test:server && npm run test:client` and both `tsc`.

## Conventions for this sprint (student-accounts)

- Server: TypeScript, Express, Prisma (SQLite in tests). `npm run test:server` from the repo root (~4 min; not concurrently with other suites). `cd server && npx tsc --noEmit` clean (after `npx prisma generate`). `cd server && npm run lint` has 12 pre-existing errors; add none.
- Client: React + Vite; `npm run test:client` (~10 s); `cd client && npx tsc --noEmit` clean.
- Baseline failures (may stay red, nothing else may go red): see sprint.md Test baseline; re-run a failing file in isolation before concluding (rare 404/ECONNRESET flakes).
- Services are constructor-injected and wired in `server/src/services/service.registry.ts`; routes read `req.services`. Audit through `AuditService`.
- Dev DB is disposable: prefer `prisma db push`. Grep existing `.env` / config keys before inventing names.
- Commit on the sprint branch `sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames` when the ticket's tests pass, message starting with `[004-NNN]`, ending with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not bump the version.
- Issue files are in `clasi/issues/`.
