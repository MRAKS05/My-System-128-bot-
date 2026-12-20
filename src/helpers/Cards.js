const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  ThumbnailBuilder,
} = require("discord.js");
const { EMBED_COLORS } = require("@root/config");

const ACCENT_PRESETS = [
  { name: "System 128", value: EMBED_COLORS.BOT_EMBED },
  { name: "Blurple", value: "#5865F2" },
  { name: "Green", value: "#57F287" },
  { name: "Amber", value: "#FEE75C" },
  { name: "Red", value: "#ED4245" },
  { name: "Pink", value: "#EB459E" },
  { name: "Purple", value: "#9B59B6" },
  { name: "Slate", value: "#4F545C" },
];

const MAX_TEXT_CHARS = 4000;
const MAX_COMPONENTS = 40;
const MAX_CONTAINER_CHILDREN = 10;

/**
 * Convert a hex string (or number) into a Discord accent colour integer
 * @param {string|number} color
 * @param {string|number} [fallback]
 */
function toAccentNumber(color, fallback = EMBED_COLORS.BOT_EMBED) {
  if (typeof color === "number" && Number.isFinite(color)) return color;
  const raw = typeof color === "string" ? color.trim().replace(/^#/, "") : "";
  if (/^[0-9a-f]{6}$/i.test(raw)) return Number.parseInt(raw, 16);
  if (fallback === color) return Number.parseInt(String(EMBED_COLORS.BOT_EMBED).replace(/^#/, ""), 16) || 0;
  return toAccentNumber(fallback, EMBED_COLORS.BOT_EMBED);
}

/**
 * @param {*} body
 * @returns {string[]}
 */
function normalizeBodyBlocks(body) {
  if (body == null) return [];
  const list = Array.isArray(body) ? body : [body];
  return list
    .map((item) => {
      if (typeof item === "string") return item;
      if (item && typeof item === "object") return item.text ?? item.content ?? "";
      return "";
    })
    .map((text) => String(text))
    .filter((text) => text.trim().length > 0);
}

/**
 * @param {string} heading
 */
function normalizeHeading(heading) {
  const text = String(heading ?? "").trim();
  if (!text) return "";
  return /^#{1,3}\s/.test(text) ? text : `## ${text}`;
}

/**
 * Count all typed component nodes in an API payload
 * @param {object} node
 */
function countTypedNodes(node) {
  if (!node || typeof node !== "object") return 0;
  let count = typeof node.type === "number" ? 1 : 0;
  if (Array.isArray(node.components)) {
    for (const child of node.components) count += countTypedNodes(child);
  }
  if (node.accessory) count += countTypedNodes(node.accessory);
  return count;
}

/**
 * @param {object} node
 * @param {object[]} out
 */
function collectTextNodes(node, out) {
  if (!node || typeof node !== "object") return;
  if (node.type === ComponentType.TextDisplay && typeof node.content === "string") out.push(node);
  if (Array.isArray(node.components)) {
    for (const child of node.components) collectTextNodes(child, out);
  }
}

function trimTextNodes(textNodes, maxChars = MAX_TEXT_CHARS) {
  let total = textNodes.reduce((sum, node) => sum + node.content.length, 0);
  while (total > maxChars && textNodes.length > 0) {
    let longest = textNodes[0];
    for (const node of textNodes) {
      if (node.content.length > longest.content.length) longest = node;
    }
    if (!longest.content.length) break;
    const overflow = total - maxChars;
    const newLength = Math.max(0, longest.content.length - overflow);
    longest.content =
      newLength > 1 ? `${longest.content.slice(0, newLength - 1)}…` : longest.content.slice(0, newLength);
    total = textNodes.reduce((sum, node) => sum + node.content.length, 0);
  }
}

function trimRawComponents(raw) {
  let count = countTypedNodes(raw);
  while (count > MAX_COMPONENTS && Array.isArray(raw.components) && raw.components.length > 0) {
    let removed = false;
    for (let i = raw.components.length - 1; i >= 0 && !removed; i -= 1) {
      const child = raw.components[i];
      if (Array.isArray(child.components) && child.components.length > 1) {
        child.components.pop();
        removed = true;
      } else if (raw.components.length > 1) {
        raw.components.splice(i, 1);
        removed = true;
      }
    }
    if (!removed) break;
    count = countTypedNodes(raw);
  }
}

/**
 * Enforce the V2 message limits (4000 chars, 40 components) on a single container
 * @param {ContainerBuilder} container
 */
function finalizeContainer(container) {
  const raw = container.toJSON();
  const textNodes = [];
  collectTextNodes(raw, textNodes);
  trimTextNodes(textNodes);
  trimRawComponents(raw);
  return new ContainerBuilder(raw);
}

/**
 * Enforce V2 limits across a whole message payload (multiple containers)
 * @param {Array} components
 */
function finalizeComponents(components) {
  const raws = [];
  for (const component of Array.isArray(components) ? components : []) {
    if (!component) continue;
    raws.push(typeof component.toJSON === "function" ? component.toJSON() : component);
  }
  if (raws.length === 0) return [];

  const textNodes = [];
  for (const raw of raws) collectTextNodes(raw, textNodes);
  trimTextNodes(textNodes);

  let totalComponents = raws.reduce((sum, raw) => sum + countTypedNodes(raw), 0);
  while (totalComponents > MAX_COMPONENTS && raws.length > 0) {
    const last = raws[raws.length - 1];
    let removed = false;
    if (Array.isArray(last.components)) {
      for (let i = last.components.length - 1; i >= 0 && !removed; i -= 1) {
        const child = last.components[i];
        if (Array.isArray(child.components) && child.components.length > 1) {
          child.components.pop();
          removed = true;
        } else if (last.components.length > 1) {
          last.components.splice(i, 1);
          removed = true;
        }
      }
    }
    if (!removed) {
      if (raws.length > 1) {
        raws.pop();
        removed = true;
      }
    }
    if (!removed) break;
    totalComponents = raws.reduce((sum, raw) => sum + countTypedNodes(raw), 0);
  }

  return raws.map((raw) => (raw.type === ComponentType.Container ? new ContainerBuilder(raw) : raw));
}

/**
 * Build a Components V2 accent card
 * @param {object} options
 * @param {string|number} [options.accent]
 * @param {string} [options.eyebrow]
 * @param {string} [options.heading]
 * @param {string|string[]|object|object[]} [options.body]
 * @param {string[]} [options.media]
 * @param {Array<{label:string,url:string,emoji?:string}>} [options.links]
 * @param {string} [options.footer]
 * @param {string} [options.thumbnail]
 * @param {import("discord.js").ActionRowBuilder[]} [options.rows]
 * @param {boolean} [options.compact]
 */
function accentCard({
  accent,
  eyebrow,
  heading,
  body,
  media = [],
  links = [],
  footer,
  thumbnail,
  rows = [],
  compact = false,
}) {
  const container = new ContainerBuilder().setAccentColor(toAccentNumber(accent));

  const headerLines = [];
  if (eyebrow) headerLines.push(`-# ${String(eyebrow).slice(0, 120)}`);
  const normalizedHeading = normalizeHeading(heading);
  if (normalizedHeading) headerLines.push(normalizedHeading);

  const bodyText = normalizeBodyBlocks(body).join("\n\n").slice(0, MAX_TEXT_CHARS);
  const mediaItems = (Array.isArray(media) ? media : [])
    .filter((url) => typeof url === "string" && url.trim())
    .slice(0, 10);
  const linkItems = (Array.isArray(links) ? links : []).filter((item) => item && item.url).slice(0, 5);

  const sections = [];

  if (headerLines.length > 0) {
    const text = headerLines.join("\n").slice(0, MAX_TEXT_CHARS);
    if (thumbnail) {
      sections.push({
        kind: "header",
        builder: new SectionBuilder()
          .addTextDisplayComponents(new TextDisplayBuilder().setContent(text))
          .setThumbnailAccessory(new ThumbnailBuilder().setURL(String(thumbnail))),
      });
    } else {
      sections.push({ kind: "header", builder: new TextDisplayBuilder().setContent(text) });
    }
  }

  if (bodyText.trim()) {
    sections.push({ kind: "body", builder: new TextDisplayBuilder().setContent(bodyText) });
  }

  if (mediaItems.length > 0) {
    const gallery = new MediaGalleryBuilder();
    for (const url of mediaItems) gallery.addItems(new MediaGalleryItemBuilder().setURL(url.trim()));
    sections.push({ kind: "media", builder: gallery });
  }

  if (linkItems.length > 0) {
    const row = new ActionRowBuilder();
    for (const item of linkItems) {
      const button = new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setURL(String(item.url))
        .setLabel(String(item.label || "Open").slice(0, 80));
      if (item.emoji) button.setEmoji(item.emoji);
      row.addComponents(button);
    }
    sections.push({ kind: "row", builder: row });
  }

  for (const row of Array.isArray(rows) ? rows : []) {
    if (row) sections.push({ kind: "row", builder: row });
  }

  if (footer) {
    const footerText = String(footer).slice(0, MAX_TEXT_CHARS);
    sections.push({
      kind: "footer",
      builder: new TextDisplayBuilder().setContent(
        (footerText.startsWith("-#") ? footerText : `-# ${footerText}`).slice(0, MAX_TEXT_CHARS)
      ),
    });
  }

  while (sections.length > MAX_CONTAINER_CHILDREN) sections.pop();

  const children = [];
  let separatorBudget = compact ? 0 : Math.max(0, MAX_CONTAINER_CHILDREN - sections.length);
  let previousKind = null;
  for (const section of sections) {
    const needsSeparator =
      !compact && previousKind && !(previousKind === "row" && section.kind === "row");
    if (needsSeparator && separatorBudget > 0) {
      children.push(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
      separatorBudget -= 1;
    }
    children.push(section.builder);
    previousKind = section.kind;
  }

  for (const child of children) {
    if (child instanceof ActionRowBuilder) container.addActionRowComponents(child);
    else if (child instanceof SectionBuilder) container.addSectionComponents(child);
    else if (child instanceof MediaGalleryBuilder) container.addMediaGalleryComponents(child);
    else if (child instanceof SeparatorBuilder) container.addSeparatorComponents(child);
    else if (child instanceof TextDisplayBuilder) container.addTextDisplayComponents(child);
  }

  return finalizeContainer(container);
}

/**
 * Build a Components V2 message payload
 * @param {Array} components
 * @param {object} [options]
 * @param {boolean} [options.ephemeral]
 * @param {object} [options.allowedMentions]
 */
function buildV2Payload(components, { ephemeral = false, allowedMentions = { parse: [] } } = {}) {
  const flags = MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0);
  return {
    flags,
    components: finalizeComponents(components),
    allowedMentions,
  };
}

/**
 * Send a V2 message to a channel
 * @param {import("discord.js").TextBasedChannel} channel
 * @param {Array} components
 * @param {object} [options]
 */
async function sendV2(channel, components, options = {}) {
  return channel.send(buildV2Payload(components, options));
}

/**
 * Edit a message into a V2 card (clears legacy content/embeds)
 * @param {import("discord.js").Message} message
 * @param {Array} components
 * @param {object} [options]
 */
async function editV2(message, components, options = {}) {
  const payload = buildV2Payload(components, options);
  const alreadyV2 = Boolean(message.flags?.has?.(MessageFlags.IsComponentsV2));
  if (!alreadyV2) {
    payload.content = null;
    payload.embeds = [];
  }
  return message.edit(payload);
}

module.exports = {
  ACCENT_PRESETS,
  MAX_TEXT_CHARS,
  MAX_COMPONENTS,
  toAccentNumber,
  accentCard,
  finalizeComponents,
  buildV2Payload,
  sendV2,
  editV2,
  countTypedNodes,
};
