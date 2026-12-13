---
id: '011'
title: 'Apps server: git push deploys (git-receive-pack, bare repos, pre-receive hook,
  shared pipeline)'
status: in-progress
use-cases:
- SUC-004
- SUC-009
depends-on:
- '010'
github-issue: ''
issue: apps-server-git-push-deploys-authenticated-by-student-accounts.md
completes_issue: false
repo: apps.jointheleague.org
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Apps server: git push deploys (git-receive-pack, bare repos, pre-receive hook, shared pipeline)

**Repo: `/Users/eric/proj/league/infrastructure/apps.jointheleague.org`.**

## Description

Make `git push apps main` deploy. `_ssh` accepts `git-receive-pack '<app>'`, keeps a bare repo per app, and execs the real `git-receive-pack`. A **pre-receive** hook (not post-receive; see architecture-update.md) checks the ref, `git archive`s the pushed commit into staging and runs the same deploy pipeline the tar path uses, streaming output to the pusher. A failed validation or build rejects the push and leaves the ref and the running app untouched.

## Acceptance Criteria

- [ ] **Shared pipeline refactor**: `extract_project(parent, app, fileobj, mode)` (mode `"r|gz"` for the tar command, `"r|"` for git archive) and `deploy_stage(user, app, stage)` (render → validate → domain check → swap into `/srv/apps/<user>/<app>` → `docker compose --progress plain … up -d --build --remove-orphans`), both used by `deploy(user, app)` (tar from stdin) and the hook. A per-app lock `fcntl.flock` on `APPS_ROOT/<user>/.<app>.lock` (exclusive, non-blocking first; if busy print "Another deploy of <app> is running; waiting…" and block) wraps `deploy_stage` and `remove`. Extraction caps total bytes at `APPS_MAX_UPLOAD_BYTES` (env, default 200 MiB) and still rejects symlinks/devices ("symlinks are not supported; commit the file instead"). `compose up` runs with `timeout=APPS_BUILD_TIMEOUT` (env, default 900 s) and reports a timeout clearly. Output is flushed line by line (`sys.stdout.reconfigure(line_buffering=True)` or `flush=True`) so it streams.
- [ ] **Command parsing** in `restricted_ssh`: `shlex.split(SSH_ORIGINAL_COMMAND)` → `["git-receive-pack", path]`; normalise `path` by stripping a leading `/` and a trailing `.git` (accept `blog`, `/blog`, `blog.git`, `/blog.git`; reject anything with another `/`); `valid_name`; must be in `--apps` (Student Accounts mode) — in legacy mode (no `--apps`) git push is refused with "git push requires a key registered in Student Accounts" (static keys keep tar deploys). `git-upload-pack` / `git-upload-archive` → "Fetching from the apps server is not supported; push only". Updated help text lists `git push`, `deploy`, `remove`, `list`.
- [ ] **Bare repo**: `GIT_ROOT = Path(os.environ.get("APPS_GIT_ROOT", "/srv/git"))`; `ensure_repo(user, app)` creates `GIT_ROOT/<user>/<app>.git` with `git init --bare --initial-branch=main` if missing, sets `receive.denyDeletes=true`, `receive.denyNonFastForwards=false`, `core.hooksPath` unset, and (re)writes `hooks/pre-receive` (mode 0755) on every push: `#!/bin/sh\nexec /usr/local/bin/apps-server _pre-receive\n` (path from `COMMAND_PATH`). Then `os.execvp("git-receive-pack", ["git-receive-pack", str(repo)])` with env `APPS_PUSH_USER`, `APPS_PUSH_APP` set (the client cannot set env: `restrict` + sshd's default `PermitUserEnvironment no`).
- [ ] **`apps-server _pre-receive`** (hidden subcommand): reads `APPS_PUSH_USER`/`APPS_PUSH_APP` (both re-validated with `valid_name`; missing → reject); reads stdin `<old> <new> <ref>` lines; rejects with a clear message and non-zero exit when: more than one ref; ref not `refs/heads/main` or `refs/heads/master` ("Push your main branch: git push apps main (or HEAD:main)"); `new` is all zeros (deletion); otherwise `git archive --format=tar <new>` (cwd = `GIT_DIR`, quarantine env inherited) piped into `extract_project(..., mode="r|")` then `deploy_stage`. Prints a header (`-----> Deploying <app> (<short-sha>)`) and a footer with the URL on success. Any `SystemExit` message is printed to stderr prefixed `!     ` and exits 1, so git reports `pre-receive hook declined`.
- [ ] `install.sh`: `install -d -m 0750 -o deploy -g deploy /srv/git`; ensure `git` is installed (add `git` to the apt package check).
- [ ] Existing tar `deploy`/`remove`/`list` and `scripts/apps-deploy` behave as before (tests updated only for the refactored signatures).
- [ ] **Tests** (`tests/test_apps_server.py`, class `GitReceiveTest`; real `git` binary, skipped with `unittest.skipUnless(shutil.which("git"))`; `APPS_ROOT`/`APPS_GIT_ROOT` patched to a temp dir; `run`/Docker mocked):
  - command normalisation table (`blog`, `/blog`, `blog.git`, `'/blog.git'`, `a/b` rejected, upload-pack rejected, not-in-`--apps` rejected, legacy mode rejected);
  - `ensure_repo` creates the bare repo, config values and executable hook; idempotent;
  - hook logic without SSH: create a work repo with a `compose.yaml` and a file, `ensure_repo()` the bare repo, push into it with the hook temporarily removed (`git push <bare> HEAD:main` after deleting `hooks/pre-receive`), then call the `_pre-receive` entry function directly with `GIT_DIR=<bare>`, `APPS_PUSH_USER`/`APPS_PUSH_APP` set and stdin `<zeros> <sha> refs/heads/main`, with `deploy_stage` mocked; assert the staged tree it received matches the commit (file list and contents) and the user/app arguments;
  - refs: `refs/heads/dev` rejected, two refs rejected, deletion rejected, `master` accepted;
  - a validation failure exits non-zero with the message on stderr;
  - extraction byte cap and symlink rejection with mode `"r|"`;
  - lock: a second `deploy_stage` while the lock is held waits (use a thread or check the non-blocking attempt message).

## Testing

- **Existing tests to run**: `make test`.
- **New tests to write**: `GitReceiveTest` and updates to deploy tests for the refactor.
- **Verification command**: `make test`. Manual on the server (ticket 013 checklist): `git push apps main` from `apps/hello` copied into a scratch repo with the app name changed.

## Conventions for this sprint (apps repo)

- Python 3 standard library only; one installable script `server/apps-server`. Raise `SystemExit("<one-line reason>")` for user-facing refusals.
- Tests: `unittest` + `unittest.mock` in `tests/test_apps_server.py`, loading the script with `SourceFileLoader`. Never call real Docker or the network in unit tests; real `git` in temp dirs is fine.
- `make test` must stay green: unit tests, `docker compose config --quiet` on `server/compose.yaml` and both examples, `bash -n` on every shell script.
- Git: commit on branch `sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames` in **this** repo, message starting with `[004-NNN]`, ending with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not push or deploy.
- The issue files this sprint serves are in `student-accounts/clasi/issues/`.
