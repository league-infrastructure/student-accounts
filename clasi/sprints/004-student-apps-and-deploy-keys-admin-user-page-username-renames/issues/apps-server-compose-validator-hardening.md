---
status: in-progress
sprint: '004'
tickets:
- 004-001
---

# Apps server: harden the Compose validator before open signup

## Context

`validate_compose` in `server/apps-server` is the security boundary: the
`deploy` user is in the `docker` group, so any Compose feature that
reaches the host is root. It checks the caddy network, privileged,
host network/PID/IPC, ports/devices/cap_add, bind mounts, the `caddy`
domain label and external volumes. Must ship before students can sign
up (stakeholder, 2026-12-12).

## Gaps to close (one unit test each)

- `caddy_N` / `caddy_*` and other `caddy.*` labels: only `caddy` and
  `caddy.reverse_proxy` (and safe subkeys) allowed; no label may name a
  domain other than `<app>.<BASE_DOMAIN>`; no global-option labels.
- Named volumes with `driver_opts` (local-driver bind trick) or non-local
  drivers.
- Top-level `secrets`/`configs` with `file:` (or `environment:`) sources
  and service references to them.
- `security_opt`, `userns_mode: host`, `cgroup_parent`, `uts: host`,
  `sysctls`, `build.network: host`; planner decides `extra_hosts` and the
  rest of the list.
- `env_file`, `include`, `extends` that reach paths outside the project
  (`docker compose config` reads `env_file` at render time as the deploy
  user).
- Defense in depth: refuse a deploy if a running container of another
  owner already claims the domain.

## Verification

`make test`; `make deploy-examples` still succeeds against the server.
