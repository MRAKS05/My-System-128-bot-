const { ActivityType } = require("discord.js");

let messageIndex = 0;

/**
 * Format milliseconds into a compact uptime string (e.g. 2h 15m)
 * @param {number} ms
 */
function formatUptime(ms) {
  const totalMinutes = Math.floor(ms / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/**
 * @param {import('@src/structures').BotClient} client
 */
function updatePresence(client) {
  let messages = client.config.PRESENCE.MESSAGE;
  let message = Array.isArray(messages) ? messages[messageIndex] : messages;

  if (message.includes("{servers}")) {
    message = message.replaceAll("{servers}", client.guilds.cache.size);
  }

  if (message.includes("{members}")) {
    const members = client.guilds.cache.map((g) => g.memberCount).reduce((partial_sum, a) => partial_sum + a, 0);
    message = message.replaceAll("{members}", members);
  }

  if (message.includes("{uptime}")) {
    message = message.replaceAll("{uptime}", formatUptime(client.uptime));
  }

  const getType = (type) => {
    switch (type) {
      case "COMPETING":
        return ActivityType.Competing;

      case "LISTENING":
        return ActivityType.Listening;

      case "PLAYING":
        return ActivityType.Playing;

      case "WATCHING":
        return ActivityType.Watching;

      case "CUSTOM":
        return ActivityType.Custom;
    }
  };

  if (client.config.PRESENCE.TYPE === "CUSTOM") {
    client.user.setPresence({
      status: client.config.PRESENCE.STATUS,
      activities: [
        {
          name: message,
          state: message,
          type: getType(client.config.PRESENCE.TYPE),
        },
      ],
    });
  } else {
    client.user.setPresence({
      status: client.config.PRESENCE.STATUS,
      activities: [
        {
          name: message,
          type: getType(client.config.PRESENCE.TYPE),
        },
      ],
    });
  }

  if (Array.isArray(messages)) {
    messageIndex = (messageIndex + 1) % messages.length;
  }
}

module.exports = function handlePresence(client) {
  updatePresence(client);
  setInterval(() => updatePresence(client), 60 * 1000);
};
