const { timeformat, parsePermissions } = require("@helpers/Utils");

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
  prefixInfo,
};
