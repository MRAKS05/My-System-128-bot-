const { getSettings } = require("@schemas/Guild");
const { automodHandler } = require("@src/handlers");
const { getForumConfig, isForumPost, holdPostForReview } = require("@helpers/ForumPosts");

/**
 * @param {import('@src/structures').BotClient} client
 * @param {import('discord.js').AnyThreadChannel} thread
 */
module.exports = async (client, thread) => {
  if (!thread.guild) return;
  if (!isForumPost(thread)) return;

  const settings = await getSettings(thread.guild);
  const config = getForumConfig(settings, thread.parentId);
  if (!config) return;

  let starter = await thread.fetchStarterMessage().catch(() => null);
  for (let attempt = 0; !starter && attempt < 3; attempt++) {
    await client.wait(500).catch(() => {});
    starter = await thread.fetchStarterMessage().catch(() => null);
  }
  if (!starter) starter = await thread.messages.fetch(thread.id).catch(() => null);
  if (!starter) return;
  if (starter.author?.bot) return;

  const result = await automodHandler.performAutomod(starter, settings).catch(() => null);
  if (!result || result.skipped) return;
  if (result.violated) return;

  if (config.slowmode > 0) {
    await thread.setRateLimitPerUser(config.slowmode, "Forum post default slowmode").catch(() => {});
  }

  if (config.require_approval) {
    await holdPostForReview(thread, starter, config, settings).catch(() => {});
  }
};
