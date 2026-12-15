# Chilling Domain Bot

Exclusive multipurpose Discord bot for the **Chilling Domain** server, built on discord.js v14.

- **Guild-locked:** only works inside Chilling Domain (whitelisted in `config.js` via `GUILD_ONLY`).
- **Prefix:** `s!` (fixed in `config.js` — not changeable per guild).
- **Slash commands:** enabled and registered to the Chilling Domain guild.
- **Dashboard:** optional web dashboard is included but disabled by default.

## 📦 Prerequisites

- [Node.js](https://nodejs.org/en/) v18 or higher
- [Git](https://git-scm.com/downloads)
- [MongoDB](https://www.mongodb.com)

## 🚀 Setup

```bash
git clone https://github.com/MRAKS05/My-System-128-bot-.git
cd My-System-128-bot-
npm install
```

1. Copy `.env.example` to `.env` and fill in `BOT_TOKEN` and `MONGO_CONNECTION` (plus optional values).
2. Check `config.js` — `GUILD_ONLY.GUILD_IDS` must contain the Chilling Domain guild ID.
3. Start the bot with `npm run start`.

After changing commands, restart the bot so slash commands re-register to the guild.

## ✨ Features

- **Moderation:** ban, unban, timeout, tempban, warn/unwarn, lockdown, role add/remove, purge, voice moderation, setnick, etc.
- **Auto Moderation:** anti-spam, anti-massmention, anti-ghostping, bad words, allowed links, ignored roles/channels, minimum account age, anti-raid, auto-delete, strikes.
- **Admin Configuration:** autorole, counters, reaction roles, modlog, message logging.
- **Utility:** help, translate, bigemoji, github, FAQ tags and AFK tracking with ping summaries.
- **Social:** reputation system (`rep`, `rep give`, `rep view`) and anime reactions (`hug`, `kiss`, `cuddle`, `pat`, `punch`, `bite`, `highfive`, `yeet`, `baka`, ...).
- **Fun:** quote images with live reaction toggles, memes, facts, animal images, coin/text flip, games.
- **Invite Tracking:** track invites and reward inviters with roles.
- **Stats & Levels:** XP, levels and leaderboards.
- **Suggestions:** suggest, approve/deny and manage suggestion channels.
- **Tickets:** category-based ticket system with staff roles.
- **Giveaways:** role-restricted, customizable giveaways.
- **Economy:** bank, daily, beg, gamble and transfers.
- **Music (optional):** Lavalink-based playback with filters (needs a Lavalink node).
- **Image Manipulation (optional):** local avatar images (`mpreg`, `jail`, `wanted`, `rip`) rendered with canvas — no API key needed. Rank cards still use the external image API.
- **Dashboard (optional):** web panel for per-guild settings (needs Mongo, secrets and express).

> Music, image, dashboard and other plugins are off by default. Enable only the ones you want in `config.js`.

## 🙏 Credits

Forked from [saiteja-madha/discord-js-bot](https://github.com/saiteja-madha/discord-js-bot) (MIT).
Dashboard originally inspired by [Androz2091/AtlantaBot](https://github.com/Androz2091/AtlantaBot).

## 📝 License

Licensed under the [MIT License](LICENSE).
