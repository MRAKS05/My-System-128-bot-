/**
 * Shared safety rules for self-assignable roles
 */

/**
 * Validate a role object before it is added to a role panel
 * @param {import("discord.js").Guild} guild
 * @param {import("discord.js").Role} role
 * @returns {string|null}
 */
function validateRoleForPanel(guild, role) {
  if (!role || !guild) return "That role no longer exists.";
  if (role.id === guild.id || role.id === guild.roles?.everyone?.id) {
    return "The @everyone role cannot be self-assigned.";
  }
  if (role.managed) return "That role is managed by an integration or bot.";
  const bitfield = role.permissions?.bitfield;
  if (bitfield !== undefined && BigInt(bitfield) !== 0n) {
    return "That role has permissions — only permission-free roles can be self-assigned.";
  }
  const me = guild.members?.me;
  if (!me) return "I could not resolve my server member.";
  if (!me.permissions.has("ManageRoles")) return "I lack the ManageRoles permission.";
  if (role.position >= me.roles.highest.position) {
    return "That role is above my highest role — move my role higher first.";
  }
  return null;
}

/**
 * Resolve and validate a role id for a role panel
 * @param {import("discord.js").Guild} guild
 * @param {string} roleId
 */
async function resolveRoleForPanel(guild, roleId) {
  const role = guild.roles.cache.get(roleId) || (await guild.roles.fetch(roleId).catch(() => null));
  if (!role) return { role: null, error: "That role no longer exists." };
  const error = validateRoleForPanel(guild, role);
  if (error) return { role: null, error };
  return { role, error: null };
}

/**
 * Validate a list of role panel entries and split them into safe/unsafe
 * @param {import("discord.js").Guild} guild
 * @param {Array<{role_id:string}>} entries
 */
function validatePanelEntries(guild, entries) {
  const valid = [];
  const issues = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    const role = guild?.roles?.cache?.get(entry.role_id);
    const issue = validateRoleForPanel(guild, role);
    if (issue) {
      issues.push({
        role_id: entry.role_id,
        label: entry.label || role?.name || entry.role_id,
        issue,
        role: role || null,
      });
    } else {
      valid.push({ entry, role });
    }
  }
  return { valid, issues };
}

/**
 * Check whether the bot can manage roles at all
 * @param {import("discord.js").Guild} guild
 */
function canManageRoles(guild) {
  const me = guild?.members?.me;
  if (!me) return { ok: false, error: "I could not resolve my server member." };
  if (!me.permissions.has("ManageRoles")) {
    return { ok: false, error: "I lack the ManageRoles permission." };
  }
  if (me.roles.highest.position < 1) {
    return { ok: false, error: "My highest role is too low to create or assign roles." };
  }
  return { ok: true, error: null };
}

module.exports = {
  validateRoleForPanel,
  resolveRoleForPanel,
  validatePanelEntries,
  canManageRoles,
};
