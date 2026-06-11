const MATERIAL_TYPES = new Map([
  ['notes', 'notes'],
  ['note', 'notes'],
  ['lecture notes', 'notes'],
  ['lecture note', 'notes'],
  ['question-bank', 'question-bank'],
  ['question bank', 'question-bank'],
  ['qb', 'question-bank'],
  ['solved-question-bank', 'solved-question-bank'],
  ['solved question bank', 'solved-question-bank'],
  ['solved qb', 'solved-question-bank'],
  ['imps', 'imps'],
  ['imp', 'imps'],
  ['important', 'imps'],
  ['important questions', 'imps']
]);

export const DEFAULT_MATERIAL_TYPE = 'notes';
export const VALID_MATERIAL_TYPES = new Set(['notes', 'question-bank', 'solved-question-bank', 'imps']);

export function normalizeMaterialType(value, fallback = DEFAULT_MATERIAL_TYPE) {
  const key = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[_–—-]+/g, '-')
    .replace(/\s+/g, ' ');

  if (!key) {
    return fallback;
  }

  const spacedKey = key.replace(/-/g, ' ');
  const normalized = MATERIAL_TYPES.get(key) || MATERIAL_TYPES.get(spacedKey);

  if (normalized) {
    return normalized;
  }

  return VALID_MATERIAL_TYPES.has(key) ? key : fallback;
}
