const { ActivityType } = require("discord.js");
const { getPresenceConfig } = require("@schemas/BotConfig");
const { resolveTemplate, buildClientContext } = require("@helpers/Placeholders");
const { error } = require("@helpers/Logger");

let messageIndex = 0;

const ACTIVITY_TYPES = {
  COMPETING: ActivityType.Competing,
  LISTENING: ActivityType.Listening,
  PLAYING: ActivityType.Playing,
  WATCHING: ActivityType.Watching,
  CUSTOM: ActivityType.Custom,
};

/**
 * Resolve and apply the bot presence (DB override or config fallback)
 * @param {import("@src/structures").BotClient} client
 */
async function refreshPresence(client) {
  if (!client?.user) return;

  let status = client.config.PRESENCE.STATUS;
  let type = client.config.PRESENCE.TYPE;
  let templates = client.config.PRESENCE.MESSAGE;

  try {
    const override = await getPresenceConfig();
    if (override) {
      status = override.status || status;
      type = override.type || type;
      if (Array.isArray(override.messages) && override.messages.length > 0) templates = override.messages;
    }
  } catch (ex) {
    error("presenceHandler.config", ex);
  }

  const list = Array.isArray(templates) ? templates : [templates];
  if (list.length === 0) return;

  const index = messageIndex % list.length;
  const context = buildClientContext(client);
  const message = resolveTemplate(String(list[index] ?? ""), context).slice(0, 128);
  if (!message) return;

  const activityType = ACTIVITY_TYPES[type] ?? ActivityType.Custom;

  if (activityType === ActivityType.Custom) {
    client.user.setPresence({
      status,
      activities: [{ name: message, state: message, type: activityType }],
    });
  } else {
    client.user.setPresence({
      status,
      activities: [{ name: message, type: activityType }],
    });
  }

  messageIndex = (index + 1) % list.length;
}

module.exports = function handlePresence(client) {
  refreshPresence(client).catch((ex) => error("presenceHandler", ex));
  setInterval(() => refreshPresence(client).catch((ex) => error("presenceHandler", ex)), 60 * 1000);
};

module.exports.refresh = refreshPresence;
