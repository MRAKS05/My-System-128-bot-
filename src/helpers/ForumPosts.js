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
const ForumPostCase = require("@schemas/ForumPostCase");

const GUILD_MEDIA = ChannelType.GuildMedia ?? 16;
const FORUM_TYPES = [ChannelType.GuildForum, GUILD_MEDIA].filter((type) => type !== undefined);

const RULE_KEYS = [
  "badwords",
  "links",
  "invites",
  "spam",
  "attachments",
  "duplicates",
  "caps",
  "zalgo",
  "mentions",
  "lines",
];

const RULE_DEFAULTS = Object.fromEntries(RULE_KEYS.map((key) => [key, false]));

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
  archived_tag: "",
  slowmode: 0,
  auto_archive_hours: 0,
  duplicate_posts: false,
  duplicate_grace_minutes: 60,
  rules: { ...RULE_DEFAULTS },
};

const POST_TAG_FIELDS = ["pending_tag", "approved_tag", "rejected_tag", "solved_tag", "archived_tag"];

const systemLine = (title, text) => `\`SYSTEM 128 // ${title}\` — ${text}`;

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
  return {
    ...CONFIG_DEFAULTS,
    ...plain,
    rules: { ...RULE_DEFAULTS, ...(plain.rules || {}) },
  };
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

function normalizeForumText(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Find an existing active/archived forum post with the same normalized title or starter content.
 * Scans the whole forum by default (all active and archived posts).
 * @param {import("discord.js").ThreadChannel} thread
 * @param {object} config
 */
async function findDuplicateForumPost(thread, config) {
  const parent = getForumParent(thread);
  if (!parent) return null;

  const candidates = new Map();
  const addCandidate = (candidate) => {
    if (!candidate || candidate.parentId !== parent.id || candidate.id === thread.id) return;
    candidates.set(candidate.id, candidate);
  };

  const active = await thread.guild.fetchActiveThreads().catch(() => null);
  if (active?.threads) {
    for (const candidate of active.threads.values()) addCandidate(candidate);
  }

  // Walk every archived page so duplicate detection covers the whole forum, not just the latest page.
  if (parent.threads?.fetchArchived) {
    let before;
    for (let page = 0; page < 500; page++) {
      const archived = await parent.threads.fetchArchived({ limit: 100, before }).catch(() => null);
      if (!archived?.threads?.size) break;

      let oldestArchive = null;
      let added = 0;
      for (const candidate of archived.threads.values()) {
        addCandidate(candidate);
        added += 1;
        const timestamp = candidate.archiveTimestamp || null;
        if (timestamp && (oldestArchive === null || timestamp < oldestArchive)) oldestArchive = timestamp;
      }

      if (archived.threads.size < 100) break;
      if (!oldestArchive) break;
      const nextBefore = new Date(oldestArchive);
      if (before && nextBefore.getTime() >= before.getTime()) break;
      before = nextBefore;
      if (added === 0) break;
    }
  }

  const all = [...candidates.values()].sort((a, b) => (b.createdTimestamp || 0) - (a.createdTimestamp || 0));
  if (!all.length) return null;

  const newTitle = normalizeForumText(thread.name);
  const newStarter = await thread.fetchStarterMessage().catch(() => null);
  const newContent = normalizeForumText(newStarter?.content || "");

  for (const candidate of all) {
    if (newTitle && normalizeForumText(candidate.name) === newTitle) return candidate;
  }

  if (newContent.length >= 10) {
    // Fetch starter messages in small batches until a content match is found.
    for (let index = 0; index < all.length; index += 10) {
      const batch = all.slice(index, index + 10);
      const starters = await Promise.all(batch.map((candidate) => candidate.fetchStarterMessage().catch(() => null)));
      for (let offset = 0; offset < batch.length; offset++) {
        const starter = starters[offset];
        if (normalizeForumText(starter?.content || "") === newContent) return batch[offset];
      }
    }
  }

  return null;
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

/**
 * Move a post between configured state tags.
 * @param {import("discord.js").ThreadChannel} thread
 * @param {object} config
 * @param {{ add?: string[], remove?: string[] }} fields state field names without `_tag`
 * @param {string} reason
 */
async function applyPostTags(thread, config, { add = [], remove = [] }, reason = "Post tags updated") {
  const parent = getForumParent(thread);
  const addIds = add
    .map((field) => resolveForumTag(parent, config?.[`${field}_tag`])?.id)
    .filter(Boolean);
  const removeIds = new Set(
    remove.map((field) => resolveForumTag(parent, config?.[`${field}_tag`])?.id).filter(Boolean)
  );
  const current = [...(thread.appliedTags || [])];
  const next = current.filter((id) => !removeIds.has(id));
  for (const id of addIds) {
    if (!next.includes(id)) next.push(id);
  }
  if (next.length === current.length && next.every((id, index) => id === current[index])) return;
  await updateThreadTags(thread, () => next, reason).catch(() => {});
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
    const title = action.replace(/^POST_/, "").toLowerCase();
    const embed = new EmbedBuilder()
      .setAuthor({ name: `SYSTEM 128 // POST ${title.toUpperCase()}` })
      .setColor(EMBED_COLORS.BOT_EMBED)
      .setDescription(
        `\`SYSTEM 128 // POST MODERATION\` — ${title} recorded.\n\n` +
          `**Post:** ${thread.toString()} (${thread.name || "Untitled"})\n` +
          `**Forum:** ${parent ? parent.toString() : "Unknown"}\n` +
          `**Author:** <@${thread.ownerId || "0"}>${replyCount}` +
          (reason ? `\n**Reason:** ${reason}` : "")
      )
      .setFooter({ text: `SYSTEM 128 // MODERATION • ${moderatorLabel(moderator)} | ${moderatorId(moderator)}` })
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
      (tags) => (tags.includes(pendingTag.id) ? tags : [...tags, pendingTag.id]),
      "Post pending review"
    ).catch(() => {});
  }

  const appliedTagNames = (thread.appliedTags || [])
    .map((id) => (parent?.availableTags || []).find((tag) => tag.id === id)?.name)
    .filter(Boolean)
    .join(", ");

  const embed = new EmbedBuilder()
    .setAuthor({ name: "SYSTEM 128 // FORUM REVIEW" })
    .setColor(EMBED_COLORS.WARNING)
    .setDescription(
      `\`SYSTEM 128 // APPROVAL REQUIRED\` — this post is awaiting moderator authorization.\n\n` +
        `**Post:** ${thread.toString()} — ${thread.name}\n` +
        `**Author:** <@${thread.ownerId}>\n` +
        `**Forum:** ${parent ? parent.toString() : "Unknown"}\n\n` +
        `${(starter.content || "*No text content*").slice(0, 1000)}`
    )
    .addFields(
      { name: "Tags", value: appliedTagNames || "None", inline: true },
      { name: "Review", value: "A moderator will review this post. Approve or reject below; use Nudge Mods to ping staff in the mod log.", inline: true }
    )
    .setFooter({ text: "SYSTEM 128 // MODERATION" })
    .setTimestamp();

  const row = buildReviewRow(thread.id);

  // Always post the review panel inside the new post thread so moderators can act there.
  await thread.send({ embeds: [embed], components: [row] }).catch(() => {});

  // If a modlog channel exists, send a second copy there for the review queue.
  const logChannel = await fetchModLogChannel(thread.guild, settings);
  if (logChannel && logChannel.isTextBased?.()) {
    await logChannel.send({ embeds: [embed], components: [row] }).catch(() => {});
  }

  await notifyPostAuthor(
    thread,
    `\`SYSTEM 128 // FORUM REVIEW\`\n> Your post **${thread.name}** in **${thread.guild.name}** is awaiting moderator approval.`
  );

  await thread.setLocked(true, "Post pending review").catch(() => {});
}

function buildReviewRow(threadId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`post:approve:${threadId}`)
      .setLabel("Approve")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`post:reject:${threadId}`)
      .setLabel("Reject")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`post:nudge:${threadId}`)
      .setLabel("Nudge Mods")
      .setStyle(ButtonStyle.Secondary)
  );
}

function getModLogChannel(guild, settings) {
  if (!settings?.modlog_channel) return null;
  return (
    guild.channels.cache.get(settings.modlog_channel) ||
    guild.channels.cache.find((channel) => channel.id === settings.modlog_channel) ||
    null
  );
}

async function fetchModLogChannel(guild, settings) {
  if (!settings?.modlog_channel) return null;
  const cached = getModLogChannel(guild, settings);
  if (cached) return cached;
  return guild.channels.fetch(settings.modlog_channel).catch(() => null);
}

async function nudgeReviewModerators(thread, settings) {
  const logChannel = await fetchModLogChannel(thread.guild, settings);
  if (!logChannel || !logChannel.isTextBased?.()) {
    return systemLine("FORUM REVIEW", "no modlog channel is configured, so moderators cannot be nudged there.");
  }

  const roleIds = Array.isArray(settings?.mod_roles) ? [...new Set(settings.mod_roles)] : [];
  const roleMentions = roleIds.map((id) => `<@&${id}>`).join(" ");
  const parent = getForumParent(thread);
  const embed = new EmbedBuilder()
    .setAuthor({ name: "SYSTEM 128 // FORUM REVIEW NUDGE" })
    .setColor(EMBED_COLORS.WARNING)
    .setDescription(
      `\`SYSTEM 128 // REVIEW REQUESTED\` — a forum post is still waiting for moderator action.\n\n` +
        `**Post:** ${thread.toString()} — ${thread.name}\n` +
        `**Author:** <@${thread.ownerId || "0"}>\n` +
        `**Forum:** ${parent ? parent.toString() : "Unknown"}\n` +
        `**Waiting since:** <t:${Math.floor((thread.createdTimestamp || Date.now()) / 1000)}:R>`
    )
    .setFooter({ text: "SYSTEM 128 // MODERATION" })
    .setTimestamp();

  await logChannel
    .send({
      content: roleMentions ? `${roleMentions} — moderator review needed.` : "Moderator review needed.",
      embeds: [embed],
      components: [buildReviewRow(thread.id)],
      allowedMentions: { roles: roleIds },
    })
    .catch(() => null);

  return systemLine("FORUM REVIEW", `moderators nudged in ${logChannel}.`);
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
  return systemLine("POST LOCKED", `**${thread.name}** is now locked.`);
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
  return systemLine("POST UNLOCKED", `**${thread.name}** is open again.`);
}

async function archivePost(thread, moderator, settings, reason, options = {}) {
  await ensureUnarchived(thread, "Post archive");
  const config = getForumConfig(settings, thread.parentId) || {};
  await applyPostTags(thread, config, { add: ["archived"], remove: ["pending"] }, "Post archived");
  const text = systemLine("POST ARCHIVED", "this post has been archived and locked.");
  if (options.announce !== false) await sendThreadNotice(thread, text);
  await resolveDuplicateCase(thread.id, "kept", moderator).catch(() => {});
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_ARCHIVE",
    reason: reason || "Post archived",
  });
  if (!options.deferArchive) {
    await thread.setLocked(true, reason || "Post archived").catch(() => {});
    await thread.setArchived(true, reason || "Post archived").catch(() => {});
  }
  return text;
}

async function reopenPost(thread, moderator, settings, reason) {
  await ensureUnarchived(thread, "Post reopen");
  const config = getForumConfig(settings, thread.parentId) || {};
  await applyPostTags(thread, config, { remove: ["archived"] }, "Post reopened");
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
  return systemLine("POST REOPENED", "this post has been restored to active.");
}

async function closePost(thread, moderator, settings, reason, options = {}) {
  await ensureUnarchived(thread, "Post close");
  const config = getForumConfig(settings, thread.parentId) || {};
  await applyPostTags(thread, config, { add: ["archived"], remove: ["pending"] }, "Post closed");
  const text = systemLine("POST CLOSED", "this post has been closed and archived.");
  if (options.announce !== false) await sendThreadNotice(thread, text);
  await resolveDuplicateCase(thread.id, "kept", moderator).catch(() => {});
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_CLOSE",
    reason: reason || "Post closed",
  });
  if (!options.deferArchive) {
    await thread.setLocked(true, reason || "Post closed").catch(() => {});
    await thread.setArchived(true, reason || "Post closed").catch(() => {});
  }
  return text;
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
  return systemLine(pinned ? "POST PINNED" : "POST UNPINNED", `**${thread.name}** ${pinned ? "pinned" : "unpinned"}.`);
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
  return value > 0
    ? systemLine("POST SLOWMODE", `rate limit set to **${value}s**.`)
    : systemLine("POST SLOWMODE", "rate limit disabled.");
}

async function addPostTag(thread, moderator, settings, tagInput) {
  const parent = getForumParent(thread);
  const tag = resolveForumTag(parent, tagInput);
  if (!tag) return systemLine("TAG ERROR", `no forum tag matching \`${tagInput}\`.`);
  if ((thread.appliedTags || []).includes(tag.id)) return systemLine("POST TAGS", `**${tag.name}** is already applied.`);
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
  return systemLine("POST TAGS", `**${tag.name}** applied.`);
}

async function removePostTag(thread, moderator, settings, tagInput) {
  const parent = getForumParent(thread);
  const tag = resolveForumTag(parent, tagInput);
  if (!tag) return systemLine("TAG ERROR", `no forum tag matching \`${tagInput}\`.`);
  if (!(thread.appliedTags || []).includes(tag.id)) return systemLine("POST TAGS", `**${tag.name}** is not applied.`);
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
  return systemLine("POST TAGS", `**${tag.name}** removed.`);
}

async function approvePost(thread, moderator, settings, reason, options = {}) {
  await ensureUnarchived(thread, "Post approved");
  const config = getForumConfig(settings, thread.parentId) || {};
  await applyPostTags(thread, config, { add: ["approved"], remove: ["pending", "archived"] }, "Post approved");
  await thread.setLocked(false, "Post approved").catch(() => {});
  await thread.setArchived(false, "Post approved").catch(() => {});
  await resolveDuplicateCase(thread.id, "kept", moderator).catch(() => {});

  if (options.announce !== false) {
    await sendThreadNotice(thread, `\`SYSTEM 128 // POST APPROVED\` — authorized by ${moderatorLabel(moderator)}.`);
  }
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_APPROVE",
    reason: reason || "Post approved",
  });
  await notifyPostAuthor(
    thread,
    `\`SYSTEM 128 // POST APPROVED\`\n> Your post **${thread.name}** in **${thread.guild.name}** was approved.`
  );
  return systemLine("POST APPROVED", `**${thread.name}** authorized.`);
}

async function rejectPost(thread, moderator, settings, reason, options = {}) {
  const finalReason = reason || "Post rejected";
  await ensureUnarchived(thread, "Post rejected");
  const config = getForumConfig(settings, thread.parentId) || {};
  await applyPostTags(thread, config, { add: ["rejected", "archived"], remove: ["pending"] }, "Post rejected");

  const notice = systemLine(
    "POST REJECTED",
    `rejected by ${moderatorLabel(moderator)}: ${finalReason} — this post has been archived.`
  );
  if (options.announce !== false) await sendThreadNotice(thread, notice);
  await resolveDuplicateCase(thread.id, "kept", moderator).catch(() => {});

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
    `\`SYSTEM 128 // POST REJECTED\`\n> Your post **${thread.name}** in **${thread.guild.name}** was rejected and archived.\n> Reason: ${finalReason}`
  );
  if (!options.deferArchive) {
    await thread.setLocked(true, finalReason).catch(() => {});
    await thread.setArchived(true, finalReason).catch(() => {});
  }
  return systemLine("POST REJECTED", "this post has been rejected and archived.");
}

async function deletePost(thread, moderator, settings, reason) {
  const finalReason = reason || "Post deleted";
  const name = thread.name;
  await resolveDuplicateCase(thread.id, "deleted", moderator).catch(() => {});
  await notifyPostAuthor(
    thread,
    `\`SYSTEM 128 // POST DELETED\`\n> Your post **${name}** in **${thread.guild.name}** was deleted.\n> Reason: ${finalReason}`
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
  return systemLine("POST DELETED", `**${name}** removed.`);
}

async function solvePost(thread, moderator, settings, options = {}) {
  const parent = getForumParent(thread);
  const config = getForumConfig(settings, thread.parentId);
  if (!config?.solved_tag)
    return systemLine("FORUM CONFIG", "no solved tag is configured for this forum. Use `postconfig tag` first.");
  const solvedTag = resolveForumTag(parent, config.solved_tag);
  if (!solvedTag) return systemLine("FORUM CONFIG", "the configured solved tag no longer exists on this forum.");
  await ensureUnarchived(thread, "Post solved");
  await applyPostTags(thread, config, { add: ["solved", "archived"], remove: ["pending"] }, "Post marked solved");
  const notice = systemLine("POST SOLVED", `solved by ${moderatorLabel(moderator)} — this post has been archived.`);
  if (options.announce !== false) await sendThreadNotice(thread, notice);
  await resolveDuplicateCase(thread.id, "kept", moderator).catch(() => {});

  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_SOLVED",
    reason: "Post marked solved",
    extra: [{ name: "Tag", value: solvedTag.name, inline: true }],
  });
  if (!options.deferArchive) {
    await thread.setLocked(true, "Post solved").catch(() => {});
    await thread.setArchived(true, "Post solved").catch(() => {});
  }
  return systemLine("POST SOLVED", "this post has been marked as solved and archived.");
}

function postLinks(thread) {
  const guildId = thread.guild.id;
  return {
    post: `https://discord.com/channels/${guildId}/${thread.id}`,
    duplicate: (duplicateId) => `https://discord.com/channels/${guildId}/${duplicateId}`,
  };
}

async function resolveDuplicateCase(threadId, status, moderator) {
  try {
    const caseDoc = await ForumPostCase.findOne({ thread_id: threadId, status: "pending" });
    if (!caseDoc) return null;
    caseDoc.status = status;
    caseDoc.resolved_by = moderator?.id || "system";
    caseDoc.resolved_at = new Date();
    await caseDoc.save();
    return caseDoc;
  } catch {
    return null;
  }
}

async function clearDuplicateWarning(thread, caseDoc) {
  if (!caseDoc?.warning_message_id) return;
  const warning = await thread.messages.fetch(caseDoc.warning_message_id).catch(() => null);
  if (warning) await warning.edit({ components: [] }).catch(() => {});
}

async function getPendingDuplicateCase(threadId) {
  return ForumPostCase.findOne({ thread_id: threadId, status: "pending" }).catch(() => null);
}

async function notifyModerators(guild, settings, payload) {
  const roleIds = Array.isArray(settings?.mod_roles) ? [...new Set(settings.mod_roles)] : [];
  if (!roleIds.length) return;

  const targets = new Map();
  const seeAllMembers = async () => {
    const members = await guild.members.fetch().catch(() => null);
    if (!members) return;
    for (const member of members.values()) {
      if (!member.user?.bot && roleIds.some((roleId) => member.roles.cache.has(roleId))) {
        targets.set(member.id, member);
      }
    }
  };

  for (const roleId of roleIds) {
    const role = guild.roles.cache.get(roleId) || (await guild.roles.fetch(roleId).catch(() => null));
    if (!role) continue;
    if (!role.members.size) {
      await seeAllMembers();
      continue;
    }
    for (const member of role.members.values()) {
      if (!member.user?.bot) targets.set(member.id, member);
    }
  }

  for (const member of targets.values()) {
    await member.send(payload).catch(() => {});
  }
}

/**
 * Put a duplicate forum post on a grace timer instead of deleting it immediately.
 * @param {import("discord.js").ThreadChannel} thread
 * @param {import("discord.js").Message} starter
 * @param {object} config
 * @param {object} settings
 * @param {import("discord.js").ThreadChannel} duplicate
 */
async function flagDuplicateForumPost(thread, starter, config, settings, duplicate) {
  const graceMinutes = Math.max(1, Math.min(10080, Number(config.duplicate_grace_minutes ?? 60) || 60));
  const dueAt = new Date(Date.now() + graceMinutes * 60 * 1000);
  const dueUnix = Math.floor(dueAt.getTime() / 1000);
  const ownerId = thread.ownerId || starter.author?.id || "";
  const links = postLinks(thread);
  const duplicateUrl = links.duplicate(duplicate.id);
  const duplicateLabel = `${duplicate.toString()} — ${duplicate.name || "Untitled"}`;

  const embed = new EmbedBuilder()
    .setAuthor({ name: "SYSTEM 128 // DUPLICATE DETECTED" })
    .setColor(EMBED_COLORS.WARNING)
    .setDescription(
      `\`SYSTEM 128 // DUPLICATE SIGNAL\` — ${ownerId ? `<@${ownerId}>` : "post author"}, this post matches an existing post in this forum.\n\n` +
        `**Duplicate of:** ${duplicateLabel} ([jump](${duplicateUrl}))\n` +
        `**Deletion due:** <t:${dueUnix}:R> (<t:${dueUnix}:f>)\n\n` +
        `Use **Appeal** if this was a mistake and convince the moderators. If no moderator acts or your appeal is not accepted, this post will be deleted automatically.`
    )
    .setFooter({ text: "SYSTEM 128 // DUPLICATE CONTROL" })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`post:appeal:${thread.id}`)
      .setLabel("Appeal")
      .setStyle(ButtonStyle.Primary)
  );

  const warning = await thread
    .send({
      content: ownerId ? `<@${ownerId}> — duplicate post detected. Review the notice below.` : undefined,
      embeds: [embed],
      components: [row],
      allowedMentions: { users: ownerId ? [ownerId] : [] },
    })
    .catch(() => null);

  const caseDoc = await ForumPostCase.findOneAndUpdate(
    { thread_id: thread.id },
    {
      guild_id: thread.guild.id,
      channel_id: thread.parentId || "",
      thread_id: thread.id,
      owner_id: ownerId,
      duplicate_thread_id: duplicate.id,
      warning_message_id: warning?.id || "",
      status: "pending",
      due_at: dueAt,
      grace_minutes: graceMinutes,
      appeal: "",
      appealed_at: null,
      reminded_at: null,
      resolved_by: null,
      resolved_at: null,
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).catch(() => null);

  await notifyPostAuthor(
    thread,
    `\`SYSTEM 128 // DUPLICATE DETECTED\`\n> Your post **${thread.name}** in **${thread.guild.name}** matches an existing post: ${duplicateUrl}\n> It will be deleted <t:${dueUnix}:R> unless you appeal or a moderator acts.\n> Post: ${links.post}`
  );

  return caseDoc;
}

async function keepDuplicatePost(thread, moderator, settings) {
  const caseDoc = await resolveDuplicateCase(thread.id, "kept", moderator);
  if (!caseDoc) return systemLine("DUPLICATE CONTROL", "no pending duplicate case for this post.");
  await clearDuplicateWarning(thread, caseDoc);
  await thread.setLocked(false, "Duplicate cleared").catch(() => {});
  await sendThreadNotice(
    thread,
    systemLine("DUPLICATE CLEARED", `this post was kept by ${moderatorLabel(moderator)}.`)
  );
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_DUPLICATE_KEEP",
    reason: "Duplicate appeal accepted / post kept",
  });
  await notifyPostAuthor(
    thread,
    `\`SYSTEM 128 // DUPLICATE CLEARED\`\n> Your post **${thread.name}** in **${thread.guild.name}** was kept by a moderator.`
  );
  return systemLine("DUPLICATE CLEARED", `**${thread.name}** kept.`);
}

async function deleteDuplicateNow(thread, moderator, settings, reason) {
  const finalReason = reason || "Duplicate post";
  const caseDoc = await resolveDuplicateCase(thread.id, "deleted", moderator);
  if (!caseDoc) return systemLine("DUPLICATE CONTROL", "no pending duplicate case for this post.");
  const name = thread.name;
  await notifyPostAuthor(
    thread,
    `\`SYSTEM 128 // DUPLICATE REMOVED\`\n> Your duplicate post **${name}** in **${thread.guild.name}** was deleted.\n> Reason: ${finalReason}`
  );
  await logPostAction({
    guild: thread.guild,
    settings,
    thread,
    moderator,
    action: "POST_DUPLICATE_DELETE",
    reason: finalReason,
  });
  await thread.delete(finalReason).catch(() => {});
  return systemLine("DUPLICATE REMOVED", `**${name}** deleted.`);
}

async function submitDuplicateAppeal(thread, caseDoc, appealText, settings) {
  const appeal = String(appealText || "").trim().slice(0, 1000);
  if (!appeal) return systemLine("APPEAL ERROR", "appeal text cannot be empty.");
  caseDoc.appeal = appeal;
  caseDoc.appealed_at = new Date();
  await caseDoc.save();

  const dueUnix = Math.floor(new Date(caseDoc.due_at).getTime() / 1000);
  const links = postLinks(thread);
  const roleIds = Array.isArray(settings?.mod_roles) ? settings.mod_roles : [];
  const roleMentions = roleIds.map((id) => `<@&${id}>`).join(" ");

  const embed = new EmbedBuilder()
    .setAuthor({ name: "SYSTEM 128 // DUPLICATE APPEAL" })
    .setColor(EMBED_COLORS.WARNING)
    .setDescription(
      `\`SYSTEM 128 // APPEAL RECEIVED\` — a member is contesting a duplicate post deletion.\n\n` +
        `**Post:** ${thread.toString()} — ${thread.name} ([jump](${links.post}))\n` +
        `**Owner:** <@${thread.ownerId}>\n` +
        `**Duplicate of:** ${
          caseDoc.duplicate_thread_id
            ? `[Open duplicate post](${links.duplicate(caseDoc.duplicate_thread_id)})`
            : "Unknown"
        }\n` +
        `**Deletion due:** <t:${dueUnix}:R> (<t:${dueUnix}:f>)\n\n` +
        `**Appeal:**\n${appeal.slice(0, 1024)}`
    )
    .setFooter({ text: "SYSTEM 128 // MODERATION" })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`post:dupkeep:${thread.id}`)
      .setLabel("Keep Post")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`post:dupdelete:${thread.id}`)
      .setLabel("Delete Now")
      .setStyle(ButtonStyle.Danger)
  );

  const payload = {
    content: roleMentions ? `${roleMentions} — duplicate appeal needs review.` : "Duplicate appeal needs review.",
    embeds: [embed],
    components: [row],
    allowedMentions: { roles: roleIds },
  };

  let sentToModLog = false;
  const logChannel = settings?.modlog_channel
    ? thread.guild.channels.cache.get(settings.modlog_channel) ||
      (await thread.guild.channels.fetch(settings.modlog_channel).catch(() => null))
    : null;
  if (logChannel && logChannel.isTextBased?.()) {
    try {
      await logChannel.send(payload);
      sentToModLog = true;
    } catch {
      sentToModLog = false;
    }
  }
  if (!sentToModLog) {
    await thread
      .send({
        content: roleMentions || "Moderators — duplicate appeal needs review.",
        embeds: [embed],
        components: [row],
        allowedMentions: { roles: roleIds },
      })
      .catch(() => {});
  }

  await clearDuplicateWarning(thread, caseDoc);
  await sendThreadNotice(
    thread,
    systemLine(
      "APPEAL RECEIVED",
      `appeal submitted by <@${thread.ownerId || "unknown"}> — moderators have been notified.`
    )
  );
  await notifyModerators(thread.guild, settings, {
    content:
      `\`SYSTEM 128 // DUPLICATE APPEAL\` — new appeal for **${thread.name}** in **${thread.guild.name}**.\n` +
      `> ${appeal.slice(0, 500)}\n` +
      `> Deletion due <t:${dueUnix}:R>\n` +
      `> Post: ${links.post}`,
    embeds: [embed],
  });

  return systemLine("APPEAL RECEIVED", "your appeal was sent to the moderators.");
}

/**
 * Process pending duplicate-post grace timers: remind moderators before expiry and delete expired posts.
 * @param {import("@src/structures").BotClient} client
 */
async function sweepDuplicateForumCases(client) {
  const { getSettings } = require("@schemas/Guild");
  const now = Date.now();
  const horizon = new Date(now + 10 * 60 * 1000);
  const cases = await ForumPostCase.find({
    status: "pending",
    due_at: { $lte: horizon },
  }).catch(() => []);

  for (const caseDoc of cases) {
    const guild = client.guilds.cache.get(caseDoc.guild_id);
    if (!guild) continue;
    const settings = await getSettings(guild).catch(() => null);
    if (!settings) continue;
    const due = new Date(caseDoc.due_at).getTime();
    const remaining = due - now;

    if (remaining <= 0) {
      const claimed = await ForumPostCase.findOneAndUpdate(
        { _id: caseDoc._id, status: "pending" },
        { status: "deleted", resolved_by: "system", resolved_at: new Date() },
        { new: true }
      ).catch(() => null);
      if (!claimed) continue;

      const thread = await guild.channels.fetch(caseDoc.thread_id).catch(() => null);
      if (!thread || !thread.isThread?.()) continue;
      const links = postLinks(thread);
      await notifyPostAuthor(
        thread,
        `\`SYSTEM 128 // DUPLICATE REMOVED\`\n> Your duplicate post **${thread.name}** in **${guild.name}** was deleted because the appeal window expired.\n> Post: ${links.post}`
      );
      await logPostAction({
        guild,
        settings,
        thread,
        moderator: guild.members.me,
        action: "POST_DUPLICATE_DELETE_AUTO",
        reason: "Duplicate post — appeal window expired with no moderator action",
      });
      await thread.delete("Duplicate post — appeal window expired").catch(() => {});
      continue;
    }

    const graceMinutes = Number(caseDoc.grace_minutes || 60);
    const remindMs = Math.min(10, Math.max(1, graceMinutes / 2)) * 60 * 1000;
    if (remaining <= remindMs && !caseDoc.reminded_at) {
      const claimed = await ForumPostCase.findOneAndUpdate(
        { _id: caseDoc._id, status: "pending", reminded_at: null },
        { reminded_at: new Date() },
        { new: true }
      ).catch(() => null);
      if (!claimed) continue;

      const thread = await guild.channels.fetch(caseDoc.thread_id).catch(() => null);
      const minutes = Math.max(1, Math.ceil(remaining / 60000));
      const links = thread
        ? postLinks(thread)
        : { post: `https://discord.com/channels/${guild.id}/${caseDoc.thread_id}` };
      const roleIds = Array.isArray(settings?.mod_roles) ? [...new Set(settings.mod_roles)] : [];
      const roleMentions = roleIds.map((id) => `<@&${id}>`).join(" ");
      const embed = new EmbedBuilder()
        .setAuthor({ name: "SYSTEM 128 // DUPLICATE WINDOW CLOSING" })
        .setColor(EMBED_COLORS.WARNING)
        .setDescription(
          `\`SYSTEM 128 // ACTION REQUIRED\` — a duplicate post is about to be deleted automatically.\n\n` +
            `**Post:** ${thread ? `${thread.toString()} — ` : ""}${thread?.name || "forum post"}\n` +
            `**Owner:** <@${caseDoc.owner_id || "0"}>\n` +
            `**Deletion due:** <t:${Math.floor(due / 1000)}:R> (~${minutes} min)\n` +
            `**Appeal:** ${caseDoc.appeal ? `Pending — ${caseDoc.appeal.slice(0, 500)}` : "No appeal was submitted."}\n` +
            `**Link:** ${links.post}`
        )
        .setFooter({ text: "SYSTEM 128 // MODERATION" })
        .setTimestamp();

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`post:dupkeep:${caseDoc.thread_id}`)
          .setLabel("Keep Post")
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`post:dupdelete:${caseDoc.thread_id}`)
          .setLabel("Delete Now")
          .setStyle(ButtonStyle.Danger)
      );

      const logChannel = await fetchModLogChannel(guild, settings);
      if (logChannel && logChannel.isTextBased?.()) {
        await logChannel
          .send({
            content: roleMentions
              ? `${roleMentions} — duplicate post deletion is approaching.`
              : "Duplicate post deletion is approaching.",
            embeds: [embed],
            components: [row],
            allowedMentions: { roles: roleIds },
          })
          .catch(() => {});
      }

      await notifyModerators(guild, settings, {
        content:
          `\`SYSTEM 128 // DUPLICATE WINDOW CLOSING\` — **${thread?.name || "forum post"}** in **${guild.name}** will be deleted in ~${minutes} min unless a moderator acts.\n` +
          `> ${caseDoc.appeal ? "Appeal is pending review." : "No appeal was submitted."}\n` +
          `> Post: ${links.post}`,
        embeds: [embed],
      });
    }
  }
}

function formatForumConfig(config, guild) {
  const channel = guild.channels.cache.get(config.channel_id);
  const parent = channel || { availableTags: [] };
  const label = channel ? channel.toString() : `Missing channel (${config.channel_id})`;
  const title = config.title_min > 0 || config.title_max > 0 ? `${config.title_min}-${config.title_max || "∞"}` : "OFF";
  const rules = { ...RULE_DEFAULTS, ...(config.rules || {}) };
  const enabledRules = RULE_KEYS.filter((key) => rules[key]).join(", ") || "none";
  const anyActive =
    config.enabled !== false &&
    (enabledRules !== "none" ||
      config.media_only ||
      config.min_tags > 0 ||
      config.require_approval ||
      config.title_min > 0 ||
      config.title_max > 0 ||
      config.slowmode > 0 ||
      config.auto_archive_hours > 0 ||
      config.duplicate_posts);
  return [
    `**Channel:** ${label}${config.enabled === false ? " (disabled)" : ""}`,
    `Status: ${anyActive ? "ACTIVE" : "IDLE — configured, but no checks/approval are enabled yet (new posts pass untouched)"}`,
    `Media only: ${config.media_only ? "ON — posts need an image/video/link" : "OFF"}`,
    `Min tags: ${config.min_tags > 0 ? `${config.min_tags} tag(s) required on new posts` : "OFF"}`,
    `Approval: ${config.require_approval ? "ON — new posts are held for moderator review" : "OFF"}`,
    `Title length: ${title === "OFF" ? "OFF" : `${title} characters`}`,
    `Slowmode: ${config.slowmode > 0 ? `${config.slowmode}s on new posts` : "OFF"}`,
    `Auto-close: ${config.auto_archive_hours > 0 ? `close after ${config.auto_archive_hours}h of inactivity` : "OFF"}`,
    `Duplicate posts: ${config.duplicate_posts ? "ON — scans the whole forum (all active + archived posts) and flags matching title or starter text" : "OFF"}`,
    `Duplicate grace: ${config.duplicate_posts ? `${config.duplicate_grace_minutes || 60} minute(s) before an unappealed duplicate is auto-deleted` : "OFF"}`,
    `Rules: ${enabledRules}`,
    `Tags: pending=${getTagName(parent, config.pending_tag)}, approved=${getTagName(parent, config.approved_tag)}, rejected=${getTagName(parent, config.rejected_tag)}, solved=${getTagName(parent, config.solved_tag)}, archived=${getTagName(parent, config.archived_tag)}`,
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
        await applyPostTags(
          thread,
          { ...CONFIG_DEFAULTS, ...config },
          { add: ["archived"], remove: ["pending"] },
          "Inactive forum post"
        );
        await sendThreadNotice(
          thread,
          systemLine(
            "POST ARCHIVED",
            "this post was auto-archived after inactivity and is now locked."
          )
        );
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
  RULE_KEYS,
  RULE_DEFAULTS,
  CONFIG_DEFAULTS,
  systemLine,
  isForumChannel,
  isForumPost,
  isForumStarter,
  getForumParent,
  getRawForumConfig,
  getForumConfig,
  hasPostMedia,
  findDuplicateForumPost,
  resolveForumTag,
  getTagName,
  holdPostForReview,
  nudgeReviewModerators,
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
  flagDuplicateForumPost,
  keepDuplicatePost,
  deleteDuplicateNow,
  submitDuplicateAppeal,
  getPendingDuplicateCase,
  sweepDuplicateForumCases,
  logPostAction,
  notifyPostAuthor,
  formatForumConfig,
  sweepInactiveForumPosts,
};
