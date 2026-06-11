import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { config } from './config.js';

const ADMIN_USERS_PATH = resolve('data/admin-users.json');

const BUILT_IN_ADMIN_USER_IDS = new Set([
  '1212238909367390209',
  '1369885606259200101'
]);

let adminUserIds = new Set();

export function loadAdminUsers() {
  const dir = dirname(ADMIN_USERS_PATH);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  adminUserIds = new Set([
    ...BUILT_IN_ADMIN_USER_IDS,
    ...config.adminUserIds
  ]);

  if (!existsSync(ADMIN_USERS_PATH)) {
    saveAdminUsers();
    return;
  }

  try {
    const stored = JSON.parse(readFileSync(ADMIN_USERS_PATH, 'utf-8'));
    for (const userId of stored) {
      if (String(userId).trim()) {
        adminUserIds.add(String(userId).trim());
      }
    }
  } catch {
    console.warn('[admins] Could not parse admin-users.json; using built-in/env admins only.');
  }
}

function saveAdminUsers() {
  const dir = dirname(ADMIN_USERS_PATH);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(ADMIN_USERS_PATH, JSON.stringify([...adminUserIds].sort(), null, 2), 'utf-8');
}

export function addAdminUser(userId) {
  const cleanId = String(userId || '').trim();
  if (!/^\d{15,25}$/.test(cleanId)) {
    throw new Error('Invalid Discord user ID.');
  }
  adminUserIds.add(cleanId);
  saveAdminUsers();
  return cleanId;
}

export function isAdminUser(userId) {
  return adminUserIds.has(String(userId || '').trim());
}

export function getAdminUserIds() {
  return [...adminUserIds];
}
