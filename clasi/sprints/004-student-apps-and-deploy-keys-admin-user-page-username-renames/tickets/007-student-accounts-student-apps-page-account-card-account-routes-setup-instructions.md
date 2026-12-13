---
id: '007'
title: 'Student Accounts: student Apps page, Account card, account routes, setup instructions'
status: in-progress
use-cases:
- SUC-002
- SUC-003
- SUC-005
depends-on:
- '005'
github-issue: ''
issue: student-apps-and-deploy-keys-in-student-accounts.md
completes_issue: false
repo: student-accounts
---
<!-- CLASI: Before changing code or making plans, review the SE process in CLAUDE.md -->

# Student Accounts: student Apps page, Account card, account routes, setup instructions

**Repo: `/Users/eric/proj/league/infrastructure/student-accounts`.**

## Description

Give students a self-service `/apps` page: reserve and delete apps, see each app's URL and git remote, add a public key or have one generated, revoke keys, and copy complete setup instructions. A small card on the Account page links to it. Everything goes through `AppService` / `DeployKeyService` from ticket 005.

## Acceptance Criteria

- [ ] **Routes** — `server/src/routes/account-apps.ts` (new) exporting `accountAppsRouter`, mounted in `server/src/app.ts` with the other `/api` routers (`app.use('/api', accountAppsRouter)`), every route behind `requireAuth`; the acting user is `req.session.userId` (respect impersonation the way `routes/account.ts` does).
  - `GET /api/account/apps` → `{ enabled, problem, username, limits: { apps, keys }, baseDomain, sshHost, sshUser, apps: [{ id, name, status, url, gitRemote, createdAt }], keys: [{ id, label, keyType, bits, fingerprint, generated, createdAt, lastUsedAt, revokedAt }] }` where `url = https://<name>.<APPS_BASE_DOMAIN>`, `gitRemote = <APPS_SSH_USER>@<APPS_SSH_HOST>:<name>`, `enabled = canUseApps(user)`, `problem = appsAccessProblem(user)`.
  - `POST /api/account/apps { name }` → 201 app; 400/403/409 from the service with its message.
  - `DELETE /api/account/apps/:id` → 204; 404 if not the caller's app.
  - `POST /api/account/apps/keys { label?, publicKey }` → 201 key; 400 with the parser's message.
  - `POST /api/account/apps/keys/generate { label? }` → 201 `{ key, privateKey, filename: "league-apps_ed25519" }`; response has `Cache-Control: no-store`; nothing about the private key is logged (check `pino-http` does not log bodies for this route).
  - `DELETE /api/account/apps/keys/:id` → 204 (revoke); 404 if not the caller's key.
  - All mutating routes call `userBus.notifyUser(id)` like other account routes.
- [ ] `GET /api/account` `profile` adds `allowsApps` (`canUseApps(user)`) and `appsCount`.
- [ ] **Nav** — `client/src/components/AppLayout.tsx`: link `{ to: '/apps', label: 'Apps' }` gated on `account?.profile.allowsApps === true || (account?.profile.appsCount ?? 0) > 0`. Route `<Route path="/apps" element={<Apps />} />` in `client/src/App.tsx` inside the authenticated layout.
- [ ] **Page** `client/src/pages/Apps.tsx` (React Query against `GET /api/account/apps`):
  - Not enabled: explanation by `problem` ("Ask an instructor to enable Apps for you" / "Ask an instructor to set your username").
  - Apps section: list (name, status badge, URL link, git remote with Copy, Delete with `ConfirmDialog` stating the site goes offline within 5 minutes); create form with live client-side check of the DNS-label rule and a preview `https://<name>.apps.jointheleague.org`; disabled when at the limit ("3 of 3 apps").
  - Keys section: list (label, type/bits, fingerprint in monospace, added, last used, Revoke with confirm); "Add a public key" textarea + label (help text: `cat ~/.ssh/id_ed25519.pub`, `ssh-keygen -t ed25519 -f ~/.ssh/league-apps`); "Generate a key for me" → `SecretShownOnceModal` (title "Your private deploy key", warning it is shown once) plus a Download button creating a Blob file named `league-apps_ed25519`.
  - Setup section: `client/src/components/apps/AppsSetupInstructions.tsx` (new, props `{ sshHost, sshUser, baseDomain, appName?, keyFilename? }`) rendering copyable blocks built by pure template functions in `client/src/components/apps/apps-templates.ts`:
    1. save the key: `mkdir -p ~/.ssh && mv ~/Downloads/league-apps_ed25519 ~/.ssh/ && chmod 600 ~/.ssh/league-apps_ed25519`;
    2. `~/.ssh/config` block: `Host <sshHost>` / `User <sshUser>` / `IdentityFile ~/.ssh/league-apps_ed25519` / `IdentitiesOnly yes`;
    3. `git remote add apps <sshUser>@<sshHost>:<app>` and `git push apps main` (note: `master` also works; other branches are refused);
    4. template `compose.yaml` for the app: one `web` service with `build: .`, `restart: unless-stopped`, `networks: [caddy]`, `mem_limit: 512m`, `cpus: 1`, labels `apps.owner: ${APPS_OWNER:?Set APPS_OWNER}`, `apps.domain: <app>.<baseDomain>`, `caddy: <app>.<baseDomain>`, `caddy.reverse_proxy: "{{upstreams 8080}}"`, and top-level `networks: { caddy: { external: true } }` — must satisfy every rule in ticket 001;
    5. a short "what is not allowed" list (ports, bind mounts, privileged, other domains) and "removing an app: delete it here, or `ssh <sshUser>@<sshHost> remove <app>`".
  The app selector picks which app name fills the templates (first app by default; placeholder `my-app` when none).
- [ ] **Account card** `client/src/pages/account/AccountAppsCard.tsx` rendered from `client/src/pages/Account.tsx` when `profile.allowsApps || appsCount > 0`: app names with URLs, key count, one button "Manage apps" → `/apps`.
- [ ] **Tests**:
  - Server `tests/server/routes/account-apps.test.ts`: 401 unauthenticated; GET shape; create/delete; another user's app → 404; add key (valid/invalid); generate returns `privateKey` starting with `-----BEGIN OPENSSH PRIVATE KEY-----` and the stored row has only the public key; revoke; flag off → 403 on create.
  - Client `tests/client/AppsPage.test.tsx`: disabled state messages; list renders URL and git remote; create validation; generate shows the modal once; setup blocks contain the selected app name, ssh host and `IdentitiesOnly yes`.
  - Client `tests/client/apps-templates.test.ts`: snapshot of each template; the compose template contains `mem_limit`, `cpus`, the four labels and `external: true`.
  - Client `tests/client/AccountAppsCard.test.tsx`: hidden when not enabled and no apps; button links to `/apps`.
  - `tests/client/AppLayout.test.tsx`: Apps nav link gating.

## Testing

- **Existing tests to run**: full server suite and client suite (Account page, AppLayout).
- **New tests to write**: listed above.
- **Verification command**: `npm run test:server && npm run test:client && (cd server && npx tsc --noEmit) && (cd client && npx tsc --noEmit)`

## Conventions for this sprint (student-accounts)

- Server: TypeScript, Express, Prisma (SQLite in tests). `npm run test:server` from the repo root (~4 min; not concurrently with other suites). `cd server && npx tsc --noEmit` clean. `cd server && npm run lint` has 12 pre-existing errors; add none.
- Client: React + Vite; `npm run test:client` (~20 s); `cd client && npx tsc --noEmit` clean. Follow the inline-style conventions of neighbouring components (`AccountLlmProxyCard.tsx`, `LlmProxySetupExamples.tsx`); reuse `ConfirmDialog` and `SecretShownOnceModal`.
- Baseline failures (may stay red, nothing else may go red): `tests/server/auth-flows.integration.test.ts`, `schema-t005.test.ts`, `services/claude-provisioning.service.test.ts`, `services/workspace-provisioning.service.test.ts`, `services/auth/google-admin-directory.client.test.ts`; plus rare single-test 404/ECONNRESET flakes under full-suite load (re-run the file in isolation before concluding).
- Services are constructor-injected and wired in `server/src/services/service.registry.ts`; routes read `req.services`. Audit through `AuditService`.
- Commit on the sprint branch `sprint/004-student-apps-and-deploy-keys-admin-user-page-username-renames` when the ticket's tests pass, message starting with `[004-NNN]`, ending with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not bump the version.
- The issue files this sprint serves are in `clasi/issues/`.
