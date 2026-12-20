const { ApplicationCommandOptionType, ChannelType } = require("discord.js");
const { getSetup } = require("@schemas/ColorRoleSetup");
const { openSetup, openRemove, buildStatusPayload } = require("@handlers/colorRoles");

const LAYOUTS = ["SELECT", "BUTTON", "REACTION"];

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "colorroles",
  description: "set up and manage the colour role palette",
  category: "ADMIN",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    usage: "<setup|remove|status>",
    minArgsCount: 0,
    subcommands: [
      { trigger: "setup", description: "create the colour role palette and panel (use slash for the visual setup)" },
      { trigger: "remove", description: "remove the colour panel and optional bot-created roles (use slash)" },
      { trigger: "status", description: "show the current colour roles setup" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "setup",
        description: "open the colour role setup confirmation card",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "channel",
            description: "channel where the colour role panel will be posted",
            type: ApplicationCommandOptionType.Channel,
            channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
            required: false,
          },
          {
            name: "layout",
            description: "panel layout (can also be changed in the confirmation card)",
            type: ApplicationCommandOptionType.String,
            required: false,
            choices: LAYOUTS.map((layout) => ({ name: layout, value: layout })),
          },
        ],
      },
      {
        name: "remove",
        description: "remove the colour panel and optionally bot-created roles",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "status",
        description: "show the current colour roles setup",
        type: ApplicationCommandOptionType.Subcommand,
      },
    ],
  },

  async messageRun(message, args, data) {
    const sub = (args[0] || "status").toLowerCase();
    if (sub === "status") {
      const setup = await getSetup(message.guild.id);
      if (!setup) return message.safeReply("No colour role setup configured. Use `/colorroles setup`.");
      const channel = setup.channel_id ? `<#${setup.channel_id}>` : "not posted / removed";
      const link =
        setup.channel_id && setup.panel_message_id
          ? `\n> Panel: https://discord.com/channels/${message.guild.id}/${setup.channel_id}/${setup.panel_message_id}`
          : "";
      return message.safeReply(
        `\`SYSTEM 128 // COLOUR ROLES\`\n> Layout: **${setup.layout || "SELECT"}**\n> Channel: ${channel}${link}\n> Bot-created roles: **${(setup.created_role_ids || []).length}**\n> Reused roles: **${(setup.reused_role_ids || []).length}**`
      );
    }
    if (sub === "setup") {
      return message.safeReply("Use `/colorroles setup` to open the colour role setup card (prefix cannot host the confirmation UI).");
    }
    if (sub === "remove") {
      return message.safeReply("Use `/colorroles remove` to open the colour role cleanup confirmation.");
    }
    return message.safeReply("Incorrect usage. Use `colorroles <setup|remove|status>` (setup and remove use slash commands).");
  },

  async interactionRun(interaction) {
    const sub = interaction.options.getSubcommand();
    if (sub === "setup") {
      const channel = interaction.options.getChannel("channel");
      const layout = interaction.options.getString("layout");
      return openSetup(interaction, channel, layout);
    }
    if (sub === "remove") {
      return openRemove(interaction);
    }
    if (sub === "status") {
      const setup = await getSetup(interaction.guild.id);
      return interaction.editReply(buildStatusPayload(interaction.guild, setup));
    }
    return interaction.followUp("Invalid subcommand.");
  },
};
