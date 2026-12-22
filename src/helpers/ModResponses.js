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
  tempban: [
    "`SYSTEM 128 // TEMPORARY REVOCATION` — {target} has been banned for a limited time.",
    "TARGET {target} suspended. The ban will expire automatically.",
    "// TEMPBAN EXECUTED // {target} is offline until the timer runs out.",
    "SYSTEM NOTICE: {target} has been temporarily removed from the network.",
  ],
  banish: [
    "`SYSTEM 128 // BANISHED` — {target} has been stripped and exiled to the void.",
    "TARGET {target} purged of all roles. Banish protocol active.",
    "// BANISH EXECUTED // {target} is contained. No access remains.",
    "SYSTEM NOTICE: {target} has been banished from the network.",
  ],
  unbanish: [
    "`SYSTEM 128 // BANISHMENT LIFTED` — {target} may return to the network.",
    "TARGET {target} restored. Containment protocol ended.",
    "// UNBANISH EXECUTED // {target} is no longer exiled.",
    "SYSTEM NOTICE: {target} has been released from banishment.",
  ],
  lockdown: [
    "`SYSTEM 128 // LOCKDOWN` — {target} channel(s) sealed.",
    "TRANSMISSION LOCKED. {target} channel(s) are now read-only.",
    "// LOCKDOWN EXECUTED // {target} channel(s) silenced.",
    "SYSTEM NOTICE: {target} channel(s) closed to general traffic.",
  ],
  unlock: [
    "`SYSTEM 128 // LOCKDOWN LIFTED` — {target} channel(s) reopened.",
    "TRANSMISSION RESTORED. {target} channel(s) are live again.",
    "// UNLOCK EXECUTED // {target} channel(s) released.",
    "SYSTEM NOTICE: {target} channel(s) reopened to general traffic.",
  ],
  roleAdd: [
    "`SYSTEM 128 // ROLE GRANTED` — {target} received the role.",
    "TARGET {target} updated. Role assigned.",
    "// ROLE ADD EXECUTED // {target} now carries the role.",
    "SYSTEM NOTICE: role granted to {target}.",
  ],
  roleRemove: [
    "`SYSTEM 128 // ROLE REVOKED` — the role was removed from {target}.",
    "TARGET {target} updated. Role stripped.",
    "// ROLE REMOVE EXECUTED // {target} no longer carries the role.",
    "SYSTEM NOTICE: role revoked from {target}.",
  ],
  unwarn: [
    "`SYSTEM 128 // WARNING REMOVED` — one strike was erased from {target}'s record.",
    "TARGET {target} partially cleared. Warning deleted.",
    "// UNWARN EXECUTED // {target} lost one warning.",
    "SYSTEM NOTICE: one warning removed from {target}.",
  ],
  nick: [
    "`SYSTEM 128 // NICKNAME UPDATED` — {target}'s identifier changed.",
    "TARGET {target} renamed. Registry updated.",
    "// NICK EXECUTED // {target} has a new display name.",
    "SYSTEM NOTICE: nickname updated for {target}.",
  ],
  mpreg: [
    "`SYSTEM 128 // ANOMALY` — {target} is expecting. Science has no explanation.",
    "TARGET {target} is eating for two now.",
    "// BIOLOGY FAULT // {target} said it was just a big lunch.",
    "SYSTEM NOTICE: {target} is pregnant. Do not ask how.",
  ],
  jail: [
    "`SYSTEM 128 // DETAINED` — {target} is behind bars.",
    "TARGET {target} detained for public incompetence.",
    "// CONTAINMENT ACTIVE // {target} cannot leave.",
    "SYSTEM NOTICE: {target} has been jailed.",
  ],
  wanted: [
    "`SYSTEM 128 // BOUNTY POSTED` — {target} is wanted.",
    "TARGET {target} flagged. Reward on sight.",
    "// WANTED // {target} is dead or alive.",
    "SYSTEM NOTICE: a bounty has been placed on {target}.",
  ],
  rip: [
    "`SYSTEM 128 // SIGNAL LOST` — {target} is gone. Press F.",
    "TARGET {target} has flatlined.",
    "// MEMORIAL // {target} will not be missed.",
    "SYSTEM NOTICE: {target} has been laid to rest.",
  ],
  punch: [
    "`SYSTEM 128 // IMPACT` — {target} took a hit.",
    "TARGET {target} received a fist. No further action.",
    "// PUNCH EXECUTED // {target} is seeing stars.",
  ],
  bite: [
    "`SYSTEM 128 // CONTACT` — {target} has been bitten.",
    "TARGET {target} was bitten. Do not ask why.",
    "// BITE EXECUTED // {target} now has teeth marks.",
  ],
  highfive: [
    "`SYSTEM 128 // SYNC` — {target} completed a high five.",
    "TARGET {target} and partner aligned. Contact confirmed.",
    "// HIGH FIVE EXECUTED // {target} felt that.",
  ],
  yeet: [
    "`SYSTEM 128 // LAUNCH` — {target} has been yeeted.",
    "TARGET {target} left the atmosphere.",
    "// YEET EXECUTED // {target} is no longer on the map.",
  ],
  baka: [
    "`SYSTEM 128 // INSULT` — {target} is a baka.",
    "TARGET {target} has been diagnosed as a baka.",
    "// BAKA DETECTED // {target}, obviously.",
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
  tempban: "TEMPORARILY BANNED",
  banish: "BANISHED",
  unbanish: "BANISHMENT LIFTED",
  lockdown: "LOCKED DOWN",
  unlock: "LOCKDOWN LIFTED",
  roleAdd: "ROLE GRANTED",
  roleRemove: "ROLE REVOKED",
  unwarn: "WARNING REMOVED",
  nick: "NICKNAME UPDATED",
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

const POSITIVE_ACTIONS = new Set([
  "unban",
  "unbanish",
  "untimeout",
  "vunmute",
  "undeafen",
  "unlock",
  "roleAdd",
  "nick",
]);
const WARNING_ACTIONS = new Set([
  "warn",
  "unwarn",
  "timeout",
  "tempban",
  "banish",
  "lockdown",
  "roleRemove",
  "vmute",
  "deafen",
  "disconnect",
  "move",
]);

/**
 * Build an embed payload for an executed moderation action
 * @param {string} action
 * @param {Object} [details]
 * @param {string} [details.target]
 * @param {string} [details.moderator]
 * @param {string} [details.reason]
 * @param {string} [details.channel]
 * @param {Array<{name:string,value:string,inline?:boolean}>} [details.extras]
 */
function getModResponseEmbed(action, details = {}) {
  const { target, moderator, reason, channel, extras = [] } = details;
  const comment = getModResponse(action, target ?? "target", channel);
  const color = POSITIVE_ACTIONS.has(action)
    ? EMBED_COLORS.SUCCESS
    : WARNING_ACTIONS.has(action)
      ? EMBED_COLORS.WARNING
      : EMBED_COLORS.ERROR;

  const rows = [["action", STATUS_LABELS[action] || String(action).toUpperCase()]];
  if (target) rows.push(["target", target]);
  if (moderator) rows.push(["moderator", moderator]);
  rows.push(["reason", reason || "No reason provided"]);
  for (const extra of extras) {
    if (!extra?.name || extra?.value === undefined) continue;
    rows.push([String(extra.name).toLowerCase(), extra.value]);
  }

  const body = rows
    .map(([key, value]) => `${key.padEnd(10)} : ${String(value).replace(/\n+/g, " ").slice(0, 500)}`)
    .join("\n");
  const description = ["```", body, "```"].join("\n");

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(comment.slice(0, 256))
    .setDescription(description.slice(0, 4096))
    .setFooter({ text: "SYSTEM 128 // MODERATION" })
    .setTimestamp();

  return { embeds: [embed] };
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
  const title = status
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
  const cleanReason = String(reason || "No reason provided")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1000);

  const meta = [guild.name];
  let formattedDuration = null;
  if (duration) {
    formattedDuration = typeof duration === "number" ? timeformat(Math.floor(duration / 1000)) : duration;
    if (formattedDuration) meta.push(`Duration · ${formattedDuration}`);
  }

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.ERROR)
    .setAuthor({
      name: "SYSTEM 128 // MODERATION NOTICE",
      iconURL: guild.client?.user?.displayAvatarURL?.({ size: 128 }) ?? guild.iconURL?.() ?? undefined,
    })
    .setTitle(title)
    .setDescription(`> **Reason** · ${cleanReason}\n\n-# ${meta.join(" • ")}`)
    .setFooter({ text: "SYSTEM 128 // automated enforcement", iconURL: guild.iconURL() ?? undefined })
    .setTimestamp();

  if (action === "unban") {
    const invite = await createInvite(guild);
    embed
      .setColor(EMBED_COLORS.SUCCESS)
      .setDescription(
        `> **Reason** · ${cleanReason}\n\n-# ${meta.join(
          " • "
        )} • Access restored\nRejoin with the link below or ask a staff member for an invite.`
      )
      .addFields({
        name: "Rejoin Link",
        value: invite ? invite : "Ask a staff member for an invite.",
      });
  }

  await user.send({ embeds: [embed] }).catch(() => {});
}

module.exports = {
  getModResponse,
  getModResponseEmbed,
  notifyTarget,
  createInvite,
};
