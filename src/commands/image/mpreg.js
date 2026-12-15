const { mpreg } = require("@helpers/images");
const { createImageCommand } = require("@helpers/images/command");

module.exports = createImageCommand({
  name: "mpreg",
  description: "put a user's avatar on the pregnant emoji",
  aliases: ["preg", "pregnant"],
  filename: "mpreg.png",
  responseKey: "mpreg",
  prepare: async (user) => ({
    buffer: await mpreg(user.displayAvatarURL({ extension: "png", size: 512 })),
  }),
});
