/**
 * cleanup-drive.js
 * One-time script: lists every file directly in the root Drive folder
 * and deletes them all so we can start fresh with the hierarchy system.
 *
 * Usage: node scripts/cleanup-drive.js
 */
import 'dotenv/config';

const FOLDER_ID = process.env.GOOGLE_DRIVE_FOLDER_ID;
const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const REFRESH_TOKEN = process.env.GOOGLE_REFRESH_TOKEN;

async function getAccessToken() {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      refresh_token: REFRESH_TOKEN,
      grant_type: 'refresh_token'
    })
  });
  if (!res.ok) throw new Error(`Token refresh failed: ${await res.text()}`);
  const data = await res.json();
  return data.access_token;
}

async function listAllInFolder(folderId, token, depth = 0) {
  const prefix = '  '.repeat(depth);
  const q = `'${folderId}' in parents and trashed = false`;
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType)&supportsAllDrives=true&includeItemsFromAllDrives=true&pageSize=1000`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) throw new Error(`List failed: ${await res.text()}`);
  const data = await res.json();
  return data.files || [];
}

async function deleteItem(id, name, token) {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${id}?supportsAllDrives=true`,
    { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
  );
  if (res.status === 204 || res.status === 200) {
    console.log(`  ✅ Deleted: ${name} (${id})`);
  } else {
    const text = await res.text();
    console.warn(`  ⚠️  Could not delete ${name} (${id}): ${text}`);
  }
}

async function main() {
  console.log('🔑 Getting access token...');
  const token = await getAccessToken();

  console.log(`\n📂 Scanning root folder: ${FOLDER_ID}\n`);
  const items = await listAllInFolder(FOLDER_ID, token);

  if (items.length === 0) {
    console.log('✨ Root folder is already empty — nothing to delete.');
    return;
  }

  console.log(`Found ${items.length} item(s) in root folder:\n`);
  for (const item of items) {
    const type = item.mimeType === 'application/vnd.google-apps.folder' ? '📁 Folder' : '📄 File';
    console.log(`  ${type} — ${item.name} (${item.id})`);
  }

  console.log('\n🗑️  Deleting all items...\n');
  for (const item of items) {
    await deleteItem(item.id, item.name, token);
  }

  console.log('\n✅ Cleanup complete! Drive root folder is now empty.');
  console.log('   Upload new files via /upload and they will be organized automatically.');
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
