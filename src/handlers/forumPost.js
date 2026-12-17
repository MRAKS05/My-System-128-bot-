const { MessageFlags } = require("discord.js");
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
    } else if (action === "delete") {
      response = await ForumPosts.deletePost(thread, interaction.member, settings, "Confirmed via button");
    } else {
      response = ForumPosts.systemLine("FORUM REVIEW", "unknown post action.");
    }
  } catch (ex) {
    interaction.client.logger.error("forumPost.handleButton", ex);
    response = ForumPosts.systemLine("FORUM REVIEW", "failed to moderate that post. Check my permissions.");
  }

  if (interaction.message && (action === "approve" || action === "reject" || action === "delete")) {
    await interaction.message.edit({ components: [] }).catch(() => {});
  }

  return interaction.followUp(response).catch(() => {});
}

module.exports = {
  handleButton,
};
