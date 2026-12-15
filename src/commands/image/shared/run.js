const { EmbedBuilder, AttachmentBuilder, ApplicationCommandOptionType } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { getModResponse } = require("@helpers/ModResponses");

/**
 * Build a local image command
 * @param {Object} options
 * @param {string} options.name
 * @param {string} options.description
 * @param {string[]} [options.aliases]
 * @param {string} options.filename
 * @param {string} options.responseKey
 * @param {function(import('discord.js').User): Promise<{buffer: Buffer, extra?: string}>} options.prepare
 */
function createImageCommand({ name, description, aliases = [], filename, responseKey, prepare }) {
  return {
    name,
    description,
    category: "IMAGE",
    cooldown: 5,
    botPermissions: ["EmbedLinks", "AttachFiles"],
    command: {
      enabled: true,
      aliases,
      usage: "[user]",
    },
    slashCommand: {
      enabled: true,
      options: [
        {
          name: "user",
          description: "the user to render (default: you)",
          type: ApplicationCommandOptionType.User,
          required: false,
        },
      ],
    },

    async messageRun(message, args) {
      let user = message.author;
      if (args[0]) {
        const [found] = await message.client.resolveUsers(args[0], true);
        if (!found) return message.safeReply(`No user found matching ${args[0]}`);
        user = found;
      }

      const payload = await renderPayload(user);
      if (!payload) return message.safeReply("Failed to generate image");
      await message.safeReply(payload);
    },

    async interactionRun(interaction) {
      const user = interaction.options.getUser("user") || interaction.user;

      const payload = await renderPayload(user);
      if (!payload) return interaction.followUp("Failed to generate image");
      await interaction.followUp(payload);
    },
  };

  async function renderPayload(user) {
    try {
      const result = await prepare(user);
      if (!result?.buffer) return null;

      const caption = getModResponse(responseKey, user.username);
      const description = result.extra ? `${caption}\n> ${result.extra}` : caption;

      const attachment = new AttachmentBuilder(result.buffer, { name: filename });
      const embed = new EmbedBuilder()
        .setColor(EMBED_COLORS.TRANSPARENT)
        .setImage(`attachment://${filename}`)
        .setDescription(description)
        .setFooter({ text: "SYSTEM 128 // IMAGE GENERATED" });

      return { embeds: [embed], files: [attachment] };
    } catch {
      return null;
    }
  }
}

module.exports = {
  createImageCommand,
};
