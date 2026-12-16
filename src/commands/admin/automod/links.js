const { ApplicationCommandOptionType, EmbedBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { syncNativeAutomod } = require("@helpers/NativeAutomod");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "links",
  description: "manage the automod allowed links",
  category: "AUTOMOD",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    minArgsCount: 1,
    usage: "<add|remove|list> [domain]",
    subcommands: [
      { trigger: "add <domain>", description: "allow links from a domain" },
      { trigger: "remove <domain>", description: "remove an allowed domain" },
      { trigger: "list", description: "list allowed domains" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "add",
        description: "allow links from a domain",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "domain",
            description: "the domain to allow (e.g. youtube.com)",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "remove",
        description: "remove an allowed domain",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "domain",
            description: "the domain to remove",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "list",
        description: "list allowed domains",
        type: ApplicationCommandOptionType.Subcommand,
      },
    ],
  },

  async messageRun(message, args, data) {
    const sub = args[0].toLowerCase();
    const value = args[1];
    const response = await run(sub, value, data.settings);
    await syncNativeAutomod(message.guild, data.settings).catch(() => {});
    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const value = interaction.options.getString("domain");
    const response = await run(sub, value, data.settings);
    await syncNativeAutomod(interaction.guild, data.settings).catch(() => {});
    await interaction.followUp(response);
  },
};

async function run(sub, value, settings) {
  const domains = settings.automod.allowed_links || [];

  if (sub === "list") {
    if (!domains.length) return "No allowed domains configured.";
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLORS.BOT_EMBED)
      .setAuthor({ name: `Automod · Allowed Domains (${domains.length})` })
      .setDescription(domains.map((domain) => `\`${domain}\``).join(", ").slice(0, 4000));
    return { embeds: [embed] };
  }

  const domain = (value || "")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]
    .trim();

  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return "Provide a valid domain, e.g. `youtube.com`.";

  if (sub === "add") {
    if (domains.includes(domain)) return `\`${domain}\` is already allowed.`;
    settings.automod.allowed_links.push(domain);
    await settings.save();
    return `\`SYSTEM 128 // LINK POLICY UPDATED\` — \`${domain}\` is now allowed.`;
  }

  if (sub === "remove") {
    const index = domains.indexOf(domain);
    if (index < 0) return `\`${domain}\` is not in the allowed list.`;
    settings.automod.allowed_links.splice(index, 1);
    await settings.save();
    return `\`SYSTEM 128 // LINK POLICY UPDATED\` — \`${domain}\` is no longer allowed.`;
  }

  return "Invalid subcommand. Use `add`, `remove` or `list`.";
}
