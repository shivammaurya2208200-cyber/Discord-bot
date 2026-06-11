/**
 * rebuild-db-from-drive.js
 *
 * Scans the Google Drive folder hierarchy and rebuilds data/materials.json
 * from whatever files are currently stored on Drive.
 *
 * Folder structure expected:
 *   ROOT_FOLDER/
 *     Semester X/
 *       Subject Name/
 *         Unit N/
 *           <materialType> — <filename>.<ext>
 *         <materialType> — <filename>.<ext>    ← files directly under subject
 *       <materialType> — <filename>.<ext>      ← files directly under semester
 *
 * Run: node scripts/rebuild-db-from-drive.js
 */

import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { nanoid } from 'nanoid';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DB_PATH = path.join(ROOT, 'data', 'materials.json');

// ── Auth ─────────────────────────────────────────────────────────

async function getAccessToken() {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } = process.env;
  if (GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && GOOGLE_REFRESH_TOKEN) {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        refresh_token: GOOGLE_REFRESH_TOKEN,
        grant_type: 'refresh_token'
      })
    });
    if (!res.ok) throw new Error(`Token refresh failed: ${await res.text()}`);
    const data = await res.json();
    return data.access_token;
  }
  throw new Error('No OAuth credentials found in .env (need GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN)');
}

// ── Drive helpers ─────────────────────────────────────────────────

async function listChildren(parentId, accessToken, mimeTypeFilter = null) {
  let q = `'${parentId}' in parents and trashed = false`;
  if (mimeTypeFilter) q += ` and mimeType = '${mimeTypeFilter}'`;

  let allFiles = [];
  let pageToken = null;

  do {
    const url = new URL('https://www.googleapis.com/drive/v3/files');
    url.searchParams.set('q', q);
    url.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType,size,webViewLink)');
    url.searchParams.set('supportsAllDrives', 'true');
    url.searchParams.set('includeItemsFromAllDrives', 'true');
    url.searchParams.set('pageSize', '1000');
    if (pageToken) url.searchParams.set('pageToken', pageToken);

    const res = await fetch(url.toString(), { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) throw new Error(`Drive list failed: ${await res.text()}`);
    const data = await res.json();
    allFiles = allFiles.concat(data.files || []);
    pageToken = data.nextPageToken || null;
  } while (pageToken);

  return allFiles;
}

function listFolders(parentId, token) {
  return listChildren(parentId, token, 'application/vnd.google-apps.folder');
}

function listFiles(parentId, token) {
  return listChildren(parentId, token, null).then(items =>
    items.filter(f => f.mimeType !== 'application/vnd.google-apps.folder')
  );
}

// ── Material type inference from filename ─────────────────────────

const TYPE_PATTERNS = [
  { re: /solved.?question.?bank/i, type: 'solved-question-bank' },
  { re: /question.?bank/i,         type: 'question-bank' },
  { re: /\bimps?\b/i,              type: 'imps' },
  { re: /\bnotes?\b/i,             type: 'notes' },
  { re: /\bpyq\b/i,                type: 'question-bank' },
  { re: /\bsyllabus\b/i,           type: 'syllabus' },
];

function inferMaterialType(name) {
  for (const { re, type } of TYPE_PATTERNS) {
    if (re.test(name)) return type;
  }
  return 'notes'; // default
}

// ── Semester normalisation ────────────────────────────────────────

function normaliseSemester(folderName) {
  // "Semester 3" → "3", "Sem 5" → "5", "3" → "3"
  const m = folderName.match(/(?:semester|sem)\s*(\w+)/i) || folderName.match(/^(\d+)$/);
  return m ? m[1] : folderName;
}

// ── Main scan ─────────────────────────────────────────────────────

async function scan() {
  const rootFolderId = process.env.GOOGLE_DRIVE_FOLDER_ID;
  if (!rootFolderId) throw new Error('GOOGLE_DRIVE_FOLDER_ID not set in .env');

  console.log('🔑 Authenticating with Google...');
  const token = await getAccessToken();

  console.log(`📂 Scanning root folder: ${rootFolderId}`);
  const materials = [];

  // Level 1: Semester folders (or files directly in root)
  const [semFolders, rootFiles] = await Promise.all([
    listFolders(rootFolderId, token),
    listFiles(rootFolderId, token)
  ]);

  // Files directly in root (no semester/subject/unit)
  for (const f of rootFiles) {
    materials.push(makeMaterial(f, { semester: '', subject: '', unit: '' }));
    console.log(`  📄 [root] ${f.name}`);
  }

  for (const semFolder of semFolders) {
    const semester = normaliseSemester(semFolder.name);
    console.log(`\n📁 Semester: ${semFolder.name} → "${semester}"`);

    // Level 2: Subject folders (or files directly in semester)
    const [subjFolders, semFiles] = await Promise.all([
      listFolders(semFolder.id, token),
      listFiles(semFolder.id, token)
    ]);

    for (const f of semFiles) {
      materials.push(makeMaterial(f, { semester, subject: '', unit: '' }));
      console.log(`    📄 [no subject] ${f.name}`);
    }

    for (const subjFolder of subjFolders) {
      const subject = subjFolder.name;
      console.log(`  📁 Subject: ${subject}`);

      // Level 3: Unit folders (or files directly in subject)
      const [unitFolders, subjFiles] = await Promise.all([
        listFolders(subjFolder.id, token),
        listFiles(subjFolder.id, token)
      ]);

      for (const f of subjFiles) {
        materials.push(makeMaterial(f, { semester, subject, unit: '' }));
        console.log(`      📄 [no unit] ${f.name}`);
      }

      for (const unitFolder of unitFolders) {
        const unit = unitFolder.name;
        console.log(`    📁 Unit: ${unit}`);

        const unitFiles = await listFiles(unitFolder.id, token);
        for (const f of unitFiles) {
          materials.push(makeMaterial(f, { semester, subject, unit }));
          console.log(`        📄 ${f.name}`);
        }
      }
    }
  }

  return materials;
}

function makeMaterial(driveFile, { semester, subject, unit }) {
  const materialType = inferMaterialType(driveFile.name);
  // Strip the "materialType — " prefix from the stored filename if present
  const cleanFileName = driveFile.name.replace(/^[\w-]+ — /, '').trim() || driveFile.name;

  return {
    id: nanoid(12),
    semester,
    subject,
    unit,
    materialType,
    driveFileId: driveFile.id,
    driveLink: driveFile.webViewLink || `https://drive.google.com/file/d/${driveFile.id}/view`,
    externalUrl: null,
    fileName: cleanFileName,
    contentType: null,
    sizeBytes: driveFile.size ? parseInt(driveFile.size) : null,
    uploadedBy: 'rebuild-db-from-drive script',
    createdAt: new Date().toISOString()
  };
}

// ── Entry point ───────────────────────────────────────────────────

(async () => {
  try {
    const materials = await scan();

    // Back up existing DB if it has data
    if (fs.existsSync(DB_PATH)) {
      const existing = JSON.parse(fs.readFileSync(DB_PATH, 'utf-8'));
      if (existing.length > 0) {
        const backup = DB_PATH.replace('.json', `.backup-${Date.now()}.json`);
        fs.copyFileSync(DB_PATH, backup);
        console.log(`\n⚠️  Backed up existing database to: ${path.basename(backup)}`);
      }
    }

    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    fs.writeFileSync(DB_PATH, JSON.stringify(materials, null, 2), 'utf-8');

    console.log(`\n✅ Rebuilt database with ${materials.length} material(s).`);
    console.log(`📝 Saved to: ${DB_PATH}`);

    if (materials.length > 0) {
      console.log('\n⚠️  IMPORTANT: Review the subjects/units in the rebuilt database.');
      console.log('   If any subject names look wrong, use /add-alias to fix them.');
    }
  } catch (err) {
    console.error('\n❌ Rebuild failed:', err.message);
    process.exit(1);
  }
})();
