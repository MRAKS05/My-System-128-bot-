const { moveTarget } = require("@helpers/ModUtils");
const { getModResponseEmbed } = require("@helpers/ModResponses");

module.exports = async ({ member }, target, reason, channel) => {
  const response = await moveTarget(member, target, reason, channel);
  if (typeof response === "boolean") {
    return getModResponseEmbed("move", {
      target: target.user.username,
      moderator: member.user.tag,
      reason,
      channel: channel.toString(),
      extras: [{ name: "CHANNEL", value: channel.toString() }],
    });
  }
  if (response === "MEMBER_PERM") {
    return `You do not have permission to disconnect ${target.user.username}`;
  }
  if (response === "BOT_PERM") {
    return `I do not have permission to disconnect ${target.user.username}`;
  }
  if (response === "NO_VOICE") {
    return `${target.user.username} is not in any voice channel`;
  }
  if (response === "TARGET_PERM") {
    return `${target.user.username} doesn't have permission to join ${channel}`;
  }
  if (response === "ALREADY_IN_CHANNEL") {
    return `${target.user.username} is already connected to ${channel}`;
  }
  return `Failed to move ${target.user.username} to ${channel}`;
};
