const { ChannelType } = require("discord.js");

// channelId -> previous SendMessages state (true | false | null)
const snapshots = new Map();

const isTextChannel = (channel) =>
  channel &&
  (channel.type === ChannelType.GuildText ||
    channel.type === ChannelType.GuildAnnouncement ||
    channel.type === ChannelType.GuildForum);

/**
 * Snapshot the @everyone SendMessages overwrite for a channel
 * @param {import('discord.js').GuildBasedChannel} channel
 */
function snapshotChannel(channel) {
  const overwrite = channel.permissionOverwrites.cache.get(channel.guild.roles.everyone.id);
  if (!overwrite) return null;
  if (overwrite.allow.has("SendMessages")) return true;
  if (overwrite.deny.has("SendMessages")) return false;
  return null;
}

/**
 * Lock a set of channels (or every text channel) for @everyone
 * @param {import('discord.js').Guild} guild
 * @param {Object} [options]
 * @param {string[]} [options.channelIds] channels to lock, defaults to every text channel
 * @param {string} [options.by]
 */
async function lockdownGuild(guild, { channelIds, by } = {}) {
  if (!guild) return 0;

  const ids = channelIds?.length
    ? channelIds
    : guild.channels.cache.filter((channel) => isTextChannel(channel)).map((channel) => channel.id);

  let changed = 0;
  for (const id of ids) {
    const channel = guild.channels.cache.get(id);
    if (!isTextChannel(channel)) continue;

    const previous = snapshotChannel(channel);
    if (previous === false) {
      snapshots.set(channel.id, false); // already locked: keep the state to restore later
      continue;
    }
    snapshots.set(channel.id, previous);

    try {
      await channel.permissionOverwrites.edit(
        guild.roles.everyone,
        { SendMessages: false },
        { reason: `Lockdown by ${by || "SYSTEM 128"}` }
      );
      changed += 1;
    } catch {
      snapshots.delete(channel.id);
    }
  }

  return changed;
}

/**
 * Lift a lockdown and restore the snapshotted overwrites
 * @param {import('discord.js').Guild} guild
 * @param {string[]} [channelIds]
 * @param {string} [by]
 */
async function liftLockdown(guild, channelIds, by) {
  if (!guild) return 0;

  const ids = channelIds?.length ? channelIds : [...snapshots.keys()];

  let changed = 0;
  for (const channelId of ids) {
    const channel = guild.channels.cache.get(channelId);
    if (!isTextChannel(channel)) {
      snapshots.delete(channelId);
      continue;
    }

    const previous = snapshots.has(channelId) ? snapshots.get(channelId) : null;

    try {
      await channel.permissionOverwrites.edit(
        guild.roles.everyone,
        { SendMessages: previous === true ? true : previous === false ? false : null },
        { reason: `Lockdown lifted by ${by || "SYSTEM 128"}` }
      );
      snapshots.delete(channelId);
      changed += 1;
    } catch {
      // keep the snapshot so a retry can restore it
    }
  }

  return changed;
}

module.exports = {
  lockdownGuild,
  liftLockdown,
};
