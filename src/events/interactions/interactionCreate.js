const { getSettings } = require("@schemas/Guild");
const {
  colorRoleHandler,
  commandHandler,
  contextHandler,
  embedBuilderHandler,
  forumPostHandler,
  quoteHandler,
  reactionRoleHandler,
  rolePanelBuilderHandler,
  statsHandler,
  suggestionHandler,
  tempVoiceHandler,
  ticketHandler,
} = require("@src/handlers");
const { InteractionType, MessageFlags } = require("discord.js");
const { GUILD_ONLY } = require("@root/config");
const { handleAutomodInteraction } = require("@helpers/AutomodPanel");
const { handleChannelRulesInteraction } = require("@helpers/ChannelRulesPanel");

/**
 * @param {import('@src/structures').BotClient} client
 * @param {import('discord.js').BaseInteraction} interaction
 */
module.exports = async (client, interaction) => {
  if (!interaction.guild) {
    return interaction
      .reply({ content: "Command can only be executed in a discord server", flags: MessageFlags.Ephemeral })
      .catch(() => {});
  }

  if (GUILD_ONLY.ENABLED && !GUILD_ONLY.GUILD_IDS.includes(interaction.guild.id)) {
    return interaction
      .reply({ content: "This bot is exclusive to Chilling Domain", flags: MessageFlags.Ephemeral })
      .catch(() => {});
  }

  // Temporary voice panel controls
  if (
    typeof interaction.customId === "string" &&
    interaction.customId.startsWith("tv:") &&
    (interaction.isButton() ||
      interaction.isStringSelectMenu() ||
      interaction.isUserSelectMenu() ||
      interaction.isModalSubmit())
  ) {
    return tempVoiceHandler.handleInteraction(interaction);
  }

  // Automod status panel controls
  if (
    typeof interaction.customId === "string" &&
    interaction.customId.startsWith("automod:") &&
    (interaction.isButton() ||
      interaction.isStringSelectMenu() ||
      interaction.isModalSubmit())
  ) {
    return handleAutomodInteraction(interaction);
  }

  // Channel rules / sticky protocol panel controls
  if (
    typeof interaction.customId === "string" &&
    interaction.customId.startsWith("chrules:") &&
    (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit())
  ) {
    return handleChannelRulesInteraction(interaction);
  }

  // Forum post review / delete confirmation buttons
  if (
    typeof interaction.customId === "string" &&
    interaction.customId.startsWith("post:") &&
    interaction.isButton()
  ) {
    return forumPostHandler.handleButton(interaction);
  }

  // Forum post duplicate appeal modal
  if (
    typeof interaction.customId === "string" &&
    interaction.customId.startsWith("post:") &&
    interaction.isModalSubmit()
  ) {
    return forumPostHandler.handleModal(interaction);
  }

  // Visual builders and colour-role setup flows
  if (typeof interaction.customId === "string") {
    if (interaction.customId.startsWith("eb:")) return embedBuilderHandler.handleInteraction(interaction);
    if (interaction.customId.startsWith("rpb:")) return rolePanelBuilderHandler.handleInteraction(interaction);
    if (interaction.customId.startsWith("cr:")) return colorRoleHandler.handleInteraction(interaction);
  }

  // Reaction role panels (buttons / select menus)
  if (typeof interaction.customId === "string" && interaction.customId.startsWith("rr:")) {
    if (interaction.isButton()) return reactionRoleHandler.handleButton(interaction);
    if (interaction.isStringSelectMenu()) return reactionRoleHandler.handleSelect(interaction);
  }

  // Slash Commands
  if (interaction.isChatInputCommand()) {
    await commandHandler.handleSlashCommand(interaction);
  }

  // Context Menu
  else if (interaction.isContextMenuCommand()) {
    const context = client.contextMenus.get(interaction.commandName);
    if (context) await contextHandler.handleContext(interaction, context);
    else return interaction.reply({ content: "An error has occurred", flags: MessageFlags.Ephemeral }).catch(() => {});
  }

  // Buttons
  else if (interaction.isButton()) {
    switch (interaction.customId) {
      case "TICKET_CREATE":
        return ticketHandler.handleTicketOpen(interaction);

      case "TICKET_CLOSE":
        return ticketHandler.handleTicketClose(interaction);

      case "SUGGEST_APPROVE":
        return suggestionHandler.handleApproveBtn(interaction);

      case "SUGGEST_REJECT":
        return suggestionHandler.handleRejectBtn(interaction);

      case "SUGGEST_DELETE":
        return suggestionHandler.handleDeleteBtn(interaction);
    }
  }

  // Select Menus
  else if (interaction.isStringSelectMenu()) {
    if (interaction.customId === quoteHandler.MENU_ID) return quoteHandler.handleSelect(interaction);
  }

  // Modals
  else if (interaction.type === InteractionType.ModalSubmit) {
    switch (interaction.customId) {
      case "SUGGEST_APPROVE_MODAL":
        return suggestionHandler.handleApproveModal(interaction);

      case "SUGGEST_REJECT_MODAL":
        return suggestionHandler.handleRejectModal(interaction);

      case "SUGGEST_DELETE_MODAL":
        return suggestionHandler.handleDeleteModal(interaction);
    }
  }

  const settings = await getSettings(interaction.guild);

  // track stats
  if (settings.stats.enabled) statsHandler.trackInteractionStats(interaction).catch(() => {});
};
