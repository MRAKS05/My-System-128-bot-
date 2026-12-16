const { timeformat, parsePermissions } = require("@helpers/Utils");

const EMPTY_INPUT_REPLIES = [
  "You called me and forgot to say what you want. Bold strategy.",
  "Empty request detected. I am a bot, not a mind reader.",
  "I was promised arguments. You sent vibes instead.",
  "That was a whole lot of nothing. Try again with actual input.",
  "Command received: blank. Truly inspiring.",
  "Zero arguments. Maximum confidence. Try again.",
];

const EMPTY_MENTION_REPLIES = [
  "You pinged me just to hear yourself type? Cute.",
  "Empty mention detected. I am not a decorative ornament.",
  "All that effort to mention me and you could not type a command?",
  "Mention received. Command missing. Try again with words.",
  "Bold of you to summon me with zero instructions.",
];

const pick = (items) => items[Math.floor(Math.random() * items.length)];

/**
 * Build a SYSTEM 128 terminal-style response with a fenced block
 * @param {string} title
 * @param {Array<[string, string]|string>} rows
 * @param {string} [hint]
 */
function box(title, rows = [], hint) {
  const lines = rows.map((row) => {
    if (typeof row === "string") return row;
    const [key, value] = row;
    return `${String(key).padEnd(10)} : ${value}`;
  });

  const parts = [`\`SYSTEM 128 // ${title}\``, "```", ...lines, "```"];
  if (hint) parts.push(`> ${hint}`);
  return parts.join("\n");
}

/**
 * Unknown prefix command
 * @param {string} invoke
 * @param {string} prefix
 */
function commandNotFound(invoke, prefix) {
  return box(
    "COMMAND NOT FOUND",
    [
      ["input", invoke],
      ["prefix", prefix],
      ["status", "no handler matched"],
    ],
    `Run \`${prefix}help\` to list available commands.`
  );
}

/**
 * @param {number} remaining seconds
 */
function cooldown(remaining) {
  return box(
    "RATE LIMITED",
    [
      ["status", "command locked"],
      ["retry in", timeformat(remaining)],
    ],
    "Wait for the timer to expire before trying again."
  );
}

/**
 * @param {string[]} perms
 */
function missingUserPermissions(perms) {
  return box(
    "ACCESS DENIED",
    [
      ["required", parsePermissions(perms)],
      ["status", "insufficient clearance"],
    ],
    "You do not hold the required permissions."
  );
}

/**
 * @param {string[]} perms
 */
function missingBotPermissions(perms) {
  return box(
    "BOT PERMISSIONS MISSING",
    [
      ["required", parsePermissions(perms)],
      ["status", "request blocked"],
    ],
    "Grant the bot the listed permissions and retry."
  );
}

/**
 */
function commandError() {
  return box(
    "EXECUTION FAILED",
    [
      ["status", "internal error"],
      ["action", "command aborted"],
    ],
    "The command did not complete. Try again."
  );
}

/**
 */
function unknownCommandInternal() {
  return box(
    "COMMAND NOT FOUND",
    [["status", "no handler matched"]],
    "The slash command is not registered."
  );
}

/**
 * Missing arguments for a command
 */
function missingArgs() {
  return box("MISSING INPUT", [["status", "no arguments provided"]], pick(EMPTY_INPUT_REPLIES));
}

/**
 * Empty bot mention or bare prefix invocation
 * @param {string} prefix
 */
function emptyMention(prefix) {
  return box("EMPTY INVOCATION", [["prefix", prefix]], `${pick(EMPTY_MENTION_REPLIES)} Try \`${prefix}help\`.`);
}

/**
 * @param {string} prefix
 */
function prefixInfo(prefix) {
  return box(
    "PREFIX",
    [
      ["prefix", prefix],
      ["example", `${prefix}help`],
    ],
    "Mention me or use the prefix to invoke commands."
  );
}

module.exports = {
  box,
  commandNotFound,
  cooldown,
  missingUserPermissions,
  missingBotPermissions,
  commandError,
  unknownCommandInternal,
  missingArgs,
  emptyMention,
  prefixInfo,
};
