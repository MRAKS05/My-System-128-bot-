const {
  ActionRowBuilder,
  ApplicationCommandOptionType,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} = require("discord.js");
const { EMBED_COLORS } = require("@root/config");
const { warnTarget } = require("@helpers/ModUtils");
const ForumPosts = require("@helpers/ForumPosts");

const REASON_OPTION = {
  name: "reason",
  description: "reason for this action",
  type: ApplicationCommandOptionType.String,
  required: false,
};

const REJECT_TIME_OPTION = {
  name: "time",
  description: "minutes before the rejected post is deleted (0 = archive now)",
  type: ApplicationCommandOptionType.Integer,
  required: false,
  min_value: 0,
  max_value: 10080,
};

const REJECT_APPEALABLE_OPTION = {
  name: "appealable",
  description: "allow the post author to appeal the rejection",
  type: ApplicationCommandOptionType.Boolean,
  required: false,
};

// These actions archive the thread. The reply must be sent first, otherwise sending
// the confirmation message into the thread immediately unarchives it again.
const ARCHIVE_ACTIONS = new Set(["archive", "close", "solved"]);

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "post",
  description: "moderate the current forum post",
  category: "MODERATION",
  userPermissions: ["ManageThreads"],
  botPermissions: ["ManageThreads"],
  command: {
    enabled: true,
    aliases: ["fp"],
    minArgsCount: 1,
    usage: "<subcommand> [args]",
    subcommands: [
      { trigger: "lock [reason]", description: "lock the current forum post" },
      { trigger: "unlock [reason]", description: "unlock the current forum post" },
      { trigger: "archive [reason]", description: "archive the current forum post" },
      { trigger: "reopen [reason]", description: "reopen the current forum post" },
      { trigger: "close [reason]", description: "lock and archive the current forum post" },
      { trigger: "delete [reason]", description: "delete the current forum post (with confirm button)" },
      { trigger: "pin", description: "pin the current forum post" },
      { trigger: "unpin", description: "unpin the current forum post" },
      { trigger: "tagadd <tag>", description: "add a forum tag by name or id" },
      { trigger: "tagremove <tag>", description: "remove a forum tag by name or id" },
      { trigger: "taglist", description: "list the applied tags on this post" },
      { trigger: "slowmode <seconds>", description: "set slowmode on this post (0 disables)" },
      { trigger: "approve [reason]", description: "approve this pending forum post" },
      { trigger: "reject [reason]", description: "reject this post (reason, time, and appealable prompt on button/slash)" },
      { trigger: "solved", description: "mark this post as solved using the configured solved tag" },
      { trigger: "warn [reason]", description: "warn the author of this post" },
      { trigger: "info", description: "show information about this forum post" },
    ],
  },
  slashCommand: {
    enabled: true,
    ephemeral: true,
    options: [
      {
        name: "lock",
        description: "lock the current forum post",
        type: ApplicationCommandOptionType.Subcommand,
        options: [REASON_OPTION],
      },
      {
        name: "unlock",
        description: "unlock the current forum post",
        type: ApplicationCommandOptionType.Subcommand,
        options: [REASON_OPTION],
      },
      {
        name: "archive",
        description: "archive the current forum post",
        type: ApplicationCommandOptionType.Subcommand,
        options: [REASON_OPTION],
      },
      {
        name: "reopen",
        description: "reopen the current forum post",
        type: ApplicationCommandOptionType.Subcommand,
        options: [REASON_OPTION],
      },
      {
        name: "close",
        description: "lock and archive the current forum post",
        type: ApplicationCommandOptionType.Subcommand,
        options: [REASON_OPTION],
      },
      {
        name: "delete",
        description: "delete the current forum post",
        type: ApplicationCommandOptionType.Subcommand,
        options: [REASON_OPTION],
      },
      {
        name: "pin",
        description: "pin the current forum post",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "unpin",
        description: "unpin the current forum post",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "tagadd",
        description: "add a tag to this forum post",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "tag",
            description: "forum tag name or id",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "tagremove",
        description: "remove a tag from this forum post",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "tag",
            description: "forum tag name or id",
            type: ApplicationCommandOptionType.String,
            required: true,
          },
        ],
      },
      {
        name: "taglist",
        description: "list the applied tags on this post",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "slowmode",
        description: "set slowmode on this post",
        type: ApplicationCommandOptionType.Subcommand,
        options: [
          {
            name: "seconds",
            description: "slowmode in seconds (0 disables, max 21600)",
            type: ApplicationCommandOptionType.Integer,
            required: true,
            min_value: 0,
            max_value: 21600,
          },
        ],
      },
      {
        name: "approve",
        description: "approve this pending forum post",
        type: ApplicationCommandOptionType.Subcommand,
        options: [REASON_OPTION],
      },
      {
        name: "reject",
        description: "reject this post with a deletion window and optional appeal",
        type: ApplicationCommandOptionType.Subcommand,
        options: [REASON_OPTION, REJECT_TIME_OPTION, REJECT_APPEALABLE_OPTION],
      },
      {
        name: "solved",
        description: "mark this post as solved",
        type: ApplicationCommandOptionType.Subcommand,
      },
      {
        name: "warn",
        description: "warn the author of this post",
        type: ApplicationCommandOptionType.Subcommand,
        options: [REASON_OPTION],
      },
      {
        name: "info",
        description: "show information about this forum post",
        type: ApplicationCommandOptionType.Subcommand,
      },
    ],
  },

  async messageRun(message, args, data) {
    const thread = message.channel;
    const sub = (args[0] || "").toLowerCase();
    const rest = args.slice(1).join(" ").trim();

    const error = validateContext(thread);
    if (error) return message.safeReply(error);

    if (sub === "delete") {
      return message.safeReply(buildDeleteConfirm(thread));
    }

    if (sub === "slowmode") {
      if (rest === "" || !Number.isInteger(Number.parseInt(rest, 10))) {
        return message.safeReply("Provide a slowmode value in seconds (0 disables, max 21600).");
      }
    }

    if (sub === "tagadd" || sub === "tagremove") {
      if (!rest) return message.safeReply(`Provide a tag name or id: \`${data.prefix}post ${sub} <tag>\``);
    }

    const deferArchive = ARCHIVE_ACTIONS.has(sub);
    const response = await runAction({
      sub,
      thread,
      member: message.member,
      settings: data.settings,
      reason: rest || undefined,
      tagInput: rest || undefined,
      seconds: Number.parseInt(rest, 10),
      deferArchive,
      announce: false,
    });

    await message.safeReply(response);
    if (deferArchive) {
      await thread.setLocked(true, "Post moderated").catch(() => {});
      await thread.setArchived(true, "Post moderated").catch(() => {});
    }
  },

  async interactionRun(interaction, data) {
    const thread = interaction.channel;
    const sub = interaction.options.getSubcommand();

    const error = validateContext(thread);
    if (error) return interaction.followUp(error);

    if (sub === "delete") {
      return interaction.followUp(buildDeleteConfirm(thread));
    }

    const reason = interaction.options.getString("reason") || undefined;
    const rejectGrace = sub === "reject" ? interaction.options.getInteger("time") : undefined;
    const rejectAppealable = sub === "reject" ? interaction.options.getBoolean("appealable") : undefined;
    const deferArchive = ARCHIVE_ACTIONS.has(sub) || (sub === "reject" && rejectGrace === 0);
    const response = await runAction({
      sub,
      thread,
      member: interaction.member,
      settings: data.settings,
      reason,
      tagInput: interaction.options.getString("tag") || undefined,
      seconds: interaction.options.getInteger("seconds"),
      rejectGrace,
      rejectAppealable,
      deferArchive,
      announce: true,
    });

    await interaction.followUp(response);
    if (deferArchive) {
      await thread.setLocked(true, "Post moderated").catch(() => {});
      await thread.setArchived(true, "Post moderated").catch(() => {});
    }
  },
};

function validateContext(thread) {
  if (!ForumPosts.isForumPost(thread))
    return ForumPosts.systemLine("FORUM POST", "this command only works inside a forum post.");
  return null;
}

function buildDeleteConfirm(thread) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`post:delete:${thread.id}`)
      .setLabel("Confirm delete")
      .setStyle(ButtonStyle.Danger)
  );
  return {
    content: ForumPosts.systemLine(
      "POST DELETE",
      `confirm deletion of **${thread.name}**? This cannot be undone.`
    ),
    components: [row],
  };
}

async function runAction({
  sub,
  thread,
  member,
  settings,
  reason,
  tagInput,
  seconds,
  rejectGrace,
  rejectAppealable,
  deferArchive = false,
  announce = true,
}) {
  const options = { deferArchive, announce };
  switch (sub) {
    case "lock":
      return ForumPosts.lockPost(thread, member, settings, reason);
    case "unlock":
      return ForumPosts.unlockPost(thread, member, settings, reason);
    case "archive":
      return ForumPosts.archivePost(thread, member, settings, reason, options);
    case "reopen":
      return ForumPosts.reopenPost(thread, member, settings, reason);
    case "close":
      return ForumPosts.closePost(thread, member, settings, reason, options);
    case "pin":
      return ForumPosts.pinPost(thread, member, settings, true);
    case "unpin":
      return ForumPosts.pinPost(thread, member, settings, false);
    case "tagadd":
      return ForumPosts.addPostTag(thread, member, settings, tagInput);
    case "tagremove":
      return ForumPosts.removePostTag(thread, member, settings, tagInput);
    case "taglist":
      return buildTagList(thread);
    case "slowmode":
      return ForumPosts.setPostSlowmode(thread, member, settings, seconds);
    case "approve":
      return ForumPosts.approvePost(thread, member, settings, reason, options);
    case "reject":
      return ForumPosts.rejectPost(thread, member, settings, reason, {
        ...options,
        graceMinutes: rejectGrace ?? undefined,
        appealable: rejectAppealable !== false,
      });
    case "solved":
      return ForumPosts.solvePost(thread, member, settings, options);
    case "warn":
      return warnPostAuthor(thread, member, reason);
    case "info":
      return buildPostInfo(thread, settings);
    default:
      return ForumPosts.systemLine("FORUM POST", "unknown subcommand. Run `post` with one of the listed options.");
  }
}

function buildTagList(thread) {
  const parent = ForumPosts.getForumParent(thread);
  const applied = (thread.appliedTags || [])
    .map((id) => (parent?.availableTags || []).find((tag) => tag.id === id)?.name || `Missing (${id})`)
    .filter(Boolean);
  return applied.length
    ? ForumPosts.systemLine("POST TAGS", applied.map((name) => `\`${name}\``).join(", "))
    : ForumPosts.systemLine("POST TAGS", "no tags are applied.");
}

async function warnPostAuthor(thread, member, reason) {
  if (!thread.ownerId) return ForumPosts.systemLine("WARN FAILED", "could not determine the author of this post.");
  const target = await thread.guild.members.fetch(thread.ownerId).catch(() => null);
  if (!target) return ForumPosts.systemLine("WARN FAILED", "the author is no longer in this server.");
  const response = await warnTarget(member, target, reason || "Forum post warning");
  if (response === true || response?.ok) return ForumPosts.systemLine("WARNING LOGGED", `warned <@${target.id}>.`);
  if (response === "MEMBER_PERM") return ForumPosts.systemLine("WARN FAILED", `you cannot warn ${target.user.username}.`);
  if (response === "BOT_PERM") return ForumPosts.systemLine("WARN FAILED", `I cannot warn ${target.user.username}.`);
  return ForumPosts.systemLine("WARN FAILED", `could not warn ${target.user.username}.`);
}

async function buildPostInfo(thread, settings) {
  const parent = ForumPosts.getForumParent(thread);
  const applied = (thread.appliedTags || [])
    .map((id) => (parent?.availableTags || []).find((tag) => tag.id === id)?.name || `Missing (${id})`)
    .join(", ");
  const config = ForumPosts.getForumConfig(settings, thread.parentId);
  const starter = await thread.fetchStarterMessage().catch(() => null);

  const embed = new EmbedBuilder()
    .setAuthor({ name: "SYSTEM 128 // FORUM POST" })
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setDescription(
      `\`SYSTEM 128 // POST RECORD\`\n\n` +
        `**Post:** ${thread.toString()} — ${thread.name}\n` +
        `**Author:** <@${thread.ownerId || "0"}>\n` +
        `**Forum:** ${parent ? parent.toString() : "Unknown"}\n` +
        `**Created:** <t:${Math.floor((thread.createdTimestamp || 0) / 1000)}:R>\n\n` +
        `${(starter?.content || "*No text content*").slice(0, 1000)}`
    )
    .addFields(
      { name: "Tags", value: applied || "None", inline: true },
      { name: "Locked", value: thread.locked ? "Yes" : "No", inline: true },
      { name: "Archived", value: thread.archived ? "Yes" : "No", inline: true },
      { name: "Pinned", value: thread.pinned ? "Yes" : "No", inline: true },
      { name: "Slowmode", value: thread.rateLimitPerUser ? `${thread.rateLimitPerUser}s` : "Off", inline: true },
      {
        name: "Managed",
        value: config ? `Yes (approval ${config.require_approval ? "ON" : "OFF"})` : "No (manual moderation only)",
        inline: true,
      }
    )
    .setFooter({ text: "SYSTEM 128 // MODERATION" })
    .setTimestamp();

  return { embeds: [embed] };
}
