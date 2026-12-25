const { getPanelByMessage, getPanel } = require("@schemas/ReactionRoles");
const { getSettings } = require("@schemas/Guild");
const { getSetup } = require("@schemas/ColorRoleSetup");
const { MessageFlags } = require("discord.js");
const { resolveRoleForPanel } = require("@helpers/RolePanelRules");
const { reactionMatchesEntry } = require("@helpers/RolePanels");

const EPHEMERAL = MessageFlags.Ephemeral;

/**
 * Check the per-guild feature toggle (colour-role panels are always allowed)
 * @param {import("discord.js").Guild} guild
 * @param {object|null} [panel]
 */
async function isFeatureEnabled(guild, panel = null) {
  if (!guild) return false;
  const settings = await getSettings(guild);
  if (settings.reaction_roles?.enabled) return true;
  if (!panel?.message_id) return false;
  const setup = await getSetup(guild.id);
  return Boolean(setup?.panel_message_id && setup.panel_message_id === panel.message_id);
}

/**
 * Find the role entry in a panel matching a reaction emoji
 * @param {object} panel
 * @param {import("discord.js").MessageReaction} reaction
 */
function findEntryForReaction(panel, reaction) {
  return (panel.roles || []).find((entry) => reactionMatchesEntry(reaction, entry));
}

async function resolveRole(guild, roleId) {
  return resolveRoleForPanel(guild, roleId);
}

async function getPanelForMessage(message) {
  const guildId = message.guildId || message.guild?.id;
  let panel = getPanel(guildId, message.channelId, message.id);
  if (!panel) panel = await getPanelByMessage(message.id);
  if (!panel) return null;
  if (panel.guild_id !== guildId || panel.channel_id !== message.channelId) return null;
  return panel;
}

async function removeOtherPanelRoles(member, panel, keepRoleId) {
  const removed = [];
  const others = (panel.roles || []).filter((entry) => entry.role_id !== keepRoleId);
  for (const entry of others) {
    if (!member.roles.cache.has(entry.role_id)) continue;
    const { role } = await resolveRole(member.guild, entry.role_id);
    if (!role) continue;
    await member.roles.remove(role, "Reaction role (unique)").catch(() => {});
    removed.push(role);
  }
  return removed;
}

async function removeOtherReactions(message, panel, keepRoleId, userId) {
  const me = message.guild?.members?.me;
  if (!me?.permissions.has("ManageMessages")) return;
  for (const entry of panel.roles || []) {
    if (entry.role_id === keepRoleId) continue;
    for (const reaction of message.reactions.cache.values()) {
      if (!reactionMatchesEntry(reaction, entry)) continue;
      await reaction.users.remove(userId).catch(() => {});
    }
  }
}

async function removeExtraneousUserReaction(message, reaction, userId) {
  const me = message.guild?.members?.me;
  if (!me?.permissions.has("ManageMessages")) return;
  await reaction.users.remove(userId).catch(() => {});
}

async function addRole(member, role) {
  if (member.roles.cache.has(role.id)) return false;
  await member.roles.add(role, "Role panel").catch(() => {});
  return true;
}

async function removeRole(member, role) {
  if (!member.roles.cache.has(role.id)) return false;
  await member.roles.remove(role, "Role panel").catch(() => {});
  return true;
}

function buildConfirmation(added, removed, skipped = []) {
  const lines = [];
  if (added.length === 0 && removed.length === 0 && skipped.length === 0) {
    return "`SYSTEM 128 // NO CHANGES` — your roles already match that selection.";
  }
  lines.push("`SYSTEM 128 // ROLES UPDATED`");
  if (added.length) lines.push(`**Added:** ${added.map((role) => role.toString()).join(", ")}`);
  if (removed.length) lines.push(`**Removed:** ${removed.map((role) => role.toString()).join(", ")}`);
  if (skipped.length) lines.push(`**Skipped:** ${skipped.join("; ")}`);
  return lines.join("\n").slice(0, 1900);
}

async function ensureReadyReaction(reaction, user) {
  if (reaction.partial) await reaction.fetch().catch(() => null);
  if (user?.partial) await user.fetch().catch(() => null);
  let message = reaction.message;
  if (message?.partial) {
    const fetched = await message.fetch().catch(() => null);
    if (fetched) message = fetched;
  }
  return message;
}

module.exports = {
  async handleReactionAdd(reaction, user) {
    if (!user || user.bot) return;
    const message = await ensureReadyReaction(reaction, user);
    if (!message?.guild) return;

    const panel = await getPanelForMessage(message);
    if (!panel) return;
    if ((panel.mode || "REACTION") !== "REACTION") return;
    const entry = findEntryForReaction(panel, reaction);
    if (!entry) {
      await removeExtraneousUserReaction(message, reaction, user.id);
      return;
    }
    if (!(await isFeatureEnabled(message.guild, panel))) return;

    const member = await message.guild.members.fetch(user.id).catch(() => null);
    if (!member) return;
    const { role, error } = await resolveRole(message.guild, entry.role_id);
    if (!role) {
      await user.send(`Role panel: ${error}`).catch(() => {});
      return;
    }

    const behavior = panel.behavior || "TOGGLE";
    if (behavior === "REMOVE") {
      await removeRole(member, role);
      return;
    }
    if (behavior === "UNIQUE") {
      await removeOtherPanelRoles(member, panel, role.id);
      await addRole(member, role);
      await removeOtherReactions(message, panel, role.id, user.id);
      return;
    }
    await addRole(member, role);
  },

  async handleReactionRemove(reaction, user) {
    if (!user || user.bot) return;
    const message = await ensureReadyReaction(reaction, user);
    if (!message?.guild) return;

    const panel = await getPanelForMessage(message);
    if (!panel) return;
    if ((panel.mode || "REACTION") !== "REACTION") return;
    if (!(await isFeatureEnabled(message.guild, panel))) return;
    if (["ADD", "REMOVE"].includes(panel.behavior || "TOGGLE")) return;

    const entry = findEntryForReaction(panel, reaction);
    if (!entry) return;
    const member = await message.guild.members.fetch(user.id).catch(() => null);
    if (!member) return;
    const { role, error } = await resolveRole(message.guild, entry.role_id);
    if (!role) {
      await user.send(`Role panel: ${error}`).catch(() => {});
      return;
    }
    await removeRole(member, role);
  },

  /**
   * Handle a role panel button click
   * @param {import("discord.js").ButtonInteraction} interaction
   */
  async handleButton(interaction) {
    const [, , messageId, roleId] = interaction.customId.split(":");
    const panel = await getPanelByMessage(messageId);
    if (!panel || panel.guild_id !== interaction.guild.id || !(panel.roles || []).some((entry) => entry.role_id === roleId)) {
      return interaction.reply({ content: "This role panel is no longer valid.", flags: EPHEMERAL }).catch(() => {});
    }
    if (!(await isFeatureEnabled(interaction.guild, panel))) {
      return interaction.reply({ content: "Role panels are currently disabled.", flags: EPHEMERAL }).catch(() => {});
    }

    const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member) return interaction.reply({ content: "Could not resolve your membership.", flags: EPHEMERAL }).catch(() => {});
    const { role, error } = await resolveRole(interaction.guild, roleId);
    if (!role) return interaction.reply({ content: error, flags: EPHEMERAL }).catch(() => {});

    const behavior = panel.behavior || "TOGGLE";
    const has = member.roles.cache.has(role.id);
    const added = [];
    const removed = [];

    if (behavior === "ADD") {
      if (!has && (await addRole(member, role))) added.push(role);
    } else if (behavior === "REMOVE") {
      if (has && (await removeRole(member, role))) removed.push(role);
    } else if (behavior === "UNIQUE") {
      if (has) {
        if (await removeRole(member, role)) removed.push(role);
      } else {
        removed.push(...(await removeOtherPanelRoles(member, panel, role.id)));
        await addRole(member, role);
        added.push(role);
      }
    } else if (has) {
      if (await removeRole(member, role)) removed.push(role);
    } else if (await addRole(member, role)) {
      added.push(role);
    }

    return interaction.reply({ content: buildConfirmation(added, removed), flags: EPHEMERAL }).catch(() => {});
  },

  /**
   * Handle a role panel select menu submission
   * @param {import("discord.js").StringSelectMenuInteraction} interaction
   */
  async handleSelect(interaction) {
    const messageId = interaction.customId.split(":")[2];
    const panel = await getPanelByMessage(messageId);
    if (!panel || panel.guild_id !== interaction.guild.id) {
      return interaction.reply({ content: "This role panel is no longer valid.", flags: EPHEMERAL }).catch(() => {});
    }
    if (!(await isFeatureEnabled(interaction.guild, panel))) {
      return interaction.reply({ content: "Role panels are currently disabled.", flags: EPHEMERAL }).catch(() => {});
    }

    const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member) return interaction.reply({ content: "Could not resolve your membership.", flags: EPHEMERAL }).catch(() => {});

    const behavior = panel.behavior || "TOGGLE";
    const panelRoles = (panel.roles || []).slice(0, 25);
    const selected = new Set((interaction.values || []).slice(0, 25));
    const validSelected = new Set(panelRoles.filter((entry) => selected.has(entry.role_id)).map((entry) => entry.role_id));

    const added = [];
    const removed = [];
    const skipped = [];

    const applyAdd = async (roleId) => {
      const { role, error } = await resolveRole(interaction.guild, roleId);
      if (!role) {
        skipped.push(error || `\`${roleId}\``);
        return;
      }
      if (!member.roles.cache.has(role.id) && (await addRole(member, role))) added.push(role);
    };
    const applyRemove = async (roleId) => {
      const { role, error } = await resolveRole(interaction.guild, roleId);
      if (!role) {
        skipped.push(error || `\`${roleId}\``);
        return;
      }
      if (member.roles.cache.has(role.id) && (await removeRole(member, role))) removed.push(role);
    };

    if (behavior === "UNIQUE") {
      const keepId = [...validSelected][0] || null;
      for (const entry of panelRoles) {
        if (entry.role_id === keepId) continue;
        await applyRemove(entry.role_id);
      }
      if (keepId) await applyAdd(keepId);
    } else if (behavior === "ADD") {
      for (const roleId of validSelected) await applyAdd(roleId);
    } else if (behavior === "REMOVE") {
      for (const roleId of validSelected) await applyRemove(roleId);
    } else {
      for (const entry of panelRoles) {
        if (validSelected.has(entry.role_id)) await applyAdd(entry.role_id);
        else await applyRemove(entry.role_id);
      }
    }

    return interaction
      .reply({ content: buildConfirmation(added, removed, [...new Set(skipped)].slice(0, 5)), flags: EPHEMERAL })
      .catch(() => {});
  },
};
