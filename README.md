# NOTEHUB Discord Bot

NOTEHUB is a Discord bot for college study material. Students can search notes, question banks, solved question banks, papers, and assignments by **subject name and unit**. The bot intelligently recognises different names for the same subject (e.g. "DBMS" = "Database Management System").

Admins can upload documents directly from Discord or add existing Google Drive links.

It uses:

- Node.js 20+
- discord.js for Discord slash commands
- Google Drive API for free cloud file storage (15 GB free)
- Local JSON database for searchable material metadata
- Smart subject alias matching (exact, substring, and fuzzy)

## Commands

### Student commands
- `/find subject unit` — search study material by subject name and unit
- `/subjects` — show available subjects

### Admin commands
- `/upload file title subject unit semester type` — upload a file to Google Drive
- `/addlink url title subject unit semester type` — add an existing Google Drive or web link
- `/delete-material id` — delete a material record
- `/add-alias subject alias` — teach the bot a new name for a subject
- `/sync-drive` — scan Google Drive and index manually uploaded files
- `/makeadmin user` — allow a user to upload, delete, sync Drive, add aliases, and make other admins
- `/restart` — restart NOTEHUB when it is running under PM2, systemd, Docker, or a host with auto-restart

## Free Setup (Everything is Free)

### 1. Discord Bot

1. Create a Discord application at <https://discord.com/developers/applications>.
2. Add a bot user and copy the bot token.
3. In the OAuth2 URL Generator, select `bot` and `applications.commands`.
4. Invite the bot to your Discord server.

### 2. Google Drive (Free — 15 GB)

1. Go to [Google Cloud Console](https://console.cloud.google.com).
2. Create a new project (free).
3. Enable the **Google Drive API** in APIs & Services.
4. Go to **Credentials** → **Create Credentials** → **Service Account**.
5. Create a service account and download the JSON key file.
6. Save the key file as `credentials.json` in the project root.
7. In Google Drive, create a folder for study materials.
8. **Share that folder** with the service account email (found in the JSON key file as `client_email`).
9. Copy the folder ID from the URL: `https://drive.google.com/drive/folders/YOUR_FOLDER_ID_HERE`

### 3. Run Locally

```bash
npm install
```

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

Start the bot:

```bash
npm start
```

Slash commands are registered automatically when NOTEHUB starts.

## Environment Variables

### Discord
- `DISCORD_TOKEN`: Bot token from the Discord developer portal.
- `DISCORD_CLIENT_ID`: Application ID from General Information.
- `DISCORD_GUILD_ID`: Your Discord server ID. Enable Developer Mode in Discord, right-click the server, then Copy Server ID.
- `ADMIN_ROLE_IDS`: Role IDs allowed to upload/delete material. Server administrators can always manage material.
- `ADMIN_USER_IDS`: User IDs allowed to upload/delete material even if they do not have a Discord admin role.

### Google Drive
- `GOOGLE_CREDENTIALS_PATH`: Path to the service account JSON key file (default: `./credentials.json`).
- `GOOGLE_DRIVE_FOLDER_ID`: The ID of the shared Google Drive folder.

### Uploads
- `MAX_UPLOAD_BYTES`: Optional maximum file size accepted by `/upload`, in bytes. Default is `0`, meaning no bot-side limit.

## Smart Subject Search

The bot recognises many names for the same subject:

| You type | Bot understands |
|---|---|
| `DBMS` | Database Management System |
| `OS` | Operating System |
| `DSA` | Data Structures and Algorithms |
| `CN` | Computer Networks |
| `COA` | Computer Organization and Architecture |
| `OOP` / `OOPS` | Object Oriented Programming |
| `TOC` | Theory of Computation |
| `DAA` | Design and Analysis of Algorithms |

Admins can add new aliases with `/add-alias`. The bot also handles typos using fuzzy matching.

Subject aliases are stored in `data/subject-aliases.json` and can be edited directly.

## Data Storage

- **Files**: Uploaded to Google Drive in the shared folder. Links are public (anyone with the link can view).
- **Metadata**: Stored locally in `data/materials.json`. This file is automatically created and managed by the bot.
- **Aliases**: Stored in `data/subject-aliases.json`. Ships with common CS/engineering abbreviations.
- **Manual Drive uploads**: Files added directly to the Google Drive folder are automatically indexed when the bot starts and every 10 minutes after that.

## Important Notes

- Keep the Google service account JSON key private. Do not commit it to GitHub.
- Do not commit `.env` to GitHub.
- The `data/` folder contains your database and aliases. Back it up if needed.
- Google Drive free tier gives you 15 GB of storage — plenty for study materials.
- If upload fails, NOTEHUB now replies with a clear reason such as file too large, file name problem, Drive permission issue, quota/rate limit, or expired Drive login.
- If a student asks for missing material, NOTEHUB sends admins a private upload request with the semester, subject, unit, and type.

## Admin Upload Flow

- Discord admins, roles listed in `ADMIN_ROLE_IDS`, or users listed in `ADMIN_USER_IDS` can use `/upload`, `/addlink`, `/add-alias`, and `/delete-material`.
- Existing admins can run `/makeadmin user:@name` to give another user NOTEHUB admin access. These admins are saved in `data/admin-users.json`.
- Admins can run `/restart` to restart NOTEHUB after config or data changes. It will come back online only if PM2, systemd, Docker, or your host is configured to auto-restart it.
- Students can use `/find` and `/subjects`.
- Files uploaded through `/upload` go to Google Drive.
- Files manually uploaded into the Google Drive folder become available after the next sync. For best metadata, put them in `Semester/Subject/Unit` folders.
- Admins can run `/sync-drive` to scan Google Drive immediately.
- Links added through `/addlink` can point to your existing Google Drive material or any URL.
- See `ADMIN_GUIDE.md` for the exact admin upload workflow.

## 24/7 Deployment

For step-by-step deployment instructions, see [`DEPLOY_24_7.md`](DEPLOY_24_7.md).

This repo includes:

- `Dockerfile` for any Docker host.
- `render.yaml` for a Render worker.
- `deploy/notehub.service` for a Linux VPS or always-free VM.
- `ecosystem.config.cjs` for PM2.

For true 24/7 uptime, use a small VPS, an always-free VM, or a paid worker service.

### PM2 24/7 Setup

PM2 keeps NOTEHUB running and restarts it after `/restart`, crashes, or server reboot.

```bash
npm install
npm install -g pm2
npm run pm2:start
pm2 save
pm2 startup
```

After running `pm2 startup`, PM2 prints one extra command. Run that command once.

Important: NOTEHUB cannot stay online if the only copy of this project is deleted. To survive local file deletion, keep a deployed copy on a VPS/cloud host and push the code to a private GitHub repo or backup folder. Google Drive keeps uploaded notes, but the bot code and `data/*.json` metadata still need to exist somewhere.
