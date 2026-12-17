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

async function handleButton(interaction) {
  const parts = String(interaction.customId || "").split(":");
  if (parts[0] !== "post" || parts.length < 3) return;
  const action = parts[1];
  const threadId = parts[2];

  if (action === "appeal") return openAppealModal(interaction, threadId);

  await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});

  const settings = await getSettings(interaction.guild).catch(() => null);
  if (!settings)
    return interaction.followUp(ForumPosts.systemLine("FORUM REVIEW", "failed to load server settings.")).catch(() => {});
  if (!canModeratePosts(interaction.member, settings)) {
    return interaction
      .followUp(
        ForumPosts.systemLine(
          "ACCESS DENIED",
          "you need `Manage Threads` or a configured moderator role to moderate forum posts."
        )
      )
      .catch(() => {});
  }

  const thread = await interaction.guild.channels.fetch(threadId).catch(() => null);
  if (!thread?.isThread?.()) {
    return interaction
      .followUp(ForumPosts.systemLine("FORUM REVIEW", "that forum post no longer exists."))
      .catch(() => {});
  }

  let response;
  try {
    if (action === "approve") {
      response = await ForumPosts.approvePost(thread, interaction.member, settings);
    } else if (action === "reject") {
      response = await ForumPosts.rejectPost(thread, interaction.member, settings, "Rejected via review button");
    } else if (action === "nudge") {
      response = await ForumPosts.nudgeReviewModerators(thread, settings);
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

  const isOwner = thread.ownerId === interaction.user.id;
  if (!isOwner && !canModeratePosts(interaction.member, settings)) {
    return interaction
      .reply({
        content: ForumPosts.systemLine(
          "APPEAL DENIED",
          "only the author of this post can submit an appeal."
        ),
        flags: MessageFlags.Ephemeral,
      })
      .catch(() => {});
  }

  const modal = new ModalBuilder()
    .setCustomId(`post:appealmodal:${threadId}`)
    .setTitle("Appeal duplicate post")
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

async function handleModal(interaction) {
  const parts = String(interaction.customId || "").split(":");
  if (parts[0] !== "post" || parts[1] !== "appealmodal" || parts.length < 3) return;
  const threadId = parts[2];

  await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});

  const settings = await getSettings(interaction.guild).catch(() => null);
  if (!settings)
    return interaction.followUp(ForumPosts.systemLine("APPEAL ERROR", "failed to load server settings.")).catch(() => {});

  const thread = await interaction.guild.channels.fetch(threadId).catch(() => null);
  if (!thread?.isThread?.()) {
    return interaction
      .followUp(ForumPosts.systemLine("APPEAL ERROR", "that forum post no longer exists."))
      .catch(() => {});
  }

  const caseDoc = await ForumPosts.getPendingDuplicateCase(threadId);
  if (!caseDoc) {
    return interaction
      .followUp(ForumPosts.systemLine("APPEAL ERROR", "there is no pending duplicate case for this post."))
      .catch(() => {});
  }

  const ownerId = thread.ownerId || caseDoc.owner_id;
  if (ownerId !== interaction.user.id && !canModeratePosts(interaction.member, settings)) {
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
