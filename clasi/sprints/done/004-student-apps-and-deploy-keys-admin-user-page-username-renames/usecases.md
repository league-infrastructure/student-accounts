---
sprint: '004'
status: approved
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Use Cases — Sprint 004: Student apps and deploy keys, admin user page, username renames

## SUC-001: Staff enables apps for students
- **Actor**: Administrator
- **Preconditions**: The student has an account with a valid username
  (laptop rules, `ROSTER_ID_PATTERN`).
- **Main Flow**:
  1. Admin opens the student's detail page and switches on "Apps" in the Access panel
     (right column of the redesigned page), or toggles the Apps column on a group's member table, or
     creates a group/cohort signup passphrase with "also enable apps".
  2. `allows_apps` becomes true; a `user_permission_changed` audit event
     is written.
  3. The student sees "Apps" in the navigation and an Apps card on the
     Account page.
- **Alternate Flow**: Admin switches it off → the student's apps drop out
  of the active list and are torn down at the next reconcile (SUC-005).
- **Postconditions**: `allows_apps` reflects the admin's choice.
- **Acceptance Criteria**:
  - [ ] Per-user, group-column and passphrase paths all set `allows_apps`.
  - [ ] Admins can always use apps (no flag needed), as with the LLM proxy.

## SUC-002: Student reserves an app (subdomain)
- **Actor**: Student with `allows_apps`
- **Main Flow**:
  1. Student opens `/apps`, types a name (e.g. `blog`), clicks Create.
  2. Server checks the DNS-label regex, the reserved-name list, global
     uniqueness, and the per-user limit (`APPS_MAX_PER_USER`, default 3).
  3. The app row is created (`app_created` audit); the page shows
     `https://blog.apps.jointheleague.org` and the git remote
     `deploy@apps.jointheleague.org:blog`.
- **Alternate Flows**: name taken / reserved / invalid / over limit →
  400/409 with a specific message; no username → "ask an instructor to
  set your username".
- **Acceptance Criteria**:
  - [ ] Each rejection reason has its own message and test.

## SUC-003: Student registers a deploy key
- **Actor**: Student with `allows_apps`
- **Main Flow (paste)**: Student pastes an OpenSSH public key and a label;
  server accepts `ssh-ed25519` or `ssh-rsa` ≥ 3072 bits, computes the
  SHA256 fingerprint, rejects duplicates; key listed with fingerprint.
- **Main Flow (generate)**: Student clicks "Generate a key for me"; server
  generates an ed25519 key pair, stores only the public key, returns the
  private key once; the page shows it in a shown-once dialog with
  Download and the `~/.ssh/config` snippet.
- **Alternate Flow**: Student revokes a key → it stops working on the
  next SSH connection.
- **Acceptance Criteria**:
  - [ ] Private key never persisted or logged; revoked keys fail lookup.

## SUC-004: Student deploys with git push
- **Actor**: Student
- **Preconditions**: App reserved (SUC-002), key registered (SUC-003),
  project has `compose.yaml` per the template.
- **Main Flow**:
  1. `git remote add apps deploy@apps.jointheleague.org:blog`,
     `git push apps main`.
  2. sshd asks Student Accounts about the key fingerprint; gets the
     username and the apps they may deploy; forces
     `apps-server _ssh --user <u> --apps <list>`.
  3. `git-receive-pack 'blog'` is allowed; the bare repo is created on
     first push; the pre-receive hook archives the pushed commit, validates
     the Compose model and runs `docker compose up -d --build`, streaming
     output to the pusher.
  4. The site is served at `https://blog.apps.jointheleague.org`.
- **Alternate Flows**: wrong branch, deleted ref, someone else's app,
  validator rejection or build failure → push rejected with the reason;
  the previously deployed version keeps running.
- **Acceptance Criteria**:
  - [ ] Only `refs/heads/main` or `refs/heads/master`, one ref per push.
  - [ ] Failed build leaves the repo ref and the running app unchanged.

## SUC-005: App deletion and permission loss tear the app down
- **Actor**: Student or Administrator; apps-server reconcile timer
- **Main Flow**:
  1. Student deletes `blog` on `/apps` (or admin disables/deletes it, or
     `allows_apps`/the user is deactivated).
  2. Within 5 minutes `apps-server reconcile` fetches the active app list,
     finds `/srv/apps/<user>/blog` not in it, runs `compose down`, and
     moves the project directory aside.
- **Alternate Flow**: Student runs `ssh deploy@apps.jointheleague.org
  remove blog` while the app still exists → immediate teardown.
- **Acceptance Criteria**:
  - [ ] Reconcile does nothing when Student Accounts is unreachable or
        returns an error, and refuses mass removal above the safety cap.

## SUC-006: Apps server authenticates keys against Student Accounts
- **Actor**: sshd on the apps server
- **Main Flow**: `AuthorizedKeysCommand` for user `deploy` calls
  `GET /api/apps-server/keys/lookup?fingerprint=…` with the service
  token; on `allowed: true` prints one restricted `authorized_keys` line;
  otherwise prints nothing.
- **Acceptance Criteria**:
  - [ ] Timeout, non-200, bad JSON, missing env file → nothing printed (deny).
  - [ ] Static `authorized_keys` entries still authenticate.

## SUC-007: Validator rejects host-escaping Compose projects
- **Actor**: apps-server deploy pipeline
- **Main Flow**: The rendered Compose model is checked; any forbidden
  construct is rejected with a one-line reason before anything runs.
- **Acceptance Criteria**:
  - [ ] One unit test per rejection rule listed in ticket 001.

## SUC-008: Admin oversees apps and keys
- **Actor**: Administrator
- **Main Flow**: Admin opens a student's page (Apps card in the left column) (apps with URL and
  status, keys with fingerprint and last used) or `/admin/apps` (all
  apps with owners); disables/enables or deletes an app, revokes a key.
  Each action is audited.
- **Acceptance Criteria**:
  - [ ] Disabled app is absent from the machine API's active list and
        from the student's deployable apps.

## SUC-009: Operator keeps legacy paths working
- **Actor**: Operator
- **Main Flow**: `make example-key` / `make deploy-examples` and
  `appsctl key-create|keys|key-revoke|containers` behave as before;
  static keys deploy by tar with owner-scoped local authorization;
  reconcile never touches apps owned by static-key users.
- **Acceptance Criteria**:
  - [ ] Existing tests pass unchanged except where the deploy signature
        is refactored.

## SUC-010: Admin works from a two-column user page
- **Actor**: Administrator
- **Main Flow**:
  1. Admin opens `/users/:id` on a wide screen; the page shows a header
     band, a left column of grouped, collapsible work cards (Sign-in &
     laptop, Accounts, Apps, LLM proxy, Groups) and a sticky right column
     with the Access panel and Danger zone.
  2. Below 1100px the page is one column with the Access panel first.
- **Acceptance Criteria**:
  - [ ] Card open/closed state persists in `localStorage`
        (`admin.userPage.sections`).
  - [ ] Existing card test ids (credentials, laptop, LLM proxy) still resolve.

## SUC-011: Admin changes a user's role, approval and access flags
- **Actor**: Administrator
- **Main Flow**: In the Access panel the admin sets role
  (Student/Staff/Admin, with confirm before Admin), approves or denies,
  flips the League account / LLM proxy / OAuth client / Apps switches, or
  deactivates the account.
- **Alternate Flows**: own row or last active admin: demotion controls
  disabled with an explanatory title.
- **Acceptance Criteria**:
  - [ ] `GET /api/admin/users/:id` returns the flags, approval status,
        `is_active`, `created_via`, `notification_email`.
  - [ ] Role, approval and permission calls reuse the existing routes.

## SUC-012: Admin renames a user and the laptop files follow
- **Actor**: Administrator
- **Preconditions**: A laptop roster is configured; the user has a username.
- **Main Flow**:
  1. Admin sets a new username in the credentials card (which warns that
     laptop files will be moved).
  2. The new roster entry is written with `renamed_from: <old>`, the old
     entry is locked, and a background job copies then deletes every
     object under `students/<old>/` to `students/<new>/`, recording
     progress and the result in the audit log.
  3. The card shows the job result; a laptop login as the new name pulls
     the files.
- **Alternate Flows**: copy failure leaves the old objects in place and
  reports failure; the job is re-runnable (idempotent).
- **Acceptance Criteria**:
  - [ ] Objects appear under the new prefix; old prefix emptied only after
        every copy succeeded; old entry locked; new entry carries
        `renamed_from`.

## SUC-013: Renaming a user who owns apps is refused
- **Actor**: Administrator
- **Main Flow**: The admin attempts to change the username of a user who
  owns one or more apps; the server answers 409 "delete or move this
  user's apps first" and the credentials card shows the same text with a
  link to the Apps card.
- **Acceptance Criteria**:
  - [ ] No roster or bucket change happens when refused.
  - [ ] A user with no apps renames normally (SUC-012).
