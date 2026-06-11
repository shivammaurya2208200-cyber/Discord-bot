# NOTEHUB GitHub + Render Deployment

This is the clean deployment path:

1. Put the bot files in a **private GitHub repository**.
2. Connect that repository to **Render**.
3. Render runs the bot on its server, so your Mac and your internet do not
   matter after deployment.

Important current Render note: Render's official Blueprint docs say the `free`
plan is not available for background workers. Discord bots need a background
worker because they run continuously and do not expose a normal website port.
GitHub can be free; the always-running Render worker may require billing.

## What Not To Upload

Never upload these to GitHub:

```text
.env
credentials.json
node_modules/
```

This project's `.gitignore` already blocks them.

## Part 1: Create a Private GitHub Repository

1. Open GitHub:

   ```text
   https://github.com
   ```

2. Sign in.
3. Click the **+** button in the top-right.
4. Click **New repository**.
5. Repository name:

   ```text
   notehub-discord-bot
   ```

6. Select **Private**.
7. Do **not** add README, `.gitignore`, or license on GitHub.
8. Click **Create repository**.
9. Copy the repository URL. It will look like:

   ```text
   https://github.com/YOUR_USERNAME/notehub-discord-bot.git
   ```

## Part 2: Push This Project To GitHub

Open Terminal on your Mac and paste this whole block:

```bash
cd "/Users/shivammaurya/Desktop/Discord project"

git init
git branch -M main

git add .
git commit -m "Deploy NOTEHUB Discord bot"

printf "\nPaste your GitHub repo URL, then press Enter:\n"
read REPO_URL

git remote remove origin 2>/dev/null
git remote add origin "$REPO_URL"

git push -u origin main
```

If GitHub asks you to sign in, sign in through the browser or paste your GitHub
token if you use token authentication.

After this, refresh your GitHub repo page. You should see files like:

```text
package.json
render.yaml
Dockerfile
src/
data/
README.md
```

You should **not** see:

```text
.env
credentials.json
node_modules/
```

## Part 3: Create The Render Worker

Use Render's Blueprint method because this project already has `render.yaml`.

1. Open Render:

   ```text
   https://dashboard.render.com
   ```

2. Sign in or create an account.
3. Click **New**.
4. Click **Blueprint**.
5. Connect GitHub if Render asks.
6. Select your private repo:

   ```text
   notehub-discord-bot
   ```

7. Keep the branch as:

   ```text
   main
   ```

8. Keep the Blueprint file path as:

   ```text
   render.yaml
   ```

9. Click **Apply** or **Deploy Blueprint**.

Render will create a background worker named:

```text
notehub-discord-bot
```

That worker is the cloud process that runs your bot.

## Part 4: Add Render Environment Variables

Open the `notehub-discord-bot` service in Render.

1. Go to **Environment**.
2. Add these one by one.

Use values from your local `.env`.

```text
DISCORD_TOKEN
DISCORD_CLIENT_ID
DISCORD_GUILD_ID
GOOGLE_DRIVE_FOLDER_ID
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
GOOGLE_REFRESH_TOKEN
ADMIN_ROLE_IDS
ADMIN_USER_IDS
MAX_UPLOAD_BYTES
```

For this project right now, the non-secret values are:

```text
DISCORD_CLIENT_ID=1512907828669448302
DISCORD_GUILD_ID=1418820428431884361
GOOGLE_DRIVE_FOLDER_ID=1Ycr-Y7qGazghWsxa11PKW_oMtB9YWXDO
ADMIN_ROLE_IDS=123456789012345678,234567890123456789
ADMIN_USER_IDS=1212238909367390209,1369885606259200101
MAX_UPLOAD_BYTES=0
```

Copy the secret values from your Mac with these Terminal commands:

```bash
cd "/Users/shivammaurya/Desktop/Discord project"
grep '^DISCORD_TOKEN=' .env | cut -d= -f2- | pbcopy
```

Paste into Render as `DISCORD_TOKEN`.

```bash
cd "/Users/shivammaurya/Desktop/Discord project"
grep '^GOOGLE_CLIENT_ID=' .env | cut -d= -f2- | pbcopy
```

Paste into Render as `GOOGLE_CLIENT_ID`.

```bash
cd "/Users/shivammaurya/Desktop/Discord project"
grep '^GOOGLE_CLIENT_SECRET=' .env | cut -d= -f2- | pbcopy
```

Paste into Render as `GOOGLE_CLIENT_SECRET`.

```bash
cd "/Users/shivammaurya/Desktop/Discord project"
grep '^GOOGLE_REFRESH_TOKEN=' .env | cut -d= -f2- | pbcopy
```

Paste into Render as `GOOGLE_REFRESH_TOKEN`.

Do not paste secrets into public chats, GitHub files, README files, or Discord.

## Part 5: Deploy

After all environment variables are saved:

1. Open the `notehub-discord-bot` service in Render.
2. Click **Manual Deploy**.
3. Click **Deploy latest commit**.
4. Open **Logs**.
5. Wait for the bot to start.
6. Open Discord and check whether the bot is online.

If it fails, read the first error in Render logs.

Common fixes:

- `Missing required environment variables`: add the missing variable in Render.
- `DISCORD_TOKEN` login error: copy the token again from `.env` or reset it in
  the Discord Developer Portal.
- Google OAuth/token error: copy `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and
  `GOOGLE_REFRESH_TOKEN` again.
- Google Drive permission error: check that `GOOGLE_DRIVE_FOLDER_ID` is correct
  and the OAuth account has access to that folder.

## Part 6: Future Updates

After you edit files on your Mac, push updates with:

```bash
cd "/Users/shivammaurya/Desktop/Discord project"
git add .
git commit -m "Update NOTEHUB bot"
git push
```

Render is configured to auto-deploy from GitHub commits. If auto-deploy is off,
open Render and click:

```text
Manual Deploy -> Deploy latest commit
```

## Why This Keeps The Bot Online

Your Mac only uploads code to GitHub. Render pulls the code from GitHub and runs
the bot on Render's server. After Render is running it, your Mac can be closed,
offline, or deleted from the process.
