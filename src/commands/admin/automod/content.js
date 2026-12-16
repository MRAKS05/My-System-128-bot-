const { ApplicationCommandOptionType } = require("discord.js");
const { syncNativeAutomod } = require("@helpers/NativeAutomod");

const CHECKS = {
  duplicates: "duplicate messages",
  caps: "excessive caps",
  zalgo: "zalgo text",
};

const ALIASES = {
  duplicate: "duplicates",
  duplicates: "duplicates",
  cap: "caps",
  caps: "caps",
  zalgo: "zalgo",
};

const SLASH_CHECKS = ["duplicates", "duplicate", "caps", "cap", "zalgo"];

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "content",
  description: "toggle automod content checks",
  category: "AUTOMOD",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    minArgsCount: 2,
    usage: "<duplicates|caps|zalgo> <on|off>",
    subcommands: [
      { trigger: "duplicates|duplicate <on|off>", description: "detect repeated messages" },
      { trigger: "caps|cap <on|off>", description: "detect excessive uppercase" },
      { trigger: "zalgo <on|off>", description: "detect combining-mark floods" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: SLASH_CHECKS.map((name) => {
      const canonical = ALIASES[name];
      return {
        name,
        description: `toggle detection of ${CHECKS[canonical]}`,
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "status",
            description: "configuration status",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: [
              { name: "ON", value: "ON" },
              { name: "OFF", value: "OFF" },
            ],
          },
        ],
      };
    }),
  },

  async messageRun(message, args, data) {
    const check = (args[0] || "").toLowerCase();
    const status = (args[1] || "").toLowerCase();
    const response = await run(check, status, data.settings);
    await syncNativeAutomod(message.guild, data.settings).catch(() => {});
    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const check = interaction.options.getSubcommand();
    const status = interaction.options.getString("status");
    const response = await run(check, status, data.settings);
    await syncNativeAutomod(interaction.guild, data.settings).catch(() => {});
    await interaction.followUp(response);
  },
};

async function run(checkInput, status, settings) {
  const check = ALIASES[String(checkInput || "").toLowerCase()];
  if (!check) return "Invalid check. Use `duplicates`, `caps` or `zalgo`.";
  if (!["on", "off"].includes(String(status || "").toLowerCase())) {
    return "Invalid status. Value must be `on/off`.";
  }

  const enabled = String(status).toLowerCase() === "on";
  settings.automod[check] = enabled;
  await settings.save();

  return `\`SYSTEM 128 // AUTOMOD\` — ${CHECKS[check]} is now **${enabled ? "enabled" : "disabled"}**.`;
}
