# NOTEHUB GitHub + Render Free 24/7 Deployment Guide

This guide explains how to deploy the NOTEHUB Discord bot in the cloud **free of charge** and keep it running **24/7** without needing your computer to be turned on.

We will use:
1. **GitHub** (Private Repository) to store and sync your code.
2. **Render** (Free Web Service) to run the bot.
3. **UptimeRobot** (or any free pinging service) to keep the Render free instance awake.

---

## ⚠️ What NOT to Upload to GitHub
To protect your tokens and API keys, never upload the following files to GitHub:
- `.env`
- `credentials.json`
- `node_modules/`

These are already configured in `.gitignore` so they will not be uploaded.

---

## Step 1: Push the Code to GitHub

1. Open [GitHub](https://github.com) and sign in.
2. Create a new repository:
   - Name: `notehub-discord-bot`
   - Visibility: **Private**
   - Do **not** check "Add a README file", "Add .gitignore", or "Choose a license".
3. Copy your repository's URL (e.g., `https://github.com/your-username/notehub-discord-bot.git`).
4. Run the following commands in your computer's terminal:

```bash
cd "/Users/shivammaurya/Desktop/Discord project"
git init
git branch -M main
git add .
git commit -m "Deploy NOTEHUB Discord bot for free"
git remote remove origin 2>/dev/null
git remote add origin YOUR_GITHUB_REPOSITORY_URL
git push -u origin main
```

---

## Step 2: Deploy to Render for Free

1. Go to [Render Dashboard](https://dashboard.render.com).
2. Click **New** (top right) and select **Blueprint**.
3. Select the `notehub-discord-bot` repository you just pushed.
4. Render will read the `render.yaml` configuration file automatically.
5. In the blueprint setup page:
   - Change the service type to **Web Service** (if not automatically set).
   - Ensure the plan is set to **Free**.
6. Render will prompt you for the Environment Variables. Fill in the values from your local `.env` file (see details below).
7. Click **Apply** to deploy.

### Required Environment Variables on Render
Fill in these variables in the Render settings page:

| Key | Value Source / Description |
|---|---|
| `DISCORD_TOKEN` | Copy from your local `.env` |
| `DISCORD_CLIENT_ID` | Copy from your local `.env` |
| `DISCORD_GUILD_ID` | Copy from your local `.env` |
| `GOOGLE_DRIVE_FOLDER_ID` | Copy from your local `.env` |
| `GOOGLE_CLIENT_ID` | Copy from your local `.env` (Google OAuth ID) |
| `GOOGLE_CLIENT_SECRET` | Copy from your local `.env` (Google OAuth Secret) |
| `GOOGLE_REFRESH_TOKEN` | Copy from your local `.env` (Google Refresh Token) |
| `GOOGLE_CREDENTIALS_JSON` | Optional. If you use a Service Account instead of OAuth, paste the entire contents of your `credentials.json` file here. |
| `ADMIN_ROLE_IDS` | Copy from your local `.env` |
| `ADMIN_USER_IDS` | Copy from your local `.env` |
| `MAX_UPLOAD_BYTES` | `0` |

*Note: Render will build the Docker container and start your Discord bot.*

---

## Step 3: Keep the Bot Awake 24/7 (Free)

Because Render's free web services automatically sleep after 15 minutes of inactivity (no incoming HTTP requests), the bot will go offline if no one pings it. We can keep it awake for free by setting up a monitor:

1. Copy your Web Service URL from the Render dashboard (it looks like `https://notehub-discord-bot-xxxx.onrender.com`).
2. Sign up for a free account at [UptimeRobot](https://uptimerobot.com).
3. Click **Add New Monitor**:
   - **Monitor Type:** HTTPS
   - **Friendly Name:** `NOTEHUB Bot`
   - **URL (or IP):** Paste your Render Web Service URL.
   - **Monitoring Interval:** Every 5 minutes.
4. Click **Create Monitor**.

UptimeRobot will ping the bot's built-in HTTP server every 5 minutes, keeping it awake 24/7 completely free of charge!

---

## Updating the Bot in the Future

Whenever you make changes to the bot files on your computer and want to update the bot in the cloud, run:

```bash
git add .
git commit -m "Update bot features"
git push origin main
```

Render will detect the new commit, rebuild the bot, and restart it automatically!
