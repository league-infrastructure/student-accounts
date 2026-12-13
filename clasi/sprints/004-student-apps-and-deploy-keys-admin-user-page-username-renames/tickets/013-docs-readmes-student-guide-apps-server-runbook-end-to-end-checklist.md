---
id: '013'
title: 'Docs: READMEs, student guide, apps-server runbook, end-to-end checklist'
status: in-progress
use-cases:
- SUC-001
- SUC-002
- SUC-003
- SUC-004
- SUC-005
- SUC-006
- SUC-009
depends-on:
- '001'
- '002'
- '003'
- '004'
- '005'
- '006'
- '007'
- 008
- 009
- '010'
- '011'
- '012'
github-issue: ''
issue: apps-server-git-push-deploys-authenticated-by-student-accounts.md
completes_issue: false
repo: both
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Docs: READMEs, student guide, apps-server runbook, end-to-end checklist

**Repos: both.** Commits are made separately in each repo with the same `[004-013]` prefix.

## Description

Document the feature for the three audiences — students, instructors/admins, and the operator who deploys both systems — and write the manual end-to-end checklist the stakeholder runs after deploying. Run both repos' full verification as the last step of the sprint.

## Acceptance Criteria

- [ ] **apps repo `README.md`**: new "How students deploy" section (git push flow, link to the Student Accounts Apps page, template `compose.yaml` identical to the one in `client/src/components/apps/apps-templates.ts`); "What the validator allows" table (every rule from ticket 001 with a one-line reason); "Static keys" section (appsctl, `make deploy-examples`, legacy tar deploy, `static-owners`); updated "Manage access" with `appsctl reconcile`.
- [ ] **apps repo `docs/runbook.md`** (new): prerequisites (DNS wildcard, ports 22/80/443); first install and upgrade with `APPS_PLATFORM_ENV_FILE=… make install-server`; the env file (`/etc/apps-platform/env`, `root:apps-auth 0640`, keys `APPS_ACCOUNTS_URL`, `APPS_SERVER_TOKEN`); the sshd drop-in, how to check it (`sshd -T -C user=deploy,host=x,addr=127.0.0.1 | grep -i authorizedkeys`), how to roll back (remove `/etc/ssh/sshd_config.d/50-apps-platform.conf`, `sshd -t`, reload); token rotation order (Student Accounts config first, then the env file; student SSH is denied in between, static keys unaffected) with a `curl -H "Authorization: Bearer …" https://accounts.jointheleague.org/api/apps-server/health` check that never echoes the token; reconcile (`systemctl list-timers apps-reconcile.timer`, `journalctl -u apps-reconcile`, `appsctl reconcile --dry-run`, the removal cap, restoring from `/srv/apps/.removed/`); where things live (`/srv/apps`, `/srv/git`, `/etc/apps-platform`); troubleshooting (push says "Permission denied (publickey)" → check auth log for the authorized-keys line; "You do not own an app"; build timeout).
- [ ] **student-accounts `docs/deploy.md`**: section 3 lists the new config keys (`APPS_SERVER_TOKEN` secret and how to generate it: `openssl rand -hex 32`; `APPS_*` defaults), the `student_apps` migration, the new endpoints (`/api/account/apps*`, `/api/admin/apps*`, `/api/apps-server/*`); section 6 smoke checks: `curl -s -o /dev/null -w '%{http_code}' https://accounts.jointheleague.org/api/apps-server/health` → `401` without token (route exists), `200` with it.
- [ ] **student-accounts `docs/apps-student-guide.md`** (new; linked from the `/apps` page footer): what an app is, limits, step by step (enable → create app → key → ssh config → compose.yaml → `git push apps main`), reading build output, common errors and fixes (wrong branch, missing `mem_limit`, domain label mismatch, ports not allowed — use the Caddy label), deleting an app, what data persists.
- [ ] **student-accounts `README.md`**: one paragraph on Student Apps with links to the guide and the apps repo.
- [ ] **End-to-end checklist** — `clasi/sprints/004-student-apps-and-deploy-keys-admin-user-page-username-renames/e2e-checklist.md` (planning artifact written by this ticket) covering, each with expected output: enable a test student; create `sprint002-test`; generate a key; ssh config; `ssh deploy@apps.jointheleague.org list`; `git push apps main` from a copy of `apps/hello` with the template labels → site live; push from `dev` refused; push a compose with `ports:` refused and the old version still served; second student cannot push to the first student's app; revoke key → `Permission denied (publickey)`; delete app → gone within 5 minutes; disable `allows_apps` → all apps gone; `make deploy-examples` still works; Student Accounts down (stop the container or point `APPS_ACCOUNTS_URL` at a bad host) → student push denied, static key deploy still works, reconcile logs "skipped".
- [ ] Docs also cover the admin user page (Access panel, section state) and rename behaviour (files move; refused while apps exist) in the student-accounts README / admin guide, and the e2e checklist adds: rename a test user with files (files appear under new name; old name locked), rename a user with an app (refused), delete the app then rename.
- [ ] Final verification of both repos passes (commands below); record results in the sprint's "Test baseline" section if anything new is red.

## Testing

- **Existing tests to run**: everything in both repos.
- **New tests to write**: none (docs only); the template-equality check can be a manual diff noted in the commit message.
- **Verification command**: student-accounts: `npm run test:server && npm run test:client && (cd server && npx tsc --noEmit) && (cd client && npx tsc --noEmit)`; apps repo: `make test`.

## Conventions for this sprint

- Student Accounts: commit on `sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames`, message starting `[004-013]`, ending with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not bump the version.
- Apps repo: commit on `sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames` in that repo with the same prefix and co-author line. Do not push or deploy; the stakeholder runs both runbooks.
- Never write real token values in docs, commits or examples; use `<token>` placeholders.
- The issue files this sprint serves are in `clasi/issues/`.
