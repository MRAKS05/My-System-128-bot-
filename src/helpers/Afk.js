const { getMember } = require("@schemas/Member");

const MAX_REASON_LENGTH = 200;
const MAX_PINGS = 25;
const AFK_NICK_PREFIX = "[AFK] ";
const MAX_NICK_LENGTH = 32;

/**
 * Prepend the AFK tag to a member's nickname (no-op if not manageable or already tagged)
 * @param {import('discord.js').GuildMember} member
 */
async function applyAfkNickname(member) {
  if (!member || !member.manageable) return false;
  const current = member.nickname ?? member.user.username;
  if (current.startsWith(AFK_NICK_PREFIX)) return true;
  const base = current.slice(0, MAX_NICK_LENGTH - AFK_NICK_PREFIX.length);
  try {
    await member.setNickname(`${AFK_NICK_PREFIX}${base}`, "AFK status set");
    return true;
  } catch {
    return false;
  }
}

/**
 * Remove the AFK tag from a member's nickname (restores username if nothing is left)
 * @param {import('discord.js').GuildMember} member
 */
async function removeAfkNickname(member) {
  if (!member || !member.manageable) return false;
  const current = member.nickname;
  if (!current || !current.startsWith(AFK_NICK_PREFIX)) return false;
  const rest = current.slice(AFK_NICK_PREFIX.length).trim();
  const base = rest && rest !== member.user.username ? rest.slice(0, MAX_NICK_LENGTH) : null;
  try {
    await member.setNickname(base, "AFK status cleared");
    return true;
  } catch {
    return false;
  }
}

/**
 * Set a member's AFK status
 * @param {string} guildId
 * @param {string} memberId
 * @param {string} reason
 * @param {import('discord.js').GuildMember} [member]
 */
async function setAfk(guildId, memberId, reason, member = null) {
  const memberData = await getMember(guildId, memberId);
  const clean = (reason || "AFK").replace(/\s+/g, " ").trim().slice(0, MAX_REASON_LENGTH) || "AFK";
  memberData.afk = {
    reason: clean.replace(/@/g, "@\u200b"),
    since: new Date(),
  };
  await memberData.save();
  // Fire-and-forget so nickname sync never delays the command reply
  if (member) applyAfkNickname(member).catch(() => {});
  return memberData.afk;
}

/**
 * Clear a member's AFK status
 * @param {string} guildId
 * @param {string} memberId
 * @param {import('discord.js').GuildMember} [member]
 */
async function clearAfk(guildId, memberId, member = null) {
  const memberData = await getMember(guildId, memberId);
  if (!memberData.afk?.reason) return false;
  memberData.afk = { reason: null, since: null };
  await memberData.save();
  if (member) removeAfkNickname(member).catch(() => {});
  return true;
}

/**
 * Get a member's AFK status, if any
 * @param {string} guildId
 * @param {string} memberId
 */
async function getAfk(guildId, memberId) {
  const member = await getMember(guildId, memberId);
  return member.afk?.reason ? member.afk : null;
}

/**
 * Discord relative timestamp, falling back to "unknown" for invalid dates
 * @param {Date|string|number} value
 */
function relativeTimestamp(value) {
  if (value === null || value === undefined || value === "") return "unknown";
  const time = new Date(value).getTime();
  if (!Number.isFinite(time) || time <= 0) return "unknown";
  return `<t:${Math.floor(time / 1000)}:R>`;
}

/**
 * Discord relative timestamp for an AFK "since" date
 * @param {Date|string} since
 */
function afkTimestamp(since) {
  return relativeTimestamp(since);
}

/**
 * Record a ping while a member is AFK
 * @param {string} guildId
 * @param {string} memberId
 * @param {Object} ping
 * @param {string} ping.author_id
 * @param {string} ping.channel_id
 * @param {string} ping.message_id
 */
async function addPing(guildId, memberId, ping) {
  const member = await getMember(guildId, memberId);
  if (!Array.isArray(member.afk_pings)) member.afk_pings = [];

  member.afk_pings.push({
    author_id: ping.author_id,
    channel_id: ping.channel_id,
    message_id: ping.message_id,
    created_at: new Date(),
  });

  if (member.afk_pings.length > MAX_PINGS) {
    member.afk_pings = member.afk_pings.slice(-MAX_PINGS);
  }

  await member.save();
}

/**
 * Return and clear a member's stored AFK pings
 * @param {string} guildId
 * @param {string} memberId
 */
async function drainPings(guildId, memberId) {
  const member = await getMember(guildId, memberId);
  const pings = member.afk_pings || [];
  member.afk_pings = [];
  await member.save();
  return pings;
}

module.exports = {
  setAfk,
  clearAfk,
  getAfk,
  relativeTimestamp,
  afkTimestamp,
  addPing,
  drainPings,
  MAX_REASON_LENGTH,
  MAX_PINGS,
};
