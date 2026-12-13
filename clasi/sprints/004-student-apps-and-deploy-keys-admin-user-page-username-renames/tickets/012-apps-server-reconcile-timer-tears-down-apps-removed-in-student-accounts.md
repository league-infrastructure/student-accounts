---
id: '012'
title: 'Apps server: reconcile timer tears down apps removed in Student Accounts'
status: in-progress
use-cases:
- SUC-005
- SUC-009
depends-on:
- '006'
- '010'
- '011'
github-issue: ''
issue: apps-server-git-push-deploys-authenticated-by-student-accounts.md
completes_issue: true
repo: apps.jointheleague.org
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Apps server: reconcile timer tears down apps removed in Student Accounts

**Repo: `/Users/eric/proj/league/infrastructure/apps.jointheleague.org`.** Consumes `GET /api/apps-server/apps` from ticket 006; uses the per-app lock and `GIT_ROOT` from ticket 011.

## Description

When a student deletes an app, an admin disables it, or a student loses `allows_apps` / is deactivated, the app must stop serving. A root systemd timer runs `apps-server reconcile` every 5 minutes: it asks Student Accounts for the active app list and takes down deployed projects that are not on it. Pull-based, idempotent, and conservative on errors (see architecture-update.md, "teardown by a reconcile timer").

## Acceptance Criteria

- [ ] **`apps-server reconcile [--dry-run] [--force]`** (root only; exits "reconcile must run as root" otherwise):
  - loads `/etc/apps-platform/env`; `GET {APPS_ACCOUNTS_URL}/api/apps-server/apps` with the bearer token and a 10 s timeout. Any failure (env missing, network, non-200, JSON shape not `{"apps": [{"name": str, "owner": str}, …]}`, a name/owner failing `NAME_PATTERN`) → log "reconcile skipped: <reason>" to stderr, exit 1, **change nothing**;
  - deployed set = every `APPS_ROOT/<owner>/<app>/compose.yaml` (skip dot-dirs such as `.removed` and lock files);
  - skips owners listed in `/etc/apps-platform/static-owners` (ticket 010) — never touches static-key apps;
  - orphan = deployed `(owner, app)` not in the active set;
  - if orphans > `APPS_RECONCILE_MAX_REMOVALS` (env, default 10) and not `--force` → log the list, exit 2, change nothing;
  - for each orphan, under the per-app lock from ticket 011: `docker compose --project-name apps-<owner>-<app> -f <dir>/compose.yaml down --remove-orphans` with the clean environment (volumes kept), then move the project dir to `APPS_ROOT/.removed/<UTC timestamp>-<owner>-<app>`; the bare repo `GIT_ROOT/<owner>/<app>.git` is moved alongside to `GIT_ROOT/.removed/…`. A failure on one orphan is logged and the loop continues; exit 1 if any failed;
  - `--dry-run` prints what would be removed and exits 0;
  - prints one summary line: `reconcile: active=N deployed=M removed=K failed=F`.
- [ ] `remove(user, app)` (the SSH command) also moves the git repo aside, so a later re-create by the same owner starts clean.
- [ ] **systemd units** shipped in `server/` and installed by `install.sh` into `/etc/systemd/system/`: `apps-reconcile.service` (`Type=oneshot`, `ExecStart=/usr/local/bin/apps-server reconcile`, `User=root`, `Nice=10`) and `apps-reconcile.timer` (`OnBootSec=2min`, `OnUnitActiveSec=5min`, `RandomizedDelaySec=30s`, `Persistent=true`); `systemctl daemon-reload && systemctl enable --now apps-reconcile.timer`. `scripts/install-server` copies the two unit files with the others.
- [ ] `appsctl reconcile [--dry-run]` runs `ssh $host sudo apps-server reconcile …` (operator convenience); `appsctl` usage text updated.
- [ ] **Tests** (`tests/test_apps_server.py`, class `ReconcileTest`; temp `APPS_ROOT`/`APPS_GIT_ROOT`/env/static-owners; `urlopen` and `run` mocked; `os.geteuid` patched to 0): orphan removed (compose down called with the right project, dir moved to `.removed`); active app untouched; static owner untouched; API error / bad JSON / 401 → nothing removed, exit 1; more than the cap → nothing removed, exit 2; `--force` overrides the cap; `--dry-run` removes nothing; one failing `down` does not stop the others; non-root refused.
- [ ] `make test` `bash -n` line unchanged; add `systemd-analyze verify server/apps-reconcile.*` only if available locally (optional, skip otherwise).

## Testing

- **Existing tests to run**: `make test`.
- **New tests to write**: `ReconcileTest`.
- **Verification command**: `make test`. Manual (ticket 013 checklist): delete an app in Student Accounts, `appsctl reconcile --dry-run` lists it, wait ≤ 5 min, site returns Caddy's 502/404 and `appsctl containers` no longer lists it.

## Conventions for this sprint (apps repo)

- Python 3 standard library only; one installable script `server/apps-server`. Raise `SystemExit("<one-line reason>")` for user-facing refusals.
- Tests: `unittest` + `unittest.mock` in `tests/test_apps_server.py`, loading the script with `SourceFileLoader`. Never call real Docker or the network in unit tests.
- `make test` must stay green: unit tests, `docker compose config --quiet` on `server/compose.yaml` and both examples, `bash -n` on every shell script.
- Git: commit on branch `sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames` in **this** repo, message starting with `[004-NNN]`, ending with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not push or deploy.
- The issue files this sprint serves are in `student-accounts/clasi/issues/`.
