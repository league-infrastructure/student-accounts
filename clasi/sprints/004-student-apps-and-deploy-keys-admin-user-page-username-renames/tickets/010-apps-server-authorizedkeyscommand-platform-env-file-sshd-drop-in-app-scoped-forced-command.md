---
id: '010'
title: 'Apps server: AuthorizedKeysCommand, platform env file, sshd drop-in, app-scoped
  forced command'
status: in-progress
use-cases:
- SUC-006
- SUC-009
depends-on:
- '001'
- '006'
github-issue: ''
issue: apps-server-git-push-deploys-authenticated-by-student-accounts.md
completes_issue: false
repo: apps.jointheleague.org
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Apps server: AuthorizedKeysCommand, platform env file, sshd drop-in, app-scoped forced command

**Repo: `/Users/eric/proj/league/infrastructure/apps.jointheleague.org`.** Consumes the API contract from ticket 006 (`GET /api/apps-server/keys/lookup`).

## Description

Let sshd authenticate the `deploy` user's keys by asking Student Accounts, while static `authorized_keys` entries keep working. The command prints one restricted line whose forced command carries the student's username **and** the apps they may deploy (`--apps`), so the `deploy` user never needs the service token. `_ssh` enforces `--apps` for `deploy`/`remove` (git push arrives in ticket 011).

## Acceptance Criteria

- [ ] **Platform env**: `load_platform_env(path=PLATFORM_ENV)` (`PLATFORM_ENV = os.environ.get("APPS_PLATFORM_ENV", "/etc/apps-platform/env")`) parses `KEY=VALUE` lines (ignores blanks/comments, strips optional quotes) into a dict **without** touching `os.environ`. Keys used: `APPS_ACCOUNTS_URL` (e.g. `https://accounts.jointheleague.org`), `APPS_SERVER_TOKEN`, optional `APPS_LOOKUP_TIMEOUT` (default `3` seconds).
- [ ] **`apps-server authorized-keys <user> <keytype> <key-b64> <fingerprint>`** (argparse subcommand `authorized-keys`, sshd tokens `%u %t %k %f`):
  - prints nothing and exits 0 unless every step succeeds: `<user>` is `deploy` (env `APPS_SSH_USER`, default `deploy`); `<keytype>` is `ssh-ed25519` or `ssh-rsa`; `<fingerprint>` equals `fingerprint(f"{keytype} {key}")` (recomputed locally); the env file loads and has URL + token; `GET {APPS_ACCOUNTS_URL}/api/apps-server/keys/lookup?fingerprint=<urlencoded>` with `Authorization: Bearer <token>` via `urllib.request` and the timeout returns HTTP 200 JSON with `allowed is True`, a `username` matching `NAME_PATTERN`, and `apps` a list of names each matching `NAME_PATTERN`;
  - refuses (prints nothing) when `username` is a static owner, so a Student Accounts username cannot act as `examples`. `apps-auth` cannot read `/home/deploy/.ssh/authorized_keys` (deploy-owned, 0600), so static owners live in `STATIC_OWNERS = /etc/apps-platform/static-owners` (env `APPS_STATIC_OWNERS`; one name per line; root-owned 0644): `keys create|add` append the user if absent, `keys revoke` removes it when the user has no keys left, and install.sh seeds it from the `apps-server:<user>:` markers in `authorized_keys`. Missing/unreadable file → treat as "cannot verify" → print nothing;
  - on success prints exactly one line: `restrict,command="<COMMAND_PATH> _ssh --user <username> --apps <a,b,...>" <keytype> <key>`; an empty app list is written as `--apps -` (explicit "none" token, avoids empty-string quoting);
  - every failure path (exception, timeout, non-200, bad JSON, wrong types) logs one line to stderr (sshd sends it to the auth log) without the token, and prints nothing.
- [ ] **`_ssh` modes**: `--apps` optional. Absent → legacy local mode (static keys): unchanged behaviour. Present → Student Accounts mode: `deploy <app>` and `remove <app>` exit "You do not own an app named <app> (create it at https://accounts.jointheleague.org/apps)" unless `<app>` is in the list; `list` shows only rows whose owner is the user. The error text's URL comes from env `APPS_ACCOUNTS_PUBLIC_URL` default `https://accounts.jointheleague.org`.
- [ ] **install.sh**:
  - creates system user `apps-auth` (`useradd --system --no-create-home --shell /usr/sbin/nologin apps-auth`) if missing;
  - `install -d -m 0750 -o root -g apps-auth /etc/apps-platform`; if `${script_dir}/platform.env` exists, `install -m 0640 -o root -g apps-auth` it to `/etc/apps-platform/env`, else leave an existing file untouched (create an empty 0640 file if none, so student SSH fails closed until configured); the `deploy` user is **not** added to `apps-auth`;
  - writes `/etc/ssh/sshd_config.d/50-apps-platform.conf`:
    ```
    Match User deploy
        AuthorizedKeysFile .ssh/authorized_keys
        AuthorizedKeysCommand /usr/local/bin/apps-server authorized-keys %u %t %k %f
        AuthorizedKeysCommandUser apps-auth
        PasswordAuthentication no
        KbdInteractiveAuthentication no
        DisableForwarding yes
        PermitTTY no
    ```
    then `sshd -t` (abort the install with a message and remove the drop-in if it fails) and `systemctl reload ssh`;
  - confirms `/etc/ssh/sshd_config` includes `sshd_config.d/*.conf` (Debian/Ubuntu default) and warns otherwise.
- [ ] **scripts/install-server** ships `platform.env` when the operator provides it: if `APPS_PLATFORM_ENV_FILE` is set (path to a local file with `APPS_ACCOUNTS_URL` and `APPS_SERVER_TOKEN`, e.g. produced by `dotconfig load -d prod --stdout | grep -E '^APPS_(ACCOUNTS_URL|SERVER_TOKEN)='`), copy it into the remote temp dir with the other files; never echo its contents. Add `APPS_ACCOUNTS_URL=https://accounts.jointheleague.org` to `config/prod/public.env`; `APPS_SERVER_TOKEN` belongs in `config/prod/secrets.env` (operator adds it with `dotconfig`; document, do not commit a value).
- [ ] **Tests** (`tests/test_apps_server.py`, class `AuthorizedKeysTest`, `urllib.request.urlopen` mocked): allowed → exact line with `--apps blog,game`; `allowed: false` → no output; HTTP 401/500 → no output; timeout (`socket.timeout`/`URLError`) → no output; bad JSON → no output; wrong `%u` → no output; fingerprint mismatch → no output; unsupported key type → no output; missing env file / missing token → no output; username listed in a temp `static-owners` file → no output; `keys add` / `keys revoke` maintain `static-owners`; invalid app name in response → no output; the token never appears in captured stderr. Class `RestrictedSshTest`: `--apps blog` allows `deploy blog` (deploy mocked) and refuses `deploy other`; no `--apps` keeps legacy behaviour; `--apps -` refuses everything with the create-it message.
- [ ] `make test` adds nothing new to install (shell syntax line already covers `server/install.sh` and `scripts/install-server`).

## Testing

- **Existing tests to run**: `make test`.
- **New tests to write**: `AuthorizedKeysTest`, `RestrictedSshTest`.
- **Verification command**: `make test`. Manual (post-install, in ticket 013's checklist): `sudo -u apps-auth /usr/local/bin/apps-server authorized-keys deploy ssh-ed25519 <b64> SHA256:…` prints the line for a registered key; `sshd -T -C user=deploy,host=x,addr=127.0.0.1 | grep -i authorizedkeyscommand`.

## Conventions for this sprint (apps repo)

- Python 3 standard library only (no PyYAML, no requests); one installable script `server/apps-server`. Raise `SystemExit("<one-line reason>")` for user-facing refusals. The authorized-keys command must never raise to sshd: wrap the whole body, print nothing on any failure, exit 0.
- Tests: `unittest` + `unittest.mock` in `tests/test_apps_server.py`, loading the script with `SourceFileLoader`. Never call real Docker or the network in unit tests.
- `make test` must stay green: unit tests, `docker compose config --quiet` on `server/compose.yaml` and both examples, `bash -n` on every shell script.
- Git: commit on branch `sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames` in **this** repo, message starting with `[004-NNN]`, ending with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not push or deploy; the stakeholder runs `make install-server`.
- The issue files this sprint serves are in `student-accounts/clasi/issues/`.
