# Student guide: deploying an app

You can put a web app on the internet at `https://<your-app>.apps.jointheleague.org`
by pushing your code with git.

## What an app is

An app is one website made from a Docker project: a `Dockerfile` that builds
your code, and a `compose.yaml` that says how to run it. Every time you
`git push`, the server builds your project and starts the new version.

Limits:

- Up to 3 apps and 10 active keys per student (staff can change this).
- Each app gets at most 1 GB of memory and 1 CPU.
- A push can hold at most 200 MiB, and the build must finish within 15 minutes.
- Your site must listen on one port inside the container (the template says 8080).
- Your teacher or staff must have turned Apps on for you. If the Apps page says
  it is off, ask them.

## Step by step

1. **Open the Apps page** at <https://accounts.jointheleague.org/apps>.
2. **Create an app.** Pick a short lowercase name (letters, digits, hyphens). The
   page shows the address it will have. Some names are reserved (such as `www`
   and `admin`).
3. **Get a key.** Press "Generate a key for me" (or paste a public key you made
   yourself). The private key is shown once; download it and keep it private.
4. **Set up your computer.** The "Set up your computer" box on the Apps page
   shows the exact commands for your app. They look like this:

   ```sh
   mkdir -p ~/.ssh && mv ~/Downloads/league-apps_ed25519 ~/.ssh/ && chmod 600 ~/.ssh/league-apps_ed25519
   ```

   and an entry to add to `~/.ssh/config`:

   ```
   Host apps.jointheleague.org
     User deploy
     IdentityFile ~/.ssh/league-apps_ed25519
     IdentitiesOnly yes
   ```
5. **Add `compose.yaml`** to the top of your project, next to your `Dockerfile`.
   Copy the one from the Apps page (it already has your app name). The template:

   ```yaml
   services:
     web:
       build: .
       restart: unless-stopped
       networks: [caddy]
       mem_limit: 512m
       cpus: 1
       labels:
         apps.owner: ${APPS_OWNER:?Set APPS_OWNER}
         apps.domain: my-app.apps.jointheleague.org
         caddy: my-app.apps.jointheleague.org
         caddy.reverse_proxy: "{{upstreams 8080}}"

   networks:
     caddy:
       external: true
   ```

   Change `8080` if your program listens on a different port. Leave the
   `apps.owner` line exactly as it is.
6. **Push.** Commit your work on the `main` branch, then:

   ```sh
   git remote add apps deploy@apps.jointheleague.org:my-app
   git push apps main
   ```

   Your site is live at `https://my-app.apps.jointheleague.org` when the push ends.

## Reading the output

The server prints what it is doing as the push runs, lines starting with `----->`
for progress, then the Docker build output, then either
`-----> Deployed my-app to https://my-app.apps.jointheleague.org` or a line
starting with `!` explaining what went wrong. Read the last `!` line first.

If the checks pass but your build then fails, your old site keeps running with
its old code. Fix the problem and push again.

## Common errors

| What you see | What it means and how to fix it |
|--------------|----------------------------------|
| `Permission denied (publickey)` | The server does not accept your key. Check the key is on the Apps page and not revoked, the `~/.ssh/config` entry is right, and Apps is on for you. |
| `You do not own an app named X` | The name in the remote does not match an app you created. Create it on the Apps page, or fix the remote with `git remote set-url apps deploy@apps.jointheleague.org:my-app`. |
| `Push your main branch: git push apps main` | Only `main` is deployed. If you work on another branch, run `git push apps mybranch:main`. |
| `Service web must set a memory limit (mem_limit)` | Add `mem_limit: 512m` (at most `1g`) and `cpus: 1` to your service. |
| `Caddy domain must be my-app.apps.jointheleague.org` or `apps.domain must be ...` | The `caddy` and `apps.domain` labels must both be exactly `<app name>.apps.jointheleague.org` for the app you are pushing to. |
| `Published ports, devices, and added capabilities are not allowed` | Remove `ports:`. Traffic reaches your app through the Caddy label, not a published port. |
| `Host bind mounts are not allowed` | Use a named volume instead of a path on the computer. |
| `compose.yaml must define exactly one Caddy-routed service` | Exactly one service needs the `caddy` labels. |
| `Project must contain compose.yaml` | Commit `compose.yaml` at the top level of the repository (`git add compose.yaml`). |
| `Build timed out after 900 seconds` | Your build is too slow or stuck; simplify the Dockerfile. |
| `Project is larger than the 200 MiB upload limit` | Do not commit large data files or `node_modules`; use a `.dockerignore` and `.gitignore`. |

## Deleting an app

Press Delete next to the app on the Apps page. The site goes offline within 5
minutes. You can create the name again later. Your containers and files for
that app are removed from the server.

## What data persists

- Each push replaces your app's code and restarts it. Files your program writes
  inside the container are lost on the next push.
- Data stored in a named Docker volume (declared under `volumes:` in
  `compose.yaml`) survives pushes. Do not store anything you cannot afford to
  lose; the server is for class projects.
- Your code is only as safe as your own git repository. The server copy is not a
  backup.

## Changing your username

Staff cannot change your username while you still own apps. Delete your apps
first, then ask. After a rename your files on the laptops move to the new name
in the background.
