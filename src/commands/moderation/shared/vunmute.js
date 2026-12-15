const { vUnmuteTarget } = require("@helpers/ModUtils");
const { getModResponseEmbed } = require("@helpers/ModResponses");

module.exports = async ({ member }, target, reason) => {
  const response = await vUnmuteTarget(member, target, reason);
  if (typeof response === "boolean") {
    return getModResponseEmbed("vunmute", { target: target.user.username, moderator: member.user.tag, reason });
  }
  if (response === "MEMBER_PERM") {
    return `You do not have permission to voice unmute ${target.user.username}`;
  }
  if (response === "BOT_PERM") {
    return `I do not have permission to voice unmute ${target.user.username}`;
  }
  if (response === "NO_VOICE") {
    return `${target.user.username} is not in any voice channel`;
  }
  if (response === "NOT_MUTED") {
    return `${target.user.username} is not voice muted`;
  }
  return `Failed to voice unmute ${target.user.username}`;
};
