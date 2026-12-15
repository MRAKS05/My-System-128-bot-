const { wanted } = require("@helpers/images");
const { createImageCommand } = require("@helpers/images/command");

const BOUNTIES = [1, 5, 69, 420, 1000, 50000, 1000000, 999999999];

module.exports = createImageCommand({
  name: "wanted",
  description: "put a user on a wanted poster",
  filename: "wanted.png",
  responseKey: "wanted",
  prepare: async (user) => {
    const bounty = `$${BOUNTIES[Math.floor(Math.random() * BOUNTIES.length)].toLocaleString("en-US")}`;
    return {
      buffer: await wanted(
        user.displayAvatarURL({ extension: "png", size: 512 }),
        user.displayName || user.username,
        bounty
      ),
      extra: `BOUNTY: **${bounty}**`,
    };
  },
});
