---
status: in-progress
sprint: '004'
tickets:
- 004-010
- 004-011
- 004-012
- 004-013
---

# Apps server: git push deploys authenticated by Student Accounts

## Context

Repo: `/Users/eric/proj/league/infrastructure/apps.jointheleague.org`
(not CLASI-managed). Today students tar their project over SSH as the
restricted `deploy` user; keys are lines in
`/home/deploy/.ssh/authorized_keys` created by `appsctl key-create`, each
forcing `apps-server _ssh --user <user>`, which allows `deploy <app>`,
`remove <app>`, `list`. The stakeholder wants Heroku/Dokku-style
`git push apps main` with build output streamed back, keys and app
ownership coming from Student Accounts
(`student-apps-and-deploy-keys-in-student-accounts.md`).

## Scope

- sshd `AuthorizedKeysCommand` (scoped by `Match User deploy` in an
  `sshd_config.d` drop-in written by `install.sh`, run as a dedicated
  unprivileged user) that asks Student Accounts about the key and prints
  a restricted forced-command line, or nothing. Short timeout, fail
  closed. Static `authorized_keys` keep working (`make deploy-examples`).
- Student Accounts URL and token in a root-owned env file
  (`/etc/apps-platform/env`).
- `restricted_ssh` accepts `git-receive-pack '<app>'` (tolerating
  `<app>.git` and a leading `/`): ownership check, bare repo at
  `/srv/git/<user>/<app>.git` on first push, hook, exec real
  `git-receive-pack`. `git-upload-pack` rejected (planner decision).
- The hook accepts `main` or `master` (others rejected with a clear
  message), `git archive`s into staging and runs the existing deploy path,
  refactored so tar and git share extraction, validation and
  `compose up`. Output streams to the pusher. `deploy/remove/list` keep
  working.
- Teardown when an app is deleted or disabled in Student Accounts:
  periodic `apps-server reconcile` (systemd timer) — planner's choice,
  justified in the architecture update.

## Verification

`make test`; manual end-to-end checklist on the server (ticket 009).
