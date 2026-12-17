const { PREFIX_COMMANDS } = require("@root/config");

const JOIN_VARIABLES = [
  { key: "user", description: "member's username", example: "Alex" },
  { key: "username", description: "same as {user}", example: "Alex" },
  { key: "displayName", description: "server display name", example: "Alex ✨" },
  { key: "nickname", description: "nickname or username", example: "Alex ✨" },
  { key: "mention", description: "mentions the member", example: "@Alex" },
  { key: "tag", description: "legacy username tag", example: "Alex#0001" },
  { key: "id", description: "member's user ID", example: "123456789012345678" },
  { key: "avatar", description: "member's avatar URL", example: "https://..." },
  { key: "server", description: "server name", example: "Chilling Domain" },
  { key: "memberCount", description: "current member count", example: "1280" },
  { key: "boostCount", description: "current boost count", example: "14" },
  { key: "createdAt", description: "account creation (relative)", example: "2 years ago" },
  { key: "joinedAt", description: "server join time (relative)", example: "just now" },
];

const STATUS_VARIABLES = [
  { key: "servers", description: "number of servers", example: "1" },
  { key: "members", description: "total members across servers", example: "1280" },
  { key: "humans", description: "cached human members", example: "1200" },
  { key: "bots", description: "cached bot accounts", example: "80" },
  { key: "channels", description: "cached channels", example: "64" },
  { key: "roles", description: "cached roles", example: "42" },
  { key: "boosters", description: "active server boosts", example: "14" },
  { key: "uptime", description: "how long the bot has been online", example: "2h 15m" },
  { key: "ping", description: "gateway latency", example: "42ms" },
  { key: "time", description: "current time (relative)", example: "3:24 PM" },
  { key: "date", description: "current date", example: "Dec 17, 2026" },
  { key: "prefix", description: "bot prefix", example: "s!" },
];

/**
 * Format milliseconds into a compact uptime string (e.g. 2h 15m)
 * @param {number} ms
 */
function formatUptime(ms) {
  const totalMinutes = Math.floor((ms || 0) / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/**
 * Replace {variable} placeholders in a template string. Unknown keys are left intact.
 * @param {string} template
 * @param {Record<string, string|number|(() => string|number)>} context
 */
function resolveTemplate(template, context = {}) {
  if (typeof template !== "string" || !template) return "";
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => {
    const value = context[key];
    if (value === undefined || value === null) return match;
    try {
      return String(typeof value === "function" ? value() : value);
    } catch {
      return match;
    }
  });
}

/**
 * Build placeholder context for a guild member (join messages)
 * @param {import("discord.js").GuildMember} member
 */
function buildMemberContext(member) {
  const user = member.user;
  const nowSec = Math.floor(Date.now() / 1000);
  return {
    user: user.username,
    username: user.username,
    displayName: member.displayName || user.username,
    nickname: member.nickname || user.username,
    mention: `<@${member.id}>`,
    tag: user.tag || user.username,
    id: member.id,
    avatar: typeof user.displayAvatarURL === "function" ? user.displayAvatarURL({ extension: "png", size: 256 }) : "",
    server: member.guild?.name || "",
    memberCount: member.guild?.memberCount ?? 0,
    boostCount: member.guild?.premiumSubscriptionCount ?? 0,
    createdAt: `<t:${Math.floor((user.createdTimestamp || Date.now()) / 1000)}:R>`,
    joinedAt: `<t:${member.joinedTimestamp ? Math.floor(member.joinedTimestamp / 1000) : nowSec}:R>`,
  };
}

/**
 * Build live placeholder context for the bot (profile status / note)
 * @param {import("@src/structures").BotClient} client
 */
function buildClientContext(client) {
  const guilds = client.guilds.cache;
  let members = 0;
  let bots = 0;
  let roles = 0;
  let boosters = 0;
  guilds.forEach((guild) => {
    members += guild.memberCount || 0;
    boosters += guild.premiumSubscriptionCount || 0;
    roles += guild.roles?.cache?.size || 0;
    bots += guild.members?.cache?.filter((m) => m.user?.bot).size || 0;
  });
  const nowSec = Math.floor(Date.now() / 1000);
  return {
    servers: guilds.size,
    members,
    humans: Math.max(0, members - bots),
    bots,
    channels: client.channels?.cache?.size || 0,
    roles,
    boosters,
    uptime: formatUptime(client.uptime || 0),
    ping: `${Math.max(0, Math.round(client.ws.ping || 0))}ms`,
    time: `<t:${nowSec}:t>`,
    date: `<t:${nowSec}:D>`,
    prefix: PREFIX_COMMANDS.DEFAULT_PREFIX,
  };
}

/**
 * Build a readable variable list for a help subcommand
 * @param {Array<{key:string, description:string, example:string}>} variables
 */
function formatVariableHelp(variables) {
  const width = Math.max(...variables.map((v) => v.key.length + 2));
  return variables
    .map((v) => `{${v.key}}`.padEnd(width + 2) + `→ ${v.description}`)
    .join("\n");
}

module.exports = {
  JOIN_VARIABLES,
  STATUS_VARIABLES,
  formatUptime,
  resolveTemplate,
  buildMemberContext,
  buildClientContext,
  formatVariableHelp,
};
