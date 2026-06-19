import fs from 'fs';
import path from 'path';
import { uploadFileToDrive, deleteFileFromDrive } from './drive.js';
import { config } from './config.js';
import { normalizeMaterialType } from './material-types.js';
import { formatBytes, UploadValidationError } from './upload-errors.js';

// Ensure data/uploads directory exists
const UPLOADS_DIR = './data/uploads';
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function isGoogleDriveConfigured() {
  const hasOAuth = !!(config.googleClientId && config.googleClientSecret && config.googleRefreshToken);
  const hasServiceAccountJson = !!config.googleCredentials;
  const hasServiceAccountFile = !!(config.googleCredentialsPath && fs.existsSync(config.googleCredentialsPath));
  const hasServiceAccount = hasServiceAccountJson || hasServiceAccountFile;

  if (!hasOAuth && !hasServiceAccount) {
    console.warn('[storage] Neither Google OAuth credentials nor service account credentials file found.');
    return false;
  }
  if (!config.googleDriveFolderId || config.googleDriveFolderId.includes('your_google_drive_folder_id')) {
    console.warn('[storage] GOOGLE_DRIVE_FOLDER_ID is not set or is a placeholder.');
    return false;
  }
  return true;
}

/**
 * Download a Discord attachment and upload it to Google Drive (throws if Drive is configured but fails).
 * Returns { driveFileId, driveLink, localPath, fileName, contentType, sizeBytes }.
 */
export async function uploadDiscordAttachment(attachment, metadata) {
  validateAttachment(attachment);

  const response = await fetch(attachment.url);

  if (!response.ok) {
    throw new Error(`Could not download Discord attachment: ${response.status} ${response.statusText}`);
  }

  const body = Buffer.from(await response.arrayBuffer());
  const contentType = attachment.contentType || response.headers.get('content-type') || 'application/octet-stream';

  const safeAttachmentName = attachment.name.replace(/[^a-zA-Z0-9.-]/g, '_');
  const materialType = normalizeMaterialType(metadata.materialType);
  const driveFileName = [
    materialType,
    safeAttachmentName
  ].filter(Boolean).join(' — ');

  if (isGoogleDriveConfigured()) {
    // Drive IS configured — never silently fall back to local storage
    const { fileId, webViewLink } = await uploadFileToDrive(body, driveFileName, contentType, metadata);
    return {
      driveFileId: fileId,
      driveLink: webViewLink,
      localPath: null,
      fileName: attachment.name,
      contentType,
      sizeBytes: attachment.size
    };
  }

  // Fallback to local storage (only when Drive is NOT configured at all)
  console.warn('[storage] Google Drive not configured — saving locally.');
  const localFileName = `${Date.now()}-${safeAttachmentName}`;
  const localPath = path.join(UPLOADS_DIR, localFileName);
  fs.writeFileSync(localPath, body);

  return {
    driveFileId: null,
    driveLink: null,
    localPath,
    fileName: attachment.name,
    contentType,
    sizeBytes: attachment.size
  };
}

function validateAttachment(attachment) {
  const fileName = String(attachment?.name || '').trim();
  const fileSize = Number(attachment?.size || 0);

  if (!fileName) {
    throw new UploadValidationError(
      'File name is missing.',
      'Rename the file and upload it again.'
    );
  }

  if (fileName.length > 180) {
    throw new UploadValidationError(
      'File name is too long.',
      'Rename it to something shorter, like DBMS-Unit-1-Notes.pdf.'
    );
  }

  if (/[\u0000-\u001f/\\]/.test(fileName)) {
    throw new UploadValidationError(
      'File name has unsupported characters.',
      'Remove slashes, hidden control characters, or unusual symbols from the file name.'
    );
  }

  if (config.maxUploadBytes > 0 && fileSize > config.maxUploadBytes) {
    throw new UploadValidationError(
      `File is too large (${formatBytes(fileSize)}).`,
      `Maximum allowed by this bot is ${formatBytes(config.maxUploadBytes)}. Compress it or upload to Drive manually and use /addlink.`
    );
  }
}

/**
 * Remove a file from storage.
 */
export async function removeStoredFile(driveFileId, localPath) {
  if (driveFileId) {
    try {
      await deleteFileFromDrive(driveFileId);
    } catch (err) {
      console.error('Failed to delete from Google Drive:', err);
    }
  }
  if (localPath && fs.existsSync(localPath)) {
    try {
      fs.unlinkSync(localPath);
    } catch (err) {
      console.error('Failed to delete local file:', err);
    }
  }
}
