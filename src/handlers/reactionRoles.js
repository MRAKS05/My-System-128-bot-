const { getPanelByMessage, getPanel } = require("@schemas/ReactionRoles");
const { getSettings } = require("@schemas/Guild");
const { MessageFlags } = require("discord.js");

const EPHEMERAL = MessageFlags.Ephemeral;

/**
 * Check the per-guild feature toggle
 * @param {import("discord.js").Guild} guild
 */
async function isFeatureEnabled(guild) {
  if (!guild) return false;
  const settings = await getSettings(guild);
  return Boolean(settings.reaction_roles?.enabled);
}

/**
 * Find the role entry in a panel matching a reaction emoji
 * @param {object} panel
 * @param {import("discord.js").MessageReaction} reaction
 */
function findEntryForReaction(panel, reaction) {
  const { emoji } = reaction;
  const candidates = new Set([emoji.id, emoji.name, emoji.toString()].filter(Boolean));
  return (panel.roles || []).find((entry) => candidates.has(entry.emote));
}

/**
 * Resolve a manageable role or return an error message
 * @param {import("discord.js").Guild} guild
 * @param {string} roleId
 */
async function resolveRole(guild, roleId) {
  const role = guild.roles.cache.get(roleId) || (await guild.roles.fetch(roleId).catch(() => null));
  if (!role) return { role: null, error: "That role no longer exists." };
  if (role.id === guild.id) return { role: null, error: "Cannot assign the @everyone role." };
  if (role.managed) return { role: null, error: "That role is managed by an integration." };
  const me = guild.members.me;
  if (!me?.permissions.has("ManageRoles")) return { role: null, error: "I lack the ManageRoles permission." };
  if (role.position >= me.roles.highest.position) {
    return { role: null, error: "That role is above my highest role." };
  }
  return { role, error: null };
}

/**
 * Remove the other roles belonging to the same panel (UNIQUE behavior)
 * @param {import("discord.js").GuildMember} member
 * @param {object} panel
 * @param {string} keepRoleId
 */
async function removeOtherPanelRoles(member, panel, keepRoleId) {
  const others = (panel.roles || []).filter((entry) => entry.role_id !== keepRoleId);
  for (const entry of others) {
    if (!member.roles.cache.has(entry.role_id)) continue;
    const { role } = await resolveRole(member.guild, entry.role_id);
    if (role) await member.roles.remove(role, "Reaction role (unique)").catch(() => {});
  }
}

async function addRole(member, role) {
  if (member.roles.cache.has(role.id)) return false;
  await member.roles.add(role, "Reaction role").catch(() => {});
  return true;
}

async function removeRole(member, role) {
  if (!member.roles.cache.has(role.id)) return false;
  await member.roles.remove(role, "Reaction role").catch(() => {});
  return true;
}

module.exports = {
  async handleReactionAdd(reaction, user) {
    const { message } = reaction;
    if (!message?.guild) return;
    if (!(await isFeatureEnabled(message.guild))) return;

    const panel = getPanel(message.guildId, message.channelId, message.id);
    if (!panel) return;

    const entry = findEntryForReaction(panel, reaction);
    if (!entry) return;

    const member = await message.guild.members.fetch(user.id).catch(() => null);
    if (!member) return;
    const { role } = await resolveRole(message.guild, entry.role_id);
    if (!role) return;

    const behavior = panel.behavior || "TOGGLE";
    if (behavior === "REMOVE") {
      await removeRole(member, role);
      return;
    }
    if (behavior === "UNIQUE") await removeOtherPanelRoles(member, panel, role.id);
    await addRole(member, role);
  },

  async handleReactionRemove(reaction, user) {
    const { message } = reaction;
    if (!message?.guild) return;
    if (!(await isFeatureEnabled(message.guild))) return;

    const panel = getPanel(message.guildId, message.channelId, message.id);
    if (!panel) return;
    if (["ADD", "REMOVE"].includes(panel.behavior || "TOGGLE")) return;

    const entry = findEntryForReaction(panel, reaction);
    if (!entry) return;

    const member = await message.guild.members.fetch(user.id).catch(() => null);
    if (!member) return;
    const { role } = await resolveRole(message.guild, entry.role_id);
    if (!role) return;
    await removeRole(member, role);
  },

  /**
   * Handle a role panel button click
   * @param {import("discord.js").ButtonInteraction} interaction
   */
  async handleButton(interaction) {
    if (!(await isFeatureEnabled(interaction.guild))) {
      return interaction.reply({ content: "Role panels are currently disabled.", flags: EPHEMERAL }).catch(() => {});
    }

    const [, , messageId, roleId] = interaction.customId.split(":");
    const panel = await getPanel(interaction.guild.id, null, messageId) || (await getPanelByMessage(messageId));
    if (!panel || !(panel.roles || []).some((entry) => entry.role_id === roleId)) {
      return interaction.reply({ content: "This role panel is no longer valid.", flags: EPHEMERAL }).catch(() => {});
    }

    const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member) return interaction.reply({ content: "Could not resolve your membership.", flags: EPHEMERAL }).catch(() => {});
    const { role, error } = await resolveRole(interaction.guild, roleId);
    if (!role) return interaction.reply({ content: error, flags: EPHEMERAL }).catch(() => {});

    const behavior = panel.behavior || "TOGGLE";
    const has = member.roles.cache.has(role.id);
    let granted;
    if (behavior === "ADD") {
      granted = (await addRole(member, role)) || has;
    } else if (behavior === "REMOVE") {
      granted = false;
      await removeRole(member, role);
    } else if (behavior === "UNIQUE") {
      if (has) {
        granted = false;
        await removeRole(member, role);
      } else {
        await removeOtherPanelRoles(member, panel, role.id);
        granted = (await addRole(member, role)) || true;
      }
    } else {
      if (has) {
        granted = false;
        await removeRole(member, role);
      } else {
        granted = (await addRole(member, role)) || true;
      }
    }

    const text = granted
      ? `\`SYSTEM 128 // ROLE GRANTED\` — ${role.toString()} is now yours.`
      : `\`SYSTEM 128 // ROLE REVOKED\` — ${role.toString()} was removed.`;
    return interaction.reply({ content: text, flags: EPHEMERAL }).catch(() => {});
  },

  /**
   * Handle a role panel select menu submission
   * @param {import("discord.js").StringSelectMenuInteraction} interaction
   */
  async handleSelect(interaction) {
    if (!(await isFeatureEnabled(interaction.guild))) {
      return interaction.reply({ content: "Role panels are currently disabled.", flags: EPHEMERAL }).catch(() => {});
    }

    const messageId = interaction.customId.split(":")[2];
    const panel = (await getPanelByMessage(messageId)) || (await getPanel(interaction.guild.id, null, messageId));
    if (!panel) {
      return interaction.reply({ content: "This role panel is no longer valid.", flags: EPHEMERAL }).catch(() => {});
    }

    const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member) return interaction.reply({ content: "Could not resolve your membership.", flags: EPHEMERAL }).catch(() => {});

    const selected = new Set(interaction.values || []);
    const behavior = panel.behavior || "TOGGLE";
    const panelRoles = panel.roles || [];
    const validSelected = new Set(panelRoles.filter((entry) => selected.has(entry.role_id)).map((e) => e.role_id));

    let changed = 0;

    if (behavior === "ADD" || behavior === "REMOVE") {
      for (const roleId of validSelected) {
        const { role } = await resolveRole(interaction.guild, roleId);
        if (!role) continue;
        if (behavior === "ADD") {
          if ((await addRole(member, role)) || member.roles.cache.has(role.id)) changed += 1;
        } else if (await removeRole(member, role)) changed += 1;
      }
    } else if (behavior === "UNIQUE") {
      const keepId = [...validSelected][0] || null;
      for (const entry of panelRoles) {
        if (entry.role_id === keepId) continue;
        if (!member.roles.cache.has(entry.role_id)) continue;
        const { role } = await resolveRole(interaction.guild, entry.role_id);
        if (role && (await removeRole(member, role))) changed += 1;
      }
      if (keepId) {
        const { role } = await resolveRole(interaction.guild, keepId);
        if (role && ((await addRole(member, role)) || member.roles.cache.has(role.id))) changed += 1;
      }
    } else {
      // TOGGLE multi-select: selected roles are added, unselected panel roles removed
      for (const entry of panelRoles) {
        const { role } = await resolveRole(interaction.guild, entry.role_id);
        if (!role) continue;
        if (validSelected.has(entry.role_id)) {
          if ((await addRole(member, role)) || member.roles.cache.has(role.id)) changed += 1;
        } else if (await removeRole(member, role)) changed += 1;
      }
    }

    const text = changed
      ? "`SYSTEM 128 // ROLES UPDATED` — your role panel selection is saved."
      : "`SYSTEM 128 // NO CHANGES` — your roles already match that selection.";
    return interaction.reply({ content: text, flags: EPHEMERAL }).catch(() => {});
  },
};
