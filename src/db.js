import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { dirname, resolve } from 'path';
import { nanoid } from 'nanoid';
import { normalizeMaterialType } from './material-types.js';

const DB_PATH = resolve('data/materials.json');

let materials = [];

/**
 * Load materials from the JSON file on disk.
 * Creates the file if it doesn't exist yet.
 */
export function loadDatabase() {
  const dir = dirname(DB_PATH);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  if (existsSync(DB_PATH)) {
    try {
      const raw = readFileSync(DB_PATH, 'utf-8');
      materials = JSON.parse(raw);
      console.log(`Loaded ${materials.length} material(s) from database.`);
    } catch {
      console.warn('Could not parse materials.json — starting with empty database.');
      materials = [];
    }
  } else {
    materials = [];
    saveDatabase();
    console.log('Created empty materials database.');
  }
}

/**
 * Persist the current materials array to disk.
 */
function saveDatabase() {
  const dir = dirname(DB_PATH);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(DB_PATH, JSON.stringify(materials, null, 2), 'utf-8');
}

/**
 * Add a new material record and persist.
 */
export function addMaterial(record) {
  const material = {
    id: nanoid(12),
    semester: record.semester || '',
    subject: record.subject,
    unit: record.unit || '',
    materialType: normalizeMaterialType(record.materialType),
    driveFileId: record.driveFileId || null,
    driveLink: record.driveLink || null,
    localPath: record.localPath || null,
    externalUrl: record.externalUrl || null,
    fileName: record.fileName || null,
    contentType: record.contentType || null,
    sizeBytes: record.sizeBytes || null,
    uploadedBy: record.uploadedBy,
    createdAt: new Date().toISOString()
  };

  materials.unshift(material);
  saveDatabase();
  return material;
}

/**
 * Delete a material record by ID. Returns the deleted record or null.
 */
export function deleteMaterialById(id) {
  const index = materials.findIndex((m) => m.id === id);
  if (index === -1) {
    return null;
  }

  const [removed] = materials.splice(index, 1);
  saveDatabase();
  return removed;
}

/**
 * Get all materials (newest first — they are already stored in that order).
 */
export function getAllMaterials() {
  return materials;
}

/**
 * Search materials by filter function. Returns up to `limit` results.
 */
export function findMaterials(filterFn, limit = 10) {
  const results = [];
  for (const m of materials) {
    if (filterFn(m)) {
      results.push(m);
      if (results.length >= limit) break;
    }
  }
  return results;
}

/**
 * Get distinct values for a given field, optionally filtered.
 */
export function getDistinctValues(field, filterFn = null) {
  const set = new Set();
  for (const m of materials) {
    if (filterFn && !filterFn(m)) continue;
    const value = m[field];
    if (value) set.add(value);
  }
  return [...set].sort((a, b) => a.localeCompare(b)).slice(0, 25);
}
