---
sprint: '004'
status: approved
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Architecture Update — Sprint 004: Student apps and deploy keys, admin user page, username renames

## Step 1: Problem

Students need self-service hosting of Docker Compose projects at
`<app>.apps.jointheleague.org`, deployed with `git push`. Two systems are
involved:

- **Student Accounts** (this repo; Express + Prisma + React) knows who
  the students are and already gates features with per-user flags
  (`allows_llm_proxy`, `allows_oauth_client`, `allows_league_account`) that
  admins set per user (`PATCH /api/admin/users/:id/permissions` →
  `UserService.setPermissions`), per group (the permission columns in
  `GroupDetailPanel.tsx`, which loop that PATCH), and at signup (group or
  cohort passphrase with `signup_passphrase_grant_llm_proxy`). It has
  machine endpoints that are not session-authenticated (`/api/fleet`,
  `/v1` with OAuth bearer, `/api/mcp` with a static bearer token).
- **Apps server** (`apps.jointheleague.org` repo; one Python script
  `server/apps-server`, an installer, caddy-docker-proxy on the external
  `caddy` network). Keys are lines in `/home/deploy/.ssh/authorized_keys`
  with `restrict,command="apps-server _ssh --user <u>"`; `_ssh` allows
  `deploy <app>` (gzipped tar on stdin), `remove <app>`, `list`.
  Ownership is implicit: a project lives at `/srv/apps/<user>/<app>` and
  Compose project `apps-<user>-<app>`; nothing stops two owners claiming
  the same subdomain except the label check in `validate_compose`.

The `deploy` user is in the `docker` group, so anything that escapes the
Compose validator is root on the host. Validator hardening is therefore a
prerequisite, not polish.

Two further changes ride along because they touch the same pages and
the same identity:

- **Admin user page** (`/users/:id`, `UserDetailPanel.tsx`) is a 780px
  single column of eight hand-styled cards, with no place to change role,
  approval or `allows_*` flags. The apps feature needs an `allows_apps`
  switch and a per-user Apps card; building them into the old layout and
  then redesigning would do the work twice, so the redesign goes first.
- **Username rename** (`UserService.setCredentialsByAdmin`) writes the new
  roster entry and locks the old one but leaves `students/<old>/` files
  behind. The apps feature makes the username the owner identity on the
  apps server, so rename behaviour must be defined for both.

## Step 2: Responsibilities

| # | Responsibility | Changes for |
|---|---|---|
| R1 | Record app (subdomain) ownership and lifecycle | new business rules (names, limits) |
| R2 | Record deploy keys and decide whether a key is usable | key formats, revocation |
| R3 | Gate the feature per user (`allows_apps`) | permission policy |
| R4 | Answer the apps server's questions (key → user + apps; active apps) | API contract |
| R5 | Student and admin UI for R1–R3 | UX |
| R6 | Turn an SSH key into a scoped forced command on the apps server | sshd integration |
| R7 | Receive a git push and turn the pushed commit into a project tree | git protocol |
| R8 | Validate and run a project tree (shared by tar and git) | security policy, Docker |
| R9 | Converge running projects with Student Accounts' active list | teardown policy |
| R10 | Shared presentation primitives for admin cards (card, title, key/value, status pill) | admin visual language |
| R11 | Per-user admin page layout and Access panel (role, approval, flags, deactivate) | admin workflow |
| R12 | Move a renamed user's laptop files in the roster bucket | roster bucket layout |
| R13 | Decide whether a rename is allowed given the user's apps | apps lifecycle policy |

R1/R2 change independently (apps vs keys) but share the owner and the
feature flag; they are separate services under one `apps/` folder. R4
depends on R1–R3 but not the reverse. On the apps server, R6, R7, R8, R9
are separate command entry points in one script (the repo's convention is
a single installable file); R8 is the only one that touches Docker for
deploys, and R7/tar both call it.

## Step 3: Subsystems and Modules

### Student Accounts

- **`services/apps/ssh-public-key.ts`** — Parses, validates and
  fingerprints OpenSSH public keys and generates ed25519 key pairs.
  Boundary: pure functions over strings/buffers; no DB. Serves SUC-003.
- **`AppService`** (`services/apps/app.service.ts`) — Owns the `App`
  lifecycle: create, delete, set status, list per owner, list active.
  Boundary: Prisma `App` + audit; reads `allows_apps`/username from `User`;
  does not know about keys. Serves SUC-002, SUC-005, SUC-008.
- **`DeployKeyService`** (`services/apps/deploy-key.service.ts`) — Owns
  `DeployKey` rows: add (pasted), generate, revoke, list, and
  `lookupForServer(fingerprint)`. Boundary: Prisma `DeployKey` + audit;
  asks `AppService` for the owner's deployable app names. Serves SUC-003,
  SUC-006.
- **`appsAccess` policy** (`services/apps/apps-access.ts`) — One function
  deciding whether a user may use apps (`is_active && username valid &&
  (allows_apps || role === 'admin')`). Used by both services and routes so
  the rule lives once. Serves SUC-001.
- **`routes/account-apps.ts`** — Student JSON API under `/api/account/apps`.
  Serves SUC-002, SUC-003.
- **`routes/admin/apps.ts`** — Admin JSON API for apps and keys.
  Serves SUC-008.
- **`routes/apps-server.ts` + `middleware/appsServerTokenAuth.ts`** —
  Machine API for the apps server, mounted at `/api/apps-server`,
  bearer-token authenticated against config `APPS_SERVER_TOKEN`.
  Serves SUC-005, SUC-006.
- **Client**: `pages/Apps.tsx` (+ `components/apps/AppsSetupInstructions.tsx`),
  `pages/account/AccountAppsCard.tsx`, `pages/admin/UserAppsCard.tsx`,
  `pages/admin/AdminAppsPanel.tsx`; `GroupDetailPanel.tsx` Apps column;
  `PassphraseModal.tsx` "also enable apps". Serves SUC-001–003, SUC-008.

### Admin user page (Student Accounts client)

- **`pages/admin/ui/`** (`AdminCard`, `CardTitle` with collapse chevron,
  `Kv`, `StatusPill`, `useSectionState` for `admin.userPage.sections`) —
  Shared card primitives replacing per-file copies. Boundary: pure
  presentation, no data fetching. Serves SUC-010.
- **`UserDetailPanel.tsx`** — Page shell: header band and the two-column
  grid. Fetches the user and hands it to cards. Serves SUC-010.
- **`UserAccessPanel.tsx`** — Role, approval, access switches
  (`allows_league_account`, `allows_llm_proxy`, `allows_oauth_client`,
  `allows_apps`), account active state. Calls existing endpoints only.
  Serves SUC-011, SUC-001.
- **`UserAppsCard.tsx`** — Apps and keys for one user, built on the shared
  primitives; no toggle (the switch lives in the Access panel). Serves
  SUC-008.
- **`UserAccountsCard.tsx`** (Accounts rows) and the merged
  **Sign-in & laptop** card regroup existing content.
- Server: `GET /api/admin/users/:id` extended with flags and status
  fields; `allows_laptop_account` stays accepted-and-ignored by the
  permissions route (the laptop login is no longer a flag).

### Rename (Student Accounts server)

- **`LaptopFileMover`** (`services/laptop/laptop-file-mover.ts`) —
  Copies every object under `students/<old>/` to `students/<new>/` and
  deletes the originals only after all copies succeeded; paginated,
  idempotent, reports counts. Boundary: S3 operations on the roster
  bucket; no knowledge of users or audit. Serves SUC-012.
- **`LaptopAccountService.renameRosterId`** — Orchestrates a rename:
  writes the new entry with `renamed_from`, locks the old one (existing
  `lockRosterId`), runs the mover as a background job and records
  `laptop_files_move_started|finished|failed` audit events with counts.
  Serves SUC-012.
- **`UserService.setCredentialsByAdmin`** — gains the apps guard: refuses
  a username change when the user owns apps (asks `AppService`). Serves
  SUC-013.

### Apps server (`server/apps-server`)

- **Validator** (`validate_compose`) — Decides whether a rendered Compose
  model is safe to run for `<user>/<app>`. Pure function over JSON.
  Serves SUC-007.
- **Deploy pipeline** (`extract_project` + `deploy_stage`) — Turns a tar
  stream into a staged tree, renders with a clean environment, validates,
  checks domain uniqueness, swaps it in and runs `compose up` under a
  per-app lock. Serves SUC-004, SUC-009.
- **Authorized-keys command** (`authorized-keys`) — Maps (user, key type,
  key, fingerprint) to zero or one `authorized_keys` line by asking
  Student Accounts. Runs as `apps-auth`. Serves SUC-006.
- **Restricted shell** (`_ssh`) — Dispatches the client's command
  (`git-receive-pack`, `deploy`, `remove`, `list`) after checking the app
  against the forced command's `--apps` list (or legacy local mode).
  Serves SUC-004, SUC-009.
- **Git receive** (`_pre-receive` + bare repo management) — Accepts one
  push to `main`/`master`, archives it, calls the deploy pipeline.
  Serves SUC-004.
- **Reconciler** (`reconcile`) — Tears down projects absent from Student
  Accounts' active list. Runs as root from a systemd timer. Serves SUC-005.

## Step 4: Diagrams

### Component diagram

```mermaid
flowchart LR
  subgraph Laptop
    Git[git push apps main]
    Browser[Student / Admin browser]
  end
  subgraph SA[Student Accounts]
    UI[Apps page, cards, admin panel]
    AcctR[routes/account-apps.ts + routes/admin/apps.ts]
    MachR[routes/apps-server.ts + appsServerTokenAuth]
    AppSvc[AppService]
    KeySvc[DeployKeyService + ssh-public-key]
    DB[(Prisma: User.allows_apps, App, DeployKey, AuditEvent)]
  end
  subgraph AS[apps server]
    SSHD[sshd: Match User deploy]
    AKC[apps-server authorized-keys as apps-auth]
    RSH[apps-server _ssh --user u --apps a,b]
    Hook[pre-receive: _pre-receive]
    Pipe[deploy pipeline + validate_compose]
    Rec[apps-server reconcile: systemd timer]
    Docker[(docker compose / caddy network)]
  end
  Browser --> UI --> AcctR
  AcctR --> AppSvc
  AcctR --> KeySvc
  MachR --> KeySvc
  MachR --> AppSvc
  KeySvc -->|deployable app names| AppSvc
  AppSvc --> DB
  KeySvc --> DB
  Git -->|ssh deploy@| SSHD
  SSHD -->|"%u %t %k %f"| AKC
  AKC -->|GET keys/lookup, bearer token| MachR
  SSHD -->|forced command| RSH
  RSH -->|exec git-receive-pack| Hook
  RSH -->|tar deploy / remove| Pipe
  Hook -->|git archive tar| Pipe
  Pipe --> Docker
  Rec -->|GET apps, bearer token| MachR
  Rec -->|compose down orphans| Docker
```

### Entity-relationship diagram (Student Accounts)

```mermaid
erDiagram
  User ||--o{ App : owns
  User ||--o{ DeployKey : owns
  User ||--o{ AuditEvent : "actor / target"
  Group ||--o{ UserGroup : has
  Cohort ||--o{ User : contains
  User {
    bool allows_apps
    string username
  }
  App {
    string name "unique DNS label"
    string status "active | disabled"
  }
  DeployKey {
    string fingerprint "unique SHA256:..."
    datetime revoked_at
    datetime last_used_at
  }
  Group {
    bool signup_passphrase_grant_apps
  }
  Cohort {
    bool signup_passphrase_grant_apps
  }
```

### Dependency graph (new Student Accounts modules)

```mermaid
flowchart TD
  UserSvc[UserService.setCredentialsByAdmin] --> AppService
  UserSvc --> LaptopAcct[LaptopAccountService.renameRosterId]
  LaptopAcct --> Mover[LaptopFileMover]
  Mover --> Spaces[(roster bucket)]
  AccountAppsRoute[routes/account-apps.ts] --> AppService
  AccountAppsRoute --> DeployKeyService
  AdminAppsRoute[routes/admin/apps.ts] --> AppService
  AdminAppsRoute --> DeployKeyService
  AppsServerRoute[routes/apps-server.ts] --> DeployKeyService
  AppsServerRoute --> AppService
  AppsServerRoute --> TokenAuth[middleware/appsServerTokenAuth]
  DeployKeyService --> AppService
  DeployKeyService --> SshKey[ssh-public-key.ts]
  AppService --> Access[apps-access.ts]
  DeployKeyService --> Access
  AppService --> Audit[AuditService]
  DeployKeyService --> Audit
  TokenAuth --> Config[config.ts getConfig]
  AppService --> Config
```

No cycles: `AppService` does not depend on `DeployKeyService` or
`UserService`; `UserService` depends on `AppService` (read-only count) for the
rename guard, so `AppService` reads `User` through Prisma, not the service.

## Step 5: The Document

### What Changed

**Student Accounts**

- Prisma: `User.allows_apps Boolean @default(false)`;
  `Group.signup_passphrase_grant_apps` and
  `Cohort.signup_passphrase_grant_apps` (`Boolean @default(false)`); new
  models `App` (owner, unique name, status, timestamps) and `DeployKey`
  (owner, label, key type, public key, unique fingerprint, bits,
  created/last-used/revoked timestamps). One migration.
- Config keys (group "Student Apps"): `APPS_SERVER_TOKEN` (secret),
  `APPS_BASE_DOMAIN` (default `apps.jointheleague.org`), `APPS_SSH_HOST`
  (default `apps.jointheleague.org`), `APPS_SSH_USER` (default `deploy`),
  `APPS_MAX_PER_USER` (default `3`), `APPS_MAX_KEYS_PER_USER` (default
  `10`), `APPS_RESERVED_NAMES` (default
  `www,api,admin,apps,mail,status,hello,whoami,deploy,git,ssh,caddy,static,assets,cdn,ns1,ns2,smtp,imap,ftp,test,dev,staging,prod`).
- Services `AppService`, `DeployKeyService`, policy `apps-access.ts`,
  utility `ssh-public-key.ts`, wired as `registry.apps` and
  `registry.deployKeys`.
- Routes: `/api/account/apps*` (student), `/api/admin/apps*`,
  `/api/admin/users/:id/apps`, `/api/admin/deploy-keys/:id` (admin),
  `/api/apps-server/*` (machine). `allows_apps` joins the permissions
  PATCH, the group member payload, `GET /api/account` (`allowsApps`), and
  the passphrase create/signup paths (`grantApps`).
- Audit actions: `app_created`, `app_deleted`, `app_status_changed`,
  `deploy_key_added`, `deploy_key_generated`, `deploy_key_revoked`
  (plus the existing `user_permission_changed`).
- Client: `/apps` page, Account card, nav item gated on `allowsApps`;
  admin Apps card on `/users/:id`, `/admin/apps` list, Apps column on
  groups, passphrase checkbox.

**Admin user page and rename**

- Client only for the page (no schema change): shared `ui/` primitives,
  two-column layout, Access panel, merged cards, collapsible sections.
  `GET /api/admin/users/:id` returns `allows_*`, `approval_status`,
  `is_active`, `created_via`, `notification_email`.
- Rename: `LaptopFileMover` + `renameRosterId`; new audit actions
  `laptop_files_move_started`, `laptop_files_move_finished`,
  `laptop_files_move_failed`; apps guard in `setCredentialsByAdmin`;
  credentials card warning and job-result display.

**Apps server**

- `validate_compose` hardened (ticket 001 lists every rule); the Compose
  subprocess gets an allowlisted environment; rendering uses
  `--project-name apps-<user>-<app>` and a first pass with
  `--no-env-resolution` so `env_file` paths can be checked; resource
  limits required; domain-uniqueness check against running containers.
- New entry points: `authorized-keys`, `_pre-receive`, `reconcile`;
  `_ssh` gains `--apps` and `git-receive-pack`.
- `deploy()` split into `extract_project(fileobj, mode)` +
  `deploy_stage(user, app, stage)` with a per-app `flock`.
- install.sh: system user `apps-auth`; `/etc/apps-platform/env`
  (`root:apps-auth 0640`, holding `APPS_ACCOUNTS_URL`,
  `APPS_SERVER_TOKEN`); `/etc/ssh/sshd_config.d/50-apps-platform.conf`
  (`Match User deploy` → `AuthorizedKeysCommand /usr/local/bin/apps-server
  authorized-keys %u %t %k %f`, `AuthorizedKeysCommandUser apps-auth`),
  validated with `sshd -t` before reload; `/srv/git` (deploy-owned);
  `apps-reconcile.service` + `apps-reconcile.timer` (every 5 minutes).

### Why

Student Accounts already owns identity, permission flags, admin UI and
audit; making it the source of truth avoids a second user database on the
apps server and makes revocation one click. Git push is what students
learn elsewhere (Heroku, Dokku); keeping Compose keeps the existing
deployment model and validator.

### Impact on Existing Components

- `UserService.setPermissions` and `PATCH /api/admin/users/:id/permissions`
  accept `allows_apps` (no side effects beyond the flag: teardown happens
  through reconcile, not here).
- `PassphraseService.create`, the group/cohort passphrase routes and
  `passphrase-signup.handler.ts` carry `grantApps`.
- `group.repository.ts` / `group.service.ts` member payload adds
  `allowsApps`; `GroupDetailPanel.tsx` gains a column.
- `GET /api/account` adds `allowsApps` and `appsCount`; `AppLayout.tsx`
  nav gains an "Apps" item.
- Apps server: `deploy()`/`remove()` signatures change (tests updated);
  static keys and `appsctl` unchanged; `make test` unchanged in shape.

### Migration Concerns

- One additive schema change (applied with `prisma db push` in dev; a Prisma migration file is still generated for production) (new tables, defaulted columns); safe on
  SQLite and Postgres.
- Deployment order: (1) apps server ticket 001 can ship alone at any
  time; (2) Student Accounts with `APPS_SERVER_TOKEN` set; (3) apps server
  with `/etc/apps-platform/env` holding the same token. If (3) ships
  before (2), the AuthorizedKeysCommand fails closed and only static keys
  work — safe.
- Existing student projects deployed by static keys keep running;
  validator hardening may reject their next deploy (e.g. missing
  `mem_limit`); the examples are updated in ticket 001.
- Token rotation: set the new token in Student Accounts config, then in
  `/etc/apps-platform/env`; the window in between denies student SSH
  (static keys unaffected). Documented in the runbook (ticket 009).

## Step 6: Design Rationale

### Decision: key lookup returns the user's deployable apps; no separate authorize call
- **Context**: The brief proposed a key-lookup endpoint plus an
  `authorize(user, app, action)` endpoint called from `_ssh`.
- **Alternatives**: (a) `_ssh` calls authorize at command time; (b) the
  AuthorizedKeysCommand gets the app list at auth time and bakes it into
  the forced command (`--apps blog,game`).
- **Why (b)**: Only the `apps-auth` user and root need the service token;
  the `deploy` user (which runs student builds and `docker compose config`
  over student files) never can read it, so a Compose trick that reads
  host files cannot leak it. One HTTP call per connection instead of two.
  Authorization freshness is per connection, which is what a push is.
- **Consequences**: An app created after a connection opened is not
  deployable on that connection (irrelevant in practice). Key
  `last_used_at` is bumped on lookup (throttled to once per minute) rather
  than on authorize.

### Decision: pre-receive hook, not post-receive
- **Context**: Dokku-style deploy from a push.
- **Alternatives**: post-receive (ref already updated, deploy result
  cannot fail the push) vs pre-receive (deploy inside the hook).
- **Why**: With pre-receive a failed validation or build rejects the push
  (`! [remote rejected] main (pre-receive hook declined)`), the branch ref
  stays at the last good deploy, and wrong-branch pushes are refused
  before anything is stored. Git exposes the quarantined objects to the
  hook, so `git archive <new-sha>` works. Output streams either way.
- **Consequences**: The push holds the SSH session for the whole build;
  a build timeout (`APPS_BUILD_TIMEOUT`, default 900 s) bounds it.

### Decision: reject `git-upload-pack`
- Students already have their source; fetch/clone adds a read path over
  deploy-owned files with no use case. Authorization would be identical,
  so it can be added later in a few lines if asked.

### Decision: teardown by a reconcile timer
- **Alternatives**: (a) Student Accounts calls the apps server on delete
  (needs an inbound API and credentials on the apps server, and retries);
  (b) students run `ssh … remove`; (c) periodic pull-based reconcile.
- **Why (c)**: Pull keeps Student Accounts free of outbound calls and the
  apps server free of an inbound API; it also covers permission loss,
  user deactivation and admin disable without extra code paths, and heals
  missed events. (b) stays available for immediate removal.
- **Safety**: no action on any API error; static-key owners (listed in
  `/etc/apps-platform/static-owners`, maintained by `keys add|revoke`) are never touched; more than
  `APPS_RECONCILE_MAX_REMOVALS` (default 10) removals in one run aborts
  unless `--force`; project dirs are moved to `/srv/apps/.removed/`
  and volumes kept (`down` without `-v`).

### Decision: hard-delete App rows; status only `active | disabled`
- **Context**: The brief suggested status + deleted timestamps.
- **Why**: A soft-deleted row would keep the unique name locked or need a
  partial unique index (Prisma cannot express it; see `ExternalAccount`
  raw SQL). The audit event `app_deleted` keeps the history. The window
  where a freed name still has a running container is covered by the apps
  server's domain-uniqueness check until reconcile removes it.
- **Consequences**: A new owner of a reused name may see "domain is in
  use" for up to one reconcile interval.

### Decision: owner identity on the apps server is the Student Accounts username
- Usernames already follow `ROSTER_ID_PATTERN`
  (`^[a-z0-9][a-z0-9-]{2,31}$`), a subset of the apps server's
  `NAME_PATTERN`, and are readable in `list`/paths. Users without a valid
  username cannot use apps. Because the apps server keys projects, git repos and Compose
  project names by username, a rename is refused while the user owns apps
  (see "Rename behaviour"). The AuthorizedKeysCommand refuses usernames that collide with static
  key owners (`/etc/apps-platform/static-owners`, readable by `apps-auth`,
  which cannot read the deploy user's `authorized_keys`).

### Decision: static bearer token from config, timing-safe
- Follows `middleware/mcpAuth.ts` (static bearer) but reads
  `getConfig('APPS_SERVER_TOKEN')` (settable in Admin → Configuration,
  secret) and compares with `crypto.timingSafeEqual`; 503 when unset.
  OAuth client-credentials (`/v1`) was rejected: a token exchange inside
  sshd's auth path adds latency and a second failure mode.

### Decision: validator list (beyond the brief)
- Rejected: `security_opt`, `userns_mode`, `uts`, `cgroup`,
  `cgroup_parent`, `sysctls`, any non-empty `pid`/`ipc`, `network_mode`
  other than unset/`bridge`/`none`, `volumes_from`, `device_cgroup_rules`,
  `gpus`, `runtime`, `storage_opt`, `oom_kill_disable`, negative
  `oom_score_adj`, non-`json-file`/`local` logging drivers, external
  networks other than `caddy`, explicit volume/network names outside the
  project prefix, mount types other than `volume`/`tmpfs`.
- Allowed: `extra_hosts` and `dns` (only affect the container's own
  resolver; no host access), `ulimits`, `cap_drop`, `image:` from any
  registry.
- Required: `mem_limit` (≤ `APPS_MAX_MEMORY`, default `1g`) and `cpus`
  (≤ `APPS_MAX_CPUS`, default `1`) on every service, or the equivalent
  `deploy.resources.limits`; `pids_limit` capped at 512 when present.

### Decision: rename behaviour (laptop files and apps together)
- **Context**: Usernames are admin-only to change. A rename now moves the
  student's roster files (`students/<old>/` to `students/<new>/`), while
  apps are bound to the username (paths `/srv/apps/<user>/<app>`,
  `/srv/git/<user>/<app>.git`, Compose project `apps-<user>-<app>`, named
  volumes that carry the project prefix).
- **Alternatives**: (a) rename freely and let reconcile tear down the old
  project (old plan) - loses build state and volume data silently;
  (b) rename and migrate apps server paths/volumes - needs a rename API
  on the apps server and Docker volume copying, far outside scope;
  (c) refuse a rename while the user owns apps.
- **Why (c)**: Cheap, safe and explicit. Admin deletes the apps (data
  volumes are kept on the apps server by reconcile), renames, student
  recreates and pushes. Laptop files, being plain objects, are moved by
  the background job. Hard-deleted App rows free the names immediately.
- **Consequences**: A rename for a user with apps is a two-step admin
  task; the UI explains it. The file move runs after the DB commit and
  roster write; if it fails the old objects remain, the audit log shows
  `laptop_files_move_failed`, and the admin can re-run via "Retry file
  move" (idempotent copy-then-delete).

### Decision: admin redesign precedes the admin Apps UI
- The Access panel hosts the `allows_apps` switch and the Apps card uses
  the shared primitives, so each is built once. The permissions route
  and `GET /api/admin/users/:id` change once, in the redesign ticket,
  and the apps ticket only adds `allows_apps` to the field list.

### Decision: file move as an in-process background job with audit progress
- Matches the existing in-process jobs (`server/src/jobs`, laptop push).
  A new durable queue was rejected as over-engineered for a rare admin
  action; progress and result are audit events surfaced in the card.

## Step 7: Open Questions (defaults chosen; not blocking)

1. **Who may create apps?** Default: staff grant `allows_apps` (user,
   group column) plus an optional "also enable apps" on group/cohort
   signup passphrases; admins always may.
2. **Per-student app limit?** Default `APPS_MAX_PER_USER = 3`; keys
   `APPS_MAX_KEYS_PER_USER = 10`.
3. **Dockerfile-only projects?** Default no: `compose.yaml` required; the
   `/apps` page shows a template `compose.yaml` with the required labels
   and limits.
4. **Build logs after the fact?** Default no: the push output is the
   log. A later sprint could add a `POST /api/apps-server/deploys` report
   and a "last deploy" line on the Apps page.
5. **Persistent data and resource limits.** Default: named volumes
   allowed (local driver, no options), kept on teardown, not backed up;
   `mem_limit ≤ 1g`, `cpus ≤ 1` required per service. Is a cap on the
   number of services per app wanted?
6. **What happens to apps when `allows_apps` is switched off?** Default:
   torn down at the next reconcile (same as delete); rows and names kept
   so switching back on and pushing restores them.
7. **DNS**: assumed `*.apps.jointheleague.org` already points at the
   server (README prerequisites); confirm.
8. **Rename of users with apps.** Default: refused with a clear message
   (see rationale); alternative is rename-and-orphan or an apps-server
   rename API. Stakeholder to confirm.
9. **File-move scale.** Default: copy-then-delete in the background with
   audit progress; confirm acceptable if a student has very large
   `drive/` trees (minutes).

## Architecture Self-Review

- **Consistency**: Sprint Changes (What Changed) match the module list and
  the tickets; the authorize-endpoint deviation from the brief is stated
  in rationale and reflected in ticket 003/006.
- **Codebase alignment**: Patterns referenced exist — `allows_llm_proxy`
  flow (`routes/admin/users.ts` PATCH, `user.service.ts setPermissions`,
  `GroupDetailPanel.tsx`, `passphrase.service.ts`), static bearer
  (`middleware/mcpAuth.ts`), registry wiring (`service.registry.ts`),
  public machine mount (`app.use('/api/fleet', …)` in `app.ts`). Apps
  server code is ~360 lines; the refactor is feasible in place.
- **Design quality**: `AppService` and `DeployKeyService` are cohesive
  and one-directional; the access rule lives in one module; the machine
  router is thin. On the apps server one file holds several entry points
  by convention; the deploy pipeline is the single Docker-touching path.
- **Anti-patterns**: none structural. Watch `apps-server` growth (≈900
  lines after this sprint); splitting into a package is deferred
  (single-file install is a stated property of that repo).
- **Risks**: the `deploy` user is root-equivalent through Docker — the
  validator is the security boundary (mitigated by ticket 001 first, one
  test per rule); sshd misconfiguration could lock out admins (install.sh
  runs `sshd -t` before reload, drop-in scoped to `Match User deploy`);
  AuthorizedKeysCommand is invoked per offered key (indexed lookup, 3 s
  timeout, sshd `MaxStartups` bounds load).

Additional review notes for the merged scope: the admin ordering avoids
duplicated work; `UserService` gaining an `AppService` dependency is
one-directional; the file mover is isolated from user logic; the
`UserDetailPanel` rewrite touches many cards (shotgun risk) but is
contained by the shared primitives and existing test ids.

**Verdict: APPROVE WITH CHANGES** — the change is to keep an eye on
`apps-server` size and to confirm open questions 5 and 6 with the
stakeholder before ticket 008 ships to production.
