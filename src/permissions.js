import { PermissionFlagsBits } from 'discord.js';
import { config } from './config.js';
import { isAdminUser } from './admins.js';

export function canManageMaterials(member) {
  if (!member) {
    return false;
  }

  const userId = member.id || member.user?.id;
  if (isAdminUser(userId)) {
    return true;
  }

  if (member.permissions?.has(PermissionFlagsBits.Administrator)) {
    return true;
  }

  if (member.roles?.cache) {
    return config.adminRoleIds.some((roleId) => member.roles.cache.has(roleId));
  }

  return false;
}
