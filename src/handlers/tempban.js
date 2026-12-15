const { getExpired, removeTempBan } = require("@schemas/TempBan");
const { logModeration } = require("@helpers/ModUtils");
const { error } = require("@helpers/Logger");

const INTERVAL_MS = 60 * 1000;
let timer;

async function processExpired(client) {
  if (!client.isReady()) return;

  const expired = await getExpired();
  for (const row of expired) {
    const guild = client.guilds.cache.get(row.guild_id);
    if (!guild) continue;

    try {
      await guild.bans.remove(row.user_id, "Tempban expired");
    } catch {
      // user may already be unbanned
    }

    await removeTempBan(row.guild_id, row.user_id);

    const target = { id: row.user_id, tag: "Tempban expired" };
    await logModeration(guild.members.me, target, "Tempban expired", "UNBAN").catch(() => {});
  }
}

/**
 * Unban users whose temporary ban has expired
 * @param {import('@src/structures').BotClient} client
 */
function startTempbanScheduler(client) {
  if (timer) clearInterval(timer);

  const run = () => processExpired(client).catch((ex) => error("tempbanScheduler", ex));
  run();

  timer = setInterval(run, INTERVAL_MS);
  if (typeof timer.unref === "function") timer.unref();
}

module.exports = {
  startTempbanScheduler,
};
