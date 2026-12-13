---
id: '005'
title: 'Student Accounts: App/DeployKey data model, allows_apps flag, SSH key utilities,
  services, config'
status: in-progress
use-cases:
- SUC-001
- SUC-002
- SUC-003
- SUC-008
depends-on:
- '003'
github-issue: ''
issue: student-apps-and-deploy-keys-in-student-accounts.md
completes_issue: false
repo: student-accounts
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Student Accounts: App/DeployKey data model, allows_apps flag, SSH key utilities, services, config

**Repo: `/Users/eric/proj/league/infrastructure/student-accounts`.**

## Description

Lay the foundation for student apps: the schema, the permission flag, the access rule, SSH public-key handling and key generation, the two domain services with audit, and the config keys. No routes or UI here except accepting `allows_apps` in the existing permissions PATCH (so the flag can be set and tested end to end).

## Acceptance Criteria

- [ ] **Step 0 (baseline)**: run `cd server && npx prisma generate` (the generated client is stale: `tsc` shows 20 errors about llm-proxy fields), then re-measure and record in the sprint's Test baseline: `npm run test:server` failing files, `tsc` (server and client), `npm run lint` error count in `server/`.

- [ ] **Prisma** (`server/prisma/schema.prisma`):
  - `User.allows_apps Boolean @default(false)` next to `allows_llm_proxy`; relations `apps App[]`, `deploy_keys DeployKey[]`.
  - `Group.signup_passphrase_grant_apps Boolean @default(false)` and the same on `Cohort` (used by ticket 008).
  - `model App { id Int @id @default(autoincrement()); user_id Int; name String @unique; status String @default("active") /* 'active' | 'disabled' */; created_at DateTime @default(now()); updated_at DateTime @updatedAt; disabled_at DateTime?; user User @relation(fields:[user_id], references:[id], onDelete: Cascade); @@index([user_id]) @@index([status]) }`.
  - `model DeployKey { id Int @id @default(autoincrement()); user_id Int; label String; key_type String /* 'ssh-ed25519' | 'ssh-rsa' */; public_key String /* "<type> <base64>" without comment */; fingerprint String @unique /* "SHA256:<b64 no padding>" */; bits Int?; generated Boolean @default(false); created_at DateTime @default(now()); last_used_at DateTime?; revoked_at DateTime?; user User @relation(...Cascade); @@index([user_id]) }`.
  - Schema applied with `npx prisma db push` (dev DB is disposable; do not preserve dev migration history); `npx prisma generate` run; test DB pushed. Also generate a Prisma migration file for production (`prisma migrate diff` or `migrate dev --create-only` against a scratch DB) and commit it.
- [ ] **Config** (`server/src/services/config.ts` `CONFIG_KEYS`, group `'Student Apps'`): `APPS_SERVER_TOKEN` (secret, no default), `APPS_BASE_DOMAIN` (`apps.jointheleague.org`), `APPS_SSH_HOST` (`apps.jointheleague.org`), `APPS_SSH_USER` (`deploy`), `APPS_MAX_PER_USER` (`3`), `APPS_MAX_KEYS_PER_USER` (`10`), `APPS_RESERVED_NAMES` (comma list from architecture-update.md What Changed). All `requiresRestart: false`.
- [ ] **`server/src/services/apps/apps-access.ts`** (new): `APP_NAME_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/`; `reservedAppNames(): Set<string>` from config; `canUseApps(user): boolean` = `is_active && isValidRosterId(username) && (allows_apps || role === 'admin')` (reuse `isValidRosterId` from `services/laptop/roster-ids.ts`); `appsAccessProblem(user): 'inactive' | 'no_username' | 'not_enabled' | null` for messages.
- [ ] **`server/src/services/apps/ssh-public-key.ts`** (new, pure, `node:crypto` only):
  - `parsePublicKey(text)` → `{ keyType, base64, bits, comment, fingerprint }`: trims, takes the first line, requires `<type> <base64> [comment]`, decodes the SSH wire blob and checks the embedded type string equals the declared type; `ssh-ed25519` must carry a 32-byte key; `ssh-rsa` modulus bit length ≥ 3072 (read `e`, `n` mpints, strip leading zero); any other type (`ecdsa-*`, `sk-*`, `ssh-dss`, certificates) → `InvalidPublicKeyError` with a student-readable message ("RSA keys must be at least 3072 bits; ed25519 is recommended").
  - `fingerprintOf(base64)` = `"SHA256:" + base64(sha256(blob))` without `=` padding — byte-identical to `fingerprint()` in `apps-server` (test vector: `ssh-ed25519 YWJj` → `SHA256:ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0`, the same vector the apps-server tests use).
  - `generateEd25519KeyPair(comment)` → `{ publicKey: "ssh-ed25519 <b64> <comment>", privateKeyOpenSsh: "-----BEGIN OPENSSH PRIVATE KEY-----…" }`: `generateKeyPairSync('ed25519')`, raw keys from the JWK export, encoded in the unencrypted `openssh-key-v1` format (cipher/kdf `none`, matching check ints, padding 1..n to block size 8), 70-column base64 lines, trailing newline.
- [ ] **`AppService`** (`server/src/services/apps/app.service.ts`, constructor `(prisma, audit)`):
  - `listForUser(userId)`, `get(name)`.
  - `create(userId, name, actorId)`: lower-cases and trims; validates `APP_NAME_PATTERN`, not in `reservedAppNames()`, `canUseApps(owner)` (else `ForbiddenError` with the `appsAccessProblem` reason), count of the owner's apps < `APPS_MAX_PER_USER` (`ValidationError` "You can have at most N apps"), unique (`ConflictError` "That name is taken"); writes row + audit `app_created { name }` in one transaction.
  - `delete(appId, actorId)`: owner or admin (route enforces); hard delete + audit `app_deleted { name, owner_user_id }`.
  - `setStatus(appId, 'active' | 'disabled', actorId)`: sets `disabled_at`; audit `app_status_changed { name, from, to }`.
  - `deployableNamesFor(userId)`: names of the owner's `active` apps if `canUseApps(owner)`, else `[]`.
  - `listActiveForServer()`: `[{ name, owner }]` for active apps whose owner `canUseApps`, `owner` = username; sorted by name.
- [ ] **`DeployKeyService`** (`server/src/services/apps/deploy-key.service.ts`, constructor `(prisma, audit, apps: AppService)`):
  - `listForUser(userId)` (non-revoked first, then revoked, newest first).
  - `add(userId, label, publicKeyText, actorId)`: `canUseApps`; label 1–60 chars (default "key <n>"); `parsePublicKey`; `ConflictError` "This key is already registered" if the fingerprint exists (any user, even revoked — fingerprints stay unique); non-revoked key count < `APPS_MAX_KEYS_PER_USER`; stores `public_key` without the comment; audit `deploy_key_added { fingerprint, key_type, label }`.
  - `generate(userId, label, actorId)` → `{ key, privateKey }`: comment `<username>@<APPS_SSH_HOST>`; stores only the public half with `generated = true`; audit `deploy_key_generated { fingerprint }`. The private key is never logged or persisted.
  - `revoke(keyId, actorId)`: sets `revoked_at` (idempotent); audit `deploy_key_revoked { fingerprint }`.
  - `lookupForServer(fingerprint, now = new Date())` → `{ allowed: true, username, apps: string[] } | { allowed: false, reason: 'unknown_key' | 'revoked' | 'user_inactive' | 'no_username' | 'not_enabled' }`; when allowed, updates `last_used_at` only if null or older than 60 s (best effort, not awaited for the result). Used by ticket 006.
- [ ] Wired in `server/src/services/service.registry.ts` as `apps: AppService` and `deployKeys: DeployKeyService`.
- [ ] **Permission flag**: `UserService.setPermissions` patch/before/after/return carry `allows_apps` / `allowsApps` (same audit event `user_permission_changed`); `PATCH /api/admin/users/:id/permissions` adds `'allows_apps'` to `PERMISSION_FIELDS` (boolean-validated) and returns `allowsApps`; `GroupService.userPermissions` returns `apps`.
- [ ] **Tests**:
  - `tests/server/services/ssh-public-key.test.ts`: ed25519 accept + fingerprint vector, RSA 3072 accept, RSA 2048 reject, ecdsa reject, type mismatch reject, garbage reject, comment preserved; generated pair parses with `parsePublicKey`; if `ssh-keygen` is on PATH, write the private key to a temp file (mode 0600) and assert `ssh-keygen -y -f` prints the same public key (skip otherwise).
  - `tests/server/services/app.service.test.ts`: create happy path + audit row; invalid name, reserved name, taken name, over limit, flag off, no username, inactive user; admin without flag allowed; delete + audit; setStatus; `deployableNamesFor` / `listActiveForServer` exclude disabled apps and owners without access.
  - `tests/server/services/deploy-key.service.test.ts`: add/duplicate/over-limit/revoke; generate stores no private material (row has no field containing `PRIVATE`); `lookupForServer` for each reason and the allowed case with apps list; `last_used_at` throttling with injected `now`.
  - Extend `tests/server/routes/admin/user-permissions.test.ts` (or `tests/server/admin-user-permissions.routes.test.ts`) for `allows_apps` (400 non-boolean, 200 + audit).
  - Add `makeApp` / `makeDeployKey` to `tests/server/helpers/factories.ts`.

## Testing

- **Existing tests to run**: full server suite (permissions, group, account, llm-proxy suites must be unaffected).
- **New tests to write**: listed above.
- **Verification command**: `npm run test:server && (cd server && npx tsc --noEmit)`

## Conventions for this sprint (student-accounts)

- Server: TypeScript, Express, Prisma (SQLite in tests). `npm run test:server` from the repo root (~4 min; not concurrently with other suites). `cd server && npx tsc --noEmit` clean. `cd server && npm run lint` has 12 pre-existing errors; add none.
- Client: React + Vite; `npm run test:client` (~20 s); `cd client && npx tsc --noEmit` clean.
- Baseline failures (may stay red, nothing else may go red): `tests/server/auth-flows.integration.test.ts`, `schema-t005.test.ts`, `services/claude-provisioning.service.test.ts`, `services/workspace-provisioning.service.test.ts`, `services/auth/google-admin-directory.client.test.ts`; plus rare single-test 404/ECONNRESET flakes under full-suite load (re-run the file in isolation before concluding).
- Services are constructor-injected and wired in `server/src/services/service.registry.ts`; routes read `req.services`. Audit through `AuditService.record(tx, …)` inside the same transaction as the write. Errors from `server/src/errors.ts` (`ValidationError`, `ConflictError`, `NotFoundError`, `ForbiddenError`) map to HTTP codes in `middleware/errorHandler.ts`.
- Prisma schema changes: edit `server/prisma/schema.prisma`, `cd server && npx prisma db push` (dev DB from `.env`; disposable, reset freely), `npx prisma generate` (`server/src/generated/` is gitignored), and `npx prisma db push --url file:./data/test.db` for the local test DB (not migration-managed).
- Commit on the sprint branch `sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames` (create from `master` on first use) when the ticket's tests pass, message starting with `[004-NNN]`, ending with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not bump the version.
- The issue files this sprint serves are in `clasi/issues/`.
