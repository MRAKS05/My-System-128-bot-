const { counterHandler, inviteHandler, presenceHandler, tempVoiceHandler } = require("@src/handlers");
const { cacheReactionRoles } = require("@schemas/ReactionRoles");
const { reconcileEmbedRecords } = require("@schemas/EmbedMessages");
const { getSettings } = require("@schemas/Guild");
const { syncNativeAutomod } = require("@helpers/NativeAutomod");
const { EmbedBuilder } = require("discord.js");

const ONLINE_MESSAGES = [
  "🟢 **Systems online.** Chilling Domain is under my watch.",
  "😎 **Back online** — cooler than ever.",
  "⚡ **Boot complete.** All systems are go.",
  "🫡 **Online and reporting for duty** in Chilling Domain.",
];

/**
 * @param {import('@src/structures').BotClient} client
 */
module.exports = async (client) => {
  client.logger.success(`Logged in as ${client.user.tag}! (${client.user.id})`);

  // Initialize Music Manager
  if (client.config.MUSIC.ENABLED) {
    client.musicManager.connect(client.user.id);
    client.logger.success("Music Manager initialized");
  }

  // Initialize Giveaways Manager
  if (client.config.GIVEAWAYS.ENABLED) {
    client.logger.log("Initializing giveaways manager...");
    client.giveawaysManager._init().then((_) => client.logger.success("Giveaway Manager initialized"));
  }

  // Update Bot Presence
  if (client.config.PRESENCE.ENABLED) {
    presenceHandler(client);
  }

  // Register Interactions
  if (client.config.INTERACTIONS.SLASH || client.config.INTERACTIONS.CONTEXT) {
    if (client.config.INTERACTIONS.GLOBAL) await client.registerInteractions();
    else await client.registerInteractions(client.config.INTERACTIONS.TEST_GUILD_ID);
  }

  // Load reaction roles to cache and drop records for deleted messages
  await cacheReactionRoles(client);
  await reconcileEmbedRecords(client).catch((ex) => client.logger.error("embed record reconcile", ex));

  for (const guild of client.guilds.cache.values()) {
    const settings = await getSettings(guild);

    // initialize counter
    if (settings.counters.length > 0) {
      await counterHandler.init(guild, settings);
    }

    // cache invites
    if (settings.invite.tracking) {
      inviteHandler.cacheGuildInvites(guild);
    }

    // sync bot-configured rules to Discord native AutoMod when the guild has it set up
    if (client.config.AUTOMOD.ENABLED) {
      await syncNativeAutomod(guild, settings, { requireExisting: true }).catch(() => {});
    }
  }

  await counterHandler.updateCounterChannels(client);
  setInterval(() => counterHandler.updateCounterChannels(client), 10 * 60 * 1000);

  // Reconcile temporary voice rooms and panels
  if (client.config.TEMP_VOICE.ENABLED) {
    await tempVoiceHandler.reconcile(client).catch((ex) => client.logger.error("tempVoice reconcile", ex));
  }

  // Post the online notification
  await sendOnlineNotification(client);
};

/**
 * Post a cool "bot is online" message in the configured channel
 * @param {import('@src/structures').BotClient} client
 */
async function sendOnlineNotification(client) {
  const { ENABLED, CHANNEL_ID } = client.config.ONLINE_NOTIFICATION;
  if (!ENABLED || !CHANNEL_ID) return;

  const channel = await client.channels.fetch(CHANNEL_ID).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    return client.logger.warn(`ONLINE_NOTIFICATION: cannot find a text channel with id ${CHANNEL_ID}`);
  }

  const members = client.guilds.cache.reduce((total, guild) => total + guild.memberCount, 0);
  const embed = new EmbedBuilder()
    .setColor(client.config.EMBED_COLORS.SUCCESS)
    .setAuthor({ name: `${client.user.username} is online`, iconURL: client.user.displayAvatarURL() })
    .setThumbnail(client.user.displayAvatarURL())
    .setDescription(ONLINE_MESSAGES[Math.floor(Math.random() * ONLINE_MESSAGES.length)])
    .addFields(
      { name: "Ping", value: `${Math.max(0, Math.round(client.ws.ping))}ms`, inline: true },
      { name: "Servers", value: `${client.guilds.cache.size}`, inline: true },
      { name: "Members", value: `${members}`, inline: true },
      { name: "Commands", value: `${client.commands.length} prefix • ${client.slashCommands.size} slash`, inline: false }
    )
    .setTimestamp()
    .setFooter({ text: "Chilling Domain • System 128" });

  await channel
    .send({ embeds: [embed] })
    .catch((ex) => client.logger.error("ONLINE_NOTIFICATION: failed to send online message", ex));
}
