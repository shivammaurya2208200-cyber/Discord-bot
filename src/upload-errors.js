export class UploadValidationError extends Error {
  constructor(reason, hint) {
    super(reason);
    this.name = 'UploadValidationError';
    this.reason = reason;
    this.hint = hint;
  }
}

export function formatBytes(bytes) {
  const value = Number(bytes || 0);
  if (value >= 1024 * 1024) {
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (value >= 1024) {
    return `${(value / 1024).toFixed(1)} KB`;
  }
  return `${value} bytes`;
}

export function friendlyUploadError(error) {
  if (error instanceof UploadValidationError) {
    return {
      reason: error.reason,
      hint: error.hint || 'Please fix the file and try again.'
    };
  }

  const message = String(error?.message || error || '');
  const lower = message.toLowerCase();

  if (lower.includes('could not download discord attachment')) {
    return {
      reason: 'I could not download the file from Discord.',
      hint: 'Upload the file again and run the command immediately after attaching it.'
    };
  }

  if (lower.includes('failed to refresh google oauth token') || lower.includes('invalid_grant')) {
    return {
      reason: 'Google Drive login expired or the refresh token is invalid.',
      hint: 'Reconnect Google Drive credentials, then restart NOTEHUB.'
    };
  }

  if (lower.includes('403') || lower.includes('permission') || lower.includes('forbidden')) {
    return {
      reason: 'Google Drive permission denied.',
      hint: 'Share the Drive folder with the service account email, or check the OAuth account has access.'
    };
  }

  if (lower.includes('404') || lower.includes('not found')) {
    return {
      reason: 'Google Drive folder or file was not found.',
      hint: 'Check GOOGLE_DRIVE_FOLDER_ID and make sure the folder still exists.'
    };
  }

  if (lower.includes('quota') || lower.includes('storagequotaexceeded') || lower.includes('429')) {
    return {
      reason: 'Google Drive quota or rate limit was reached.',
      hint: 'Free up Drive storage, wait a few minutes, or use another Drive account.'
    };
  }

  if (lower.includes('400') || lower.includes('invalid')) {
    return {
      reason: 'Google Drive rejected the upload request.',
      hint: 'Rename the file using simple letters/numbers and try again. Example: DBMS-Unit-1-Notes.pdf'
    };
  }

  if (lower.includes('413') || lower.includes('too large') || lower.includes('file size')) {
    return {
      reason: 'The file is too large.',
      hint: 'Compress the PDF or upload it to Drive manually, then use /addlink.'
    };
  }

  if (lower.includes('500') || lower.includes('502') || lower.includes('503') || lower.includes('504')) {
    return {
      reason: 'Google Drive had a temporary server error.',
      hint: 'Try the upload again in a minute.'
    };
  }

  return {
    reason: 'Upload failed for an unknown reason.',
    hint: message ? `Technical detail: ${message.slice(0, 700)}` : 'Check the bot logs for details.'
  };
}

export function formatUploadFailure(error) {
  const { reason, hint } = friendlyUploadError(error);
  return `❌ Upload failed: **${reason}**\n${hint}`;
}
