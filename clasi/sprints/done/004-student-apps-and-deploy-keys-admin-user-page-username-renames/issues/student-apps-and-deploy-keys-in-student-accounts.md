---
status: in-progress
sprint: '004'
tickets:
- 004-005
- 004-006
- 004-007
- 004-008
---

# Student apps and deploy keys in Student Accounts

## Context

Stakeholder request (2026-12-12): students should log in to Student
Accounts, create an "application" that reserves a subdomain
`<app>.apps.jointheleague.org`, register an SSH deploy key, and then
deploy with `git push` to the apps server
(`git remote add apps deploy@apps.jointheleague.org:<app>`,
`git push apps main`). After researching Dokku, Piku, Coolify, Dokploy,
CapRover and Kamal, the agreed design is to build our own, borrowing
Dokku's git-receive model and keeping Docker Compose. Student Accounts is
the source of truth for who owns which app and which keys are valid.

## Scope

- Prisma: `App` (owner, unique DNS-label name, status, timestamps),
  `DeployKey` (owner, label, OpenSSH public key, unique SHA256
  fingerprint, created/last-used/revoked). Keys belong to the user and
  work for all their apps (like GitHub).
- `allows_apps` on `User`, granted like `allows_llm_proxy`: per user,
  per group column, and by group/cohort signup passphrase. Admins always
  may. Per-user app limit config (`APPS_MAX_PER_USER`, default 3);
  reserved-name blocklist (www, api, admin, apps, mail, status, …).
- Student UI: Apps page and Account card — create/delete app, URL and git
  remote, paste a public key (ed25519 or RSA ≥ 3072, fingerprint computed
  server-side) or "generate one for me" (private key shown/downloaded
  once, only the public key stored); setup instructions (ssh config,
  `git remote add`, `git push`, example `compose.yaml` with the required
  labels).
- Admin UI: see/disable a student's apps and keys; audit events through
  `AuditService`.
- Machine API for the apps server, authenticated by a shared service
  token (`APPS_SERVER_TOKEN`, bearer header): key lookup by fingerprint →
  owner username, whether active, which apps they may deploy; active app
  list for teardown. Fast, fail closed.

## Verification

1. Admin enables apps for a student; the student creates `blog`, adds a
   key; `curl -H "Authorization: Bearer $TOKEN"
   ".../api/apps-server/keys/lookup?fingerprint=SHA256:…"` returns the
   username and `["blog"]`.
2. Revoking the key or disabling the app/flag changes the lookup result.
