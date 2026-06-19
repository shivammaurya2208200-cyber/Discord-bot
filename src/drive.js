import { google } from 'googleapis';
import { config } from './config.js';
import { normalizeMaterialType } from './material-types.js';

let authClient = null;

/**
 * Lazily initialise and return a GoogleAuth client.
 */
async function getAuth() {
  if (authClient) return authClient;
  const auth = new google.auth.GoogleAuth({
    keyFile: config.googleCredentials ? undefined : config.googleCredentialsPath,
    credentials: config.googleCredentials || undefined,
    scopes: ['https://www.googleapis.com/auth/drive']
  });
  authClient = await auth.getClient();
  return authClient;
}

// ── Cached access token (avoids hitting OAuth on every request) ──
let _cachedToken = null;
let _tokenExpiresAt = 0;
let _tokenFetchPromise = null; // deduplicate concurrent refresh calls

/**
 * Gets a valid access token, cached for ~55 minutes.
 * Concurrent callers share a single in-flight refresh promise.
 */
async function getAccessToken() {
  const now = Date.now();

  // Return cached token if still valid (with 60-second safety buffer)
  if (_cachedToken && now < _tokenExpiresAt - 60_000) {
    return _cachedToken;
  }

  // Deduplicate: if a refresh is already in-flight, wait for it
  if (_tokenFetchPromise) return _tokenFetchPromise;

  _tokenFetchPromise = (async () => {
    try {
      const hasOAuth = !!(config.googleClientId && config.googleClientSecret && config.googleRefreshToken);
      const hasServiceAccount = !!(config.googleCredentials || config.googleCredentialsPath);
      if (hasOAuth) {
        try {
          const res = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              client_id: config.googleClientId,
              client_secret: config.googleClientSecret,
              refresh_token: config.googleRefreshToken,
              grant_type: 'refresh_token'
            })
          });
          if (!res.ok) {
            throw new Error(`Failed to refresh Google OAuth token (${res.status}): ${await res.text()}`);
          }
          const data = await res.json();
          _cachedToken = data.access_token;
          // expires_in is typically 3600s; cache for 55 minutes to be safe
          _tokenExpiresAt = Date.now() + (data.expires_in ?? 3600) * 1000;
          return _cachedToken;
        } catch (error) {
          _cachedToken = null;
          _tokenExpiresAt = 0;
          if (!hasServiceAccount) {
            throw error;
          }
          console.warn('[drive] OAuth refresh failed; falling back to service account credentials:', error.message);
        }
      }

      // Fallback: Service Account (googleapis library manages its own token cache)
      const auth = await getAuth();
      const tokenResponse = await auth.getAccessToken();
      const token = tokenResponse.token || tokenResponse;
      _cachedToken = token;
      _tokenExpiresAt = Date.now() + 55 * 60 * 1000; // assume 55-min lifetime
      return token;
    } finally {
      _tokenFetchPromise = null;
    }
  })();

  return _tokenFetchPromise;
}

/**
 * Find a folder under a parent ID by its name.
 */
async function findFolder(folderName, parentId, accessToken) {
  const q = `name = '${folderName.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and '${parentId}' in parents and trashed = false`;
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${accessToken}` }
    }
  );
  if (!res.ok) {
    throw new Error(`Failed to search folder '${folderName}' (${res.status}): ${await res.text()}`);
  }
  const data = await res.json();
  return data.files && data.files.length > 0 ? data.files[0].id : null;
}

/**
 * Create a folder under a parent ID.
 */
async function createFolder(folderName, parentId, accessToken) {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?supportsAllDrives=true`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentId]
      })
    }
  );
  if (!res.ok) {
    throw new Error(`Failed to create folder '${folderName}' (${res.status}): ${await res.text()}`);
  }
  const data = await res.json();
  return data.id;
}

/**
 * Get or create a folder by name under a parent ID.
 */
async function getOrCreateFolder(folderName, parentId, accessToken) {
  const existingId = await findFolder(folderName, parentId, accessToken);
  if (existingId) return existingId;
  return await createFolder(folderName, parentId, accessToken);
}

/**
 * Upload a buffer to Google Drive using the native fetch API (avoids node-fetch EPIPE).
 * Resolves/Creates the folder hierarchy (Semester -> Subject -> Unit) before uploading.
 * Returns { fileId, webViewLink }.
 */
export async function uploadFileToDrive(buffer, fileName, mimeType, metadata = {}) {
  const accessToken = await getAccessToken();

  // ── Find/Create nested folder hierarchy ──────────────────────────
  let currentParentId = config.googleDriveFolderId;

  // 1. Semester Folder
  if (metadata.semester) {
    let semName = metadata.semester.trim();
    if (/^\d+$/.test(semName)) {
      semName = `Semester ${semName}`;
    } else {
      semName = semName.charAt(0).toUpperCase() + semName.slice(1);
    }
    currentParentId = await getOrCreateFolder(semName, currentParentId, accessToken);
  }

  // 2. Subject Folder
  if (metadata.subject) {
    const { resolveSubject } = await import('./subject-aliases.js');
    const canonicalSubject = resolveSubject(metadata.subject) || metadata.subject;
    currentParentId = await getOrCreateFolder(canonicalSubject, currentParentId, accessToken);
  }

  // 3. Unit Folder
  if (metadata.unit) {
    let unitName = metadata.unit.trim();
    if (/^\d+$/.test(unitName)) {
      unitName = `Unit ${unitName}`;
    } else {
      unitName = unitName.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    }
    currentParentId = await getOrCreateFolder(unitName, currentParentId, accessToken);
  }

  // ── Step 1: Upload the file via multipart using native fetch ──────
  const boundary = `notehub_${Date.now()}`;

  const metadataPart = JSON.stringify({
    name: fileName,
    parents: [currentParentId]
  });

  // Build the multipart body manually as a Buffer
  const metaHeader = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataPart}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`
  );
  const metaFooter = Buffer.from(`\r\n--${boundary}--`);
  const body = Buffer.concat([metaHeader, buffer, metaFooter]);

  const uploadRes = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink&supportsAllDrives=true`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(body.length)
      },
      body
    }
  );

  if (!uploadRes.ok) {
    const text = await uploadRes.text();
    throw new Error(`Drive upload failed (${uploadRes.status}): ${text}`);
  }

  const data = await uploadRes.json();
  const fileId = data.id;

  // ── Step 2: Make the file publicly readable ───────────────────────
  const permRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}/permissions?supportsAllDrives=true`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ role: 'reader', type: 'anyone' })
    }
  );

  if (!permRes.ok) {
    console.warn('[drive] Could not set public permissions:', await permRes.text());
  }

  const webViewLink = data.webViewLink || `https://drive.google.com/file/d/${fileId}/view?usp=sharing`;
  return { fileId, webViewLink };
}

/**
 * Download a file from Google Drive by its ID.
 * Returns { buffer, mimeType, fileName } so it can be sent as a Discord attachment.
 * Fires metadata and content requests in parallel to minimise latency.
 */
export async function downloadFileFromDrive(fileId) {
  const accessToken = await getAccessToken();

  // Fire metadata fetch and content download simultaneously
  const [metaRes, dlRes] = await Promise.all([
    fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?fields=name,mimeType&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    ),
    fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    )
  ]);

  if (!metaRes.ok) {
    throw new Error(`Drive metadata fetch failed (${metaRes.status}): ${await metaRes.text()}`);
  }
  if (!dlRes.ok) {
    throw new Error(`Drive download failed (${dlRes.status}): ${await dlRes.text()}`);
  }

  // Read both responses in parallel too
  const [meta, arrayBuf] = await Promise.all([metaRes.json(), dlRes.arrayBuffer()]);
  const buffer = Buffer.from(arrayBuf);
  return { buffer, mimeType: meta.mimeType || 'application/octet-stream', fileName: meta.name || 'file' };
}

/**
 * Delete a file from Google Drive by its ID.
 */
export async function deleteFileFromDrive(fileId) {
  const accessToken = await getAccessToken();

  await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?supportsAllDrives=true`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` }
  });
}

/**
 * Get the web-viewable link for a file on Google Drive.
 */
export async function getFileViewLink(fileId) {
  const accessToken = await getAccessToken();

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?fields=webViewLink&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const data = await res.json();
  return data.webViewLink;
}

/**
 * Test Google Drive connection by listing files in the parent folder.
 */
export async function testDriveConnection() {
  const accessToken = await getAccessToken();
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q='${config.googleDriveFolderId}'+in+parents&pageSize=1&fields=files(id)&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${accessToken}` }
    }
  );
  if (!res.ok) {
    throw new Error(`Google Drive API error (${res.status}): ${await res.text()}`);
  }
}

/**
 * Check which of the given file IDs still exist on Google Drive and are not trashed.
 * Returns an array of existing IDs, or null if the check could not be completed
 * (callers must treat null as "unknown" — do NOT delete records on null).
 */
export async function validateFilesExist(fileIds) {
  if (!fileIds || fileIds.length === 0) return [];
  const accessToken = await getAccessToken();

  // Only validate IDs that look like real Drive IDs (alphanumeric + dash/underscore)
  const validIds = fileIds.filter((id) => id && /^[A-Za-z0-9_-]{10,}$/.test(id));
  if (validIds.length === 0) return [];

  const existingIds = [];
  let anyBatchFailed = false;

  // Try batch query first (fastest path)
  const chunkSize = 30;
  for (let i = 0; i < validIds.length; i += chunkSize) {
    const chunk = validIds.slice(i, i + chunkSize);
    const idParts = chunk.map((id) => `id = '${id.replace(/'/g, "\\'")}'`).join(' or ');
    const q = `(${idParts}) and trashed = false`;

    try {
      const res = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&supportsAllDrives=true&includeItemsFromAllDrives=true&pageSize=${chunkSize}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );

      if (!res.ok) {
        console.warn(`[drive] validateFilesExist batch failed (${res.status}) — falling back to individual checks.`);
        anyBatchFailed = true;

        // Fallback: check each file individually using get (more reliable for shared drives)
        for (const fileId of chunk) {
          try {
            const r = await fetch(
              `https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,trashed&supportsAllDrives=true`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (r.ok) {
              const d = await r.json();
              if (!d.trashed) existingIds.push(fileId);
            } else if (r.status !== 404) {
              // Non-404 error means we genuinely can't tell — treat as unknown
              console.warn(`[drive] individual check for ${fileId} failed (${r.status}) — skipping sync.`);
              return null;
            }
          } catch (err) {
            console.warn('[drive] individual check error:', err.message);
            return null;
          }
        }
        continue;
      }

      const data = await res.json();
      if (data.files) {
        for (const f of data.files) existingIds.push(f.id);
      }
    } catch (err) {
      console.warn('[drive] validateFilesExist error:', err.message);
      return null; // Network error — cannot determine, abort sync
    }
  }

  return existingIds;
}

async function listDriveChildren(parentId, accessToken, mimeTypeFilter = null) {
  let q = `'${parentId}' in parents and trashed = false`;
  if (mimeTypeFilter) {
    q += ` and mimeType = '${mimeTypeFilter}'`;
  }

  const files = [];
  let pageToken = null;

  do {
    const url = new URL('https://www.googleapis.com/drive/v3/files');
    url.searchParams.set('q', q);
    url.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType,size,webViewLink,createdTime)');
    url.searchParams.set('supportsAllDrives', 'true');
    url.searchParams.set('includeItemsFromAllDrives', 'true');
    url.searchParams.set('pageSize', '1000');
    if (pageToken) {
      url.searchParams.set('pageToken', pageToken);
    }

    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` }
    });

    if (!res.ok) {
      throw new Error(`Drive folder scan failed (${res.status}): ${await res.text()}`);
    }

    const data = await res.json();
    files.push(...(data.files || []));
    pageToken = data.nextPageToken || null;
  } while (pageToken);

  return files;
}

function normalizeSemester(folderName) {
  const text = String(folderName || '').trim();
  const match = text.match(/(?:semester|sem)\s*(\w+)/i) || text.match(/^(\d+)$/);
  return match ? match[1] : text;
}

function normalizeUnit(folderName) {
  const text = String(folderName || '').trim();
  const match = text.match(/(?:unit|module)\s*(\w+)/i) || text.match(/^(\d+)$/);
  return match ? match[1] : text;
}

function inferMaterialType(fileName) {
  const name = String(fileName || '');
  if (/solved\s*[-_— ]?\s*question\s*[-_— ]?\s*bank|solved\s*qb/i.test(name)) {
    return 'solved-question-bank';
  }
  if (/question\s*[-_— ]?\s*bank|\bqb\b|pyq|previous\s*year/i.test(name)) {
    return 'question-bank';
  }
  if (/\bimps?\b|important/i.test(name)) {
    return 'imps';
  }
  return normalizeMaterialType(name.includes('—') ? name.split('—')[0] : 'notes');
}

function cleanFileName(fileName) {
  return String(fileName || 'material')
    .replace(/^(notes?|question-bank|solved-question-bank|imps|question bank|solved question bank|qb)\s*[—-]\s*/i, '')
    .trim() || fileName;
}

function driveFileToMaterial(file, metadata) {
  return {
    semester: metadata.semester || '',
    subject: metadata.subject || '',
    unit: metadata.unit || '',
    materialType: inferMaterialType(file.name),
    driveFileId: file.id,
    driveLink: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
    externalUrl: null,
    fileName: cleanFileName(file.name),
    contentType: file.mimeType || null,
    sizeBytes: file.size ? Number(file.size) : null,
    uploadedBy: 'google-drive-sync',
    createdAt: file.createdTime || new Date().toISOString()
  };
}

/**
 * Scan the configured Google Drive folder and return searchable material records.
 * Expected folder shape: root / semester / subject / unit / files, with graceful
 * fallback for files placed at higher levels.
 */
export async function listDriveMaterials() {
  const accessToken = await getAccessToken();
  const rootId = config.googleDriveFolderId;
  const materials = [];

  const rootChildren = await listDriveChildren(rootId, accessToken);
  const rootFolders = rootChildren.filter((item) => item.mimeType === 'application/vnd.google-apps.folder');
  const rootFiles = rootChildren.filter((item) => item.mimeType !== 'application/vnd.google-apps.folder');

  for (const file of rootFiles) {
    materials.push(driveFileToMaterial(file, { semester: '', subject: '', unit: '' }));
  }

  for (const semesterFolder of rootFolders) {
    const semester = normalizeSemester(semesterFolder.name);
    const semesterChildren = await listDriveChildren(semesterFolder.id, accessToken);
    const subjectFolders = semesterChildren.filter((item) => item.mimeType === 'application/vnd.google-apps.folder');
    const semesterFiles = semesterChildren.filter((item) => item.mimeType !== 'application/vnd.google-apps.folder');

    for (const file of semesterFiles) {
      materials.push(driveFileToMaterial(file, { semester, subject: semesterFolder.name, unit: '' }));
    }

    for (const subjectFolder of subjectFolders) {
      const subject = subjectFolder.name;
      const subjectChildren = await listDriveChildren(subjectFolder.id, accessToken);
      const unitFolders = subjectChildren.filter((item) => item.mimeType === 'application/vnd.google-apps.folder');
      const subjectFiles = subjectChildren.filter((item) => item.mimeType !== 'application/vnd.google-apps.folder');

      for (const file of subjectFiles) {
        materials.push(driveFileToMaterial(file, { semester, subject, unit: '' }));
      }

      for (const unitFolder of unitFolders) {
        const unit = normalizeUnit(unitFolder.name);
        const unitFiles = (await listDriveChildren(unitFolder.id, accessToken))
          .filter((item) => item.mimeType !== 'application/vnd.google-apps.folder');

        for (const file of unitFiles) {
          materials.push(driveFileToMaterial(file, { semester, subject, unit }));
        }
      }
    }
  }

  return materials;
}
