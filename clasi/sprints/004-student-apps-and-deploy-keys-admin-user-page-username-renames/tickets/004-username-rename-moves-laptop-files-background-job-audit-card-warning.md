---
id: '004'
title: Username rename moves laptop files (background job, audit, card warning)
status: in-progress
use-cases:
- SUC-012
depends-on:
- '002'
github-issue: ''
issue: admin-username-rename-moves-laptop-files.md
completes_issue: false
repo: student-accounts
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Username rename moves laptop files (background job, audit, card warning)

**Repo: `/Users/eric/proj/league/infrastructure/student-accounts`.**

## Description

On admin username change, move the student's synced files in the roster bucket from `students/<old>/` to `students/<new>/`, mirroring the retired `league-helper rename` (`do_rename` in the ubuntu-install repo, `machine-config/files/league-helper`; read it for the exact layout: drive/, journal/, cold/, config.json). Today `UserService.setCredentialsByAdmin` writes the new entry and calls `LaptopAccountService.lockRosterId(old)` but leaves files behind.

## Acceptance Criteria

- [ ] `server/src/services/laptop/laptop-file-mover.ts` (new): `moveRosterPrefix(oldId, newId)` lists `students/<old>/` (paginated), server-side copies each object to the new prefix, then deletes the originals only after every copy succeeded; idempotent (re-run copies what is missing, skips existing identical keys by ETag/size); returns `{ copied, deleted, failed }`. Uses the roster bucket client/credentials of `laptop-roster.client.ts` (extend the client interface with `listObjects`, `copyObject`, `deleteObjects`; `FakeLaptopRosterClient` in tests/server/helpers updated). Does not move `config.json` (it is rewritten below).
- [ ] `LaptopAccountService.renameRosterId(userId, oldId, newId, actorId)`: writes the new entry via the normal reconcile with `renamed_from: <old>`, locks the old entry (`lockRosterId`), then runs the mover as an in-process background job (like the existing roster push job; no new queue), recording audit `laptop_files_move_started`, `laptop_files_move_finished` (counts) or `laptop_files_move_failed` (error). Never throws into the rename request; copy failures leave old objects in place.
- [ ] `UserService.setCredentialsByAdmin` calls it when the username actually changed and the user had a roster entry.
- [ ] `GET /api/admin/users/:id/laptop-move` (or an existing laptop route) returns the latest move event status; `POST .../laptop-move/retry` re-runs the idempotent move for admins.
- [ ] `UserCredentialsCard.tsx` shows a warning near the username field ("Renaming moves this student's laptop files to the new name and locks the old name") and, after a rename, the job state (running / done with counts / failed with Retry).
- [ ] Tests: fake bucket with files under old prefix -> objects under new prefix, old prefix empty, old entry locked, new entry has `renamed_from`; failure mid-copy leaves old objects; re-run completes; audit rows; no roster configured -> no-op, rename still succeeds. Client: warning and status render.

## Testing

- **Existing tests to run**: laptop-account, user credentials (admin), `UserCredentialsCard.test.tsx`.
- **New tests**: `tests/server/services/laptop-file-mover.test.ts`, extensions to the rename tests, client card test.
- **Verification**: `npm run test:server && npm run test:client` and both `tsc`.

## Conventions for this sprint (student-accounts)

- Server: TypeScript, Express, Prisma (SQLite in tests). `npm run test:server` from the repo root (~4 min; not concurrently with other suites). `cd server && npx tsc --noEmit` clean (after `npx prisma generate`). `cd server && npm run lint` has 12 pre-existing errors; add none.
- Client: React + Vite; `npm run test:client` (~10 s); `cd client && npx tsc --noEmit` clean.
- Baseline failures (may stay red, nothing else may go red): see sprint.md Test baseline; re-run a failing file in isolation before concluding (rare 404/ECONNRESET flakes).
- Services are constructor-injected and wired in `server/src/services/service.registry.ts`; routes read `req.services`. Audit through `AuditService`.
- Dev DB is disposable: prefer `prisma db push`. Grep existing `.env` / config keys before inventing names.
- Commit on the sprint branch `sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames` when the ticket's tests pass, message starting with `[004-NNN]`, ending with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not bump the version.
- Issue files are in `clasi/issues/`.
