const { COLORS } = require("@src/data.json");
const { readdirSync, lstatSync } = require("fs");
const { join, extname } = require("path");
const permissions = require("./permissions");

module.exports = class Utils {
  /**
   * Checks if a string contains a URL
   * @param {string} text
   */
  static containsLink(text) {
    return /(https?:\/\/(?:www\.|(?!www))[a-zA-Z0-9][a-zA-Z0-9-]+[a-zA-Z0-9]\.[^\s]{2,}|www\.[a-zA-Z0-9][a-zA-Z0-9-]+[a-zA-Z0-9]\.[^\s]{2,}|https?:\/\/(?:www\.|(?!www))[a-zA-Z0-9]+\.[^\s]{2,}|www\.[a-zA-Z0-9]+\.[^\s]{2,})/.test(
      text
    );
  }

  /**
   * Checks if a string is a valid discord invite
   * @param {string} text
   */
  static containsDiscordInvite(text) {
    return /(https?:\/\/)?(www.)?(discord.(gg|io|me|li|link|plus)|discorda?p?p?.com\/invite|invite.gg|dsc.gg|urlcord.cf)\/[^\s/]+?(?=\b)/.test(
      text
    );
  }

  /**
   * Returns a random number below a max
   * @param {number} max
   */
  static getRandomInt(max) {
    return Math.floor(Math.random() * max);
  }

  /**
   * Parse a prefix or bot-mention command invocation
   * @param {string} content
   * @param {string} prefix
   * @param {string} botId
   * @returns {{ invoke: string, args: string[] }|null}
   */
  static parseCommand(content, prefix, botId) {
    if (typeof content !== "string" || !content.trim()) return null;
    const text = content.trimStart();
    let rest = null;

    if (prefix && text.toLowerCase().startsWith(prefix.toLowerCase())) {
      rest = text.slice(prefix.length);
    } else {
      const mention = text.match(/^<@!?(\d+)>/);
      if (!mention || mention[1] !== botId) return null;
      rest = text.slice(mention[0].length).trimStart();
      if (prefix && rest.toLowerCase().startsWith(prefix.toLowerCase())) {
        rest = rest.slice(prefix.length);
      }
    }

    const parts = rest.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return null;
    const invoke = parts.shift().toLowerCase();
    return { invoke, args: parts };
  }

  /**
   * Check if the content is only a mention of the bot
   * @param {string} content
   * @param {string} botId
   */
  static isBotMentionOnly(content, botId) {
    if (typeof content !== "string") return false;
    const match = content.trim().match(/^<@!?(\d+)>$/);
    return Boolean(match && match[1] === botId);
  }

  /**
   * Check if the content is a bot mention or prefix with no command
   * @param {string} content
   * @param {string} prefix
   * @param {string} botId
   */
  static isEmptyInvocation(content, prefix, botId) {
    if (typeof content !== "string") return false;
    const text = content.trim();
    if (!text) return false;

    const mention = text.match(/^<@!?(\d+)>/);
    if (mention) {
      if (mention[1] !== botId) return false;
      let rest = text.slice(mention[0].length).trim();
      if (prefix && rest.toLowerCase().startsWith(prefix.toLowerCase())) {
        rest = rest.slice(prefix.length).trim();
      }
      return rest.length === 0;
    }

    return Boolean(prefix && text.toLowerCase() === prefix.toLowerCase());
  }

  /**
   * Checks if a string is a valid Hex color
   * @param {string} text
   */
  static isHex(text) {
    return /^#[0-9A-F]{6}$/i.test(text);
  }

  /**
   * Checks if a string is a valid Hex color
   * @param {string} text
   */
  static isValidColor(text) {
    if (COLORS.indexOf(text) > -1) {
      return true;
    } else return false;
  }

  /**
   * Returns hour difference between two dates
   * @param {Date} dt2
   * @param {Date} dt1
   */
  static diffHours(dt2, dt1) {
    return (dt2.getTime() - dt1.getTime()) / (60 * 60 * 1000);
  }

  /**
   * Returns remaining time in days, hours, minutes and seconds
   * @param {number} timeInSeconds
   */
  static timeformat(timeInSeconds) {
    const total = Math.max(0, Math.floor(Number(timeInSeconds) || 0));
    if (total === 0) return "0 seconds";

    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;

    const parts = [];
    if (days > 0) parts.push(`${days} day${days === 1 ? "" : "s"}`);
    if (hours > 0) parts.push(`${hours} hour${hours === 1 ? "" : "s"}`);
    if (minutes > 0) parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
    if (seconds > 0) parts.push(`${seconds} second${seconds === 1 ? "" : "s"}`);
    return parts.join(", ");
  }

  /**
   * Converts duration to milliseconds
   * @param {string} duration
   */
  static durationToMillis(duration) {
    return (
      duration
        .split(":")
        .map(Number)
        .reduce((acc, curr) => curr + acc * 60) * 1000
    );
  }

  /**
   * Returns time remaining until provided date
   * @param {Date} timeUntil
   */
  static getRemainingTime(timeUntil) {
    const seconds = Math.max(0, Math.floor((new Date(timeUntil).getTime() - Date.now()) / 1000));
    return Utils.timeformat(seconds);
  }

  /**
   * @param {import("discord.js").PermissionResolvable[]} perms
   */
  static parsePermissions(perms) {
    const permissionWord = `permission${perms.length > 1 ? "s" : ""}`;
    return "`" + perms.map((perm) => permissions[perm]).join(", ") + "` " + permissionWord;
  }

  /**
   * Recursively searches for a file in a directory
   * @param {string} dir
   * @param {string[]} allowedExtensions
   */
  static recursiveReadDirSync(dir, allowedExtensions = [".js"]) {
    const filePaths = [];
    const readCommands = (dir) => {
      const files = readdirSync(join(process.cwd(), dir));
      files.forEach((file) => {
        const stat = lstatSync(join(process.cwd(), dir, file));
        if (stat.isDirectory()) {
          readCommands(join(dir, file));
        } else {
          const extension = extname(file);
          if (!allowedExtensions.includes(extension)) return;
          const filePath = join(process.cwd(), dir, file);
          filePaths.push(filePath);
        }
      });
    };
    readCommands(dir);
    return filePaths;
  }
};
