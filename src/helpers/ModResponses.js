const { EmbedBuilder, ChannelType } = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { timeformat } = require("@helpers/Utils");

const SUCCESS_MESSAGES = {
  ban: [
    "`SYSTEM 128 // ACCESS REVOKED` — {target} has been banned.",
    "TARGET {target} removed from the network. Ban protocol complete.",
    "// BAN EXECUTED // {target} is no longer authorized.",
    "SYSTEM NOTICE: {target} has been banned. Compliance is mandatory.",
  ],
  kick: [
    "`SYSTEM 128 // EJECT` — {target} has been kicked.",
    "TARGET {target} disconnected from the server. Have a nice cycle.",
    "// KICK EXECUTED // {target} was removed. Re-entry available.",
    "SYSTEM NOTICE: {target} has been ejected from the network.",
  ],
  softban: [
    "`SYSTEM 128 // PURGE` — {target} has been softbanned.",
    "TARGET {target} wiped and ejected. Message cache cleared.",
    "// SOFTBAN EXECUTED // {target} removed, history scrubbed.",
    "SYSTEM NOTICE: {target} has been purged. The door remains open.",
  ],
  timeout: [
    "`SYSTEM 128 // MUTE PROTOCOL` — {target} has been timed out.",
    "TARGET {target} silenced. Communication channel locked.",
    "// TIMEOUT EXECUTED // {target} is on temporary mute.",
    "SYSTEM NOTICE: {target} is off the grid for a while.",
  ],
  untimeout: [
    "`SYSTEM 128 // MUTE LIFTED` — {target} can speak again.",
    "TARGET {target} restored. Communication channel reopened.",
    "// TIMEOUT CLEARED // {target} is back online.",
    "SYSTEM NOTICE: {target} has been released from silence.",
  ],
  warn: [
    "`SYSTEM 128 // WARNING LOGGED` — {target} has been warned.",
    "TARGET {target} flagged. Strike recorded in the registry.",
    "// WARN EXECUTED // {target}, this is your warning.",
    "SYSTEM NOTICE: {target} received a warning. Behavior logged.",
  ],
  unban: [
    "`SYSTEM 128 // ACCESS RESTORED` — {target} has been unbanned.",
    "TARGET {target} re-authorized. Welcome back to the network.",
    "// UNBAN EXECUTED // {target} may return.",
    "SYSTEM NOTICE: {target} has been unbanned. Second chance granted.",
  ],
  vmute: [
    "`SYSTEM 128 // VOICE MUTE` — {target}'s voice channel locked.",
    "TARGET {target} mic access revoked.",
    "// VMUTE EXECUTED // {target} cannot transmit audio.",
    "SYSTEM NOTICE: {target} is voice-muted.",
  ],
  vunmute: [
    "`SYSTEM 128 // VOICE RESTORED` — {target} can transmit again.",
    "TARGET {target} mic access restored.",
    "// VUNMUTE EXECUTED // {target} is audible once more.",
    "SYSTEM NOTICE: {target} has been voice-unmuted.",
  ],
  deafen: [
    "`SYSTEM 128 // AUDIO CUT` — {target} has been deafened.",
    "TARGET {target} receive channel disabled.",
    "// DEAFEN EXECUTED // {target} cannot receive audio.",
    "SYSTEM NOTICE: {target} is deafened.",
  ],
  undeafen: [
    "`SYSTEM 128 // AUDIO RESTORED` — {target} can hear again.",
    "TARGET {target} receive channel reopened.",
    "// UNDEAFEN EXECUTED // {target} is listening once more.",
    "SYSTEM NOTICE: {target} has been undeafened.",
  ],
  disconnect: [
    "`SYSTEM 128 // LINK TERMINATED` — {target} disconnected from voice.",
    "TARGET {target} removed from the voice channel.",
    "// DISCONNECT EXECUTED // {target} is out of the call.",
    "SYSTEM NOTICE: {target} has been disconnected.",
  ],
  move: [
    "`SYSTEM 128 // RELOCATION` — {target} moved to {channel}.",
    "TARGET {target} routed to {channel}.",
    "// MOVE EXECUTED // {target} is now in {channel}.",
    "SYSTEM NOTICE: {target} transferred to {channel}.",
  ],
};

const STATUS_LABELS = {
  ban: "BANNED",
  kick: "KICKED",
  softban: "SOFTBANNED",
  timeout: "TIMED OUT",
  untimeout: "RELEASED FROM TIMEOUT",
  warn: "WARNED",
  unban: "UNBANNED",
  vmute: "VOICE MUTED",
  vunmute: "VOICE UNMUTED",
  deafen: "DEAFENED",
  undeafen: "UNDEAFENED",
  disconnect: "DISCONNECTED FROM VOICE",
  move: "MOVED TO ANOTHER VOICE CHANNEL",
};

/**
 * Returns a random success sentence for the given moderation action
 * @param {string} action
 * @param {string} targetName
 * @param {string} [channelName]
 */
function getModResponse(action, targetName, channelName) {
  const list = SUCCESS_MESSAGES[action];
  if (!list || !list.length) return `${targetName} has been ${action}.`;
  const template = list[Math.floor(Math.random() * list.length)];
  return template.replace(/\{target\}/g, () => targetName).replace(/\{channel\}/g, () => channelName ?? "");
}

/**
 * Create a permanent invite link for the guild
 * @param {import('discord.js').Guild} guild
 */
async function createInvite(guild) {
  const me = guild.members.me;
  if (!me) return null;

  const canInvite = (channel) => channel?.permissionsFor(me)?.has(["ViewChannel", "CreateInstantInvite"]);

  let channel = canInvite(guild.systemChannel) ? guild.systemChannel : null;
  if (!channel) {
    channel = guild.channels.cache.find((ch) => ch.type === ChannelType.GuildText && canInvite(ch));
  }
  if (!channel) return null;

  try {
    const invite = await guild.invites.create(channel, {
      maxAge: 0,
      maxUses: 0,
      unique: false,
      reason: "Unban re-invite",
    });
    return invite.url;
  } catch {
    return null;
  }
}

/**
 * DM the target about the moderation action taken against them
 * @param {import('discord.js').GuildMember|import('discord.js').User} target
 * @param {Object} options
 * @param {import('discord.js').Guild} options.guild
 * @param {string} options.action
 * @param {string} [options.reason]
 * @param {number|string} [options.duration]
 */
async function notifyTarget(target, { guild, action, reason, duration }) {
  const user = target?.user ?? target;
  if (!user?.send) return;

  const status = STATUS_LABELS[action] ?? action.toUpperCase();
  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.ERROR)
    .setTitle("SYSTEM 128 // MODERATION NOTICE")
    .setDescription(`STATUS: **${status}**\nSERVER: **${guild.name}**`)
    .setFooter({ text: "SYSTEM 128 // automated enforcement", iconURL: guild.iconURL() ?? undefined })
    .setTimestamp();

  const fields = [{ name: "REASON", value: (reason || "No reason provided").slice(0, 1000) }];
  if (duration) {
    const formatted = typeof duration === "number" ? timeformat(Math.floor(duration / 1000)) : duration;
    if (formatted) fields.push({ name: "DURATION", value: formatted });
  }
  embed.addFields(fields);

  if (action === "unban") {
    const invite = await createInvite(guild);
    embed
      .setColor(EMBED_COLORS.SUCCESS)
      .setDescription(
        `STATUS: **${status}**\nSERVER: **${guild.name}**\n\nACCESS RESTORED. You are welcome back in the network.`
      )
      .addFields({
        name: "REJOIN LINK",
        value: invite ? invite : "Ask a staff member for an invite.",
      });
  }

  await user.send({ embeds: [embed] }).catch(() => {});
}

module.exports = {
  getModResponse,
  notifyTarget,
  createInvite,
};
