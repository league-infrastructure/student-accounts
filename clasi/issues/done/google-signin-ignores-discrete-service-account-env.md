---
status: done
tickets: []
---

# Staff Google sign-in denied: passport.config ignores the discrete service-account env vars prod ships

## Context

Instructors signing in with Google (@jointheleague.org) are denied with
`auth_denied` / `staff_ou_lookup_failed`, code `MISSING_CREDENTIALS`
(seen 2026-10-30 for Colin Sepkovic and other instructors).

Prod delivers the Google service account as two discrete env vars,
`GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL` + `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`
(config/prod/secrets.env; rendered into .deploy/.env.prod). Neither
`GOOGLE_CRED_FILE` nor `GOOGLE_SERVICE_ACCOUNT_JSON` is set in prod.

`server/src/services/service.registry.ts` (commit 188a99f) assembles the
two discrete vars into a JSON string before constructing
`GoogleWorkspaceAdminClientImpl`, so cohort/OU provisioning works. But the
sign-in path builds its *own* client in
`server/src/services/auth/passport.config.ts` → `buildAdminDirectoryClient()`,
which only reads `GOOGLE_SERVICE_ACCOUNT_JSON` and `GOOGLE_CRED_FILE`. In
prod both are empty, so `buildAuthClient()` throws
`StaffOULookupError('MISSING_CREDENTIALS')` on every @jointheleague.org
sign-in and RD-001 denies access.

The key itself is fine: a read-only check with the prod values
(authorize as provisionbot@jointheleague.org, `users.list` on `/Staff`,
`users.get` per instructor) succeeds and shows 16 users in `/Staff`,
including colin.sepkovic@jointheleague.org.

## Scope

- Move the three-source credential resolution (CRED_FILE → inline JSON →
  discrete CLIENT_EMAIL + PRIVATE_KEY with `\n` unescaping) out of
  `service.registry.ts` into one shared helper in
  `google-workspace-admin.client.ts` (e.g. `buildWorkspaceAdminClientFromEnv()`),
  and use it from both `service.registry.ts` and
  `passport.config.ts`. The startup log line in passport.config should
  report `pathChosen: 'fields'` when that source is used, and the
  "Neither … is set" warning must consider the discrete pair.
- Better still: `passport.config.ts` should take the registry's client
  instead of building a second one, if the wiring allows.
- Add `server/src/scripts/check-staff-ou.ts` (from the scratch script used
  for this diagnosis): authorizes with the resolved credentials, lists the
  users in `GOOGLE_STAFF_OU_PATH`, and for each email given on the command
  line prints the OU and the role sign-in Step 4 would assign. Wire it as
  `npm run check:staff-ou`.
- Test: a unit test that sets only the discrete pair in `process.env` and
  asserts `buildAdminDirectoryClient()` yields a client whose
  `getUserOU` does not throw `MISSING_CREDENTIALS` (use the Fake / stub the
  JWT constructor).

## Verification

- `npx vitest run` in server/ passes.
- With `.deploy/.env.prod` values and no CRED_FILE/JSON, the passport
  startup log shows a non-`none` path and a @jointheleague.org Google
  sign-in reaches `Step 4: getUserOU succeeded` with `ouPath=/Staff`,
  promoting the user to `staff` + `approved`.
- Deploy per docs/deploy.md (bump → build:image → deploy:prod), then
  have an instructor sign in with Google.

## Follow-on (operational, not code)

Instructors who should be app admins: add them to `ADMIN_EMAILS` in
config/prod/public.env (comma-separated) so the next Google sign-in
elevates them, or set role=Admin on Admin → Users once their account
exists.
