import { addMaterial, deleteMaterialById, findMaterials, getDistinctValues } from './db.js';
import { normalizeMaterialType } from './material-types.js';
import { subjectMatches } from './subject-aliases.js';

const RESULT_LIMIT = 50;

function normalize(value) {
  return String(value || '').trim();
}

function normalizeSemester(value) {
  return normalize(value).toLowerCase().replace(/semester\s*/i, '').replace(/sem\s*/i, '').trim();
}

function fuzzyIncludes(a, b) {
  const left = normalize(a).toLowerCase();
  const right = normalize(b).toLowerCase();
  return left && right && (left.includes(right) || right.includes(left));
}

/**
 * Create a new material record in the local database.
 */
export function createMaterial(material) {
  return addMaterial({
    semester: normalize(material.semester),
    subject: normalize(material.subject),
    unit: normalize(material.unit) || '',
    materialType: normalizeMaterialType(material.materialType),
    driveFileId: material.driveFileId || null,
    driveLink: material.driveLink || null,
    localPath: material.localPath || null,
    externalUrl: material.externalUrl || null,
    fileName: material.fileName || null,
    contentType: material.contentType || null,
    sizeBytes: material.sizeBytes || null,
    uploadedBy: material.uploadedBy
  });
}

/**
 * Delete a material by ID. Throws if not found.
 */
export function deleteMaterial(id) {
  const removed = deleteMaterialById(id);
  if (!removed) {
    throw new Error(`Material with ID "${id}" not found.`);
  }
  return removed;
}

/**
 * Search materials by subject (with alias matching) and unit.
 */
export function searchMaterials({ subject, unit, type, semester }) {
  return findMaterials((m) => {
    // Subject matching (uses alias resolution)
    if (normalize(subject) && !subjectMatches(m.subject, subject)) {
      return false;
    }

    // Semester matching (fuzzy: "3" matches "Semester 3", "sem 3", etc.)
    if (normalize(semester)) {
      const needle = normalizeSemester(semester);
      const hay = normalizeSemester(m.semester);
      if (!hay.includes(needle) && !needle.includes(hay)) {
        return false;
      }
    }

    // Unit matching (simple case-insensitive contains)
    if (normalize(unit)) {
      const needle = normalize(unit).toLowerCase();
      const hay = (m.unit || '').toLowerCase();
      if (!hay.includes(needle) && !needle.includes(hay)) {
        return false;
      }
    }

    // Material type matching (exact match)
    if (normalize(type)) {
      const needle = normalizeMaterialType(type, '');
      const hay = normalizeMaterialType(m.materialType, '');
      if (hay !== needle) {
        return false;
      }
    }

    return true;
  }, RESULT_LIMIT);
}

/**
 * Suggest same-unit material when the exact requested type is missing.
 * Never suggests material from another unit.
 */
export function suggestAlternatives({ subject, unit, type, semester }, limit = 5) {
  const requestedType = normalizeMaterialType(type, '');
  const requestedUnit = normalize(unit);
  const requestedSemester = normalizeSemester(semester);

  if (!requestedUnit) {
    return [];
  }

  const scored = findMaterials((m) => {
    if (normalize(subject) && !subjectMatches(m.subject, subject)) {
      return false;
    }
    if (!fuzzyIncludes(m.unit, requestedUnit)) {
      return false;
    }
    if (normalize(semester)) {
      const needle = requestedSemester;
      const hay = normalizeSemester(m.semester);
      if (!hay.includes(needle) && !needle.includes(hay)) {
        return false;
      }
    }
    return true;
  }, 200).map((m) => {
    let score = 0;
    const materialType = normalizeMaterialType(m.materialType, '');
    const sameType = requestedType && materialType === requestedType;

    if (normalize(subject) && subjectMatches(m.subject, subject)) score += 100;
    if (requestedSemester && normalizeSemester(m.semester) === requestedSemester) score += 30;

    // If the exact type is missing, same subject/unit with another type is useful.
    if (requestedType && !sameType) score += 22;
    if (sameType) score += 15;
    if (normalize(m.unit)) score += 3;

    return { material: m, score };
  });

  const primary = scored
    .sort((a, b) => b.score - a.score)
    .map((item) => item.material)
    .slice(0, limit);

  if (primary.length > 0) {
    return primary;
  }

  return [];
}

/**
 * Get distinct values for a given field.
 */
export function listDistinct(field, filters = {}) {
  const filterFn = filters.subject
    ? (m) => subjectMatches(m.subject, filters.subject)
    : null;

  return getDistinctValues(field, filterFn);
}

/**
 * Format a material record for display in a Discord embed.
 */
export function materialToResultLine(material, index) {
  const url = material.externalUrl || material.driveLink;
  const unit = material.unit ? ` | Unit: ${material.unit}` : '';
  const semester = material.semester ? `Sem: ${material.semester} | ` : '';

  const linkText = url
    ? (url.startsWith('http') ? `[📥 Open material](${url})` : url)
    : (material.localPath ? '📁 Local file (attached below)' : 'No link available');

  return [
    `**${index + 1}. ${material.subject}${unit}**`,
    `${semester}Type: ${material.materialType}`,
    linkText,
    `ID: \`${material.id}\``
  ].join('\n');
}
