const { ChannelType, OverwriteType } = require("discord.js");

const GUILD_MEDIA = ChannelType.GuildMedia ?? 16;
const CHANNEL_LOCK_PERMISSIONS = [
  "SendMessages",
  "SendMessagesInThreads",
  "CreatePublicThreads",
  "CreatePrivateThreads",
];
const THREAD_LOCK_PERMISSIONS = ["SendMessagesInThreads"];

const isTextChannel = (channel) =>
  channel &&
  (channel.type === ChannelType.GuildText ||
    channel.type === ChannelType.GuildAnnouncement ||
    channel.type === ChannelType.GuildForum ||
    channel.type === GUILD_MEDIA);

const isThreadChannel = (channel) =>
  channel &&
  (typeof channel.isThread === "function"
    ? channel.isThread()
    : channel.type === ChannelType.GuildPublicThread ||
      channel.type === ChannelType.GuildPrivateThread ||
      channel.type === ChannelType.GuildNewsThread);

/**
 * Read a permission's state from an overwrite
 * @param {import('discord.js').PermissionOverwrite | undefined} overwrite
 * @param {string} permission
 * @returns {"allow"|"deny"|"inherit"}
 */
function readPermissionState(overwrite, permission) {
  if (!overwrite) return "inherit";
  if (overwrite.allow.has(permission)) return "allow";
  if (overwrite.deny.has(permission)) return "deny";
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

const snapshotKey = (channelId, targetType, targetId, permission) =>
  `${channelId}|${targetType}|${targetId}|${permission}`;

/**
 * Store the original state for a target/permission once; repeated lockdowns must not overwrite it
 */
function addSnapshot(snapshots, entry) {
  const key = snapshotKey(entry.channel_id, entry.target_type, entry.target_id, entry.permission);
  if (snapshots.has(key)) return { key, added: false };
  snapshots.set(key, entry);
  return { key, added: true };
}

/**
 * Load persisted snapshots (supports the legacy @everyone SendMessages format)
 * @param {object} [settings]
 * @param {import('discord.js').Guild} guild
 */
function loadSnapshots(settings, guild) {
  const snapshots = new Map();
  const list = settings?.lockdown?.snapshots;
  if (!Array.isArray(list)) return snapshots;

  for (const entry of list) {
    if (!entry?.channel_id) continue;

    const overwrites = Array.isArray(entry.overwrites) ? entry.overwrites : [];
    if (overwrites.length > 0) {
      for (const overwrite of overwrites) {
        if (!overwrite?.target_id || !overwrite?.permission) continue;
        const target_type = overwrite.target_type === "member" ? "member" : "role";
        const key = snapshotKey(entry.channel_id, target_type, overwrite.target_id, overwrite.permission);
        snapshots.set(key, {
          channel_id: entry.channel_id,
          target_id: overwrite.target_id,
          target_type,
          permission: overwrite.permission,
          previous: overwrite.previous === "allow" || overwrite.previous === "deny" ? overwrite.previous : "inherit",
        });
      }
      continue;
    }

    if (entry.previous !== undefined) {
      const target_id = guild.id;
      const key = snapshotKey(entry.channel_id, "role", target_id, "SendMessages");
      snapshots.set(key, {
        channel_id: entry.channel_id,
        target_id,
        target_type: "role",
        permission: "SendMessages",
        previous: entry.previous === "allow" || entry.previous === "deny" ? entry.previous : "inherit",
      });
    }
  }

  return snapshots;
}

/**
 * Persist the lockdown state so `lockdown off` survives a bot restart
 */
async function persist(settings, snapshots) {
  if (!settings) return;

  const grouped = new Map();
  for (const entry of snapshots.values()) {
    let overwrites = grouped.get(entry.channel_id);
    if (!overwrites) {
      overwrites = [];
      grouped.set(entry.channel_id, overwrites);
    }
    overwrites.push({
      target_id: entry.target_id,
      target_type: entry.target_type,
      permission: entry.permission,
      previous: entry.previous,
    });
  }

  const list = [...grouped.entries()].map(([channel_id, overwrites]) => ({ channel_id, overwrites }));
  if (!settings.lockdown) settings.lockdown = {};
  settings.lockdown.active = list.length > 0;
  settings.lockdown.snapshots = list;
  await settings.save().catch(() => {});
}

/**
 * Apply one channel's overwrites to a role's current permission state
 */
function applyChannelOverwrites(channel, role, permission, current) {
  const everyone = channel.guild.roles.everyone;
  const everyoneOverwrite = channel.permissionOverwrites.cache.get(everyone.id);
  const roleOverwrite = channel.permissionOverwrites.cache.get(role.id);

  let allowed = current;
  if (everyoneOverwrite) {
    if (everyoneOverwrite.allow.has(permission)) allowed = true;
    else if (everyoneOverwrite.deny.has(permission)) allowed = false;
  }
  if (roleOverwrite && role.id !== everyone.id) {
    if (roleOverwrite.allow.has(permission)) allowed = true;
    else if (roleOverwrite.deny.has(permission)) allowed = false;
  }
  return allowed;
}

/**
 * Whether a member holding only this role (plus @everyone) can use a permission before lockdown
 */
function roleCanUsePermission(channel, role, permission) {
  const guild = channel.guild;
  const everyone = guild.roles.everyone;
  if (role.permissions.has("Administrator") || everyone.permissions.has("Administrator")) return true;

  let allowed = role.permissions.has(permission) || everyone.permissions.has(permission);
  if (isThreadChannel(channel)) {
    const parent = channel.parent || guild.channels.cache.get(channel.parentId);
    if (parent) allowed = applyChannelOverwrites(parent, role, permission, allowed);
  }
  return applyChannelOverwrites(channel, role, permission, allowed);
}

/**
 * Roles that must never be denied (immune roles + bot roles + Administrator roles)
 * and roles that must keep the permissions they currently have
 */
function getRoleSets(guild, settings) {
  const configured = [...(settings?.lockdown?.immune_roles || []), ...(settings?.mod_roles || [])].filter(Boolean);
  const exempt = new Set(configured);
  const allow = new Set(configured);

  const me = guild.members.me;
  if (me?.roles?.cache) {
    for (const roleId of me.roles.cache.keys()) exempt.add(roleId);
    if (me.roles.highest) allow.add(me.roles.highest.id);
  }

  for (const role of guild.roles.cache.values()) {
    if (role.id === guild.id) continue;
    if (role.permissions.has("Administrator")) exempt.add(role.id);
  }

  return { exempt, allow };
}

function hasAnyRole(member, roleIds) {
  if (!member?.roles?.cache) return false;
  for (const roleId of roleIds) {
    if (member.roles.cache.has(roleId)) return true;
  }
  return false;
}

/**
 * Lock a single channel/thread for everyone except immune roles
 */
async function lockChannel(channel, permissions, { guild, exemptRoles, allowRoles, snapshots, reason }) {
  const everyone = guild.roles.everyone;
  const edits = new Map();

  const queueEdit = (target, targetId, targetType, permission, value, snapshot) => {
    const editKey = `${targetType}:${targetId}`;
    let edit = edits.get(editKey);
    if (!edit) {
      edit = { target, target_id: targetId, target_type: targetType, options: {}, snapshotKeys: [] };
      edits.set(editKey, edit);
    }
    edit.options[permission] = value;
    if (snapshot?.added) edit.snapshotKeys.push(snapshot.key);
  };

  // 1. @everyone: deny every lockdown permission
  const everyoneOverwrite = channel.permissionOverwrites.cache.get(everyone.id);
  for (const permission of permissions) {
    const previous = readPermissionState(everyoneOverwrite, permission);
    if (previous === "deny") continue;
    const snapshot = addSnapshot(snapshots, {
      channel_id: channel.id,
      target_id: everyone.id,
      target_type: "role",
      permission,
      previous,
    });
    queueEdit(everyone, everyone.id, "role", permission, false, snapshot);
  }

  // 2. Non-exempt role/member overwrites that currently allow a lockdown permission
  for (const [targetId, overwrite] of channel.permissionOverwrites.cache) {
    if (targetId === everyone.id) continue;

    const isRole = overwrite.type === OverwriteType.Role;
    let target;
    let targetType;

    if (isRole) {
      const role = guild.roles.cache.get(targetId);
      if (!role) continue;
      if (exemptRoles.has(role.id) || role.permissions.has("Administrator")) continue;
      target = role;
      targetType = "role";
    } else {
      const member = guild.members.cache.get(targetId);
      if (!member) continue;
      if (member.permissions.has("Administrator") || hasAnyRole(member, exemptRoles)) continue;
      target = member;
      targetType = "member";
    }

    for (const permission of permissions) {
      if (readPermissionState(overwrite, permission) !== "allow") continue;
      const snapshot = addSnapshot(snapshots, {
        channel_id: channel.id,
        target_id: targetId,
        target_type: targetType,
        permission,
        previous: "allow",
      });
      queueEdit(target, targetId, targetType, permission, false, snapshot);
    }
  }

  // 3. Immune roles: keep the permissions they already had before lockdown
  for (const roleId of allowRoles) {
    const role = guild.roles.cache.get(roleId);
    if (!role || role.id === everyone.id) continue;
    if (role.permissions.has("Administrator")) continue;

    const roleOverwrite = channel.permissionOverwrites.cache.get(role.id);
    for (const permission of permissions) {
      if (!roleCanUsePermission(channel, role, permission)) continue;
      const previous = readPermissionState(roleOverwrite, permission);
      if (previous !== "inherit") continue;
      const snapshot = addSnapshot(snapshots, {
        channel_id: channel.id,
        target_id: role.id,
        target_type: "role",
        permission,
        previous,
      });
      queueEdit(role, role.id, "role", permission, true, snapshot);
    }
  }

  let changed = false;
  for (const edit of edits.values()) {
    try {
      await channel.permissionOverwrites.edit(edit.target, edit.options, { reason });
      changed = true;
    } catch {
      for (const key of edit.snapshotKeys) snapshots.delete(key);
    }
  }

  return changed;
}

/**
 * Collect parent channels and active/cached threads that should be locked
 */
async function collectLockdownTargets(guild, immuneChannels, allowedChannels) {
  const targets = new Map();
  const restricted = allowedChannels && allowedChannels.size > 0;

  const addChannel = (channel, permissions) => {
    if (!channel) return;
    if (immuneChannels.has(channel.id)) return;
    if (restricted && !allowedChannels.has(channel.id)) return;
    if (!targets.has(channel.id)) targets.set(channel.id, { channel, permissions });
  };

  const addThread = (thread) => {
    if (!thread) return;
    if (immuneChannels.has(thread.id) || immuneChannels.has(thread.parentId)) return;
    if (restricted && !allowedChannels.has(thread.id) && !allowedChannels.has(thread.parentId)) return;
    if (!targets.has(thread.id)) targets.set(thread.id, { channel: thread, permissions: THREAD_LOCK_PERMISSIONS });
  };

  for (const channel of guild.channels.cache.values()) {
    if (isTextChannel(channel)) addChannel(channel, CHANNEL_LOCK_PERMISSIONS);
  }

  for (const channel of guild.channels.cache.values()) {
    if (!isTextChannel(channel)) continue;
    if (immuneChannels.has(channel.id)) continue;
    if (restricted && !allowedChannels.has(channel.id)) continue;
    if (!channel.threads) continue;
    const active = await channel.threads.fetchActive().catch(() => null);
    if (active?.threads) {
      for (const thread of active.threads.values()) addThread(thread);
    }
  }

  for (const channel of guild.channels.cache.values()) {
    if (isThreadChannel(channel)) addThread(channel);
  }

  return targets;
}

async function resolveOverwriteTarget(guild, targetType, targetId) {
  if (targetType === "member") {
    return guild.members.cache.get(targetId) || (await guild.members.fetch(targetId).catch(() => null));
  }
  if (targetId === guild.id) return guild.roles.everyone;
  return guild.roles.cache.get(targetId) || (await guild.roles.fetch(targetId).catch(() => null));
}

/**
 * Lock every non-immune text/forum channel and thread for @everyone and all non-immune roles
 * @param {import('discord.js').Guild} guild
 * @param {Object} [options]
 * @param {string} [options.by]
 * @param {object} [options.settings]
 */
async function lockdownGuild(guild, { by, settings } = {}) {
  if (!guild) return 0;

  const snapshots = loadSnapshots(settings, guild);
  const immuneChannels = new Set((settings?.lockdown?.immune_channels || []).filter(Boolean));
  const allowedChannels = new Set((settings?.lockdown_channels || []).filter(Boolean));
  const { exempt: exemptRoles, allow: allowRoles } = getRoleSets(guild, settings);
  const reason = `Lockdown by ${by || "SYSTEM 128"}`;

  const targets = await collectLockdownTargets(guild, immuneChannels, allowedChannels);
  let changed = 0;

  for (const { channel, permissions } of targets.values()) {
    const locked = await lockChannel(channel, permissions, {
      guild,
      exemptRoles,
      allowRoles,
      snapshots,
      reason,
    });
    if (locked) changed += 1;
  }

  await persist(settings, snapshots);
  return changed;
}

/**
 * Lift a lockdown and restore the snapshotted overwrites
 * @param {import('discord.js').Guild} guild
 * @param {string} [by]
 * @param {object} [settings]
 */
async function liftLockdown(guild, by, settings) {
  if (!guild) return 0;

  const snapshots = loadSnapshots(settings, guild);
  const reason = `Lockdown lifted by ${by || "SYSTEM 128"}`;
  let changed = 0;

  // No snapshot (legacy or bot restarted after an old lockdown): reopen channels/threads still denied for @everyone
  if (snapshots.size === 0) {
    const everyone = guild.roles.everyone;
    const targets = await collectLockdownTargets(guild, new Set(), new Set());

    for (const { channel } of targets.values()) {
      const overwrite = channel.permissionOverwrites.cache.get(everyone.id);
      if (!overwrite) continue;

      const permission = isThreadChannel(channel) ? "SendMessagesInThreads" : "SendMessages";
      if (!overwrite.deny.has(permission)) continue;

      try {
        await channel.permissionOverwrites.edit(everyone, { [permission]: null }, { reason });
        changed += 1;
      } catch {
        // ignore and continue with other channels
      }
    }

    await persist(settings, snapshots);
    return changed;
  }

  const byChannel = new Map();
  for (const [key, entry] of snapshots) {
    let entries = byChannel.get(entry.channel_id);
    if (!entries) {
      entries = [];
      byChannel.set(entry.channel_id, entries);
    }
    entries.push({ key, entry });
  }

  for (const [channelId, entries] of byChannel) {
    const channel = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
    if (!channel) {
      for (const { key } of entries) snapshots.delete(key);
      continue;
    }

    const byTarget = new Map();
    for (const { key, entry } of entries) {
      const targetKey = `${entry.target_type}:${entry.target_id}`;
      let list = byTarget.get(targetKey);
      if (!list) {
        list = [];
        byTarget.set(targetKey, list);
      }
      list.push({ key, entry });
    }

    let channelChanged = false;
    for (const list of byTarget.values()) {
      const { target_type, target_id } = list[0].entry;
      const target = await resolveOverwriteTarget(guild, target_type, target_id);
      if (!target) {
        for (const { key } of list) snapshots.delete(key);
        continue;
      }

      const options = {};
      for (const { entry } of list) {
        options[entry.permission] = toOverwriteValue(entry.previous);
      }

      try {
        await channel.permissionOverwrites.edit(target, options, { reason });
        for (const { key } of list) snapshots.delete(key);
        channelChanged = true;
      } catch {
        // keep the snapshot so a retry can restore it
      }
    }

    if (channelChanged) changed += 1;
  }

  await persist(settings, snapshots);
  return changed;
}

/**
 * Apply the active lockdown to a newly created thread
 * @param {import('discord.js').AnyThreadChannel} thread
 * @param {Object} [options]
 * @param {string} [options.by]
 * @param {object} [options.settings]
 */
async function lockdownThread(thread, { by, settings } = {}) {
  if (!thread || !thread.guild) return false;
  if (!settings?.lockdown?.active) return false;

  const immuneChannels = new Set((settings.lockdown.immune_channels || []).filter(Boolean));
  if (immuneChannels.has(thread.id) || immuneChannels.has(thread.parentId)) return false;

  const allowedChannels = new Set((settings.lockdown_channels || []).filter(Boolean));
  if (allowedChannels.size > 0 && !allowedChannels.has(thread.id) && !allowedChannels.has(thread.parentId)) {
    return false;
  }

  const snapshots = loadSnapshots(settings, thread.guild);
  const { exempt: exemptRoles, allow: allowRoles } = getRoleSets(thread.guild, settings);
  const reason = `Lockdown by ${by || "SYSTEM 128"}`;

  const locked = await lockChannel(thread, THREAD_LOCK_PERMISSIONS, {
    guild: thread.guild,
    exemptRoles,
    allowRoles,
    snapshots,
    reason,
  });
  await persist(settings, snapshots);
  return locked;
}

module.exports = {
  lockdownGuild,
  liftLockdown,
  lockdownThread,
};
