const { ApplicationCommandOptionType } = require("discord.js");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "raid",
  description: "configure anti-raid join detection",
  category: "AUTOMOD",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    minArgsCount: 1,
    usage: "<on|off|status|set <joins> <window>>",
    subcommands: [
      { trigger: "on|off", description: "enable or disable anti-raid" },
      { trigger: "status", description: "show the current anti-raid settings" },
      { trigger: "set <joins> <window>", description: "joins within window seconds triggers lockdown" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "on",
        description: "enable anti-raid detection",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "off",
        description: "disable anti-raid detection",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "status",
        description: "show the current anti-raid settings",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "set",
        description: "set the join threshold and window",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "joins",
            description: "number of joins that triggers a lockdown",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 2,
            maxValue: 200,
          },
          {
            name: "window",
            description: "time window in seconds",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 10,
            maxValue: 3600,
          },
        ],
      },
    ],
  },

  async messageRun(message, args, data) {
    const sub = (args[0] || "").toLowerCase();
    const joins = Number.parseInt(args[1], 10);
    const window = Number.parseInt(args[2], 10);
    const response = await run(sub, joins, window, data.settings);
    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const joins = interaction.options.getInteger("joins");
    const window = interaction.options.getInteger("window");
    const response = await run(sub, joins, window, data.settings);
    await interaction.followUp(response);
  },
};

async function run(sub, joins, window, settings) {
  const raid = settings.automod.raid;

  if (sub === "status") {
    return [
      "`SYSTEM 128 // ANTI-RAID STATUS`",
      `> ENABLED: **${raid.enabled ? "YES" : "NO"}**`,
      `> THRESHOLD: **${raid.joins}** joins / **${raid.window}s**`,
    ].join("\n");
  }

  if (sub === "on" || sub === "off") {
    raid.enabled = sub === "on";
    await settings.save();
    return `\`SYSTEM 128 // ANTI-RAID\` — ${raid.enabled ? "armed" : "disabled"}.`;
  }

  if (sub !== "set") return "Invalid subcommand. Use `on`, `off`, `status` or `set`.";
  if (!Number.isInteger(joins) || joins < 2 || joins > 200) return "The join threshold must be between 2 and 200.";
  if (!Number.isInteger(window) || window < 10 || window > 3600) return "The window must be between 10 and 3600 seconds.";

  raid.joins = joins;
  raid.window = window;
  await settings.save();
  return `\`SYSTEM 128 // ANTI-RAID\` — lockdown triggers at **${joins}** joins in **${window}s**.`;
}
