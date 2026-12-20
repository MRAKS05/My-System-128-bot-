const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  parseEmoji,
} = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const {
  createPanel,
  setPanelRoles,
  getPanelByMessage,
  deletePanel,
} = require("@schemas/ReactionRoles");
const { getSetup, saveSetup, deleteSetup } = require("@schemas/ColorRoleSetup");
const { getSettings } = require("@schemas/Guild");
const { accentCard, buildV2Payload } = require("@helpers/Cards");
const {
  createSession,
  getOwnedSession,
  deleteSession,
  respondEphemeral,
  updateEditor,
  deleteEditor,
} = require("@helpers/BuilderSession");
const { refreshPanelMessage, ensurePanelReactions } = require("@helpers/RolePanels");
const {
  PALETTE,
  hexToInt,
  buildPaletteEntries,
  buildPalettePlan,
  missingChannelPermissions,
  preflight,
  positionRolesBelowBot,
  buildStatusCard,
} = require("@helpers/ColorRoles");
const { validateRoleForPanel } = require("@helpers/RolePanelRules");
const { error } = require("@helpers/Logger");

const LAYOUT_OPTIONS = [
  { label: "Select menu (default, max 1)", value: "SELECT", description: "Members pick one colour from a dropdown" },
  { label: "Buttons", value: "BUTTON", description: "One button per colour role" },
  { label: "Reactions", value: "REACTION", description: "One emoji reaction per colour role" },
];

function layoutLabel(layout) {
  return LAYOUT_OPTIONS.find((option) => option.value === layout)?.label || layout;
}

function paletteEmojiText(guild, emoji) {
  if (!emoji) return "🎨";
  if (/^\d{15,21}$/.test(emoji)) return guild.emojis.cache.get(emoji)?.toString() || "🎨";
  return emoji;
}

function statusLabel(status) {
  switch (status) {
    case "keep":
      return "keep (managed)";
    case "reuse":
      return "reuse existing";
    case "create":
      return "create";
    default:
      return "conflict";
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildSetupCard(session, guild, existingSetup) {
  const data = session.data;
  const { plan, fatal, warnings, hierarchy } = preflight(
    guild,
    existingSetup,
    data.customPalette,
    data.excludedPalette,
    data.layout
  );
  const body = [];

  if (hierarchy.highestName) {
    body.push(
      `**Role hierarchy:** my highest role is **${hierarchy.highestName}** (position ${hierarchy.highestPosition}). Colour roles must sit below it, so I will try to place them directly underneath. Discord does not let me move my own role or roles above it.`
    );
  }

  if (existingSetup) {
    body.push(
      "**Existing colour role setup found** — confirming will update/re-post the panel without duplicating palette roles."
    );
  }
  if (fatal.length) {
    body.push(`**Cannot start:**\n${fatal.map((line) => `• ${line}`).join("\n")}`);
  }
  if (warnings.length) {
    body.push(`**Warnings:**\n${warnings.map((line) => `• ${line}`).join("\n")}`);
  }

  const paletteLines = plan.entries.map((entry) => {
    const roleText = entry.role ? ` (${entry.role.toString()})` : "";
    const reasonText = entry.reason ? ` — ${entry.reason}` : "";
    const emojiText = paletteEmojiText(guild, entry.palette.emoji);
    return `• ${emojiText} **${entry.name}** \`${entry.palette.color}\` — ${statusLabel(entry.status)}${roleText}${reasonText}`;
  });
  body.push(`**Palette preview:**\n${paletteLines.join("\n")}`);

  const channelText = data.channelId
    ? guild.channels.cache.get(data.channelId)?.toString() || `<#${data.channelId}>`
    : existingSetup?.channel_id
    ? guild.channels.cache.get(existingSetup.channel_id)?.toString() || `<#${existingSetup.channel_id}>`
    : "not chosen yet";
  const summary = [
    `**Channel:** ${channelText} · **Layout:** ${layoutLabel(data.layout)}`,
    `**Will create:** ${plan.createCount} · **Reuse:** ${plan.reuseCount} · **Keep:** ${plan.keepCount} · **Conflicts:** ${plan.conflictCount}`,
  ];
  if (data.error) summary.push(`**Error:** ${data.error}`);
  if (data.notice) summary.push(`**Done:** ${data.notice}`);
  body.push(summary.join("\n"));

  const rows = [];
  if (!data.done) {
    const channelMenu = new ChannelSelectMenuBuilder()
      .setCustomId(`cr:channel:${session.id}`)
      .setPlaceholder("Choose the channel for the colour panel...")
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      .setMinValues(1)
      .setMaxValues(1);
    if (data.channelId && guild.channels.cache.has(data.channelId)) channelMenu.addDefaultChannels(data.channelId);
    rows.push(new ActionRowBuilder().addComponents(channelMenu));

    rows.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`cr:layout:${session.id}`)
          .setPlaceholder(`Layout: ${layoutLabel(data.layout)}`)
          .setMinValues(1)
          .setMaxValues(1)
          .addOptions(
            LAYOUT_OPTIONS.map((option) => ({
              label: option.label.slice(0, 100),
              value: option.value,
              description: option.description.slice(0, 100),
              default: data.layout === option.value,
            }))
          )
      )
    );

    const currentPalette = buildPaletteEntries(data.customPalette, data.excludedPalette);
    if (currentPalette.length > 0) {
      const removeMenu = new StringSelectMenuBuilder()
        .setCustomId(`cr:removecolor:${session.id}`)
        .setPlaceholder("Remove a colour from the palette...")
        .setMinValues(1)
        .setMaxValues(1);
      for (const entry of currentPalette.slice(0, 25)) {
        const option = {
          label: `${entry.name} (${entry.color})`.slice(0, 100),
          value: entry.name,
          description: `Remove ${entry.name} from this palette`.slice(0, 100),
        };
        if (entry.emoji) option.emoji = /^\d{15,21}$/.test(entry.emoji) ? { id: entry.emoji } : entry.emoji;
        removeMenu.addOptions(option);
      }
      rows.push(new ActionRowBuilder().addComponents(removeMenu));
    }
  }

  const confirmButton = new ButtonBuilder()
    .setCustomId(`cr:confirm:${session.id}`)
    .setLabel(existingSetup ? "Update / re-post panel" : "Confirm setup")
    .setStyle(ButtonStyle.Success)
    .setDisabled(data.done || fatal.length > 0);
  const cancelButton = new ButtonBuilder()
    .setCustomId(`cr:cancel:${session.id}`)
    .setLabel(data.done ? "Close" : "Cancel")
    .setStyle(ButtonStyle.Secondary);
  if (data.done) {
    rows.push(new ActionRowBuilder().addComponents(cancelButton));
  } else {
    rows.push(
      new ActionRowBuilder().addComponents(
        confirmButton,
        new ButtonBuilder()
          .setCustomId(`cr:addcolor:${session.id}`)
          .setLabel("Add colour")
          .setStyle(ButtonStyle.Secondary),
        cancelButton
      )
    );
  }

  return accentCard({
    accent: EMBED_COLORS.BOT_EMBED,
    eyebrow: "SYSTEM 128 // COLOUR ROLES SETUP",
    heading: existingSetup ? "Update colour roles" : "Create colour roles",
    body,
    rows,
    footer: "SYSTEM 128 // colour roles setup",
  });
}

function buildAddColorModal(session) {
  return new ModalBuilder()
    .setCustomId(`cr:addcolormodal:${session.id}`)
    .setTitle("Add custom colour")
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("name")
          .setLabel("Colour name (e.g. Cyan)")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(24)
          .setRequired(true)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("color")
          .setLabel("Hex colour (e.g. #00FFFF)")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(7)
          .setRequired(true)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("emoji")
          .setLabel("Emoji (optional, default 🎨)")
          .setStyle(TextInputStyle.Short)
          .setMaxLength(100)
          .setRequired(false)
      )
    );
}

function applyAddColorModal(interaction, session, guild) {
  const data = session.data;
  const rawName = interaction.fields
    .getTextInputValue("name")
    .trim()
    .replace(/^color\s*·\s*/i, "");
  const name = rawName.slice(0, 24);
  if (!name) {
    data.error = "Colour name is required.";
    data.notice = null;
    return;
  }
  const existingNames = new Set([
    ...PALETTE.map((item) => item.name.toLowerCase()),
    ...(data.customPalette || []).map((item) => item.name.toLowerCase()),
  ]);
  if (existingNames.has(name.toLowerCase())) {
    data.error = `A palette colour named **${name}** already exists.`;
    data.notice = null;
    return;
  }
  const color = interaction.fields.getTextInputValue("color").trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
    data.error = "Hex colour must look like `#00FFFF`.";
    data.notice = null;
    return;
  }
  const emojiInput = interaction.fields.getTextInputValue("emoji").trim();
  let emoji = "🎨";
  if (emojiInput) {
    if (/^\d{15,21}$/.test(emojiInput)) {
      if (!guild.emojis.cache.has(emojiInput)) {
        data.error = "That custom emoji does not belong to this server.";
        data.notice = null;
        return;
      }
      emoji = emojiInput;
    } else {
      const parsed = parseEmoji(emojiInput);
      if (!parsed || (!parsed.id && !parsed.name)) {
        data.error = "Invalid emoji.";
        data.notice = null;
        return;
      }
      if (parsed.id) {
        if (!guild.emojis.cache.has(parsed.id)) {
          data.error = "That custom emoji does not belong to this server.";
          data.notice = null;
          return;
        }
        emoji = parsed.id;
      } else {
        emoji = parsed.name;
      }
    }
  }
  if (!data.customPalette) data.customPalette = [];
  data.customPalette.push({ name, color: color.toUpperCase(), emoji });
  clearSetupMessages(data);
  data.notice = `Added custom colour **${name}** (${color.toUpperCase()}).`;
}

function clearSetupMessages(data) {
  data.error = null;
  data.notice = null;
}

function buildRemoveCard(session, guild, setup) {
  const data = session.data;
  const channel = setup?.channel_id ? guild.channels.cache.get(setup.channel_id) : null;
  const panelLink =
    setup?.channel_id && setup?.panel_message_id
      ? `https://discord.com/channels/${guild.id}/${setup.channel_id}/${setup.panel_message_id}`
      : null;
  const managedCount = (setup?.created_role_ids || []).length;
  const reusedCount = (setup?.reused_role_ids || []).length;

  const body = [
    setup?.panel_message_id
      ? `**Panel:** ${channel ? channel.toString() : `<#${setup.channel_id}>`} — ${panelLink ? `[open panel](${panelLink})` : "`posted`"}`
      : "**Panel:** not posted / already removed",
    `**Bot-created roles tracked:** ${managedCount}`,
    `**Reused roles (never deleted by this action):** ${reusedCount}`,
    "**Warning:** deleting bot-created roles removes them from every member who has them. Reused/pre-existing roles are left untouched.",
  ];
  if (data.error) body.push(`**Error:** ${data.error}`);
  if (data.notice) body.push(`**Done:** ${data.notice}`);

  const rows = [];
  if (!data.done) {
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`cr:removepanel:${session.id}`)
          .setLabel("Remove panel only")
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`cr:removeroles:${session.id}`)
          .setLabel("Remove panel + bot-created roles")
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`cr:cancel:${session.id}`).setLabel("Cancel").setStyle(ButtonStyle.Secondary)
      )
    );
  } else {
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`cr:cancel:${session.id}`).setLabel("Close").setStyle(ButtonStyle.Secondary)
      )
    );
  }

  return accentCard({
    accent: EMBED_COLORS.ERROR,
    eyebrow: "SYSTEM 128 // COLOUR ROLES CLEANUP",
    heading: "Remove colour roles",
    body,
    rows,
    footer: "SYSTEM 128 // colour roles cleanup",
  });
}

async function deleteRoleSafely(guild, role) {
  if (!role) return false;
  if (role.managed || role.id === guild.id) return false;
  const me = guild.members.me;
  if (!me || role.position >= me.roles.highest.position) return false;
  try {
    await role.delete("Colour role setup cleanup");
    return true;
  } catch {
    return false;
  }
}

async function resolveChannel(guild, channelId) {
  if (!channelId) return null;
  return guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
}

async function deletePanelPost(client, panel) {
  if (!panel) return;
  const guild = client.guilds.cache.get(panel.guild_id);
  if (guild) {
    const channel =
      guild.channels.cache.get(panel.channel_id) ||
      (await guild.channels.fetch(panel.channel_id).catch(() => null));
    if (channel?.isTextBased()) {
      const message = await channel.messages.fetch(panel.message_id).catch(() => null);
      if (message) await message.delete().catch(() => {});
    }
  }
  await deletePanel(panel.message_id).catch(() => {});
}

async function postColourPanel(client, guild, channel, layout, entries) {
  let sent;
  try {
    sent = await channel.send({
      content: "`SYSTEM 128 // COLOUR ROLES`\nBuilding colour panel...",
      allowedMentions: { parse: [] },
    });
  } catch {
    return { ok: false, error: `Failed to send the panel message in ${channel.toString()}.` };
  }

  const created = await createPanel({
    guildId: guild.id,
    channelId: channel.id,
    messageId: sent.id,
    mode: layout,
    behavior: "UNIQUE",
    title: "Colour Roles",
    description: "Pick a colour below to change your colour role.",
    color: "#5865F2",
  });
  const panel = await setPanelRoles(created.message_id, entries);
  const refreshed = await refreshPanelMessage(client, panel);
  if (!refreshed) {
    await sent.delete().catch(() => {});
    await deletePanel(sent.id).catch(() => {});
    return { ok: false, error: "Failed to render the colour panel message. Check my permissions and try again." };
  }
  if (layout === "REACTION") {
    const message = await channel.messages.fetch(sent.id).catch(() => null);
    if (message) await ensurePanelReactions(message, panel, guild);
  }
  return {
    ok: true,
    panel,
    messageId: sent.id,
    url: sent.url || `https://discord.com/channels/${guild.id}/${channel.id}/${sent.id}`,
  };
}

async function performSetup(interaction, session, guild, existingSetup) {
  const data = session.data;
  const layout = LAYOUT_OPTIONS.some((option) => option.value === data.layout) ? data.layout : "SELECT";
  data.layout = layout;
  const channelId = data.channelId || existingSetup?.channel_id || null;
  const channel = await resolveChannel(guild, channelId);
  if (!channel || !channel.isTextBased()) {
    data.error = "Choose a valid text channel for the colour panel.";
    data.notice = null;
    return;
  }
  data.channelId = channel.id;

  const missingPerms = missingChannelPermissions(guild, channel, layout);
  if (missingPerms.length) {
    data.error = `I need these permissions in ${channel.toString()}: ${missingPerms.join(", ")}.`;
    data.notice = null;
    return;
  }

  const check = preflight(guild, existingSetup, data.customPalette, data.excludedPalette, layout);
  if (check.fatal.length) {
    data.error = check.fatal.join(" ");
    data.notice = null;
    return;
  }

  const plan = buildPalettePlan(guild, existingSetup, data.customPalette, data.excludedPalette);
  const newlyCreated = [];
  const roleForPalette = new Map();
  const skipped = [];

  try {
    for (const entry of plan.entries) {
      if (entry.status === "keep" || entry.status === "reuse") {
        roleForPalette.set(entry.palette.name, entry.role);
        continue;
      }
      if (entry.status === "conflict") {
        skipped.push(`${entry.name}: ${entry.reason}`);
        continue;
      }
      if (newlyCreated.length > 0) await wait(150);
      const role = await guild.roles.create({
        name: entry.name,
        color: hexToInt(entry.palette.color),
        permissions: [],
        hoist: false,
        mentionable: false,
        reason: "Colour role setup",
      });
      newlyCreated.push(role);
      roleForPalette.set(entry.palette.name, role);
    }
  } catch (ex) {
    error("colorRoles create", ex);
    for (const role of newlyCreated.reverse()) await deleteRoleSafely(guild, role);
    data.error = "Failed while creating colour roles. Any roles created in this run were removed.";
    data.notice = null;
    return;
  }

  const orderedRoleIds = plan.entries
    .map((entry) => roleForPalette.get(entry.palette.name)?.id)
    .filter(Boolean);
  const placement = await positionRolesBelowBot(guild, orderedRoleIds);
  if (placement.moved) await guild.roles.fetch().catch(() => null);

  for (const planEntry of plan.entries) {
    const item = planEntry.palette;
    const mapped = roleForPalette.get(item.name);
    if (!mapped) continue;
    const fresh = guild.roles.cache.get(mapped.id) || mapped;
    const issue = validateRoleForPanel(guild, fresh);
    if (issue) {
      roleForPalette.delete(item.name);
      skipped.push(`${item.name}: ${issue}`);
    }
  }

  const entries = [];
  for (const planEntry of plan.entries) {
    const item = planEntry.palette;
    const role = roleForPalette.get(item.name);
    if (!role) continue;
    entries.push({
      role_id: role.id,
      label: item.name,
      emote: item.emoji,
      style: "secondary",
      description: item.color,
    });
  }
  if (entries.length === 0) {
    for (const role of newlyCreated.reverse()) await deleteRoleSafely(guild, role);
    data.error = `No usable palette roles are available${
      skipped.length ? ` (${skipped.slice(0, 3).join("; ")})` : ""
    } — fix role hierarchy or conflicts and try again.`;
    data.notice = null;
    return;
  }

  const posted = await postColourPanel(interaction.client, guild, channel, layout, entries);
  if (!posted.ok) {
    for (const role of newlyCreated.reverse()) await deleteRoleSafely(guild, role);
    data.error = posted.error;
    data.notice = null;
    return;
  }

  if (existingSetup?.panel_message_id && existingSetup.panel_message_id !== posted.messageId) {
    const oldPanel = await getPanelByMessage(existingSetup.panel_message_id);
    await deletePanelPost(
      interaction.client,
      oldPanel || {
        guild_id: guild.id,
        channel_id: existingSetup.channel_id,
        message_id: existingSetup.panel_message_id,
      }
    );
  }

  const createdRoleIds = Array.from(
    new Set([
      ...(existingSetup?.created_role_ids || []),
      ...plan.entries
        .filter((entry) => ["keep", "create"].includes(entry.status))
        .map((entry) => roleForPalette.get(entry.palette.name)?.id)
        .filter(Boolean),
    ])
  );
  const reusedRoleIds = plan.entries
    .filter((entry) => entry.status === "reuse")
    .map((entry) => roleForPalette.get(entry.palette.name)?.id)
    .filter(Boolean);

  const settings = await getSettings(guild);
  if (!settings.reaction_roles) settings.reaction_roles = { enabled: true };
  else settings.reaction_roles.enabled = true;
  await settings.save();

  await saveSetup(guild.id, {
    channel_id: channel.id,
    panel_message_id: posted.messageId,
    layout,
    created_role_ids: createdRoleIds,
    reused_role_ids: reusedRoleIds,
    custom_palette: data.customPalette || [],
    excluded_palette: data.excludedPalette || [],
  });

  const placementNote =
    !placement.moved && orderedRoleIds.length > 0
      ? ` · Could not move colour roles directly under my role (${placement.reason}) — make sure my bot role is above the colour roles.`
      : "";
  data.done = true;
  data.error = null;
  data.notice = `Panel posted in ${channel.toString()} — ${posted.url}${placementNote}${
    skipped.length ? ` · Skipped roles: ${skipped.slice(0, 3).join("; ")}` : ""
  }`;
}

async function performRemove(interaction, session, guild, setup, withRoles) {
  const data = session.data;
  if (!setup) {
    data.done = true;
    data.notice = "No colour role setup exists — nothing to remove.";
    return;
  }

  if (setup.panel_message_id) {
    const panel = await getPanelByMessage(setup.panel_message_id);
    await deletePanelPost(interaction.client, panel || {
      guild_id: guild.id,
      channel_id: setup.channel_id,
      message_id: setup.panel_message_id,
    });
  }

  if (!withRoles) {
    await saveSetup(guild.id, { panel_message_id: null });
    data.done = true;
    data.error = null;
    data.notice = "Panel removed. Colour roles were left untouched.";
    return;
  }

  const deleted = [];
  const skipped = [];
  let first = true;
  for (const id of setup.created_role_ids || []) {
    const role = guild.roles.cache.get(id) || (await guild.roles.fetch(id).catch(() => null));
    if (!role) {
      skipped.push(`\`${id}\` missing`);
      continue;
    }
    if (!first) await wait(100);
    first = false;
    const ok = await deleteRoleSafely(guild, role);
    if (ok) deleted.push(role);
    else skipped.push(`${role.toString()} (cannot delete safely)`);
  }
  await deleteSetup(guild.id);
  data.done = true;
  data.error = null;
  data.notice = `Removed panel and ${deleted.length} bot-created role(s).${
    skipped.length ? ` Skipped: ${skipped.slice(0, 3).join("; ")}` : ""
  } Reused roles were left untouched.`;
}

/**
 * Handle colour role setup/cleanup interactions
 * @param {import("discord.js").Interaction} interaction
 */
async function handleInteraction(interaction) {
  let session = null;
  let guild = null;
  try {
    if (!interaction.inGuild()) return;
    const parts = interaction.customId.split(":");
    const action = parts[1];
    const sid = parts[2];
    const owned = getOwnedSession(interaction, sid);
    if (!owned.session) return respondEphemeral(interaction, owned.error);
    session = owned.session;
    guild = interaction.guild;
    const data = session.data;

    if (action === "cancel") {
      deleteSession(session.id);
      return deleteEditor(interaction);
    }

    if (session.type === "crsetup") {
      if (interaction.isChannelSelectMenu()) {
        data.channelId = interaction.values[0];
        data.error = null;
        data.notice = null;
        const existingSetup = await getSetup(guild.id);
        return updateEditor(interaction, [buildSetupCard(session, guild, existingSetup)]);
      }
      if (interaction.isStringSelectMenu() && action === "layout") {
        data.layout = interaction.values[0];
        data.error = null;
        data.notice = null;
        const existingSetup = await getSetup(guild.id);
        return updateEditor(interaction, [buildSetupCard(session, guild, existingSetup)]);
      }
      if (interaction.isStringSelectMenu() && action === "removecolor") {
        const name = interaction.values[0];
        const custom = data.customPalette || [];
        const index = custom.findIndex((item) => String(item.name).toLowerCase() === String(name).toLowerCase());
        if (index >= 0) {
          custom.splice(index, 1);
          data.customPalette = custom;
          data.notice = `Removed custom colour **${name}** from the palette.`;
        } else {
          data.excludedPalette = Array.from(new Set([...(data.excludedPalette || []), name]));
          data.notice = `Removed **${name}** from the palette.`;
        }
        data.error = null;
        const existingSetup = await getSetup(guild.id);
        return updateEditor(interaction, [buildSetupCard(session, guild, existingSetup)]);
      }
      if (interaction.isButton() && action === "addcolor") {
        if (data.done) return;
        return interaction.showModal(buildAddColorModal(session));
      }
      if (interaction.isModalSubmit() && action === "addcolormodal") {
        applyAddColorModal(interaction, session, guild);
        const existingSetup = await getSetup(guild.id);
        return updateEditor(interaction, [buildSetupCard(session, guild, existingSetup)]);
      }
      if (interaction.isButton() && action === "confirm") {
        await interaction.deferUpdate().catch(() => {});
        const existingSetup = await getSetup(guild.id);
        if (!data.done) await performSetup(interaction, session, guild, existingSetup);
        const freshSetup = await getSetup(guild.id);
        return updateEditor(interaction, [buildSetupCard(session, guild, freshSetup)]);
      }
      return;
    }

    if (session.type === "crremove") {
      if (interaction.isButton() && (action === "removepanel" || action === "removeroles")) {
        await interaction.deferUpdate().catch(() => {});
        const setup = await getSetup(guild.id);
        if (!data.done) await performRemove(interaction, session, guild, setup, action === "removeroles");
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`cr:cancel:${session.id}`).setLabel("Close").setStyle(ButtonStyle.Secondary)
        );
        const card = accentCard({
          accent: data.error ? EMBED_COLORS.ERROR : EMBED_COLORS.BOT_EMBED,
          eyebrow: "SYSTEM 128 // COLOUR ROLES CLEANUP",
          heading: data.error ? "Cleanup failed" : "Cleanup complete",
          body: [data.error ? `**Error:** ${data.error}` : `**Result:** ${data.notice || "Done."}`],
          rows: [row],
          footer: "SYSTEM 128 // colour roles cleanup",
        });
        return updateEditor(interaction, [card]);
      }
      return;
    }
  } catch (ex) {
    error("colorRoles", ex);
    if (session && guild && (interaction.deferred || interaction.replied)) {
      session.data.error = "Something went wrong while updating colour roles. Please try again.";
      try {
        const existingSetup = await getSetup(guild.id);
        if (session.type === "crsetup") {
          return await updateEditor(interaction, [buildSetupCard(session, guild, existingSetup)]);
        }
      } catch {
        // fall through
      }
    }
    await respondEphemeral(interaction, "Something went wrong while updating colour roles.");
  }
}

async function openSetup(interaction, channel, layout) {
  const guild = interaction.guild;
  const existingSetup = await getSetup(guild.id);
  const selectedLayout = LAYOUT_OPTIONS.some((option) => option.value === layout)
    ? layout
    : existingSetup?.layout || "SELECT";
  const session = createSession({
    type: "crsetup",
    guildId: guild.id,
    userId: interaction.user.id,
    data: {
      channelId: channel?.id || existingSetup?.channel_id || null,
      layout: selectedLayout,
      customPalette: (existingSetup?.custom_palette || []).map((item) => ({
        name: item.name,
        color: item.color,
        emoji: item.emoji || "🎨",
      })),
      excludedPalette: [...(existingSetup?.excluded_palette || [])],
      error: null,
      notice: null,
      done: false,
    },
  });
  return updateEditor(interaction, [buildSetupCard(session, guild, existingSetup)]);
}

async function openRemove(interaction) {
  const guild = interaction.guild;
  const setup = await getSetup(guild.id);
  if (!setup) {
    const card = accentCard({
      accent: EMBED_COLORS.BOT_EMBED,
      eyebrow: "SYSTEM 128 // COLOUR ROLES",
      heading: "No colour roles setup",
      body: "There is no colour role setup to remove. Run `/colorroles setup` first.",
      footer: "SYSTEM 128 // colour roles",
    });
    return updateEditor(interaction, [card]);
  }
  const session = createSession({
    type: "crremove",
    guildId: guild.id,
    userId: interaction.user.id,
    data: { error: null, notice: null, done: false },
  });
  return updateEditor(interaction, [buildRemoveCard(session, guild, setup)]);
}

module.exports = {
  handleInteraction,
  openSetup,
  openRemove,
  buildStatusPayload: (guild, setup) => buildV2Payload([buildStatusCard(guild, setup)], { ephemeral: false }),
};
