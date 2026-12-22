// Locale helpers for the credit buy page (47 locales: ko + 46 Chrome-extension locales).
import { BUY_I18N } from "./i18n-data.js";

export const BUY_LOCALES = Object.keys(BUY_I18N);

const RTL = new Set(["ar", "he", "fa", "ur"]);

const LABELS = {
  ko: "한국어", en: "English", ja: "日本語", "zh-CN": "简体中文", "zh-TW": "繁體中文",
  es: "Español", pt: "Português", fr: "Français", de: "Deutsch", it: "Italiano",
  nl: "Nederlands", ru: "Русский", uk: "Українська", pl: "Polski", tr: "Türkçe",
  ar: "العربية", hi: "हिन्दी", id: "Bahasa Indonesia", vi: "Tiếng Việt", th: "ไทย",
  sv: "Svenska", da: "Dansk", fi: "Suomi", no: "Norsk", cs: "Čeština",
  el: "Ελληνικά", he: "עברית", ro: "Română", hu: "Magyar", ms: "Bahasa Melayu",
  bn: "বাংলা", fa: "فارسی", sk: "Slovenčina", bg: "Български", hr: "Hrvatski",
  sr: "Српски", lt: "Lietuvių", lv: "Latviešu", et: "Eesti", ca: "Català",
  ta: "தமிழ்", te: "తెలుగు", ur: "اردو", sw: "Kiswahili", af: "Afrikaans",
  fil: "Filipino", kk: "Қазақша",
};

function findLocale(tag) {
  if (!tag) return "";
  const raw = String(tag).trim().replace(/_/g, "-");
  if (!raw) return "";
  const low = raw.toLowerCase();
  const aliases = {
    "zh": "zh-CN", "zh-cn": "zh-CN", "zh-hans": "zh-CN", "zh-sg": "zh-CN",
    "zh-tw": "zh-TW", "zh-hk": "zh-TW", "zh-hant": "zh-TW",
    "pt-br": "pt", "pt-pt": "pt", "pt": "pt",
    "fil": "fil", "tl": "fil", "ph": "fil",
    "nb": "no", "nn": "no", "no": "no",
    "iw": "he", "in": "id", "id-id": "id",
    "sr-latn": "sr", "sr-cyrl": "sr",
  };
  if (aliases[low] && BUY_I18N[aliases[low]]) return aliases[low];
  if (BUY_I18N[raw]) return raw;
  const base = low.split("-")[0];
  if (aliases[base] && BUY_I18N[aliases[base]]) return aliases[base];
  if (BUY_I18N[base]) return base;
  return "";
}

export function normalizeLocale(x) { return findLocale(x); }

export function isRtl(lang) { return RTL.has(lang); }

export function localeLabel(lang) { return LABELS[lang] || lang; }

export function localeOptions(current) {
  return BUY_LOCALES.map(
    (l) => `<option value="${l}"${l === current ? " selected" : ""}>${localeLabel(l)}</option>`
  ).join("");
}

export function detectLocale(req, url) {
  // 1) explicit ?lang=
  try {
    const q = url && url.searchParams && url.searchParams.get("lang");
    const ql = findLocale(q);
    if (ql) return ql;
  } catch (_) {}
  // 2) cookie set by the language selector
  try {
    const cookie = req.headers.get("cookie") || "";
    const m = cookie.match(/(?:^|;\s*)ytlang=([^;]+)/);
    const cl = m ? findLocale(decodeURIComponent(m[1])) : "";
    if (cl) return cl;
  } catch (_) {}
  // 3) Accept-Language
  try {
    const al = req.headers.get("accept-language") || "";
    for (const part of al.split(",")) {
      const tag = part.trim().split(";")[0];
      const l = findLocale(tag);
      if (l) return l;
    }
  } catch (_) {}
  return "ko";
}

export function buyStrings(lang) {
  return BUY_I18N[lang] || BUY_I18N.en || BUY_I18N.ko;
}

export function format(str, vars) {
  return String(str == null ? "" : str).replace(/\{(\w+)\}/g, (_, k) =>
    vars && vars[k] != null ? String(vars[k]) : ""
  );
}

export { BUY_I18N };
