const { rip } = require("@helpers/images");
const { createImageCommand } = require("@helpers/images/command");

const EPITAPHS = [
  "Cause of death: skill issue.",
  "Touched grass. Fatal.",
  "Lagged out of existence.",
  "Forgot to save.",
  "Ratio'd by fate.",
  "Should have read the rules.",
];

module.exports = createImageCommand({
  name: "rip",
  description: "give a user a gravestone",
  aliases: ["grave"],
  filename: "rip.png",
  responseKey: "rip",
  prepare: async (user) => ({
    buffer: await rip(
      user.displayAvatarURL({ extension: "png", size: 512 }),
      user.displayName || user.username,
      EPITAPHS[Math.floor(Math.random() * EPITAPHS.length)]
    ),
  }),
});
