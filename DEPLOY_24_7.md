# NOTEHUB 24/7 Deployment

Your bot is online only while `node src/index.js` or `npm start` is running.
Closing VS Code/files is fine, but closing the terminal, shutting your laptop,
or losing internet will disconnect the bot.

To keep NOTEHUB online after your side is closed, run it on an always-on server
or cloud worker.

## Best Option: Cloud Worker or VPS

Use this when you want the bot to stay online even after your laptop is closed.

1. Push this project to a private GitHub repository.
2. Create a worker/service on your host using this repo.
3. Set the start command to:

   ```bash
   npm start
   ```

4. Add these environment variables in the host dashboard:

   ```text
   DISCORD_TOKEN=...
   DISCORD_CLIENT_ID=...
   DISCORD_GUILD_ID=...
   GOOGLE_DRIVE_FOLDER_ID=...
   ADMIN_ROLE_IDS=...
   ADMIN_USER_IDS=...
   MAX_UPLOAD_BYTES=0
   ```

5. Add Google credentials using one of these methods:

   Option A, OAuth for personal Gmail:

   ```text
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   GOOGLE_REFRESH_TOKEN=...
   ```

   Option B, service account JSON:

   ```text
   GOOGLE_CREDENTIALS_JSON={...full credentials.json contents...}
   ```

6. Deploy the service. The bot should show online in Discord after the worker
   starts successfully.

## Render

This repo includes `render.yaml`, so Render can create a worker from the repo.
Use a worker/background service, not a web service, because Discord bots do not
need an HTTP port.

Important: do not upload `.env` or `credentials.json` publicly. Add secrets in
the Render dashboard.

### Render Step-by-Step

This is the easiest path if you do not want to manage a VPS.

Before starting, you need:

- A GitHub account.
- A Render account at `https://render.com`.
- This project pushed to a private GitHub repository.
- Your values from `.env`.

#### 1. Put the project on GitHub

1. Create a new GitHub repository.
2. Make it **Private**.
3. Upload or push this project to that repository.
4. Do not upload these files:

   ```text
   .env
   credentials.json
   node_modules/
   ```

This project already has `.gitignore` entries for those files.

#### 2. Create the worker/service on Render

This is the confusing step. It means: tell Render to run your bot code on
Render's computer instead of your laptop.

Use the Blueprint method:

1. Open the Render dashboard.
2. Click **New**.
3. Click **Blueprint**.
4. Connect your GitHub account if Render asks.
5. Select the private repository that contains this project.
6. Keep the branch as `main` unless your code is on a different branch.
7. Keep the Blueprint file path as:

   ```text
   render.yaml
   ```

8. Click **Apply** or **Deploy Blueprint**.

Render will read `render.yaml` and create a background worker named
`notehub-discord-bot`. That worker is the always-running service.

#### 3. Add the environment variables

After the worker is created:

1. Open the `notehub-discord-bot` service in Render.
2. Go to **Environment**.
3. Add these variables one by one:

   ```text
   DISCORD_TOKEN
   DISCORD_CLIENT_ID
   DISCORD_GUILD_ID
   GOOGLE_DRIVE_FOLDER_ID
   ADMIN_ROLE_IDS
   ADMIN_USER_IDS
   MAX_UPLOAD_BYTES
   ```

Use the same values that are currently in your local `.env` file.

For `MAX_UPLOAD_BYTES`, you can use:

```text
0
```

#### 4. Add Google Drive login

Choose only one of these.

For a personal Gmail account, use OAuth:

```text
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
GOOGLE_REFRESH_TOKEN
```

For a service account, use:

```text
GOOGLE_CREDENTIALS_JSON
```

The value of `GOOGLE_CREDENTIALS_JSON` should be the full contents of your
`credentials.json` file pasted as one secret value in Render.

Do not add `GOOGLE_CREDENTIALS_PATH` on Render unless you are also uploading a
credentials file into the deployed container. For Render, `GOOGLE_CREDENTIALS_JSON`
is usually simpler.

#### 5. Deploy and check logs

1. In Render, open the `notehub-discord-bot` worker.
2. Click **Manual Deploy**.
3. Choose **Deploy latest commit**.
4. Open **Logs**.
5. Wait until the bot starts without errors.
6. Open Discord and check whether the bot is online.

If the logs say a variable is missing, add that variable in Render's
Environment tab and deploy again.

If the logs show a Google Drive permission error, share your Drive folder with
the service account email, or check the OAuth credentials.

If the logs show a Discord login error, regenerate or re-copy
`DISCORD_TOKEN` from the Discord Developer Portal.

## PM2 on Your Computer or VPS

PM2 restarts the bot if it crashes. It also restarts it after a server reboot
when `pm2 startup` is configured.

```bash
npm install
npm install -g pm2
npm run pm2:start
pm2 save
pm2 startup
```

After `pm2 startup`, PM2 prints one extra command. Run that command once.

PM2 on your laptop does not make the bot online forever. If the laptop sleeps,
shuts down, or loses internet, the bot goes offline. PM2 is best on a VPS or an
always-on computer.

## Local Quick Start

Use this only for testing:

```bash
npm install
npm start
```

When this command stops, the bot goes offline.
