const { ApplicationCommandOptionType } = require("discord.js");
const WarnSystem = require("@helpers/WarnSystem");

const ACTION_CHOICES = WarnSystem.getActionChoices();

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "maxwarn",
  description: "set manual warning ladder configuration",
  category: "ADMIN",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    minArgsCount: 1,
    subcommands: [
      {
        trigger: "limit <number>",
        description: "set the manual warning limit (edits the manual ladder final rule)",
      },
      {
        trigger: "action <action>",
        description: "set the action for the manual warning limit (edits the manual ladder)",
      },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "limit",
        description: "set the manual warning limit (edits the manual ladder final rule)",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "amount",
            description: "max number of warnings",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            minValue: 1,
            maxValue: 1000,
          },
        ],
      },
      {
        name: "action",
        description: "set the action for the manual warning limit (edits the manual ladder)",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "action",
            description: "action to perform",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: ACTION_CHOICES,
          },
        ],
      },
    ],
  },

  async messageRun(message, args, data) {
    const input = args[0].toLowerCase();
    if (!["limit", "action"].includes(input)) return message.safeReply("Invalid command usage");

    let response;
    if (input === "limit") {
      const max = parseInt(args[1]);
      if (isNaN(max) || max < 1) return message.safeReply("Max Warnings must be a valid number greater than 0");
      response = await setLimit(message.guild, max, data.settings);
    }

    if (input === "action") {
      const action = args[1]?.toUpperCase();
      if (!action || !WarnSystem.ACTIONS[action]) {
        return message.safeReply(`Not a valid action. Action can be ${WarnSystem.ACTION_NAMES.join("/")}`);
      }
      response = await setAction(message.guild, action, data.settings);
    }

    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();

    let response;
    if (sub === "limit") {
      response = await setLimit(interaction.guild, interaction.options.getInteger("amount"), data.settings);
    }

    if (sub === "action") {
      response = await setAction(interaction.guild, interaction.options.getString("action"), data.settings);
    }

    await interaction.followUp(response);
  },
};

async function setLimit(guild, limit, settings) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
    return "Max Warnings must be a valid number between 1 and 1000";
  }

  const manual = WarnSystem.getLadder(settings, "manual");
  const oldLimit = Number(settings.max_warn?.limit ?? 0);
  const existing = manual.find((rule) => rule.limit === oldLimit);
  const action = String(existing?.action || settings.max_warn?.action || "TIMEOUT").toUpperCase();
  const result = WarnSystem.upsertRule(guild, settings, "manual", {
    limit,
    action,
    duration: existing?.action === action ? existing.duration : undefined,
  });
  if (!result.ok) return result.error;

  if (existing && existing.limit !== limit) WarnSystem.removeRule(settings, "manual", existing.limit);
  settings.max_warn.limit = limit;
  settings.max_warn.action = action;
  await settings.save();
  return `Configuration saved! Manual warning ladder: ${limit} → ${WarnSystem.formatRule(result.rule)}`;
}

async function setAction(guild, action, settings) {
  const normalized = String(action || "").toUpperCase();
  if (!WarnSystem.ACTIONS[normalized]) {
    return `Not a valid action. Action can be ${WarnSystem.ACTION_NAMES.join("/")}`;
  }

  const manual = WarnSystem.getLadder(settings, "manual");
  const limit = Number(settings.max_warn?.limit ?? (manual.length ? manual[manual.length - 1].limit : 10));
  const existing = manual.find((rule) => rule.limit === limit);
  const result = WarnSystem.upsertRule(guild, settings, "manual", {
    limit,
    action: normalized,
    duration: existing?.action === normalized ? existing.duration : undefined,
  });
  if (!result.ok) return result.error;

  settings.max_warn.limit = limit;
  settings.max_warn.action = normalized;
  await settings.save();
  return `Configuration saved! Manual warning action at ${limit} warnings is set to ${normalized}`;
}
