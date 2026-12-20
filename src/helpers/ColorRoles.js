const { EMBED_COLORS } = require("@root/config");
const { accentCard } = require("@helpers/Cards");
const { canManageRoles, validateRoleForPanel } = require("@helpers/RolePanelRules");

const PALETTE = [
  { name: "Red", color: "#ED4245", emoji: "🟥" },
  { name: "Orange", color: "#E67E22", emoji: "🟧" },
  { name: "Yellow", color: "#FEE75C", emoji: "🟨" },
  { name: "Green", color: "#57F287", emoji: "🟩" },
  { name: "Blue", color: "#5865F2", emoji: "🟦" },
  { name: "Purple", color: "#9B59B6", emoji: "🟪" },
  { name: "Pink", color: "#EB459E", emoji: "💗" },
  { name: "Brown", color: "#8B5A2B", emoji: "🟫" },
  { name: "Black", color: "#23272A", emoji: "⬛" },
  { name: "White", color: "#FFFFFF", emoji: "⬜" },
];

const MAX_GUILD_ROLES = 250;

function paletteRoleName(item) {
  return `Color · ${item.name}`;
}

function hexToInt(hex) {
  return Number.parseInt(String(hex || "").replace(/^#/, ""), 16) || 0;
}

function roleHex(role) {
  return `#${Number(role?.color || 0).toString(16).padStart(6, "0").toUpperCase()}`;
}

/**
 * Combine the default palette with saved custom colours, minus excluded defaults
 * @param {Array<{name:string,color:string,emoji?:string}>} [customPalette]
 * @param {string[]} [excludedPalette]
 */
function buildPaletteEntries(customPalette = [], excludedPalette = []) {
  const excluded = new Set(
    (Array.isArray(excludedPalette) ? excludedPalette : []).map((name) => String(name || "").toLowerCase())
  );
  const entries = PALETTE.filter((item) => !excluded.has(item.name.toLowerCase())).map((item) => ({ ...item }));
  const seen = new Set(entries.map((item) => item.name.toLowerCase()));
  for (const item of Array.isArray(customPalette) ? customPalette : []) {
    const rawName = String(item?.name || "").trim();
    const name = rawName.slice(0, 24);
    const color = String(item?.color || "").trim().toUpperCase();
    if (!name || !/^#[0-9a-f]{6}$/i.test(color)) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ name, color, emoji: String(item?.emoji || "🎨").slice(0, 64) });
  }
  return entries;
}

/**
 * Build a plan for each palette role: keep tracked, reuse exact existing, create, or conflict
 * @param {import("discord.js").Guild} guild
 * @param {object|null} existingSetup
 * @param {Array<{name:string,color:string,emoji?:string}>} [customPalette]
 * @param {string[]} [excludedPalette]
 */
function buildPalettePlan(guild, existingSetup, customPalette = [], excludedPalette = []) {
  const tracked = new Set(existingSetup?.created_role_ids || []);
  const trackedRoles = [...guild.roles.cache.values()].filter((role) => tracked.has(role.id) && role.id !== guild.id);
  const usedTracked = new Set();
  const entries = [];

  for (const item of buildPaletteEntries(customPalette, excludedPalette)) {
    const name = paletteRoleName(item);
    const color = hexToInt(item.color);

    const kept = trackedRoles.find((role) => !usedTracked.has(role.id) && role.name === name);
    if (kept) {
      usedTracked.add(kept.id);
      const issue = validateRoleForPanel(guild, kept);
      if (issue) {
        entries.push({ palette: item, name, status: "conflict", role: kept, reason: issue });
      } else {
        entries.push({ palette: item, name, status: "keep", role: kept, reason: null });
      }
      continue;
    }

    const named = [...guild.roles.cache.values()].filter((role) => role.id !== guild.id && role.name === name);
    if (named.length > 0) {
      const exact = named.find((role) => {
        const zeroPerms = BigInt(role.permissions.bitfield) === 0n;
        return role.color === color && zeroPerms && !validateRoleForPanel(guild, role);
      });
      if (exact) {
        entries.push({ palette: item, name, status: "reuse", role: exact, reason: null });
        continue;
      }
      const role = named[0];
      const issue = validateRoleForPanel(guild, role);
      let reason = issue;
      if (!reason && role.color !== color) {
        reason = `existing role colour is ${roleHex(role)} instead of ${item.color}`;
      }
      if (!reason && BigInt(role.permissions.bitfield) !== 0n) reason = "existing role has permissions";
      entries.push({
        palette: item,
        name,
        status: "conflict",
        role,
        reason: reason || "existing role conflicts with the palette",
      });
      continue;
    }

    entries.push({ palette: item, name, status: "create", role: null, reason: null });
  }

  const createCount = entries.filter((entry) => entry.status === "create").length;
  return {
    entries,
    createCount,
    reuseCount: entries.filter((entry) => entry.status === "reuse").length,
    keepCount: entries.filter((entry) => entry.status === "keep").length,
    conflictCount: entries.filter((entry) => entry.status === "conflict").length,
  };
}

/**
 * @param {import("discord.js").Guild} guild
 * @param {import("discord.js").TextChannel} channel
 * @param {string} layout
 */
function missingChannelPermissions(guild, channel, layout) {
  const me = guild.members.me;
  if (!me) return ["ViewChannel", "SendMessages"];
  const needed = ["ViewChannel", "SendMessages", "EmbedLinks"];
  if (layout === "REACTION") needed.push("AddReactions", "ReadMessageHistory", "ManageMessages");
  const perms = channel?.permissionsFor?.(me);
  if (!perms) return needed;
  return needed.filter((perm) => !perms.has(perm));
}

/**
 * Preflight checks for a colour role setup
 * @param {import("discord.js").Guild} guild
 * @param {object|null} existingSetup
 * @param {Array<{name:string,color:string,emoji?:string}>} [customPalette]
 * @param {string[]} [excludedPalette]
 * @param {string} [layout]
 */
function preflight(guild, existingSetup, customPalette = [], excludedPalette = [], layout = null) {
  const plan = buildPalettePlan(guild, existingSetup, customPalette, excludedPalette);
  const fatal = [];
  const warnings = [];

  const manage = canManageRoles(guild);
  if (!manage.ok) fatal.push(manage.error);

  const highest = guild.members?.me?.roles?.highest;
  const hierarchy = {
    highestName: highest?.name || null,
    highestPosition: highest?.position ?? null,
    canPosition: Boolean(highest && highest.position > 1),
  };
  if (highest && highest.position <= 1) {
    warnings.push(
      `My highest role (${highest.toString()}) is at the bottom of the role list. Move my bot role higher so colour roles can sit underneath it.`
    );
  }

  const usableCount = plan.entries.filter((entry) => entry.status !== "conflict").length;
  if (usableCount === 0) fatal.push("No usable palette colours are available — resolve palette conflicts first.");
  if (layout) {
    const maxRoles = layout === "REACTION" ? 20 : 25;
    if (usableCount > maxRoles) {
      fatal.push(`${layout} panels support at most ${maxRoles} roles, but the palette has ${usableCount} usable colours.`);
    }
  }

  const existingCount = guild.roles.cache.size;
  const availableSlots = Math.max(0, MAX_GUILD_ROLES - existingCount);
  if (plan.createCount > availableSlots) {
    fatal.push(`Only ${availableSlots} role slot(s) available, but ${plan.createCount} new role(s) are needed.`);
  } else if (availableSlots - plan.createCount < 3) {
    warnings.push(`Only ${availableSlots - plan.createCount} role slot(s) will remain after setup.`);
  }

  return { plan, fatal, warnings, availableSlots, hierarchy };
}

/**
 * Best-effort: place colour roles directly underneath the bot's highest role.
 * Discord does not allow moving the bot's own role or roles above it.
 * @param {import("discord.js").Guild} guild
 * @param {string[]} roleIds
 */
async function positionRolesBelowBot(guild, roleIds) {
  const me = guild.members?.me;
  if (!me) return { moved: false, reason: "I could not resolve my server member." };
  await guild.roles.fetch().catch(() => null);
  const botRole = guild.roles.cache.get(me.roles.highest?.id) || me.roles.highest;
  if (!botRole) return { moved: false, reason: "I could not resolve my highest role." };
  if (botRole.position <= 1) {
    return {
      moved: false,
      reason: `My highest role (${botRole.toString()}) is at the bottom of the role list — move my bot role higher.`,
    };
  }

  const roles = (Array.isArray(roleIds) ? roleIds : [])
    .map((id) => guild.roles.cache.get(id))
    .filter((role) => role && role.id !== guild.id && role.id !== botRole.id && role.position < botRole.position);
  if (roles.length === 0) {
    return { moved: false, reason: "No colour roles are below my highest role." };
  }

  const positions = roles
    .map((role, index) => ({ role: role.id, position: botRole.position - 1 - index }))
    .filter((item) => item.position >= 1);
  if (positions.length === 0) {
    return { moved: false, reason: "My highest role is too low to fit colour roles underneath it." };
  }
  if (roles.every((role, index) => role.position === botRole.position - 1 - index)) {
    return { moved: true, reason: null };
  }

  try {
    await guild.roles.setPositions(positions);
    await guild.roles.fetch().catch(() => null);
    return { moved: true, reason: null };
  } catch (ex) {
    return { moved: false, reason: ex?.message || "Failed to move colour roles." };
  }
}

/**
 * Build the status card for /colorroles status
 * @param {import("discord.js").Guild} guild
 * @param {object|null} setup
 */
function buildStatusCard(guild, setup) {
  if (!setup) {
    return accentCard({
      accent: EMBED_COLORS.BOT_EMBED,
      eyebrow: "SYSTEM 128 // COLOUR ROLES",
      heading: "Colour roles status",
      body: "No colour role setup is configured. Run `/colorroles setup` to create the palette.",
      footer: "SYSTEM 128 // colour roles",
    });
  }

  const channel = setup.channel_id ? guild.channels.cache.get(setup.channel_id) : null;
  const panelLink =
    setup.channel_id && setup.panel_message_id
      ? `https://discord.com/channels/${guild.id}/${setup.channel_id}/${setup.panel_message_id}`
      : null;
  const managed = [];
  const reused = [];
  const missing = [];

  for (const id of setup.created_role_ids || []) {
    const role = guild.roles.cache.get(id);
    if (role) managed.push(`• ${role.toString()} (\`${id}\`)`);
    else missing.push(`• \`${id}\` (managed role missing)`);
  }
  for (const id of setup.reused_role_ids || []) {
    const role = guild.roles.cache.get(id);
    if (role) reused.push(`• ${role.toString()} (\`${id}\`)`);
    else missing.push(`• \`${id}\` (reused role missing)`);
  }

  const custom = (setup.custom_palette || [])
    .map((item) => `${item.emoji || "🎨"} **${item.name}** \`${item.color}\``)
    .join(" · ");
  const excluded = (setup.excluded_palette || []).join(", ");
  const body = [
    `**Layout:** ${setup.layout || "SELECT"}`,
    panelLink
      ? `**Panel:** ${channel ? channel.toString() : `<#${setup.channel_id}>`} — [open panel](${panelLink})`
      : "**Panel:** not posted / removed",
    ...(custom ? [`**Custom colours:** ${custom.slice(0, 800)}`] : []),
    ...(excluded ? [`**Removed default colours:** ${excluded.slice(0, 300)}`] : []),
    `**Managed (bot-created) roles (${managed.length}):**\n${managed.length ? managed.join("\n") : "None"}`,
    `**Reused roles (${reused.length}):**\n${reused.length ? reused.join("\n") : "None"}`,
    `**Missing roles (${missing.length}):**\n${missing.length ? missing.join("\n") : "None"}`,
  ];

  return accentCard({
    accent: EMBED_COLORS.BOT_EMBED,
    eyebrow: "SYSTEM 128 // COLOUR ROLES",
    heading: "Colour roles status",
    body,
    footer: "SYSTEM 128 // colour roles",
  });
}

module.exports = {
  PALETTE,
  MAX_GUILD_ROLES,
  paletteRoleName,
  hexToInt,
  buildPaletteEntries,
  buildPalettePlan,
  missingChannelPermissions,
  preflight,
  positionRolesBelowBot,
  buildStatusCard,
};
