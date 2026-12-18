const deletedMessages = new Set();
const TTL_MS = 60 * 1000;

/**
 * Remember that a message was intentionally deleted by the bot
 * so listeners like anti-ghostping can ignore it.
 * @param {string} messageId
 */
function markBotDeleted(messageId) {
  if (!messageId) return;
  deletedMessages.add(messageId);
  const timer = setTimeout(() => deletedMessages.delete(messageId), TTL_MS);
  if (typeof timer.unref === "function") timer.unref();
}

/**
 * Check and clear the bot-deleted marker for a message
 * @param {string} messageId
 * @returns {boolean}
 */
function consumeBotDeleted(messageId) {
  if (!deletedMessages.has(messageId)) return false;
  deletedMessages.delete(messageId);
  return true;
}

module.exports = {
  markBotDeleted,
  consumeBotDeleted,
};
