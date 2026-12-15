const { jail } = require("@helpers/images");
const { createImageCommand } = require("@helpers/images/command");

module.exports = createImageCommand({
  name: "jail",
  description: "lock a user's avatar behind bars",
  filename: "jail.png",
  responseKey: "jail",
  prepare: async (user) => ({
    buffer: await jail(user.displayAvatarURL({ extension: "png", size: 512 })),
  }),
});
