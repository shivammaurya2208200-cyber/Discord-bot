import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { dirname, resolve } from 'path';

const ALIASES_PATH = resolve('data/subject-aliases.json');

// canonical → [alias1, alias2, ...]
let aliasMap = {};

/**
 * Load aliases from the JSON file.
 */
export function loadAliases() {
  if (existsSync(ALIASES_PATH)) {
    try {
      const raw = readFileSync(ALIASES_PATH, 'utf-8');
      aliasMap = JSON.parse(raw);
      const count = Object.keys(aliasMap).length;
      console.log(`Loaded aliases for ${count} subject(s).`);
    } catch {
      console.warn('Could not parse subject-aliases.json — starting with empty alias map.');
      aliasMap = {};
    }
  } else {
    aliasMap = {};
    saveAliases();
  }
}

function saveAliases() {
  const dir = dirname(ALIASES_PATH);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(ALIASES_PATH, JSON.stringify(aliasMap, null, 2), 'utf-8');
}

/**
 * Compute a simple Levenshtein distance between two strings.
 */
function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }

  return dp[m][n];
}

/**
 * Build a flat lookup: lowered name/alias → canonical name.
 */
function buildLookup() {
  const lookup = {};
  for (const [canonical, aliases] of Object.entries(aliasMap)) {
    lookup[canonical.toLowerCase()] = canonical;
    for (const alias of aliases) {
      lookup[alias.toLowerCase()] = canonical;
    }
  }
  return lookup;
}

/**
 * Resolve a user input to its canonical subject name.
 * 1. Exact match (case-insensitive) against canonical names and aliases.
 * 2. Substring containment (the input is contained within a name, or vice-versa).
 * 3. Fuzzy match using Levenshtein distance (for typos).
 * Returns the canonical name, or the original input if no match found.
 */
export function resolveSubject(input) {
  if (!input) return '';
  const needle = input.trim().toLowerCase();
  if (!needle) return '';

  const lookup = buildLookup();

  // 1. Exact match
  if (lookup[needle]) {
    return lookup[needle];
  }

  // 2. Substring containment
  for (const [key, canonical] of Object.entries(lookup)) {
    if (key.includes(needle) || needle.includes(key)) {
      return canonical;
    }
  }

  // 3. Fuzzy match — only for inputs of 3+ characters
  if (needle.length >= 3) {
    let bestMatch = null;
    let bestDistance = Infinity;
    const maxAllowed = Math.max(2, Math.floor(needle.length * 0.35));

    for (const [key, canonical] of Object.entries(lookup)) {
      const dist = levenshtein(needle, key);
      if (dist < bestDistance && dist <= maxAllowed) {
        bestDistance = dist;
        bestMatch = canonical;
      }
    }

    if (bestMatch) {
      return bestMatch;
    }
  }

  // No match found — return original input as-is
  return input.trim();
}

/**
 * Check if a material's subject matches a search input.
 * Resolves the input to canonical form and checks if the material's subject
 * matches either the canonical name or any of its aliases.
 */
export function subjectMatches(materialSubject, searchInput) {
  if (!searchInput || !materialSubject) return true;

  const inputCanonical = resolveSubject(searchInput);
  const materialCanonical = resolveSubject(materialSubject);

  return inputCanonical.toLowerCase() === materialCanonical.toLowerCase();
}

/**
 * Get all known canonical subject names.
 */
export function getAllCanonicalSubjects() {
  return Object.keys(aliasMap).sort((a, b) => a.localeCompare(b));
}

/**
 * Get all aliases for a given canonical name (or resolved input).
 */
export function getAliasesFor(input) {
  const canonical = resolveSubject(input);
  return aliasMap[canonical] || [];
}

/**
 * Add a new alias for a subject. Creates the canonical entry if needed.
 */
export function addAlias(canonicalOrInput, newAlias) {
  const canonical = resolveSubject(canonicalOrInput);

  if (!aliasMap[canonical]) {
    aliasMap[canonical] = [];
  }

  const lower = newAlias.trim().toLowerCase();
  const exists = aliasMap[canonical].some((a) => a.toLowerCase() === lower);

  if (!exists) {
    aliasMap[canonical].push(newAlias.trim());
    saveAliases();
  }

  return canonical;
}

/**
 * Get autocomplete suggestions for subject input.
 * Returns matching canonical names and aliases based on partial input.
 */
export function getSubjectSuggestions(partial) {
  const needle = (partial || '').toLowerCase();
  const suggestions = new Set();

  for (const [canonical, aliases] of Object.entries(aliasMap)) {
    if (canonical.toLowerCase().includes(needle)) {
      suggestions.add(canonical);
    }
    for (const alias of aliases) {
      if (alias.toLowerCase().includes(needle)) {
        suggestions.add(`${alias} → ${canonical}`);
      }
    }
  }

  return [...suggestions].slice(0, 25).map((s) => ({ name: s, value: s.split(' → ')[0] }));
}

/**
 * Parses a natural language message query into a structured object representing intent and criteria.
 * Recognizes intents: 'subjects' (show subjects) or 'find' (search material).
 * Extracts:
 * - unit: Module/Unit number (e.g. Unit 1, Module 3)
 * - materialType: standard material type keys (notes, question-bank, solved-question-bank, previous-year-paper, assignment)
 * - subject: Subject name (using known subjects, aliases, or fallback token cleaning)
 */
export function parseNaturalLanguageQuery(text, knownSubjects = []) {
  let cleanText = text.toLowerCase().trim();

  // 1. Detect subjects listing intent
  const subjectsIntents = [
    /\bsubjects\b/i,
    /\bshow\s+subjects\b/i,
    /\blist\s+subjects\b/i,
    /\bwhat\s+subjects\b/i,
    /\bavailable\s+subjects\b/i,
    /\bcourses\b/i
  ];
  let isSubjectsIntent = false;
  for (const regex of subjectsIntents) {
    if (regex.test(cleanText)) {
      isSubjectsIntent = true;
      break;
    }
  }

  if (isSubjectsIntent) {
    return { intent: 'subjects' };
  }

  // 2. Extract Unit
  let unit = '';
  const unitPatterns = [
    /unit\s+(\d+|[ivxldcm]+)/gi,
    /module\s+(\d+|[ivxldcm]+)/gi,
    /unit-(\d+|[ivxldcm]+)/gi,
    /\bu(\d+|[ivxldcm]+)\b/gi
  ];

  for (const pattern of unitPatterns) {
    const match = pattern.exec(cleanText);
    if (match) {
      unit = `Unit ${match[1].toUpperCase()}`;
      cleanText = cleanText.replace(pattern, ' ');
      break;
    }
  }

  // 3. Extract Material Type
  let materialType = '';
  const typeMappings = [
    { type: 'solved-question-bank', patterns: [/solved\s+question\s+bank/g, /solved\s+qb/g, /solved\s+papers?/g] },
    { type: 'question-bank', patterns: [/question\s+bank/g, /\bqb\b/g] },
    { type: 'previous-year-paper', patterns: [/previous\s+year\s+papers?/g, /\bpyqs?\b/g, /past\s+papers?/g, /exam\s+papers?/g, /\bpapers?\b/g] },
    { type: 'assignment', patterns: [/assignments?/g, /homeworks?/g] },
    { type: 'notes', patterns: [/\bnotes?\b/g, /lecture\s+notes?/g] }
  ];

  for (const mapping of typeMappings) {
    let matched = false;
    for (const pattern of mapping.patterns) {
      if (pattern.test(cleanText)) {
        materialType = mapping.type;
        cleanText = cleanText.replace(pattern, ' ');
        matched = true;
        break;
      }
    }
    if (matched) break;
  }

  // 4. Extract Subject
  // We check if any known subject or alias is mentioned in the cleanText.
  let allSubjectsAndAliases = [...knownSubjects];
  for (const [canonical, aliases] of Object.entries(aliasMap)) {
    if (!allSubjectsAndAliases.includes(canonical)) {
      allSubjectsAndAliases.push(canonical);
    }
    for (const alias of aliases) {
      if (!allSubjectsAndAliases.includes(alias)) {
        allSubjectsAndAliases.push(alias);
      }
    }
  }

  // Sort by length descending so that longer subject names are matched first
  allSubjectsAndAliases.sort((a, b) => b.length - a.length);

  let detectedSubject = '';
  for (const subj of allSubjectsAndAliases) {
    if (!subj || subj.length < 2) continue;
    // Match the subject as a word/phrase
    const escaped = subj.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'i');
    if (regex.test(cleanText)) {
      detectedSubject = subj;
      // Remove it from the text
      cleanText = cleanText.replace(regex, ' ');
      break;
    }
  }

  // Fallback: If no known subject matches, remove common filler words and use the rest
  if (!detectedSubject) {
    const fillerWords = [
      'find', 'search', 'get', 'need', 'want', 'show', 'list', 'give', 'me', 'please', 
      'can', 'you', 'for', 'a', 'an', 'the', 'of', 'in', 'on', 'with', 'about', 'to', 'have',
      'i', "i'm", 'im', 'we', 'any', 'some', 'hey', 'hello', 'hi', 'bot', 'do'
    ];

    // Replace non-alphanumeric (except spaces/hyphens) with spaces
    let fallbackText = cleanText.replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
    let words = fallbackText.split(/\s+/);
    words = words.filter(w => w && !fillerWords.includes(w));
    detectedSubject = words.join(' ');
  }

  // Final clean up and trimming
  detectedSubject = detectedSubject.trim().replace(/\s+/g, ' ');

  // Capitalize first letter of each word
  if (detectedSubject) {
    detectedSubject = detectedSubject
      .split(' ')
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }

  return {
    intent: 'find',
    subject: detectedSubject,
    unit,
    materialType
  };
}
