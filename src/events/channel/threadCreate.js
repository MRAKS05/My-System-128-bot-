const { getSettings } = require("@schemas/Guild");
const { lockdownThread } = require("@helpers/Lockdown");
const { automodHandler } = require("@src/handlers");
const {
  getForumConfig,
  isForumPost,
  holdPostForReview,
  findDuplicateForumPost,
  flagDuplicateForumPost,
} = require("@helpers/ForumPosts");

/**
 * @param {import('@src/structures').BotClient} client
 * @param {import('discord.js').AnyThreadChannel} thread
 */
module.exports = async (client, thread) => {
  if (!thread.guild) return;

  const settings = await getSettings(thread.guild);
  if (settings.lockdown?.active) {
    await lockdownThread(thread, { by: "Lockdown guard", settings }).catch((ex) => {
      client.logger?.error("threadCreate.lockdownThread", ex);
    });
  }

  if (!isForumPost(thread)) return;
  const config = getForumConfig(settings, thread.parentId);
  if (!config) return;

  let starter = await thread.fetchStarterMessage().catch(() => null);
  for (let attempt = 0; !starter && attempt < 4; attempt++) {
    await client.wait(500).catch(() => {});
    starter =
      (await thread.fetchStarterMessage().catch(() => null)) ||
      (await thread.messages.fetch({ limit: 1 }).then((messages) => messages.first()).catch(() => null));
  }
  if (!starter) return;
  if (starter.author?.bot) return;

  const result = await automodHandler.performAutomod(starter, settings).catch(() => null);
  // Do not return on `skipped`: moderators/whitelisted channels skip automod checks,
  // but slowmode, duplicate and approval rules must still run for every new post in a managed forum.
  if (result?.violated) return;

  if (config.duplicate_posts) {
    const duplicate = await findDuplicateForumPost(thread, config).catch(() => null);
    if (duplicate) {
      await flagDuplicateForumPost(thread, starter, config, settings, duplicate).catch((ex) => {
        client.logger?.error("threadCreate.flagDuplicateForumPost", ex);
      });
      return;
    }
  }

  if (config.slowmode > 0) {
    await thread.setRateLimitPerUser(config.slowmode, "Forum post default slowmode").catch(() => {});
  }

  if (config.require_approval) {
    await holdPostForReview(thread, starter, config, settings).catch((ex) => {
      client.logger?.error("threadCreate.holdPostForReview", ex);
    });
  }
};
