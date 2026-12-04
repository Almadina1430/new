/* SANAN EDU HUB student study language preference.
 * Browser-side translation for study content. English remains the saved source.
 * Uses Google's public web translation endpoint without an API key. This is
 * an unofficial endpoint, so requests are cached and failures keep English.
 */
(function (root) {
  "use strict";

  var STORE = "sanan_study_language_v1";
  var CACHE = "sanan_study_translation_cache_v1";
  var LANGUAGES = { en: "English", ur: "Urdu", ps: "Pashto" };
  var cache = readCache();
  var requestQueue = Promise.resolve();

  function readCache() {
    try {
      return JSON.parse(localStorage.getItem(CACHE) || "{}") || {};
    } catch (error) {
      return {};
    }
  }

  function saveCache() {
    try {
      var keys = Object.keys(cache);
      if (keys.length > 1200) {
        keys.slice(0, keys.length - 1200).forEach(function (key) { delete cache[key]; });
      }
      localStorage.setItem(CACHE, JSON.stringify(cache));
    } catch (error) {
      // Translation caching is optional. A full browser store must not break study tools.
    }
  }

  function getLanguage() {
    try {
      var value = localStorage.getItem(STORE);
      return LANGUAGES[value] ? value : "en";
    } catch (error) {
      return "en";
    }
  }

  function setLanguage(value) {
    value = LANGUAGES[value] ? value : "en";
    try { localStorage.setItem(STORE, value); } catch (error) {}
    try {
      root.dispatchEvent(new CustomEvent("sanan-study-language-change", { detail: { language: value } }));
    } catch (error) {}
    return value;
  }

  function hash(value) {
    var result = 2166136261;
    value = String(value);
    for (var i = 0; i < value.length; i++) {
      result ^= value.charCodeAt(i);
      result = Math.imul(result, 16777619);
    }
    return (result >>> 0).toString(36);
  }

  function readTranslationResponse(data) {
    if (Array.isArray(data) && Array.isArray(data[0])) {
      return data[0].map(function (part) { return part && part[0] || ""; }).join("");
    }
    if (data && Array.isArray(data.sentences)) {
      return data.sentences.map(function (part) { return part.trans || ""; }).join("");
    }
    if (data && Array.isArray(data[0]) && Array.isArray(data[0][0])) {
      return data[0][0][0] || "";
    }
    return "";
  }

  async function fetchTranslation(text, language) {
    var query = new URLSearchParams({
      client: "dict-chrome-ex",
      sl: "en",
      tl: language,
      dt: "t",
      q: text
    });
    var urls = [
      "https://translate.googleapis.com/translate_a/single?" + query.toString(),
      "https://clients5.google.com/translate_a/t?" + query.toString()
    ];
    var errors = [];
    for (var i = 0; i < urls.length; i++) {
      var controller = typeof AbortController === "function" ? new AbortController() : null;
      var timer = controller ? setTimeout(function () { controller.abort(); }, 20000) : null;
      try {
        var response = await fetch(urls[i], {
          method: "GET",
          mode: "cors",
          credentials: "omit",
          cache: "no-store",
          signal: controller ? controller.signal : undefined,
          headers: { "Accept": "application/json" }
        });
        if (!response.ok) throw new Error("Translation service returned " + response.status);
        var data = await response.json();
        var translated = readTranslationResponse(data);
        if (!translated || translated === text) throw new Error("No translated text was returned");
        return translated;
      } catch (error) {
        errors.push(error);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    throw errors[errors.length - 1] || new Error("Translation is unavailable");
  }

  function queuedTranslation(text, language) {
    var task = requestQueue.then(function () { return fetchTranslation(text, language); });
    requestQueue = task.catch(function () {});
    return task;
  }

  async function translateTexts(values, language) {
    if (!Array.isArray(values) || language === "en") return values || [];
    if (!LANGUAGES[language]) throw new Error("Choose English, Urdu, or Pashto.");
    var output = new Array(values.length);
    var missing = [];
    values.forEach(function (value, index) {
      var source = String(value == null ? "" : value);
      var key = language + ":" + hash(source);
      if (!source.trim()) output[index] = source;
      else if (cache[key]) output[index] = cache[key];
      else missing.push({ index: index, source: source, key: key });
    });

    var cursor = 0;
    while (cursor < missing.length) {
      var group = [], size = 0;
      while (cursor < missing.length) {
        var next = missing[cursor];
        var extra = next.source.length + (group.length ? 24 : 0);
        if (group.length && size + extra > 2600) break;
        group.push(next);
        size += extra;
        cursor++;
      }

      var token = "ZXQSNANSTUDYSEP9QXZ";
      var joined = group.map(function (item) { return item.source; }).join("\n" + token + "\n");
      var translated = await queuedTranslation(joined, language);
      var parts = translated.split(token).map(function (part) { return part.trim(); });
      if (parts.length !== group.length || parts.some(function (part) { return !part; })) {
        // Some translation responses remove separators. Fall back to one item per request.
        parts = [];
        for (var j = 0; j < group.length; j++) {
          parts.push((await queuedTranslation(group[j].source, language)).trim());
        }
      }
      group.forEach(function (item, index) {
        var result = parts[index] || item.source;
        output[item.index] = result;
        cache[item.key] = result;
      });
      saveCache();
    }
    return output;
  }

  async function translateFields(items, fields, language) {
    var source = Array.isArray(items) ? items : [];
    if (language === "en") return source;
    var positions = [];
    var values = [];
    source.forEach(function (item, itemIndex) {
      fields.forEach(function (field) {
        if (item && typeof item[field] === "string" && item[field].trim()) {
          positions.push({ item: itemIndex, field: field });
          values.push(item[field]);
        }
      });
    });
    if (!values.length) return source;
    var translated = await translateTexts(values, language);
    var result = source.map(function (item) { var copy = Object.assign({}, item); if (Array.isArray(item && item.options)) copy.options = item.options.slice(); return copy; });
    positions.forEach(function (position, index) {
      result[position.item][position.field] = translated[index];
    });
    return result;
  }

  async function translateCards(cards, language) {
    return translateFields(cards, ["front", "back", "category", "mnemonic"], language);
  }

  async function translateQuiz(questions, language) {
    return translateFields(questions, ["question", "options", "explanation", "topicTag"], language).then(function (result) {
      // Translate options separately while preserving their original answer indexes.
      if (language === "en") return result;
      var originals = Array.isArray(questions) ? questions : [];
      var pending = [];
      var locations = [];
      originals.forEach(function (item, itemIndex) {
        (Array.isArray(item && item.options) ? item.options : []).forEach(function (option, optionIndex) {
          if (typeof option === "string" && option.trim()) {
            pending.push(option);
            locations.push({ item: itemIndex, option: optionIndex });
          }
        });
      });
      if (!pending.length) return result;
      return translateTexts(pending, language).then(function (values) {
        values.forEach(function (value, index) {
          if (!Array.isArray(result[locations[index].item].options)) result[locations[index].item].options = [];
          result[locations[index].item].options[locations[index].option] = value;
        });
        return result;
      });
    });
  }

  root.SananStudyLanguage = {
    languages: LANGUAGES,
    getLanguage: getLanguage,
    setLanguage: setLanguage,
    translateTexts: translateTexts,
    translateCards: translateCards,
    translateQuiz: translateQuiz
  };
})(typeof window !== "undefined" ? window : globalThis);
