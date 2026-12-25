const { deletePanelsByMessageIds } = require("@schemas/ReactionRoles");
const { deleteEmbedRecordsByMessageIds } = require("@schemas/EmbedMessages");

/**
 * Remove role-panel and /embed records tied to deleted messages
 * @param {string|string[]} messageIds
 */
async function cleanupDeletedMessageRecords(messageIds) {
  const ids = (Array.isArray(messageIds) ? messageIds : [messageIds]).filter(Boolean);
  if (ids.length === 0) return { panels: 0, embeds: 0 };
  const [panels, embeds] = await Promise.all([
    deletePanelsByMessageIds(ids).catch(() => 0),
    deleteEmbedRecordsByMessageIds(ids).catch(() => 0),
  ]);
  return { panels: panels || 0, embeds: embeds || 0 };
}

module.exports = { cleanupDeletedMessageRecords };
