---
id: '004'
title: Student apps and deploy keys, admin user page, username renames
status: planning-docs
branch: sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames
use-cases:
- SUC-001
- SUC-002
- SUC-003
- SUC-004
- SUC-005
- SUC-006
- SUC-007
- SUC-008
- SUC-009
- SUC-010
- SUC-011
- SUC-012
- SUC-013
issues:
- student-apps-and-deploy-keys-in-student-accounts.md
- apps-server-git-push-deploys-authenticated-by-student-accounts.md
- apps-server-compose-validator-hardening.md
- admin-user-page-redesign-and-role-toggle.md
- admin-username-rename-moves-laptop-files.md
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Sprint 004: Student apps and deploy keys, admin user page, username renames

## Goals

A student with the new `allows_apps` permission logs in to Student
Accounts, creates an "app" (which reserves `<app>.apps.jointheleague.org`),
registers an SSH deploy key (pasted or generated), and deploys with
`git remote add apps deploy@apps.jointheleague.org:<app>` and
`git push apps main`, Heroku/Dokku style, with the Docker build output
streamed back in the push. Student Accounts is the source of truth for
who owns which app and which keys are valid; the apps server asks it.
The Compose validator on the apps server is hardened first, because
opening hosting to students depends on it.

## Problem

The apps server (`/Users/eric/proj/league/infrastructure/apps.jointheleague.org`,
not CLASI-managed) hosts Docker Compose projects behind caddy-docker-proxy,
but every deploy key is created by an operator (`appsctl key-create`
appending to `/home/deploy/.ssh/authorized_keys`), deploys are a tarball
over SSH (`apps-deploy`), and nothing ties a subdomain to a League
account. Students cannot self-serve, instructors cannot see who owns
what, and revoking a student means hand-editing `authorized_keys`. The
validator (`validate_compose`) also has gaps that matter once untrusted
students deploy: other `caddy*` labels can claim any domain or inject
global Caddy options, named volumes with `driver_opts` bind host paths,
`secrets`/`configs`/`env_file` read host files at render time, explicit
volume/network names reach other students' resources, and the Compose
subprocess inherits the server's whole environment.

## Solution

0. **Admin user page redesign first** (Student Accounts): two-column
   `/users/:id` with shared card primitives and a right-side Access panel
   (role, approval, `allows_*` switches). Built before the apps admin UI so
   the `allows_apps` switch and the Apps card are built once.
0. **Rename moves laptop files**: admin username rename moves
   `students/<old>/` to `students/<new>/` in the roster bucket (background
   job, audited); a rename is refused while the user owns apps.
1. **Validator first** (apps repo): close the gaps above, require
   resource limits, render with the real project name, refuse a deploy
   when another owner's running container already claims the domain.
2. **Student Accounts data + services**: `App` and `DeployKey` models,
   `allows_apps` on `User` (mirroring `allows_llm_proxy`), SSH public-key
   parsing/fingerprinting/generation, `AppService` / `DeployKeyService`
   with audit events, config keys (`APPS_SERVER_TOKEN`,
   `APPS_MAX_PER_USER`, `APPS_RESERVED_NAMES`, …).
3. **Machine API** at `/api/apps-server` behind a shared bearer token:
   key lookup by fingerprint returns the owner's username and the list of
   apps they may deploy; an app list feeds reconciliation.
4. **Student UI**: `/apps` page and an Account card: create/delete apps,
   add/generate/revoke keys, copyable setup instructions and a template
   `compose.yaml`.
5. **Admin UI**: per-user Apps card in the new layout (`allows_apps` is a switch in the Access panel; card lists apps, keys, disable/revoke),
   an all-apps list, the `allows_apps` column on groups, and a signup
   passphrase "also enable apps" option.
6. **Apps server auth**: sshd `AuthorizedKeysCommand` (as a dedicated
   `apps-auth` user, `Match User deploy`) calls the key lookup and emits a
   forced command carrying the user's allowed apps; static keys keep
   working unchanged.
7. **git push**: `restricted_ssh` accepts `git-receive-pack '<app>'`,
   creates `/srv/git/<user>/<app>.git`, installs a pre-receive hook that
   archives the pushed `main`/`master` commit and runs the shared deploy
   pipeline (the tar path uses the same pipeline).
8. **Teardown**: a root systemd timer runs `apps-server reconcile`, which
   tears down projects whose app is no longer active in Student Accounts.
9. **Docs**: both READMEs, a student guide, the apps-server runbook
   (env file, sshd drop-in, token rotation) and an end-to-end checklist.

## Success Criteria

- `make test` in the apps repo passes, with a unit test for each new
  validator rejection, the authorized-keys command (mocked HTTP), the
  git-receive path (real `git` in a temp dir, Docker mocked) and
  reconcile.
- A student with `allows_apps` creates `blog`, pastes an ed25519 key,
  and `git push apps main` from a project with the template
  `compose.yaml` builds and serves `https://blog.apps.jointheleague.org`,
  with build output visible in the push (manual, post-deploy checklist).
- Pushing a branch other than `main`/`master`, pushing to someone else's
  app, or pushing with a revoked key is refused with a clear message.
- Deleting the app in Student Accounts takes the site down within one
  reconcile interval (5 minutes); disabling `allows_apps` takes all of
  that student's apps down.
- `make deploy-examples` (static key, tar deploy) still works.
- Admin user page is two columns at 1100px+ with an Access panel that
  changes role, approval and `allows_*` flags using existing routes.
- Renaming a user without apps moves their laptop files under the new
  roster prefix and locks the old entry; renaming a user with apps is
  refused with a clear message.
- Student Accounts suites and type-checks show no new failures against the
  baseline below (no new lint errors).

## Scope

### In Scope

The five linked issues:
`student-apps-and-deploy-keys-in-student-accounts.md`,
`apps-server-git-push-deploys-authenticated-by-student-accounts.md`,
`apps-server-compose-validator-hardening.md`,
`admin-user-page-redesign-and-role-toggle.md`,
`admin-username-rename-moves-laptop-files.md`. Work spans two repos:
`student-accounts` (this repo) and `apps.jointheleague.org`.

### Out of Scope

- Build logs or deploy status visible in Student Accounts after the fact
  (open question; the push output is the log).
- Rename-and-migrate of apps (refused instead; see architecture).
- Visual restyle of the admin page beyond grouping.
- Dockerfile-only projects without `compose.yaml` (template provided
  instead; open question).
- `git clone`/`fetch` from the apps server (`git-upload-pack` rejected).
- Custom domains, databases-as-a-service, backups of student volumes.
- Deploying either system to production; the stakeholder runs the
  runbooks written in ticket 009.

## Test Strategy

Student Accounts: vitest on the SQLite test DB, supertest routes,
injected fakes, as in sprint 003. SSH key parsing is tested against
fixed vectors (an ed25519 key, a 3072- and a 2048-bit RSA key, garbage),
and the generated private key is round-tripped through `ssh-keygen -y`
when the binary is present (skipped otherwise). The machine API is tested
for 401/503/fail-closed paths and for each reason a key is inactive.
Client tests cover the Apps page, the Account card, the admin card and
the group column.

Apps server: `python3 -m unittest -v tests/test_apps_server.py` (via
`make test`) with `run`/`subprocess`/`urllib` mocked as the existing
tests do; git tests use a real `git` binary in a temp dir with
`APPS_ROOT`/`APPS_GIT_ROOT` pointed there. `make test` also runs
`docker compose config` on the examples and `bash -n` on scripts.
Manual end-to-end checklist on the real server in ticket 009.

## Architecture

See `architecture-update.md`.

## GitHub Issues

None.

## Definition of Ready

- [x] Sprint planning document is complete
- [x] Architecture review passed (self-review: APPROVE WITH CHANGES, see
      architecture-update.md)
- [ ] Stakeholder has approved the sprint plan (required to enter ticketing)

## Open Questions

Defaults chosen; none blocks planning. See architecture-update.md Step 7.

1. Who may create apps: staff grant `allows_apps` (user, group column,
   signup passphrase); admins always.
2. Limits: 3 apps and 10 keys per user.
3. Dockerfile-only projects: not supported; `compose.yaml` template provided.
4. Build logs after the fact: no; the push output is the log.
5. Resources: `mem_limit` <= 1g and `cpus` <= 1 per service; volumes kept
   on teardown, not backed up.
6. `allows_apps` switched off: apps torn down at next reconcile, rows kept.
7. DNS: `*.apps.jointheleague.org` assumed to point at the server; confirm.
8. Rename of a user who owns apps: refused (delete apps first). Confirm.
9. File-move scale: background copy-then-delete with audit progress.

## Tickets

Ticket files are in tickets/ with matching numbers.

| # | Title | Repo | Depends On | Issue |
|---|-------|------|------------|-------|
| 001 | Apps server: Compose validator hardening, clean render environment, domain uniqueness | apps | | apps-server-compose-validator-hardening |
| 002 | Admin user page: shared card primitives and two-column layout | student-accounts | | admin-user-page-redesign-and-role-toggle |
| 003 | Admin user page: Access panel (role, approval, access switches) | student-accounts | 002 | admin-user-page-redesign-and-role-toggle |
| 004 | Username rename moves laptop files (background job, audit, card warning) | student-accounts | 002 | admin-username-rename-moves-laptop-files |
| 005 | App/DeployKey data model, allows_apps flag, SSH key utilities, services, config | student-accounts | 003 | student-apps-and-deploy-keys-in-student-accounts |
| 006 | Machine API for the apps server (key lookup, active apps, token auth) | student-accounts | 005 | student-apps-and-deploy-keys-in-student-accounts |
| 007 | Student Apps page, Account card, account routes, setup instructions | student-accounts | 005 | student-apps-and-deploy-keys-in-student-accounts |
| 008 | Admin apps: Apps card, allows_apps switch, all-apps list, group column, passphrase grant | student-accounts | 003, 005, 007 | student-apps-and-deploy-keys-in-student-accounts |
| 009 | Rename guard: refuse username change while the user owns apps | student-accounts | 004, 005, 008 | admin-username-rename-moves-laptop-files |
| 010 | Apps server: AuthorizedKeysCommand, platform env, sshd drop-in, app-scoped forced command | apps | 001, 006 | apps-server-git-push-deploys-authenticated-by-student-accounts |
| 011 | Apps server: git push deploys (git-receive-pack, bare repos, pre-receive hook) | apps | 010 | apps-server-git-push-deploys-authenticated-by-student-accounts |
| 012 | Apps server: reconcile timer tears down removed apps | apps | 006, 010, 011 | apps-server-git-push-deploys-authenticated-by-student-accounts |
| 013 | Docs: READMEs, student guide, runbook, end-to-end checklist | both | 001-012 | apps-server-git-push-deploys-authenticated-by-student-accounts |

Tickets execute serially in the order listed.

## Test baseline (measured 2026-12-12 on master)

- Client: `npx vitest run` 33 files / 499 tests pass; `tsc --noEmit` clean.
- Server `tsc --noEmit`: 20 errors, all from a stale generated Prisma
  client (llm-proxy spent_usd/budget fields; run `npx prisma generate` in
  `server/` first, ticket 002 step 0).
- Server tests: see ticket 002 for the re-measured failing-file list
  (previous note: five pre-existing failing files plus rare flakes; 12
  pre-existing server lint errors).
- Apps server: `make test` green on `main` (b80537e) with local Docker.
