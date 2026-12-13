# Sprint 004 end-to-end checklist

For the operator, after deploying Student Accounts (`docs/deploy.md`) and the
apps server (apps repo `docs/runbook.md`). Tick each box only when the expected
output is seen. Use two test students, A (`sprint002-a`) and B (`sprint002-b`),
and never paste tokens anywhere.

Setup: Student Accounts and apps server deployed, `APPS_SERVER_TOKEN` equal on
both sides, `APPS_ACCOUNTS_URL` set in `/etc/apps-platform/env`.

## 0. Plumbing

- [ ] `curl -s -o /dev/null -w '%{http_code}\n' https://accounts.jointheleague.org/api/apps-server/health` prints `401`.
- [ ] Same with the bearer token (silent prompt, see `docs/deploy.md` section 6) prints `200`.
- [ ] On the apps server: `sudo sshd -T -C user=deploy,host=x,addr=127.0.0.1 | grep -i authorizedkeys` shows the `apps-server authorized-keys` command and `apps-auth`.
- [ ] `systemctl list-timers apps-reconcile.timer` shows a next run time.

## 1. Student A happy path

- [ ] Admin -> user A -> Access: turn on **Apps**. The Apps card on the page no longer says Apps is off.
- [ ] As A, open `/apps`, create app `sprint002-test`. The page shows `https://sprint002-test.apps.jointheleague.org` and a git remote `deploy@apps.jointheleague.org:sprint002-test`.
- [ ] Press "Generate a key for me". A modal shows the private key once; download it. A key row appears with a fingerprint.
- [ ] Follow "Set up your computer": save the key, add the `~/.ssh/config` block. `ssh deploy@apps.jointheleague.org list` prints the `CONTAINER OWNER DOMAIN IMAGE` header and no rows for others (A has no apps running yet).
- [ ] Copy `apps/hello` from the apps repo to a scratch directory, `git init -b main`, replace its `compose.yaml` with the Apps page template, commit, `git remote add apps deploy@apps.jointheleague.org:sprint002-test`, `git push apps main`. Output ends with `-----> Deployed sprint002-test to https://sprint002-test.apps.jointheleague.org`.
- [ ] `curl -s https://sprint002-test.apps.jointheleague.org` returns the hello page (the first certificate can take up to a minute).
- [ ] `ssh deploy@apps.jointheleague.org list` now shows `sprint002-test` owned by `sprint002-a`.

## 2. Refusals

- [ ] `git checkout -b dev && git push apps dev` is refused with `!     Push your main branch: git push apps main (or HEAD:main)`.
- [ ] On `main`, add `ports: ["8080:8080"]` to the service, commit, push. Refused with `!     Published ports, devices, and added capabilities are not allowed`; the site still serves the previous version.
- [ ] Remove `mem_limit`, push. Refused with a memory-limit message; the old version is still served. Revert both changes.
- [ ] As B (Apps on, own key, app `sprint002-b`), `git push` to `deploy@apps.jointheleague.org:sprint002-test` fails with `You do not own an app named sprint002-test`.
- [ ] A build failure: add `RUN false` to the Dockerfile, push. The build fails with a `!` line; `curl` of the site still returns the old page (known behaviour: the new files are on the server but the old containers keep running). Revert and push again; the push succeeds.

## 3. Revoke and delete

- [ ] On `/apps` as A, Revoke the key. The next `git push apps main` fails with `Permission denied (publickey)` (there is no caching; allow a few seconds).
- [ ] Add a new key (or generate another) and reconfigure; push works again.
- [ ] Delete `sprint002-test` on the Apps page. Within 5 minutes `curl -s -o /dev/null -w '%{http_code}\n' https://sprint002-test.apps.jointheleague.org` no longer returns the site and `ls /srv/apps/sprint002-a` on the server is empty. `ls /srv/apps/.removed` shows `<timestamp>-sprint002-a-sprint002-test`.
- [ ] Re-create `sprint002-test`, push, then in Admin turn **Apps off** for A. Within 5 minutes the site is gone and `/srv/apps/sprint002-a` is empty. Turn it back on afterwards.

## 4. Static keys and failure behaviour

- [ ] `make deploy-examples` (with `APPS_ADMIN_HOST` set) deploys `hello` and `whoami`; both URLs respond.
- [ ] Break Student Accounts access: set a wrong `APPS_ACCOUNTS_URL` host in `/etc/apps-platform/env` (or stop the Student Accounts container).
  - [ ] Student A's `git push` fails with `Permission denied (publickey)`; the server auth log shows `apps-server authorized-keys: denied: ...`.
  - [ ] `make deploy-examples` still succeeds with the static key.
  - [ ] `sudo journalctl -u apps-reconcile -n 20` (after the next timer run, or run `sudo apps-server reconcile`) shows `reconcile skipped: ...`; no app was removed.
- [ ] Restore the env file or restart the container; student push works again.
- [ ] Token mismatch: set a wrong `APPS_SERVER_TOKEN` in the env file; student push is denied and static deploy still works. Restore it.

## 5. Reconcile

- [ ] `appsctl reconcile --dry-run` prints `would remove ...` only for apps not in Student Accounts and ends with `reconcile: active=N deployed=M removed=0 failed=0 (dry run)`. Static owners' apps (`examples`) are never listed.

## 6. Admin user page and renames

- [ ] Admin -> a user: the page has two columns; the Access panel shows Role, Approval, the four access switches and Account state.
- [ ] Rename a test user with laptop files (Admin -> credentials, change the username): the Credentials card shows the move as `running` then `done`; in the laptop bucket the files appear under the new name and the old roster entry is locked.
- [ ] Rename a test user who owns an app (A with `sprint002-test`): the change is refused with `This user owns 1 app(s); delete them before changing the username` and nothing changes.
- [ ] Delete A's app (page or admin), wait for it to go offline, then rename A: succeeds.
- [ ] Known limits, read-only checks: an object over 5 GB in a renamed user's files fails the move (no multipart copy); a server restart mid-move leaves the state `running` and the retry button (or `POST /api/admin/users/:id/laptop-move/retry`) completes it.

## 7. Cleanup

- [ ] Delete the test apps and keys; turn Apps off for the test users; remove `/srv/apps/.removed` test directories if desired.
