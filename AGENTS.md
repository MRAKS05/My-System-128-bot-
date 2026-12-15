# AGENTS.md — System 128 Bot

Project rules for OpenCode. Read this before touching anything.

## What this is

- **System 128** is a Discord server. This repo is its **forked, multipurpose Discord bot**.
- Upstream: [saiteja-madha/discord-js-bot](https://github.com/saiteja-madha/discord-js-bot) (discord.js v14, MIT).
- Our fork: `https://github.com/MRAKS05/My-System-128-bot-.git`, branch `main`.
- Goal: keep upstream features working while we configure the bot for our server and add our own commands/features.
- This is a **configuration + customization** project, not a rewrite. Preserve upstream structure and style.

## HARD RULES — non-negotiable

1. **Don't install anything unless the user explicitly authorizes it.** No `npm install`, `npm i`, `npx`, `yarn`, `pnpm`, `apt`, `apk`, `pip`, `curl | sh`, no downloading binaries or packages. The user handles installation by default. If the user explicitly names an install in the conversation (e.g. "install git"), do exactly that and nothing more — never `npm install` the project's deps.
2. **NEVER run the bot, dashboard, docker, MongoDB, or Lavalink.** No `npm start`, `npm run dev`, `docker`, `mongod`, `node .`.
3. **Only edit code (and push when git is available).** That is the job. Environment setup is the user's.
4. **`git` and `gh` are installed** (root apt, proot Debian). `node`/`npm` are still missing. Check with `command -v node git gh` instead of assuming.
5. **Resource-constrained device.** This runs in a **proot Debian loop inside Termux**, on a **Motorola Moto G57 Power** (low RAM, slow storage, heat/battery limits).
   - Read only the files you need; use `grep`/`glob` to locate things instead of scanning everything.
   - Never cat huge files or `find /`; never dump full logs.
   - No long-running, CPU-heavy, or parallel background commands. Keep shell use minimal.
   - Make **small, surgical edits**. Do not reformat or rewrite whole files. Prefer `edit` over `write`.
6. **Secrets are allowed when the user provides them, but never committed or printed.** The user decides where tokens and connection strings are used and may ask the agent to load them for a run/test. Never commit `.env`, `*.log`, credentials, or `node_modules`, and never echo secret values into chat unless the user explicitly asks.
7. **Never push to upstream.** Only `origin` (our fork). Never force-push unless the user explicitly says so.
8. **Don't delete or overwrite unfamiliar files** or user changes. Investigate first.
9. If a task needs something you cannot do (install deps, run code, test against Discord), **stop and say so**, then leave a clean, reviewable change.

## User permission & overrides

- Explicit permission given by the user **in the current conversation** overrides rules 1, 2, 3, 5, 8 and 9 — **for that one action only**. Do exactly what was authorized, then return to the defaults.
- The permission must name the action. "Just do it" or general impatience is not authorization for something new.
- **Rule 6 (secrets) follows the user's explicit instruction.** The user decides which tokens/connection strings are used and where. Never commit `.env`, secrets, `*.log`, or `node_modules` — the repo auto-deploys to the host, so a committed secret is permanent and public-facing.
- If an override becomes a standing pattern, write it into this file rather than remembering it.

## Environment facts

| Tool | Status |
| --- | --- |
| `node`, `npm`, `npx` | **missing** — cannot lint, format, or execute JS |
| `git`, `gh` | **installed** (`gh` may need `gh auth login`) |
| `python3` | available |
| `node_modules` | absent |
| `logs/` | empty |

Consequences: you cannot run `npm run format`, ESLint, tests, or the bot. "Verification" means careful static reading: check imports, aliases, exports, and the command contract by hand. There are no tests in this repo.

## Repo layout

```
bot.js                  entrypoint: loads commands/contexts/events, dashboard, login
config.js               feature flags + owner IDs + embed colors (main config surface)
.env.example            env var names (BOT_TOKEN, MONGO_CONNECTION, BOT_SECRET, ...)
src/
  commands/<category>/  prefix + slash command modules (auto-loaded)
  contexts/             context-menu modules (auto-loaded, disabled by default)
  events/<group>/       client event listeners; filename == discord.js event name
  handlers/             feature logic (command, automod, stats, ticket, giveaway, ...)
  helpers/              Utils, ModUtils, BotUtils, Validator, Logger, extenders
  structures/           BotClient, Command (template/typedefs), CommandCategory
  database/
    mongoose.js         connection + schema exports
    schemas/            Guild, Member, User, MemberStats, ModLog, ...
dashboard/              Express + EJS web dashboard (optional)
docs/                   GitBook documentation
scripts/db-v4-to-v5.js  migration script (don't run)
```

Module aliases (`package.json` + `jsconfig.json`): `@root`, `@src`, `@handlers`, `@helpers`, `@schemas`, `@structures`. **Always use these instead of relative `../../` paths.**

## How it works (mental model)

1. `bot.js` → `validateConfiguration()` → `BotClient` → `loadCommands("src/commands")`, `loadContexts`, `loadEvents`.
2. `BotClient.loadCommands` walks the dir, validates each module, registers it if enabled. **Adding a file is enough** — no registry to update.
3. A command is skipped if its `category` is disabled in `CommandCategory.js` (which reads `config.<FEATURE>.ENABLED`).
4. Prefix messages → `src/events/message/messageCreate.js` → per-guild prefix from DB → `commandHandler.handlePrefixCommand`.
5. Slash/context interactions → `interactionCreate` → `commandHandler` / `contextHandler`. Slash + context are **disabled by default** in `config.js` (`INTERACTIONS.SLASH/CONTEXT = false`).
6. Guild settings (prefix, automod, tickets, stats, invites...) live in Mongo via `@schemas/Guild` (`getSettings`, `updateSettings`).

## Adding a command (the contract)

Create `src/commands/<category>/<name>.js`, lowercase `name`, matching `category` key from `CommandCategory.js`:

```js
/**
 * @type {import("@structures/Command")}
 */
module.exports = {
  name: "example",
  description: "what it does",
  category: "UTILITY",
  cooldown: 3,
  botPermissions: [],
  userPermissions: [],
  command: {
    enabled: true,
    aliases: ["ex"],
    usage: "<arg>",
    minArgsCount: 1,
  },
  slashCommand: {
    enabled: true,
    options: [],
  },

  async messageRun(message, args, data) {
    // prefix path — reply with message.safeReply(...)
  },

  async interactionRun(interaction, data) {
    // slash path — reply/ defer appropriately
  },
};
```

Rules of thumb:
- Both `messageRun` and `interactionRun` should work when the feature is enabled; keep responses consistent.
- Use `message.safeReply()` / `channel.safeSend()` (extenders) instead of raw `reply`.
- Helpers return **strings or status codes** (`"BOT_PERM"`, `"MEMBER_PERM"`, `"BOT_MISSING"`...) — follow the existing pattern in `ban.js` / `kick.js`.
- Permission checks belong in `botPermissions` / `userPermissions` / `validations`, not ad-hoc.
- If the category is a plugin (economy, music, ticket...), respect its `ENABLED` flag.
- Put shared logic in `src/helpers/` or a `shared/` file next to the command group, not copy-pasted.
- Read 1–2 neighbouring commands in the same category before writing a new one; match them exactly.

## Adding an event

`src/events/<group>/<eventName>.js` exporting `(client, ...args) => {}`. The **filename must equal the discord.js event name** (e.g. `guildMemberAdd.js`). Group folders are organizational only.

## Adding a handler

`src/handlers/<feature>.js`, then export it from `src/handlers/index.js`. Register timers/queues inside the client only if `config.<FEATURE>.ENABLED` (see `BotClient` constructor).

## Adding settings

Extend the relevant schema in `src/database/schemas/` (defaults included, so old documents keep working) and add a `getX/updateX` style helper alongside existing ones. Never write raw `findOneAndUpdate` scattered in commands. Dashboard persistence is optional and separate (`dashboard/routes/guild-manager.js`).

## Code style

- Prettier config: 2 spaces, double quotes, semicolons, width 120, `trailingComma: "es5"`. Match existing formatting; **do not run Prettier** (no deps).
- ESLint: `no-unused-vars` is an error → remove dead imports/vars. `no-undefined-types` is a warning.
- JSDoc `@type {import("@structures/Command")}` on command modules; existing files use JSDoc typedefs.
- Prefer `async/await`, early returns, and existing helpers. No new dependencies without explicit user approval (adding one means the user must install it).

## Config notes

- `config.js` is where we turn features on. Defaults are mostly **off**: automod, dashboard, economy, music, giveaways, image, invite, moderation, presence, stats, suggestions, ticket.
- `OWNER_IDS`, `SUPPORT_SERVER`, `INTERACTIONS.TEST_GUILD_ID` are placeholders — leave unless the user provides real values.
- Prefix commands default to `!`.
- Dashboard requires `BOT_SECRET`, `SESSION_PASSWORD`, and `MONGO_CONNECTION`; music requires a Lavalink node; image commands need `STRANGE_API_KEY`.

## Known issues in this fork

- `.env.example` has a corrupted first line (`@@ -1,23 +0,0 @@` from a bad patch). Safe to clean up when relevant; don't invent values.
- Slash commands and context menus are off by default (`INTERACTIONS.SLASH/CONTEXT/GLOBAL = false`).
- `node_modules` is absent, so nothing executes. Do not try to change this.
- `docs/` is GitBook content and may lag behind code changes.

## Workflow

1. Restate the goal in one line, then make the smallest change that achieves it.
2. Read the specific files involved (and one similar existing implementation) before editing.
3. Edit; keep the diff tight and consistent with neighbours.
4. Re-read the changed file(s) and trace imports/permissions/flags manually — that is the only verification available.
5. Report: files changed, what the change does, what the user must do next (install deps, set env/config, restart, register slash commands).
6. Git is the user's job until they confirm `git`/`gh` exist. If available and asked, commit to `main` and push to `origin` only. Never commit `.env`, secrets, or `node_modules`.

## Golden rule

We are customizing System 128's bot with limited resources. **Small, correct, reviewable changes** beat clever rewrites. Ask before anything destructive, and never install.
