const { getMember } = require("@schemas/Member");

const MAX_REASON_LENGTH = 200;

/**
 * Set a member's AFK status
 * @param {string} guildId
 * @param {string} memberId
 * @param {string} reason
 */
async function setAfk(guildId, memberId, reason) {
  const member = await getMember(guildId, memberId);
  const clean = (reason || "AFK").replace(/\s+/g, " ").trim().slice(0, MAX_REASON_LENGTH) || "AFK";
  member.afk = {
    reason: clean.replace(/@/g, "@\u200b"),
    since: new Date(),
  };
  await member.save();
  return member.afk;
}

/**
 * Clear a member's AFK status
 * @param {string} guildId
 * @param {string} memberId
 */
async function clearAfk(guildId, memberId) {
  const member = await getMember(guildId, memberId);
  if (!member.afk?.reason) return false;
  member.afk = { reason: null, since: null };
  await member.save();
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
 * Discord relative timestamp for an AFK "since" date
 * @param {Date|string} since
 */
function afkTimestamp(since) {
  const time = new Date(since).getTime();
  return `<t:${Math.floor(time / 1000)}:R>`;
}

module.exports = {
  setAfk,
  clearAfk,
  getAfk,
  afkTimestamp,
  MAX_REASON_LENGTH,
};
