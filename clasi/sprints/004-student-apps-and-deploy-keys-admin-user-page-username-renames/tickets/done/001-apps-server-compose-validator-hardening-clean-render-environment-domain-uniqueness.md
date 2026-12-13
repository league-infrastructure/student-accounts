---
id: '001'
title: 'Apps server: Compose validator hardening, clean render environment, domain
  uniqueness'
status: done
use-cases:
- SUC-007
- SUC-009
depends-on: []
github-issue: ''
issue: apps-server-compose-validator-hardening.md
completes_issue: true
repo: apps.jointheleague.org
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Apps server: Compose validator hardening, clean render environment, domain uniqueness

**Repo: `/Users/eric/proj/league/infrastructure/apps.jointheleague.org`** (no Student Accounts changes).

## Description

`validate_compose` in `server/apps-server` is the security boundary between student Compose files and a Docker daemon the `deploy` user fully controls. Close every known gap before students can self-serve, render the model the way it will actually run (real project name, clean environment), require resource limits, and refuse a deploy whose domain is already served by another Compose project. This ticket ships on its own; nothing else in the sprint is needed first.

## Acceptance Criteria

- [x] **Clean environment.** `compose_environment(user)` returns only `PATH`, `HOME`, `LANG` (when set), `DOCKER_HOST` / `DOCKER_CONFIG` (when set) and `APPS_OWNER=<user>`; nothing else from `os.environ` reaches `docker compose`. Test: with `os.environ["APPS_SERVER_TOKEN"]="x"` patched in, the returned dict lacks it.
- [x] **Rendering.** `deploy()` renders with `docker compose --project-name apps-<user>-<app> --project-directory <stage> -f <stage>/compose.yaml config --format json` (so default volume/network names carry the real project prefix) and passes `project` and `stage` into `validate_compose(config, user, app, project=..., project_dir=...)`. A first pass with `--no-env-resolution` collects `env_file` entries; each `path` must resolve (`Path.resolve()`) inside the stage dir. If the installed Compose lacks `--no-env-resolution` (check `docker compose config --help` once, cache), any `env_file` is rejected with "env_file is not supported on this server". Before rendering, the raw `compose.yaml` text is rejected if it matches `^\s*include\s*:` or `^\s*extends\s*:` or `^\s*label_file\s*:` (multiline regex; false positives acceptable) with "include/extends/label_file are not allowed".
- [x] **Caddy labels** (service `labels`, rendered as a dict): a key is a caddy key if it equals `caddy` or starts with `caddy.` or `caddy_`. Allowed keys only: `caddy`, `caddy.reverse_proxy`, and keys starting with `caddy.reverse_proxy.header_up`, `caddy.reverse_proxy.header_down`, or equal to `caddy.reverse_proxy.flush_interval`. Everything else (`caddy_0`, `caddy_1.reverse_proxy`, `caddy.tls`, `caddy.import`, `caddy.email`, `caddy.reverse_proxy.to`, `caddy.reverse_proxy.transport`, …) → "Caddy label not allowed: <key>". `caddy` value must equal `<app>.<BASE_DOMAIN>` exactly (no lists, spaces, wildcards). `caddy.reverse_proxy` value must match `^\{\{\s*upstreams(\s+(http|https|h2c))?(\s+\d{1,5})?\s*\}\}$`. Any caddy key in `deploy.labels` → reject. Exactly one service carries caddy keys (existing rule, now counting any caddy key, not only `caddy`).
- [x] **apps.* labels**: any service with `apps.owner` must equal the user; any `apps.domain` must equal the expected domain (today only the routed service is checked).
- [x] **Volumes**: top-level volume `driver` absent or `local`; `driver_opts` absent or empty; `external` rejected (existing); rendered `name` must start with `<project>_`. Service mounts: `type` must be `volume` or `tmpfs` (bind already rejected; also `npipe`, `cluster`, `image`); `volumes_from` rejected.
- [x] **Networks**: external networks other than `caddy` (named `caddy`) rejected; non-external networks must have `name` starting with `<project>_`, `driver` absent or `bridge`, no `driver_opts`, no `ipam` config.
- [x] **Service fields rejected** (each with its own message): `security_opt`, `userns_mode`, `uts`, `cgroup`, `cgroup_parent`, `sysctls`, any non-empty `pid` or `ipc` (not only `host`), `network_mode` other than unset/`bridge`/`none`, `device_cgroup_rules`, `gpus`, `runtime`, `isolation`, `storage_opt`, `oom_kill_disable: true`, `oom_score_adj < 0`, `logging.driver` other than unset/`json-file`/`local`. Existing `privileged`, `ports`, `devices`, `cap_add` rules kept.
- [x] **Build**: `build.network` other than unset/`default`/`none` rejected; `build.additional_contexts`, `build.ssh`, `build.secrets`, `build.entitlements`, `build.privileged` rejected; `build.context` must be a local path resolving inside the stage dir (URLs and git contexts rejected); `build.dockerfile` (when a path) must resolve inside the context.
- [x] **Secrets/configs**: top-level `secrets` or `configs` entries with `file` or `environment` sources rejected (`content` allowed for configs); `external` rejected.
- [x] **Resource limits**: every service must set a memory limit (`mem_limit` or `deploy.resources.limits.memory`) ≤ `APPS_MAX_MEMORY` (env, default `1g`, parsed with k/m/g suffixes) and a CPU limit (`cpus` or `deploy.resources.limits.cpus`) ≤ `APPS_MAX_CPUS` (default `1`); `pids_limit` (or `deploy.resources.limits.pids`) ≤ 512 when present. Message names the service and the limit.
- [x] **Domain uniqueness**: new `domain_owner_conflict(domain, project)` runs `docker ps --format '{{json .Labels}}'`-style inspection (or `docker ps -q --filter label=caddy=<domain>` + `docker inspect`) and returns the conflicting project when a running container with `caddy=<domain>` or `apps.domain=<domain>` has `com.docker.compose.project` ≠ `project`. `deploy()` calls it after validation and before `up`, exiting "<domain> is already served by another project" on conflict. The legacy `apps-<app>` container owned by the same user (existing cleanup) is not a conflict.
- [x] Examples (`apps/hello`, `apps/whoami`) and the README example `compose.yaml` pass the new rules (add `mem_limit`/`cpus` to the README example).
- [x] **Tests** in `tests/test_apps_server.py`: a `ValidatorTest` class with a `valid_config()` helper and one test per rule above (accept case + each rejection, using `assertRaisesRegex` on the message), a test that the clean environment drops unknown variables, `env_file` inside/outside stage, include/extends text rejection, resource-limit parsing (`512m`, `1g`, `1.5`), and `domain_owner_conflict` with mocked `run`. Existing tests keep passing (update the accept-case fixture with limits).

## Testing

- **Existing tests to run**: `make test`.
- **New tests to write**: `ValidatorTest` and `DeployRenderTest` classes in `tests/test_apps_server.py` (Docker calls mocked via `mock.patch.object(apps_server, "run")` as existing tests do).
- **Verification command**: `make test` (needs local Docker for the `docker compose config` lines; if unavailable, run `python3 -m unittest -v tests/test_apps_server.py` and `bash -n` lines and say so).

## Conventions for this sprint (apps repo)

- Python 3 standard library only (no PyYAML, no requests); one installable script `server/apps-server`. Keep functions small; raise `SystemExit("<one-line reason>")` for user-facing refusals, as today.
- Tests: `unittest` + `unittest.mock` in `tests/test_apps_server.py`, loading the script with `SourceFileLoader` as the file already does. Never call real Docker in unit tests.
- `make test` must stay green: unit tests, `docker compose config --quiet` on `server/compose.yaml` and both examples, `bash -n` on every shell script (add new scripts to that line).
- Git: the repo is on `main` (one commit, `b80537e`). Create branch `sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames` in **this** repo on first use; commit there when the ticket's tests pass, message starting with `[004-NNN]`, ending with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not push or deploy; the stakeholder runs `make install-server`.
- The issue files this sprint serves are in `student-accounts/clasi/issues/`.
