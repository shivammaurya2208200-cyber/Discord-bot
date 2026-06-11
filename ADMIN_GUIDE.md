# NOTEHUB Admin Guide

## Uploading Material

### Upload a file from Discord

```
/upload file:<attach PDF/DOCX/image> title:Unit 1 Notes subject:DBMS unit:Unit 1 type:Notes
```

The file is uploaded to Google Drive and a download link is automatically created.

### Add an existing link

```
/addlink url:https://drive.google.com/... title:Unit 2 PYQ subject:Operating System unit:Unit 2 type:Previous Year Paper
```

### Delete material

```
/delete-material id:abc123def456
```

The material ID is shown in search results.

## Managing Subject Aliases

If students search for a subject name the bot doesn't recognise, add an alias:

```
/add-alias subject:Database Management System alias:DBMS2
```

Now searching for "DBMS2" will return materials filed under "Database Management System".

You can also edit `data/subject-aliases.json` directly (restart bot after).

## Managing NOTEHUB Admins

Existing admins can make another user a NOTEHUB admin:

```text
/makeadmin user:@student-admin
```

This gives them access to upload, delete, add links, sync Drive, add aliases, and make other admins. The list is stored in `data/admin-users.json`.

## Restarting NOTEHUB

Admins can restart the bot:

```text
/restart
```

This works only when NOTEHUB is running under PM2, systemd, Docker, or a hosting service that automatically restarts stopped processes.

## Missing Material Requests

When a student asks for material that does not exist, NOTEHUB sends admins a private message with the requested subject, semester, unit, and type. Repeated requests for the same missing material are rate-limited to avoid spam.

## Manual Google Drive Upload

You can also upload files directly to the shared Google Drive folder. To make them searchable:

1. Upload the file to the Google Drive folder.
2. Use this folder structure when possible: `Semester / Subject / Unit / file.pdf`.
3. Wait for the automatic sync. It runs when the bot starts and then every 10 minutes.
4. To sync immediately, run `/sync-drive` in Discord.

Example:

```text
Study Materials/
  Semester 2/
    P&S/
      Unit 3/
        question-bank - Unit III.pdf
```

The bot reads semester, subject, and unit from the folder names. It guesses type from the filename, such as `notes`, `question bank`, `qb`, `solved question bank`, or `imps`.

## Backing Up Data

The bot stores data in two local files:

- `data/materials.json` — all material metadata
- `data/subject-aliases.json` — subject alias mappings

Back up these files regularly if running in production.
