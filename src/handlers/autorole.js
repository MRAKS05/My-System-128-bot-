const { error } = require("@helpers/Logger");

const CONDITIONS = ["ALL", "HUMAN", "BOT", "BOOSTER"];

/**
 * Return all configured autorole rules, including the legacy single `autorole` field
 * @param {object} settings
 * @returns {Array<{role_id:string, condition:string, enabled:boolean, legacy?:boolean}>}
 */
function getAutoroleRules(settings) {
  const rules = Array.isArray(settings?.autoroles)
    ? settings.autoroles.map((r) => {
        const obj = typeof r?.toObject === "function" ? r.toObject() : r || {};
        return {
          role_id: obj.role_id,
          condition: obj.condition || "ALL",
          enabled: obj.enabled !== false,
        };
      })
    : [];
  if (settings?.autorole && !rules.some((r) => r.role_id === settings.autorole)) {
    rules.push({ role_id: settings.autorole, condition: "ALL", enabled: true, legacy: true });
  }
  return rules;
}

/**
 * Check whether a member satisfies an autorole condition
 * @param {import("discord.js").GuildMember} member
 * @param {string} condition
 */
function matchesCondition(member, condition) {
  switch (String(condition || "ALL").toUpperCase()) {
    case "HUMAN":
      return !member.user.bot;
    case "BOT":
      return member.user.bot;
    case "BOOSTER":
      return Boolean(member.boosted);
    case "ALL":
    default:
      return true;
  }
}

/**
 * Add a role if the bot is allowed to manage it
 * @param {import("discord.js").GuildMember} member
 * @param {import("discord.js").Role} role
 */
async function safeAddRole(member, role) {
  const me = member.guild.members.me;
  if (!me || !role) return false;
  if (!me.permissions.has("ManageRoles")) return false;
  if (role.id === member.guild.id || role.managed) return false;
  if (role.position >= me.roles.highest.position) return false;
  if (member.roles.cache.has(role.id)) return false;
  try {
    await member.roles.add(role, "Autorole");
    return true;
  } catch (ex) {
    error("autoroleHandler.add", ex);
    return false;
  }
}

/**
 * Remove a role if the bot is allowed to manage it
 * @param {import("discord.js").GuildMember} member
 * @param {import("discord.js").Role} role
 */
async function safeRemoveRole(member, role) {
  const me = member.guild.members.me;
  if (!me || !role) return false;
  if (!me.permissions.has("ManageRoles")) return false;
  if (role.position >= me.roles.highest.position) return false;
  if (!member.roles.cache.has(role.id)) return false;
  try {
    await member.roles.remove(role, "Autorole condition ended");
    return true;
  } catch (ex) {
    error("autoroleHandler.remove", ex);
    return false;
  }
}

/**
 * Apply autoroles for a join or boost event
 * @param {import("discord.js").GuildMember} member
 * @param {object} settings
 * @param {"JOIN"|"BOOST"|"UNBOOST"} [trigger]
 */
async function applyAutoroles(member, settings, trigger = "JOIN") {
  if (!member || !member.guild || !settings) return 0;

  const rules = getAutoroleRules(settings).filter((r) => r.enabled !== false);
  if (rules.length === 0) return 0;

  let count = 0;

  if (trigger === "UNBOOST") {
    for (const rule of rules) {
      if (String(rule.condition).toUpperCase() !== "BOOSTER") continue;
      const role = member.guild.roles.cache.get(rule.role_id);
      if (role && (await safeRemoveRole(member, role))) count += 1;
    }
    return count;
  }

  for (const rule of rules) {
    const condition = String(rule.condition || "ALL").toUpperCase();
    if (trigger === "BOOST" && condition !== "BOOSTER") continue;
    if (!matchesCondition(member, condition)) continue;

    const role = member.guild.roles.cache.get(rule.role_id);
    if (role && (await safeAddRole(member, role))) count += 1;
  }

  return count;
}

module.exports = {
  CONDITIONS,
  getAutoroleRules,
  matchesCondition,
  applyAutoroles,
};
