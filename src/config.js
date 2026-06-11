import 'dotenv/config';

const required = [
  'DISCORD_TOKEN',
  'DISCORD_CLIENT_ID',
  'DISCORD_GUILD_ID',
  'GOOGLE_DRIVE_FOLDER_ID'
];

const missing = required.filter((key) => !process.env[key]);

const hasServiceAccount = !!process.env.GOOGLE_CREDENTIALS_PATH;
const hasServiceAccountJson = !!process.env.GOOGLE_CREDENTIALS_JSON;
const hasOAuth = !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN);

if (!hasServiceAccount && !hasServiceAccountJson && !hasOAuth) {
  missing.push('GOOGLE_CREDENTIALS_PATH or GOOGLE_CREDENTIALS_JSON (or GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REFRESH_TOKEN)');
}

if (missing.length > 0) {
  throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
}

let googleCredentials = null;
if (process.env.GOOGLE_CREDENTIALS_JSON) {
  try {
    googleCredentials = JSON.parse(process.env.GOOGLE_CREDENTIALS_JSON);
  } catch {
    throw new Error('GOOGLE_CREDENTIALS_JSON must contain valid JSON from your Google service account key file.');
  }
}

export const config = {
  discordToken: process.env.DISCORD_TOKEN,
  discordClientId: process.env.DISCORD_CLIENT_ID,
  discordGuildId: process.env.DISCORD_GUILD_ID,
  googleCredentialsPath: process.env.GOOGLE_CREDENTIALS_PATH || '',
  googleCredentials,
  googleDriveFolderId: process.env.GOOGLE_DRIVE_FOLDER_ID,
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  googleRefreshToken: process.env.GOOGLE_REFRESH_TOKEN || '',
  maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES || 0),
  adminUserIds: (process.env.ADMIN_USER_IDS || '')
    .split(',')
    .map((userId) => userId.trim())
    .filter(Boolean),
  adminRoleIds: (process.env.ADMIN_ROLE_IDS || '')
    .split(',')
    .map((roleId) => roleId.trim())
    .filter(Boolean),
  notehubChannelId: process.env.NOTEHUB_CHANNEL_ID || ''
};
