const { getSettings } = require("@schemas/Guild");

/**
 * Get the configured moderator role ids for a guild
 * @param {object} settings
 * @returns {string[]}
 */
function getModRoles(settings) {
  return Array.isArray(settings?.mod_roles) ? settings.mod_roles : [];
}

/**
 * Check if a member has one of the configured moderator roles
 * @param {import("discord.js").GuildMember} member
 * @param {object} settings
 */
function hasModRole(member, settings) {
  if (!member) return false;
  const modRoles = getModRoles(settings);
  if (modRoles.length === 0) return false;
  const roles = member.roles?.cache;
  if (!roles) return false;
  return modRoles.some((roleId) => roles.has(roleId));
}

/**
 * Check if a member is allowed to use moderation commands through a mod role
 * @param {import("discord.js").GuildMember} member
 * @param {import("discord.js").Guild} guild
 */
async function canUseModerationCommand(member, guild) {
  if (!member || !guild) return false;
  try {
    const settings = await getSettings(guild);
    return hasModRole(member, settings);
  } catch {
    return false;
  }
}

module.exports = {
  getModRoles,
  hasModRole,
  canUseModerationCommand,
};
