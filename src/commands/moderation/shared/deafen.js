const { deafenTarget } = require("@helpers/ModUtils");
const { getModResponseEmbed } = require("@helpers/ModResponses");

module.exports = async ({ member }, target, reason) => {
  const response = await deafenTarget(member, target, reason);
  if (typeof response === "boolean") {
    return getModResponseEmbed("deafen", { target: target.user.username, moderator: member.user.tag, reason });
  }
  if (response === "MEMBER_PERM") {
    return `You do not have permission to deafen ${target.user.username}`;
  }
  if (response === "BOT_PERM") {
    return `I do not have permission to deafen ${target.user.username}`;
  }
  if (response === "NO_VOICE") {
    return `${target.user.username} is not in any voice channel`;
  }
  if (response === "ALREADY_DEAFENED") {
    return `${target.user.username} is already deafened`;
  }
  return `Failed to deafen ${target.user.username}`;
};
