const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
} = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { containsLink } = require("@helpers/Utils");
const { sendLog } = require("@helpers/LogUtils");
const { addModLogToDb } = require("@schemas/ModLog");

const GUILD_MEDIA = ChannelType.GuildMedia ?? 16;
const FORUM_TYPES = [ChannelType.GuildForum, GUILD_MEDIA].filter((type) => type !== undefined);

const CONFIG_DEFAULTS = {
  enabled: true,
  media_only: false,
  min_tags: 0,
  require_approval: false,
  title_min: 0,
  title_max: 0,
  pending_tag: "",
  approved_tag: "",
  rejected_tag: "",
  solved_tag: "",
  slowmode: 0,
  auto_archive_hours: 0,
};

const POST_TAG_FIELDS = ["pending_tag", "approved_tag", "rejected_tag", "solved_tag"];

const MEDIA_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|mp4|mov|webm|mkv|avi)$/i;

function toPlain(entry) {
  if (!entry) return null;
  return typeof entry.toObject === "function" ? entry.toObject() : entry;
}

function isForumChannel(channel) {
  return Boolean(channel && FORUM_TYPES.includes(channel.type));
}

function getForumParent(thread) {
  if (!thread) return null;
  if (thread.parent) return thread.parent;
  return thread.guild?.channels?.cache?.get(thread.parentId) || null;
}

function isForumPost(thread) {
  return Boolean(thread?.isThread?.() && isForumChannel(getForumParent(thread)));
}

function isForumStarter(message) {
  return Boolean(message?.channel?.isThread?.() && message.channel.id === message.id && isForumPost(message.channel));
}

function getRawForumConfig(settings, channelId) {
  if (!channelId) return null;
  const list = settings?.automod?.forum_posts;
  if (!Array.isArray(list)) return null;
  return list.find((entry) => entry.channel_id === channelId) || null;
}

/**
 * Returns the normalized config only when the forum channel is managed and enabled.
 * @param {object} settings
 * @param {string} channelId
 */
function getForumConfig(settings, channelId) {
  const entry = getRawForumConfig(settings, channelId);
  if (!entry) return null;
  const plain = toPlain(entry);
  if (plain.enabled === false) return null;
  return { ...CONFIG_DEFAULTS, ...plain };
}

function hasPostMedia(message) {
  if (!message) return false;
  for (const attachment of message.attachments?.values?.() || []) {
    if (attachment.contentType?.startsWith("image/") || attachment.contentType?.startsWith("video/")) return true;
    if (MEDIA_EXT.test(attachment.name || attachment.url || "")) return true;
  }
  if (containsLink(message.content || "")) return true;
  return false;
}

function resolveForumTag(forumChannel, input) {
  const query = String(input || "")
    .trim()
    .replace(/^#/, "")
    .toLowerCase();
  if (!query) return null;
  const tags = forumChannel?.availableTags || [];
  return tags.find((tag) => tag.id === query || tag.name.toLowerCase() === query) || null;
}

function getTagName(forumChannel, tagId) {
  if (!tagId) return "Off";
  const tag = (forumChannel?.availableTags || []).find((item) => item.id === tagId);
  return tag ? tag.name : `Missing (${tagId})`;
}

async function ensureUnarchived(thread, reason = "Post moderation") {
  if (thread.archived) {
    await thread.setArchived(false, reason).catch(() => {});
  }
}

async function updateThreadTags(thread, updater, reason = "Post tags updated") {
  await ensureUnarchived(thread, reason);
  const current = [...(thread.appliedTags || [])];
  const next = [...new Set(updater(current).filter(Boolean))];
  await thread.setAppliedTags(next, reason);
  return next;
}

function moderatorLabel(moderator) {
  if (!moderator) return "System";
  return moderator.user?.tag || moderator.tag || moderator.username || String(moderator.id || moderator);
}

function moderatorId(moderator) {
  return moderator?.id || "0";
}

async function logPostAction({ guild, settings, thread, moderator, action, reason, extra = [] }) {
  try {
    const parent = getForumParent(thread);
    const replyCount = typeof thread.messageCount === "number" ? `\n**Messages:** ${thread.messageCount}` : "";
    const embed = new EmbedBuilder()
      .setAuthor({ name: `Post Moderation - ${action.replace(/^POST_/, "")}` })
      .setColor(EMBED_COLORS.BOT_EMBED)
      .setDescription(
        `**Post:** ${thread.toString()} (${thread.name || "Untitled"})\n` +
          `**Forum:** ${parent ? parent.toString() : "Unknown"}\n` +
          `**Author:** <@${thread.ownerId || "0"}>${replyCount}` +
          (reason ? `\n**Reason:** ${reason}` : "")
      )
      .setFooter({ text: `By ${moderatorLabel(moderator)} | ${moderatorId(moderator)}` })
      .setTimestamp();

    if (extra.length) embed.addFields(extra);

    if (settings?.modlog_channel) {
      await sendLog(guild, settings.modlog_channel, { embeds: [embed] }).catch(() => {});
    }

    if (moderator?.guild && moderator?.user) {
      await addModLogToDb(moderator, { id: thread.ownerId }, reason || "", action).catch(() => {});
    }
  } catch {
    // logging must never break post moderation
  }
}

async function notifyPostAuthor(thread, content) {
  if (!thread.ownerId) return;
  try {
    const owner = await thread.guild.members.fetch(thread.ownerId).catch(() => null);
    if (owner) await owner.send(content).catch(() => {});
  } catch {
    // ignore DM failures
  }
}

async function sendThreadNotice(thread, content) {
  try {
    await thread.send(content);
  } catch {
    // thread may be locked or missing permissions
  }
}

async function holdPostForReview(thread, starter, config, settings) {
  const parent = getForumParent(thread);
  const pendingTag = resolveForumTag(parent, config.pending_tag);

  if (pendingTag) {
    await updateThreadTags(
      thread,
      (tags) => [...tags, pendingTag.id],
      "Post pending review"
    ).catch(() => {});
  }

  const appliedTagNames = (thread.appliedTags || [])
    .map((id) => (parent?.availableTags || []).find((tag) => tag.id === id)?.name)
    .filter(Boolean)
    .join(", ");

  const embed = new EmbedBuilder()
    .setAuthor({ name: "Forum Post Pending Review" })
    .setColor(EMBED_COLORS.WARNING)
    .setDescription(
      `**Post:** ${thread.toString()} — ${thread.name}\n` +
        `**Author:** <@${thread.ownerId}>\n` +
        `**Forum:** ${parent ? parent.toString() : "Unknown"}\n\n` +
        `${(starter.content || "*No text content*").slice(0, 1000)}`
    )
    .addFields(
      { name: "Tags", value: appliedTagNames || "None", inline: true },
      { name: "Approval", value: "Use the buttons below", inline: true }
    )
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`post:approve:${thread.id}`)
      .setLabel("Approve")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`post:reject:${thread.id}`)
      .setLabel("Reject")
      .setStyle(ButtonStyle.Danger)
  );

  let reviewSent = false;
  const logChannel = settings?.modlog_channel
    ? thread.guild.channels.cache.get(settings.modlog_channel) ||
      (await thread.guild.channels.fetch(settings.modlog_channel).catch(() => null))
    : null;

  if (logChannel && logChannel.isTextBased?.()) {
    try {
      await logChannel.send({ embeds: [embed], components: [row] });
      reviewSent = true;
    } catch {
      reviewSent = false;
    }
  }

  if (!reviewSent) {
    await thread.send({ embeds: [embed], components: [row] }).catch(() => {});
  }

  await thread.setLocked(true, "Post pending review").catch(() => {});

  await notifyPostAuthor(
    thread,
    `Your post **${thread.name}** in **${thread.guild.name}** is awaiting moderator approval.`
  );
}

async function lockPost(thread, moderator, settings, reason) {
  await ensureUnarchived(thread, "Post lock");
  await thread.setLocked(true, reason || "Post locked");
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_LOCK",
    reason: reason || "Post locked",
  });
  return `Post **${thread.name}** locked.`;
}

async function unlockPost(thread, moderator, settings, reason) {
  await ensureUnarchived(thread, "Post unlock");
  await thread.setLocked(false, reason || "Post unlocked");
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_UNLOCK",
    reason: reason || "Post unlocked",
  });
  return `Post **${thread.name}** unlocked.`;
}

async function archivePost(thread, moderator, settings, reason) {
  await thread.setArchived(true, reason || "Post archived");
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_ARCHIVE",
    reason: reason || "Post archived",
  });
  return `Post **${thread.name}** archived.`;
}

async function reopenPost(thread, moderator, settings, reason) {
  await ensureUnarchived(thread, "Post reopen");
  await thread.setLocked(false, "Post reopened").catch(() => {});
  await thread.setArchived(false, reason || "Post reopened").catch(() => {});
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_REOPEN",
    reason: reason || "Post reopened",
  });
  return `Post **${thread.name}** reopened.`;
}

async function closePost(thread, moderator, settings, reason) {
  await ensureUnarchived(thread, "Post close");
  await thread.setLocked(true, reason || "Post closed").catch(() => {});
  await thread.setArchived(true, reason || "Post closed");
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_CLOSE",
    reason: reason || "Post closed",
  });
  return `Post **${thread.name}** closed.`;
}

async function pinPost(thread, moderator, settings, pinned) {
  await ensureUnarchived(thread, "Post pin");
  await thread.setPinned(Boolean(pinned), pinned ? "Post pinned" : "Post unpinned");
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: pinned ? "POST_PIN" : "POST_UNPIN",
    reason: pinned ? "Post pinned" : "Post unpinned",
  });
  return `Post **${thread.name}** ${pinned ? "pinned" : "unpinned"}.`;
}

async function setPostSlowmode(thread, moderator, settings, seconds) {
  const value = Math.max(0, Math.min(21600, Number(seconds) || 0));
  await thread.setRateLimitPerUser(value, "Post slowmode updated");
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_SLOWMODE",
    reason: value > 0 ? `Slowmode set to ${value}s` : "Slowmode disabled",
  });
  return value > 0 ? `Post slowmode set to **${value}s**.` : "Post slowmode disabled.";
}

async function addPostTag(thread, moderator, settings, tagInput) {
  const parent = getForumParent(thread);
  const tag = resolveForumTag(parent, tagInput);
  if (!tag) return `No forum tag found matching \`${tagInput}\`.`;
  if ((thread.appliedTags || []).includes(tag.id)) return `Tag **${tag.name}** is already applied.`;
  await updateThreadTags(thread, (tags) => [...tags, tag.id], "Post tag added");
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_TAG",
    reason: `Tag added: ${tag.name}`,
    extra: [{ name: "Tag", value: tag.name, inline: true }],
  });
  return `Tag **${tag.name}** added to post.`;
}

async function removePostTag(thread, moderator, settings, tagInput) {
  const parent = getForumParent(thread);
  const tag = resolveForumTag(parent, tagInput);
  if (!tag) return `No forum tag found matching \`${tagInput}\`.`;
  if (!(thread.appliedTags || []).includes(tag.id)) return `Tag **${tag.name}** is not applied.`;
  await updateThreadTags(thread, (tags) => tags.filter((id) => id !== tag.id), "Post tag removed");
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_TAG",
    reason: `Tag removed: ${tag.name}`,
    extra: [{ name: "Tag", value: tag.name, inline: true }],
  });
  return `Tag **${tag.name}** removed from post.`;
}

async function approvePost(thread, moderator, settings, reason) {
  await ensureUnarchived(thread, "Post approved");
  const parent = getForumParent(thread);
  const config = getForumConfig(settings, thread.parentId) || {};
  const pendingTag = resolveForumTag(parent, config.pending_tag);
  const approvedTag = resolveForumTag(parent, config.approved_tag);

  const tags = [...(thread.appliedTags || [])].filter((id) => !pendingTag || id !== pendingTag.id);
  if (approvedTag && !tags.includes(approvedTag.id)) tags.push(approvedTag.id);
  await thread.setAppliedTags([...new Set(tags)], "Post approved").catch(() => {});
  await thread.setLocked(false, "Post approved").catch(() => {});
  await thread.setArchived(false, "Post approved").catch(() => {});

  await sendThreadNotice(thread, `> Post approved by ${moderatorLabel(moderator)}.`);
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_APPROVE",
    reason: reason || "Post approved",
  });
  await notifyPostAuthor(thread, `Your post **${thread.name}** in **${thread.guild.name}** was approved.`);
  return `Post **${thread.name}** approved.`;
}

async function rejectPost(thread, moderator, settings, reason) {
  const finalReason = reason || "Post rejected";
  await ensureUnarchived(thread, "Post rejected");
  const parent = getForumParent(thread);
  const config = getForumConfig(settings, thread.parentId) || {};
  const pendingTag = resolveForumTag(parent, config.pending_tag);
  const rejectedTag = resolveForumTag(parent, config.rejected_tag);

  const tags = [...(thread.appliedTags || [])].filter((id) => !pendingTag || id !== pendingTag.id);
  if (rejectedTag && !tags.includes(rejectedTag.id)) tags.push(rejectedTag.id);
  await thread.setAppliedTags([...new Set(tags)], "Post rejected").catch(() => {});

  await sendThreadNotice(thread, `> Post rejected by ${moderatorLabel(moderator)}: ${finalReason}`);
  await thread.setLocked(true, finalReason).catch(() => {});
  await thread.setArchived(true, finalReason).catch(() => {});

  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_REJECT",
    reason: finalReason,
  });
  await notifyPostAuthor(
    thread,
    `Your post **${thread.name}** in **${thread.guild.name}** was rejected.\nReason: ${finalReason}`
  );
  return `Post **${thread.name}** rejected.`;
}

async function deletePost(thread, moderator, settings, reason) {
  const finalReason = reason || "Post deleted";
  const name = thread.name;
  await notifyPostAuthor(
    thread,
    `Your post **${name}** in **${thread.guild.name}** was deleted.\nReason: ${finalReason}`
  );
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_DELETE",
    reason: finalReason,
  });
  await thread.delete(finalReason);
  return `Post **${name}** deleted.`;
}

async function solvePost(thread, moderator, settings) {
  const parent = getForumParent(thread);
  const config = getForumConfig(settings, thread.parentId);
  if (!config?.solved_tag) return "No solved tag is configured for this forum. Use `postconfig tag` first.";
  const solvedTag = resolveForumTag(parent, config.solved_tag);
  if (!solvedTag) return "The configured solved tag no longer exists on this forum.";
  const pendingTag = resolveForumTag(parent, config.pending_tag);
  const tags = [...(thread.appliedTags || [])].filter((id) => !pendingTag || id !== pendingTag.id);
  if (!tags.includes(solvedTag.id)) tags.push(solvedTag.id);
  await updateThreadTags(thread, () => tags, "Post marked solved");
  await sendThreadNotice(thread, `> Post marked as solved by ${moderatorLabel(moderator)}.`);
  await thread.setLocked(true, "Post solved").catch(() => {});
  await thread.setArchived(true, "Post solved").catch(() => {});
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_SOLVED",
    reason: "Post marked solved",
    extra: [{ name: "Tag", value: solvedTag.name, inline: true }],
  });
  return `Post **${thread.name}** marked as solved.`;
}

function formatForumConfig(config, guild) {
  const channel = guild.channels.cache.get(config.channel_id);
  const parent = channel || { availableTags: [] };
  const label = channel ? channel.toString() : `Missing channel (${config.channel_id})`;
  const title = config.title_min > 0 || config.title_max > 0 ? `${config.title_min}-${config.title_max || "∞"}` : "Off";
  return [
    `**Channel:** ${label}${config.enabled === false ? " (disabled)" : ""}`,
    `Media only: ${config.media_only ? "ON" : "OFF"}`,
    `Min tags: ${config.min_tags > 0 ? config.min_tags : "OFF"}`,
    `Approval: ${config.require_approval ? "ON" : "OFF"}`,
    `Title length: ${title}`,
    `Slowmode: ${config.slowmode > 0 ? `${config.slowmode}s` : "OFF"}`,
    `Auto-close: ${config.auto_archive_hours > 0 ? `${config.auto_archive_hours}h` : "OFF"}`,
    `Tags: pending=${getTagName(parent, config.pending_tag)}, approved=${getTagName(parent, config.approved_tag)}, rejected=${getTagName(parent, config.rejected_tag)}, solved=${getTagName(parent, config.solved_tag)}`,
  ].join("\n");
}

/**
 * Sweep active forum posts and close the ones with auto-close configured after inactivity.
 * @param {import("@src/structures").BotClient} client
 */
async function sweepInactiveForumPosts(client) {
  const { getSettings } = require("@schemas/Guild");
  for (const guild of client.guilds.cache.values()) {
    const settings = await getSettings(guild).catch(() => null);
    if (!settings) continue;
    const configs = (settings.automod?.forum_posts || [])
      .map(toPlain)
      .filter((entry) => entry.enabled !== false && entry.auto_archive_hours > 0);
    if (!configs.length) continue;

    const active = await guild.fetchActiveThreads().catch(() => null);
    if (!active?.threads) continue;

    for (const thread of active.threads.values()) {
      const config = configs.find((entry) => entry.channel_id === thread.parentId);
      if (!config || thread.locked) continue;
      let lastActivity = thread.createdTimestamp || 0;
      if (thread.lastMessageId) {
        const lastMessage = await thread.messages?.fetch?.(thread.lastMessageId).catch(() => null);
        if (lastMessage?.createdTimestamp) lastActivity = Math.max(lastActivity, lastMessage.createdTimestamp);
      }
      const cutoff = Date.now() - config.auto_archive_hours * 60 * 60 * 1000;
      if (lastActivity > cutoff) continue;

      try {
        await logPostAction({
          guild,
          settings,
          thread,
          moderator: guild.members.me,
          action: "POST_CLOSE",
          reason: `Auto-closed after ${config.auto_archive_hours}h of inactivity`,
        });
        await thread.setLocked(true, "Inactive forum post").catch(() => {});
        await thread.setArchived(true, "Inactive forum post").catch(() => {});
      } catch {
        // skip individual thread errors
      }
    }
  }
}

module.exports = {
  FORUM_TYPES,
  POST_TAG_FIELDS,
  CONFIG_DEFAULTS,
  isForumChannel,
  isForumPost,
  isForumStarter,
  getForumParent,
  getRawForumConfig,
  getForumConfig,
  hasPostMedia,
  resolveForumTag,
  getTagName,
  holdPostForReview,
  lockPost,
  unlockPost,
  archivePost,
  reopenPost,
  closePost,
  pinPost,
  setPostSlowmode,
  addPostTag,
  removePostTag,
  approvePost,
  rejectPost,
  deletePost,
  solvePost,
  logPostAction,
  notifyPostAuthor,
  formatForumConfig,
  sweepInactiveForumPosts,
};
