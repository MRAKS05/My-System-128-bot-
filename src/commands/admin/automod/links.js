const { ApplicationCommandOptionType, EmbedBuilder } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { syncNativeAutomod } = require("@helpers/NativeAutomod");
const { splitCommaList, normalizeDomain } = require("@helpers/AutomodParsing");
const { SENSITIVITY_LEVELS, getSourceSummary, checkDomain } = require("@helpers/ThreatLists");

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "links",
  description: "manage the automod link filtering and allowed domains",
  category: "AUTOMOD",
  userPermissions: ["ManageGuild"],
  command: {
    enabled: true,
    minArgsCount: 1,
    usage: "<add|remove|list|test|sensitivity> [domains]",
    subcommands: [
      { trigger: "add <domain>, <domain>", description: "trust one or more domains (comma-separated)" },
      { trigger: "remove <domain>, <domain>", description: "remove one or more allowed domains (comma-separated)" },
      { trigger: "list", description: "list allowed domains and link threat-list sensitivity" },
      { trigger: "test <domain>", description: "check how a domain or link is classified" },
      { trigger: "sensitivity <low|medium|high>", description: "set how aggressive the online threat-list check is" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "add",
        description: "trust domains (comma-separated)",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "domain",
            description: "domain(s) to allow, separated by commas (e.g. youtube.com, example.com)",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "remove",
        description: "remove allowed domains (comma-separated)",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "domain",
            description: "domain(s) to remove, separated by commas",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "list",
        description: "list allowed domains and link sensitivity",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "test",
        description: "check whether a domain or link would be blocked",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "domain",
            description: "domain or URL to test (e.g. pornhub.com or tenor.com)",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "sensitivity",
        description: "set link threat-list sensitivity",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "level",
            description: "low = scam + adult; medium adds phishing; high adds OpenPhish and risky-host checks",
            type: ApplicationCommandOptionType.String,
            required: true,
            choices: [
              { name: "Low — scam + adult", value: "low" },
              { name: "Medium — add phishing feeds", value: "medium" },
              { name: "High — add heuristics", value: "high" },
            ],
          },
        ],
      },
    ],
  },

  async messageRun(message, args, data) {
    const sub = args[0].toLowerCase();
    const value = args.slice(1).join(" ").trim();
    const response = await run(sub, value, data.settings);
    if (["add", "remove", "sensitivity"].includes(sub)) {
      await syncNativeAutomod(message.guild, data.settings).catch(() => {});
    }
    await message.safeReply(response);
  },

  async interactionRun(interaction, data) {
    const sub = interaction.options.getSubcommand();
    const value =
      sub === "sensitivity" ? interaction.options.getString("level") : interaction.options.getString("domain");
    const response = await run(sub, value, data.settings);
    if (["add", "remove", "sensitivity"].includes(sub)) {
      await syncNativeAutomod(interaction.guild, data.settings).catch(() => {});
    }
    await interaction.followUp(response);
  },
};

async function run(sub, value, settings) {
  const domains = Array.isArray(settings.automod.allowed_links)
    ? settings.automod.allowed_links
    : (settings.automod.allowed_links = []);
  const sensitivity = SENSITIVITY_LEVELS.includes(settings.automod.link_sensitivity)
    ? settings.automod.link_sensitivity
    : "medium";

  if (sub === "list") {
    const embed = new EmbedBuilder()
      .setColor(EMBED_COLORS.BOT_EMBED)
      .setAuthor({ name: `Automod · Allowed Domains (${domains.length})` })
      .setDescription(domains.map((domain) => `\`${domain}\``).join(", ").slice(0, 4000) || "No allowed domains configured.")
      .addFields({
        name: "Link sensitivity",
        value: `\`${sensitivity}\` — ${getSourceSummary(sensitivity).join(", ")}${
          sensitivity === "high" ? " + risky-host heuristics" : ""
        }`,
        inline: false,
      });
    return { embeds: [embed] };
  }

  if (sub === "test") {
    const domain = normalizeDomain(value);
    if (!domain) return "Provide a valid domain or URL to test, e.g. `pornhub.com` or `https://tenor.com/view/...`.";
    const allowed = splitCommaList(domains)
      .map((entry) => normalizeDomain(entry))
      .filter(Boolean);
    const isAllowed = allowed.some((entry) => domain === entry || domain.endsWith("." + entry));
    if (isAllowed) {
      return `\`${domain}\` is **allowed** — it is on the allowed domains list${sensitivity === "high" ? " (bypasses heuristics)" : ""}.`;
    }
    const verdict = await checkDomain(domain, sensitivity);
    if (verdict.malicious) {
      return `\`${domain}\` would be **blocked** at \`${sensitivity}\` sensitivity — ${verdict.reason || verdict.source}.`;
    }
    return `\`${domain}\` is **not flagged** at \`${sensitivity}\` sensitivity.`;
  }

  if (sub === "sensitivity") {
    const level = String(value || "").toLowerCase();
    if (!SENSITIVITY_LEVELS.includes(level)) return "Sensitivity must be `low`, `medium` or `high`.";
    settings.automod.link_sensitivity = level;
    await settings.save();
    const note = settings.automod.anti_links
      ? ""
      : "\nLink filtering is currently off — this setting will apply once `/autodelete links` is enabled.";
    const detail = `${getSourceSummary(level).join(", ")}${level === "high" ? " + risky-host heuristics" : ""}`;
    return `\`SYSTEM 128 // LINK POLICY UPDATED\` — sensitivity is now **${level}** (${detail}).${note}`;
  }

  if (sub !== "add" && sub !== "remove") {
    return "Invalid subcommand. Use `add`, `remove`, `list`, `test` or `sensitivity`.";
  }

  const rawEntries = splitCommaList(value);
  if (!rawEntries.length) return "Provide one or more domains, separated by commas (e.g. `youtube.com, example.com`).";

  const valid = [];
  const invalid = [];
  for (const entry of rawEntries) {
    const domain = normalizeDomain(entry);
    if (!domain) invalid.push(entry);
    else if (!valid.includes(domain)) valid.push(domain);
  }

  if (!valid.length) return "Provide a valid domain, e.g. `youtube.com`.";

  if (sub === "add") {
    const added = [];
    const already = [];
    for (const domain of valid) {
      if (domains.includes(domain)) already.push(domain);
      else {
        domains.push(domain);
        added.push(domain);
      }
    }
    if (!added.length) {
      return `${already.map((domain) => `\`${domain}\``).join(", ")} already allowed.`;
    }
    await settings.save();
    const lines = [`\`SYSTEM 128 // LINK POLICY UPDATED\` — allowed: ${added.map((d) => `\`${d}\``).join(", ")}`];
    if (already.length) lines.push(`Already allowed: ${already.map((d) => `\`${d}\``).join(", ")}`);
    if (invalid.length) lines.push(`Invalid: ${invalid.join(", ")}`);
    return lines.join("\n");
  }

  const removed = [];
  const missing = [];
  for (const domain of valid) {
    const index = domains.indexOf(domain);
    if (index < 0) missing.push(domain);
    else {
      domains.splice(index, 1);
      removed.push(domain);
    }
  }
  if (!removed.length) return `${missing.map((domain) => `\`${domain}\``).join(", ")} not in the allowed list.`;
  await settings.save();
  const lines = [`\`SYSTEM 128 // LINK POLICY UPDATED\` — removed: ${removed.map((d) => `\`${d}\``).join(", ")}`];
  if (missing.length) lines.push(`Not allowed: ${missing.map((d) => `\`${d}\``).join(", ")}`);
  if (invalid.length) lines.push(`Invalid: ${invalid.join(", ")}`);
  return lines.join("\n");
}
