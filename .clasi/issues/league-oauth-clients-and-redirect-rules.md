---
status: done
---

# League OAuth clients: domain redirect rule, client list, richer userinfo, local demo

Stakeholder-approved change (implemented on branch `feature/league-oauth-clients`):

1. Redirect matcher accepts, for every client, https URLs on trusted League domains
   (jointheleague.org, jtlapp.net, jtlapp.org; env `OAUTH_TRUSTED_REDIRECT_DOMAINS`)
   and http/https loopback on any port/path (env `OAUTH_ALLOW_LOOPBACK_REDIRECTS=0`
   disables). Parsed-hostname matching only. Empty `redirect_uris` already valid.
2. `config/oauth-clients.json` checked-in client list (SHA-256 secret hashes), upserted
   at startup and by `npm run oauth:sync`; `npm run oauth:new-client -- <id> "<name>"`
   generates a secret and appends the entry. Seeded clients are system-owned
   (`created_by` NULL). `allows_oauth_client` gates registration only, not login.
   First entry: `hero-minecraft`.
3. `/oauth/userinfo` adds `username`, `preferred_username`, `cohort`, `groups`.
4. Local Docker demo: dev overlay builds the image; `npm run dev:create-student` /
   `node dist/scripts/create-student.js`. Documented in docs/oauth-provider.md.
