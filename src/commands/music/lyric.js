const { EmbedBuilder, ApplicationCommandOptionType } = require("discord.js");
const { getJson } = require("@helpers/HttpUtils");
const { MESSAGES, EMBED_COLORS } = require("@root/config");

const BASE_URL = "https://lrclib.net/api/search";

/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "lyric",
  description: "find lyric of the song",
  category: "MUSIC",
  botPermissions: ["EmbedLinks"],
  command: {
    enabled: true,
    minArgsCount: 1,
    usage: "<Song Title - singer>",
  },
  slashCommand: {
    enabled: true,
    options: [
      {
        name: "query",
        type: ApplicationCommandOptionType.String,
        description: "find lyric of the song",
        required: true,
      },
    ],
  },

  async messageRun(message, args) {
    const choice = args.join(" ");
    if (!choice) {
      return message.safeReply("Invalid Lyric selected.");
    }
    const response = await getLyric(message.author, choice);
    return message.safeReply(response);
  },

  async interactionRun(interaction) {
    const choice = interaction.options.getString("query");
    const response = await getLyric(interaction.user, choice);
    await interaction.followUp(response);
  },
};

async function getLyric(user, choice) {
  const response = await getJson(`${BASE_URL}?q=${encodeURIComponent(choice)}`);
  if (!response.success) return MESSAGES.API_ERROR;

  const tracks = Array.isArray(response.data) ? response.data : [];
  const track =
    tracks.find((item) => item.plainLyrics && !item.instrumental) ||
    tracks.find((item) => item.plainLyrics);
  if (!track) return "No lyrics found for that query.";

  const lyrics = track.plainLyrics.length > 4000 ? `${track.plainLyrics.slice(0, 3997)}...` : track.plainLyrics;

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS.BOT_EMBED)
    .setTitle(`${track.artistName} - ${track.trackName}`)
    .setDescription(lyrics)
    .setFooter({ text: `Requested By: ${user.username}` });
  if (track.albumName) embed.setAuthor({ name: track.albumName });

  return { embeds: [embed] };
}
