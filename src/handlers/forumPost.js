const {
  ActionRowBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require("discord.js");
const { getSettings } = require("@schemas/Guild");
const { hasModRole } = require("@helpers/ModRoles");
const ForumPosts = require("@helpers/ForumPosts");

function canModeratePosts(member, settings) {
  if (!member) return false;
  if (hasModRole(member, settings)) return true;
  return Boolean(member.permissions?.has("ManageThreads"));
}

async function isPostOwner(thread, userId, caseDoc) {
  if (!userId) return false;
  if (thread.ownerId === userId) return true;
  if (caseDoc?.owner_id === userId) return true;
  const starter = await thread.fetchStarterMessage().catch(() => null);
  return starter?.author?.id === userId;
}

function parseGraceMinutes(input, fallback = 60) {
  const raw = String(input ?? "").trim().toLowerCase();
  if (!raw) return fallback;
  const match = raw.match(/^(\d+)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)?$/);
  if (!match) return null;
  const value = Number.parseInt(match[1], 10);
  if (!Number.isFinite(value)) return null;
  const unit = match[2] || "m";
  const multiplier = unit.startsWith("d") ? 1440 : unit.startsWith("h") ? 60 : 1;
  return Math.max(0, Math.min(10080, value * multiplier));
}

function parseAppealable(input, fallback = true) {
  const raw = String(input ?? "").trim().toLowerCase();
  if (!raw) return fallback;
  if (["yes", "y", "true", "on", "1", "appealable"].includes(raw)) return true;
  if (["no", "n", "false", "off", "0", "none"].includes(raw)) return false;
  return null;
}

async function handleButton(interaction) {
  const parts = String(interaction.customId || "").split(":");
  if (parts[0] !== "post" || parts.length < 3) return;
  const action = parts[1];
  const threadId = parts[2];

  if (action === "appeal") return openAppealModal(interaction, threadId);
  if (action === "reject") return openRejectModal(interaction, threadId);

  await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});

  const settings = await getSettings(interaction.guild).catch(() => null);
  if (!settings)
    return interaction.followUp(ForumPosts.systemLine("FORUM REVIEW", "failed to load server settings.")).catch(() => {});

  const thread = await interaction.guild.channels.fetch(threadId).catch(() => null);
  if (!thread?.isThread?.()) {
    return interaction
      .followUp(ForumPosts.systemLine("FORUM REVIEW", "that forum post no longer exists."))
      .catch(() => {});
  }

  const isModerator = canModeratePosts(interaction.member, settings);
  const pendingCase = action === "nudge" ? await ForumPosts.getPendingDuplicateCase(threadId) : null;
  const isOwner = action === "nudge" && (await isPostOwner(thread, interaction.user.id, pendingCase));
  const ownerNudge = action === "nudge" && isOwner;
  if (!isModerator && !ownerNudge) {
    return interaction
      .followUp(
        ForumPosts.systemLine(
          "ACCESS DENIED",
          action === "nudge"
            ? "only the post author or a moderator can nudge moderators for this post."
            : "you need `Manage Threads` or a configured moderator role to moderate forum posts."
        )
      )
      .catch(() => {});
  }

  let response;
  try {
    if (action === "approve") {
      response = await ForumPosts.approvePost(thread, interaction.member, settings);
    } else if (action === "nudge") {
      response = await ForumPosts.nudgeReviewModerators(thread, settings, interaction.user.id);
    } else if (action === "delete") {
      response = await ForumPosts.deletePost(thread, interaction.member, settings, "Confirmed via button");
    } else if (action === "dupkeep") {
      response = await ForumPosts.keepDuplicatePost(thread, interaction.member, settings);
    } else if (action === "dupdelete") {
      response = await ForumPosts.deleteDuplicateNow(
        thread,
        interaction.member,
        settings,
        "Deleted via duplicate review button"
      );
    } else {
      response = ForumPosts.systemLine("FORUM REVIEW", "unknown post action.");
    }
  } catch (ex) {
    interaction.client.logger.error("forumPost.handleButton", ex);
    response = ForumPosts.systemLine("FORUM REVIEW", "failed to moderate that post. Check my permissions.");
  }

  const clearsButtons = ["approve", "reject", "delete", "dupkeep", "dupdelete"];
  if (interaction.message && clearsButtons.includes(action)) {
    await interaction.message.edit({ components: [] }).catch(() => {});
  }

  return interaction.followUp(response).catch(() => {});
}

async function openAppealModal(interaction, threadId) {
  const settings = await getSettings(interaction.guild).catch(() => null);
  const thread = await interaction.guild.channels.fetch(threadId).catch(() => null);
  if (!thread?.isThread?.()) {
    return interaction
      .reply({
        content: ForumPosts.systemLine("APPEAL ERROR", "that forum post no longer exists."),
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  }

  const caseDoc = await ForumPosts.getPendingDuplicateCase(threadId);
  if (!caseDoc) {
    return interaction
      .reply({
        content: ForumPosts.systemLine("APPEAL ERROR", "there is no pending moderation case for this post."),
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  }
  if (caseDoc.appealable === false) {
    return interaction
      .reply({
        content: ForumPosts.systemLine("APPEALS CLOSED", "this rejection is not appealable."),
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  }

  const isOwner = await isPostOwner(thread, interaction.user.id, caseDoc);
  if (!isOwner && !canModeratePosts(interaction.member, settings)) {
    return interaction
      .reply({
        content: ForumPosts.systemLine("APPEAL DENIED", "only the author of this post can submit an appeal."),
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  }

  const isRejection = caseDoc.case_type === "rejection";
  const modal = new ModalBuilder()
    .setCustomId(`post:appealmodal:${threadId}`)
    .setTitle(isRejection ? "Appeal rejected post" : "Appeal duplicate post")
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("appeal_text")
          .setLabel("Why should this post stay?")
          .setStyle(TextInputStyle.Paragraph)
          .setPlaceholder("Explain this to the moderators...")
          .setRequired(true)
          .setMaxLength(1000)
      )
    );

  return interaction.showModal(modal).catch(() => {});
}

async function openRejectModal(interaction, threadId) {
  const settings = await getSettings(interaction.guild).catch(() => null);
  if (!settings) {
    return interaction
      .reply({
        content: ForumPosts.systemLine("REJECT ERROR", "failed to load server settings."),
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  }
  if (!canModeratePosts(interaction.member, settings)) {
    return interaction
      .reply({
        content: ForumPosts.systemLine(
          "ACCESS DENIED",
          "you need `Manage Threads` or a configured moderator role to reject forum posts."
        ),
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  }

  const thread = await interaction.guild.channels.fetch(threadId).catch(() => null);
  if (!thread?.isThread?.()) {
    return interaction
      .reply({
        content: ForumPosts.systemLine("FORUM REVIEW", "that forum post no longer exists."),
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  }

  const panelMessageId = interaction.message?.id || "";
  const modal = new ModalBuilder()
    .setCustomId(`post:rejectmodal:${threadId}:${panelMessageId}`)
    .setTitle("Reject forum post")
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("reject_reason")
          .setLabel("Rejection reason")
          .setStyle(TextInputStyle.Paragraph)
          .setPlaceholder("Explain why this post is being rejected...")
          .setRequired(true)
          .setMaxLength(1000)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("reject_time")
          .setLabel("Time before deletion")
          .setStyle(TextInputStyle.Short)
          .setPlaceholder("e.g. 60, 30m, 2h, or 0 to archive now")
          .setValue("60")
          .setRequired(false)
          .setMaxLength(20)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("reject_appealable")
          .setLabel("Allow appeal? (yes/no)")
          .setStyle(TextInputStyle.Short)
          .setPlaceholder("yes = author can appeal; no = no appeal button")
          .setValue("yes")
          .setRequired(false)
          .setMaxLength(10)
      )
    );

  return interaction.showModal(modal).catch(() => {});
}

async function handleModal(interaction) {
  const parts = String(interaction.customId || "").split(":");
  if (parts[0] !== "post" || parts.length < 3) return;
  const kind = parts[1];
  if (kind !== "appealmodal" && kind !== "rejectmodal") return;
  const threadId = parts[2];
  const panelMessageId = parts[3] || "";

  await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});

  const settings = await getSettings(interaction.guild).catch(() => null);
  if (!settings)
    return interaction.followUp(ForumPosts.systemLine("FORUM REVIEW", "failed to load server settings.")).catch(() => {});

  const thread = await interaction.guild.channels.fetch(threadId).catch(() => null);
  if (!thread?.isThread?.()) {
    return interaction
      .followUp(ForumPosts.systemLine("FORUM REVIEW", "that forum post no longer exists."))
      .catch(() => {});
  }

  if (kind === "rejectmodal") {
    if (!canModeratePosts(interaction.member, settings)) {
      return interaction
        .followUp(
          ForumPosts.systemLine(
            "ACCESS DENIED",
            "you need `Manage Threads` or a configured moderator role to reject forum posts."
          )
        )
        .catch(() => {});
    }

    const reason = interaction.fields.getTextInputValue("reject_reason").trim();
    if (!reason) {
      return interaction
        .followUp(ForumPosts.systemLine("REJECT ERROR", "a rejection reason is required."))
        .catch(() => {});
    }

    const graceMinutes = parseGraceMinutes(interaction.fields.getTextInputValue("reject_time"));
    if (graceMinutes === null) {
      return interaction
        .followUp(
          ForumPosts.systemLine(
            "REJECT ERROR",
            "invalid time. Use minutes (`60`), `30m`, `2h`, `1d`, or `0` to archive now."
          )
        )
        .catch(() => {});
    }

    const appealable = parseAppealable(interaction.fields.getTextInputValue("reject_appealable"));
    if (appealable === null) {
      return interaction
        .followUp(ForumPosts.systemLine("REJECT ERROR", "appealable must be `yes` or `no`."))
        .catch(() => {});
    }

    if (panelMessageId) {
      const panelChannel =
        interaction.channel || (await interaction.guild.channels.fetch(interaction.channelId).catch(() => null));
      const panelMessage = await panelChannel?.messages?.fetch(panelMessageId).catch(() => null);
      if (panelMessage) await panelMessage.edit({ components: [] }).catch(() => {});
    }

    let response;
    try {
      response = await ForumPosts.rejectPost(thread, interaction.member, settings, reason, {
        graceMinutes,
        appealable,
        announce: true,
      });
    } catch (ex) {
      interaction.client.logger.error("forumPost.handleModal", ex);
      response = ForumPosts.systemLine("FORUM REVIEW", "failed to reject that post. Check my permissions.");
    }

    return interaction.followUp(response).catch(() => {});
  }

  const caseDoc = await ForumPosts.getPendingDuplicateCase(threadId);
  if (!caseDoc) {
    return interaction
      .followUp(ForumPosts.systemLine("APPEAL ERROR", "there is no pending moderation case for this post."))
      .catch(() => {});
  }
  if (caseDoc.appealable === false) {
    return interaction
      .followUp(ForumPosts.systemLine("APPEALS CLOSED", "this rejection is not appealable."))
      .catch(() => {});
  }

  const isOwner = await isPostOwner(thread, interaction.user.id, caseDoc);
  if (!isOwner && !canModeratePosts(interaction.member, settings)) {
    return interaction
      .followUp(ForumPosts.systemLine("APPEAL DENIED", "only the author of this post can submit an appeal."))
      .catch(() => {});
  }

  if (caseDoc.appeal) {
    return interaction
      .followUp(ForumPosts.systemLine("APPEAL RECEIVED", "an appeal is already pending for this post."))
      .catch(() => {});
  }

  const appealText = interaction.fields.getTextInputValue("appeal_text");
  let response;
  try {
    response = await ForumPosts.submitDuplicateAppeal(thread, caseDoc, appealText, settings);
  } catch (ex) {
    interaction.client.logger.error("forumPost.handleModal", ex);
    response = ForumPosts.systemLine("APPEAL ERROR", "failed to submit your appeal. Please try again.");
  }

  return interaction.followUp(response).catch(() => {});
}

module.exports = {
  handleButton,
  handleModal,
};
