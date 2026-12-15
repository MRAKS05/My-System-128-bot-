const ISO6391 = require("iso-639-1");
const sourcebin = require("sourcebin_js");
const { error, debug } = require("@helpers/Logger");
const fetch = require("node-fetch");

const TRANSLATE_LIMIT = 2000;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

/**
 * Resolve a readable language name from an ISO code
 * @param {string} code
 */
function languageName(code) {
  if (!code || code === "auto") return "Auto Detect";
  const base = String(code).split("-")[0];
  return ISO6391.getName(base) || String(code).toUpperCase();
}

/**
 * Google Translate gtx endpoint (no API key)
 * @param {string} content
 * @param {string} outputCode
 */
async function googleGtx(content, outputCode) {
  const url =
    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(outputCode)}` +
    `&dt=t&q=${encodeURIComponent(content)}`;
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) return null;

  const data = await response.json();
  const output = Array.isArray(data?.[0]) ? data[0].map((part) => part?.[0] || "").join("") : "";
  if (!output) return null;

  return { output, inputCode: data?.[2] || "auto", provider: "Google Translate" };
}

/**
 * Google's lighter dict-chrome-ex endpoint (no API key)
 * @param {string} content
 * @param {string} outputCode
 */
async function googleClients5(content, outputCode) {
  const url =
    `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${encodeURIComponent(outputCode)}` +
    `&q=${encodeURIComponent(content)}`;
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) return null;

  const data = await response.json();
  const output = Array.isArray(data?.[0]) ? data[0][0] : null;
  if (!output || typeof output !== "string") return null;

  return { output, inputCode: data?.[0]?.[1] || "auto", provider: "Google Translate" };
}

/**
 * MyMemory free translation API (no API key, autodetect source)
 * @param {string} content
 * @param {string} outputCode
 */
async function myMemory(content, outputCode) {
  const url =
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(content)}` +
    `&langpair=autodetect|${encodeURIComponent(outputCode)}`;
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!response.ok) return null;

  const data = await response.json();
  const output = data?.responseData?.translatedText;
  if (!output || (data?.responseStatus && Number(data.responseStatus) !== 200)) return null;
  if (typeof output !== "string" || /INVALID LANGUAGE|QUOTA/i.test(output)) return null;

  return {
    output,
    inputCode: data?.responseData?.detectedLanguage || "auto",
    provider: "MyMemory",
  };
}

module.exports = class HttpUtils {
  /**
   * Returns JSON response from url
   * @param {string} url
   * @param {object} options
   */
  static async getJson(url, options) {
    try {
      // with auth
      const response = options ? await fetch(url, options) : await fetch(url);
      const json = await response.json();
      return {
        success: response.status === 200 ? true : false,
        status: response.status,
        data: json,
      };
    } catch (ex) {
      debug(`Url: ${url}`);
      error(`getJson`, ex);
      return {
        success: false,
      };
    }
  }

  /**
   * Returns buffer from url
   * @param {string} url
   * @param {object} options
   */
  static async getBuffer(url, options) {
    try {
      const response = options ? await fetch(url, options) : await fetch(url);
      const buffer = await response.buffer();
      if (response.status !== 200) debug(response);
      return {
        success: response.status === 200 ? true : false,
        status: response.status,
        buffer,
      };
    } catch (ex) {
      debug(`Url: ${url}`);
      error(`getBuffer`, ex);
      return {
        success: false,
      };
    }
  }

  /**
   * Translates the provided content to the provided language code
   * @param {string} content
   * @param {string} outputCode
   */
  static async translate(content, outputCode) {
    if (!content || !outputCode) return null;
    const text = String(content).trim().slice(0, TRANSLATE_LIMIT);

    const providers = [googleGtx, googleClients5, myMemory];
    for (const provider of providers) {
      try {
        const result = await provider(text, outputCode);
        if (!result?.output) continue;

        return {
          input: text,
          output: result.output,
          inputCode: result.inputCode,
          outputCode,
          inputLang: languageName(result.inputCode),
          outputLang: languageName(outputCode),
          provider: result.provider,
        };
      } catch (ex) {
        debug(`translate provider failed (${provider.name}): ${ex.message}`);
      }
    }

    error("translate", new Error("All translation providers failed"));
  }

  /**
   * Posts the provided content to the BIN
   * @param {string} content
   * @param {string} title
   */
  static async postToBin(content, title) {
    try {
      const response = await sourcebin.create(
        [
          {
            name: " ",
            content,
            languageId: "text",
          },
        ],
        {
          title,
          description: " ",
        }
      );
      return {
        url: response.url,
        short: response.short,
        raw: `https://cdn.sourceb.in/bins/${response.key}/0`,
      };
    } catch (ex) {
      error(`postToBin`, ex);
    }
  }
};
