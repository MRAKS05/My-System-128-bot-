const TempVoice = require("@schemas/TempVoice");

const cache = new Map();

/**
 * Load every tracked room into the hot cache
 */
async function loadRooms() {
  const rows = await TempVoice.find({}).lean();
  cache.clear();
  for (const row of rows) cache.set(row._id, row);
  return rows;
}

/**
 * @param {string} channelId
 */
function getRoom(channelId) {
  return cache.get(channelId) || null;
}

/**
 * @param {string} [guildId]
 */
function getRooms(guildId) {
  const rooms = Array.from(cache.values());
  return guildId ? rooms.filter((room) => room.guild_id === guildId) : rooms;
}

/**
 * @param {object} room
 */
async function saveRoom(room) {
  if (!room?._id) return null;
  cache.set(room._id, room);

  const data = { ...room };
  delete data._id;

  await TempVoice.updateOne({ _id: room._id }, { $set: data }, { upsert: true });
  return room;
}

/**
 * @param {object} room
 */
async function createRoom(room) {
  return saveRoom(room);
}

/**
 * @param {string} channelId
 */
async function removeRoom(channelId) {
  cache.delete(channelId);
  await TempVoice.deleteOne({ _id: channelId });
}

module.exports = {
  loadRooms,
  getRoom,
  getRooms,
  saveRoom,
  createRoom,
  removeRoom,
};
