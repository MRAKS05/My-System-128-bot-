/**
 * Stronger bad-word matching used by the automod "badwords" rule.
 * Defeats common bypasses: capitalization, diacritics (à), lookalike scripts
 * (Cyrillic/Greek), leetspeak, zero-width characters, separator padding
 * (n.i.g.g.a / n i g g a), stuffed letters (niggga) and single inserted or
 * dropped letters (knigga / niga).
 */

const ZERO_WIDTH = /[\u00AD\u180E\u200B-\u200D\u2060\uFEFF]/g;
const DISCORD_MARKUP = /<a?:\w{2,32}:\d+>|<@[!&]?\d+>|<#\d+>|<t:\d+(?::[tTdDfFR])?>|<\w{2,32}:\d+>/g;
const WORD_CHAR = /[\p{L}\p{N}]/u;
const TOKEN_RE = /[\p{L}\p{N}]+/gu;
const REPEAT_TEST = /([\p{L}\p{N}])\1/u;
const REPEAT_RUN = /([\p{L}\p{N}])\1+/gu;

const LOOKALIKES = {
  // Latin letters NFKD does not fold
  "ı": "i",
  "ȷ": "j",
  "ł": "l",
  "ø": "o",
  "đ": "d",
  "ð": "d",
  "ħ": "h",
  "ŧ": "t",
  "ŋ": "n",
  "ſ": "s",
  "æ": "ae",
  "œ": "oe",
  "ß": "ss",
  "þ": "th",
  "ĸ": "k",
  "ƈ": "c",
  "ɗ": "d",
  "ʝ": "j",
  "ʂ": "s",
  "ʐ": "z",
  "ᴄ": "c",
  "ᴠ": "v",
  // Cyrillic lookalikes
  "а": "a",
  "в": "b",
  "д": "d",
  "е": "e",
  "ё": "e",
  "і": "i",
  "ї": "i",
  "ј": "j",
  "к": "k",
  "м": "m",
  "н": "h",
  "о": "o",
  "р": "p",
  "с": "c",
  "т": "t",
  "у": "y",
  "х": "x",
  "ѕ": "s",
  "ԁ": "d",
  "ԛ": "q",
  "ԝ": "w",
  "һ": "h",
  "ӏ": "l",
  "ь": "b",
  "ѵ": "v",
  "ҳ": "x",
  // Armenian lookalikes
  "ո": "n",
  "օ": "o",
  "զ": "q",
  "ս": "u",
  // Greek lookalikes
  "α": "a",
  "β": "b",
  "ε": "e",
  "η": "n",
  "ι": "i",
  "κ": "k",
  "ν": "v",
  "ο": "o",
  "ρ": "p",
  "σ": "o",
  "τ": "t",
  "υ": "u",
  "χ": "x",
  "ω": "w",
  "ϲ": "c",
  "ϳ": "j",
  // Leetspeak
  "0": "o",
  "1": "i",
  "2": "z",
  "3": "e",
  "4": "a",
  "5": "s",
  "6": "g",
  "7": "t",
  "8": "b",
  "9": "g",
  "@": "a",
  $: "s",
  "!": "i",
  "|": "l",
  "+": "t",
  "€": "e",
  "£": "e",
  "¥": "y",
  "©": "c",
  "®": "r",
};

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const collapseRepeats = (text) => text.replace(REPEAT_RUN, "$1");

/**
 * Strip decorative runs of the same letter at the start/end of a token
 * ("wwwwwnigga" -> "nigga"). Requires a run of 3+ identical characters so
 * ordinary double letters are never touched.
 * @param {string} token
 * @returns {string|null}
 */
function trimPaddedToken(token) {
  const len = token.length;
  if (len < 4) return null;

  let start = 0;
  const first = token.charCodeAt(0);
  if (first === token.charCodeAt(1) && first === token.charCodeAt(2)) {
    let i = 3;
    while (i < len && token.charCodeAt(i) === first) i++;
    start = i;
  }

  let end = len;
  if (start < len - 1) {
    const last = token.charCodeAt(len - 1);
    if (last === token.charCodeAt(len - 2) && last === token.charCodeAt(len - 3)) {
      let j = len - 4;
      while (j >= start && token.charCodeAt(j) === last) j--;
      end = j + 1;
    }
  }

  if ((start === 0 && end === len) || end - start < 2) return null;
  return token.slice(start, end);
}

/**
 * Normalize text so visually-similar bypasses collapse to the same string
 * @param {string} input
 * @returns {string}
 */
function normalizeForBadwords(input) {
  if (input === null || input === undefined) return "";
  let text = String(input);
  text = text.replace(DISCORD_MARKUP, " ").replace(ZERO_WIDTH, "");
  text = text.toLowerCase();
  text = text.normalize("NFKD").replace(/\p{M}/gu, "");
  let out = "";
  for (const ch of text) out += LOOKALIKES[ch] ?? ch;
  return out;
}

/**
 * Build a boundary-anchored regex for a normalized word. `flexible` allows
 * non-word characters (spaces, dots, dashes...) between letters.
 * @param {string} word
 * @param {boolean} flexible
 */
function buildPattern(word, flexible) {
  const chars = [...word];
  let body = "";
  let gap = 0;
  for (const ch of chars) {
    if (!WORD_CHAR.test(ch)) {
      gap += 1;
      continue;
    }
    if (body) {
      if (gap > 0) body += flexible ? "[^\\p{L}\\p{N}]{0,3}" : "\\s{1,2}";
      else if (flexible) body += "[^\\p{L}\\p{N}]{0,3}";
    }
    body += escapeRegex(ch);
    gap = 0;
  }
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${body}(?:s|es|ed|d|ing|er|ers)?(?:[^\\p{L}\\p{N}]|$)`, "u");
}

/**
 * Length of the longest common subsequence (insert/delete-only edit distance)
 * @param {string} a
 * @param {string} b
 */
function indelDistance(a, b) {
  const la = a.length;
  const lb = b.length;
  let prev = new Array(lb + 1).fill(0);
  let curr = new Array(lb + 1).fill(0);
  for (let i = 1; i <= la; i++) {
    curr[0] = 0;
    for (let j = 1; j <= lb; j++) {
      curr[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], curr[j - 1]);
    }
    [prev, curr] = [curr, prev];
  }
  const lcs = prev[lb];
  return la + lb - 2 * lcs;
}

const ruleCache = new Map();
const RULE_CACHE_LIMIT = 25;

function compileWord(raw) {
  const normalized = normalizeForBadwords(raw).trim();
  if (!normalized) return null;
  const letters = normalized.replace(/[^\p{L}\p{N}]/gu, "");
  if (!letters) return null;

  const patterns = [buildPattern(normalized, false), buildPattern(normalized, true)];

  // Stuffed-letter variants ("niggga" -> "niga", "slutt" -> "slut") are only
  // compared against text tokens that really repeat letters, so collapsing
  // cannot flag ordinary words.
  const collapsedWord = collapseRepeats(normalized);
  const collapsedLetters = collapsedWord.replace(/[^\p{L}\p{N}]/gu, "");
  const collapsed =
    collapsedLetters.length >= 4 ? [buildPattern(collapsedWord, false), buildPattern(collapsedWord, true)] : null;

  const isSingleWord = letters.length === [...normalized].length;
  const tolerance = !isSingleWord || letters.length < 5 ? 0 : letters.length >= 10 ? 2 : 1;

  return { raw: String(raw).trim(), normalized, letters, patterns, collapsed, tolerance };
}

function compileWords(words) {
  const key = words.join("\u0001");
  let rules = ruleCache.get(key);
  if (rules) return rules;

  rules = [];
  for (const word of words) {
    const rule = compileWord(word);
    if (rule) rules.push(rule);
  }

  if (ruleCache.size >= RULE_CACHE_LIMIT) {
    ruleCache.delete(ruleCache.keys().next().value);
  }
  ruleCache.set(key, rules);
  return rules;
}

/**
 * Find the first configured bad word matched inside `text`
 * @param {string} text
 * @param {string[]} words
 * @returns {string|null}
 */
function findBadWordMatch(text, words) {
  if (!text || !Array.isArray(words) || !words.length) return null;

  const normalized = normalizeForBadwords(text);
  if (!normalized) return null;

  const tokens = normalized.match(TOKEN_RE) || [];

  // Tokens padded with decorative repeated letters ("wwwwwnigga", "niggawww")
  // are tested through their trimmed core. This is only populated for padded
  // tokens, so normal messages pay no extra regex work.
  let paddedTokens = null;
  let paddedText = "";
  for (const token of tokens) {
    const trimmed = trimPaddedToken(token);
    if (!trimmed) continue;
    if (!paddedTokens) paddedTokens = [];
    paddedTokens.push(trimmed);
  }
  if (paddedTokens) paddedText = paddedTokens.join(" ");
  const candidateTokens = paddedTokens ? tokens.concat(paddedTokens) : tokens;

  // Text with stuffed letters ("niggga", "sluuut") is additionally compared
  // against the repeat-collapsed form of each rule. Non-stuffed tokens are
  // replaced by a non-word marker so they can never join a match.
  const hasStuffed = candidateTokens.some((token) => REPEAT_TEST.test(token));
  const stuffed = hasStuffed
    ? candidateTokens.map((token) => (REPEAT_TEST.test(token) ? collapseRepeats(token) : "\u0000")).join(" ")
    : "";

  for (const rule of compileWords(words)) {
    if (rule.patterns.some((pattern) => pattern.test(normalized))) return rule.raw;
    if (paddedText && rule.patterns.some((pattern) => pattern.test(paddedText))) return rule.raw;
    if (rule.collapsed && stuffed && rule.collapsed.some((pattern) => pattern.test(stuffed))) return rule.raw;
    if (rule.tolerance > 0) {
      for (const token of candidateTokens) {
        if (Math.abs(token.length - rule.letters.length) > rule.tolerance) continue;
        if (indelDistance(token, rule.letters) <= rule.tolerance) return rule.raw;
      }
    }
  }

  return null;
}

module.exports = {
  normalizeForBadwords,
  findBadWordMatch,
};
