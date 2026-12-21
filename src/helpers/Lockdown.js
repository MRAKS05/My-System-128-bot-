const { ChannelType } = require("discord.js");

const isTextChannel = (channel) =>
  channel &&
  (channel.type === ChannelType.GuildText ||
    channel.type === ChannelType.GuildAnnouncement ||
    channel.type === ChannelType.GuildForum);

/**
 * Read the @everyone SendMessages state for a channel
 * @param {import('discord.js').GuildBasedChannel} channel
 * @returns {"allow"|"deny"|"inherit"}
 */
function readSendState(channel) {
  const overwrite = channel.permissionOverwrites.cache.get(channel.guild.roles.everyone.id);
  if (!overwrite) return "inherit";
  if (overwrite.allow.has("SendMessages")) return "allow";
  if (overwrite.deny.has("SendMessages")) return "deny";
  return "inherit";
}

/**
 * @param {"allow"|"deny"|"inherit"} state
 */
function toOverwriteValue(state) {
  if (state === "allow") return true;
  if (state === "deny") return false;
  return null;
}

/**
 * Load the persisted snapshots for a guild
 * @param {object} [settings]
 * @returns {Map<string, "allow"|"deny"|"inherit">}
 */
function storedSnapshots(settings) {
  const snapshots = new Map();
  const list = settings?.lockdown?.snapshots;
  if (!Array.isArray(list)) return snapshots;

  for (const entry of list) {
    if (!entry?.channel_id) continue;
    snapshots.set(entry.channel_id, entry.previous === "allow" || entry.previous === "deny" ? entry.previous : "inherit");
  }
  return snapshots;
}

/**
 * Persist the lockdown state so `lockdown off` survives a bot restart
 * @param {object} [settings]
 * @param {Map<string, "allow"|"deny"|"inherit">} snapshots
 */
async function persist(settings, snapshots) {
  if (!settings) return;

  const list = [...snapshots.entries()].map(([channel_id, previous]) => ({ channel_id, previous }));
  settings.lockdown = { active: list.length > 0, snapshots: list };
  await settings.save().catch(() => {});
}

/**
 * Lock a set of channels (or every text channel) for @everyone
 * @param {import('discord.js').Guild} guild
 * @param {Object} [options]
 * @param {string[]} [options.channelIds] channels to lock, defaults to every text channel
 * @param {string} [options.by]
 * @param {object} [options.settings] guild settings used to persist the snapshot
 */
async function lockdownGuild(guild, { channelIds, by, settings } = {}) {
  if (!guild) return 0;

  const ids = channelIds?.length
    ? channelIds
    : guild.channels.cache.filter((channel) => isTextChannel(channel)).map((channel) => channel.id);

  const snapshots = storedSnapshots(settings);
  let changed = 0;

  for (const id of ids) {
    const channel = guild.channels.cache.get(id);
    if (!isTextChannel(channel)) continue;

    const current = readSendState(channel);

    // already read-only before the lockdown: leave it alone so `off` does not reopen it
    if (current === "deny") continue;

    // remember the original state once; a second lockdown must not overwrite it
    const hadSnapshot = snapshots.has(channel.id);
    if (!hadSnapshot) snapshots.set(channel.id, current);

    try {
      await channel.permissionOverwrites.edit(
        guild.roles.everyone,
        { SendMessages: false },
        { reason: `Lockdown by ${by || "SYSTEM 128"}` }
      );
      changed += 1;
    } catch {
      if (!hadSnapshot) snapshots.delete(channel.id);
    }
  }

  await persist(settings, snapshots);
  return changed;
}

/**
 * Lift a lockdown and restore the snapshotted overwrites
 * @param {import('discord.js').Guild} guild
 * @param {string[]} [channelIds]
 * @param {string} [by]
 * @param {object} [settings]
 */
async function liftLockdown(guild, channelIds, by, settings) {
  if (!guild) return 0;

  const snapshots = storedSnapshots(settings);
  const hasStored = snapshots.size > 0;

  let ids;
  if (channelIds?.length) {
    ids = channelIds;
  } else if (hasStored) {
    ids = [...snapshots.keys()];
  } else {
    // no snapshot (bot restarted after an old lockdown): reopen every channel that is still denied
    ids = guild.channels.cache
      .filter((channel) => isTextChannel(channel) && readSendState(channel) === "deny")
      .map((channel) => channel.id);
  }

  let changed = 0;
  for (const channelId of ids) {
    const channel = guild.channels.cache.get(channelId);
    if (!isTextChannel(channel)) {
      snapshots.delete(channelId);
      continue;
    }

    const hasSnapshot = snapshots.has(channelId);
    if (!hasSnapshot && readSendState(channel) !== "deny") continue;

    const previous = hasSnapshot ? snapshots.get(channelId) : "inherit";

    try {
      await channel.permissionOverwrites.edit(
        guild.roles.everyone,
        { SendMessages: toOverwriteValue(previous) },
        { reason: `Lockdown lifted by ${by || "SYSTEM 128"}` }
      );
      snapshots.delete(channelId);
      changed += 1;
    } catch {
      // keep the snapshot so a retry can restore it
    }
  }

  await persist(settings, snapshots);
  return changed;
}

module.exports = {
  lockdownGuild,
  liftLockdown,
};
