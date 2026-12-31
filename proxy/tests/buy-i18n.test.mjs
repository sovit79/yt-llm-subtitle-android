import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  BUY_I18N, BUY_LOCALES, detectLocale, normalizeLocale, buyStrings, format, isRtl,
} from "../src/i18n.js";
import { buyHtml, buyJs } from "../src/buy.js";

const REQUIRED = [
  "title", "sub", "orderChecking", "orderSub", "licenseKey", "copyKey", "buyAgain",
  "step1", "step2", "step3", "chooseAmount", "planSub", "payappTab", "credits", "bonus",
  "phoneLabel", "paypalNote", "payBtn", "haveKey", "haveKeySub", "checkBtn", "footer1",
  "footer2", "phoneErr", "opening", "startFail", "paidTitle", "paidSub", "refundedTitle",
  "refundedSub", "waitMsg", "delayMsg", "orderNotFound", "keyFormatErr", "checkingBalance",
  "balanceErr", "balanceOk", "copied", "copyLong", "serverErr", "invalidRequest",
  "unknownPlan", "providerMismatch", "orderCreateFail", "payappFail", "badOrderId",
  "needLicense", "licenseNotFound", "tooManyRequests", "serverConfigErr", "priceHint", "monthWorth",
];

test("47 locales exist and every string is present", () => {
  assert.equal(BUY_LOCALES.length, 47);
  for (const l of BUY_LOCALES) {
    assert.ok(BUY_I18N[l], "missing locale " + l);
    for (const k of REQUIRED) {
      assert.ok(BUY_I18N[l][k] && String(BUY_I18N[l][k]).trim(), `missing ${k} in ${l}`);
    }
  }
});

test("template placeholders survive translation", () => {
  for (const l of BUY_LOCALES) {
    const d = BUY_I18N[l];
    for (const [k, ph] of [
      ["step1", "{ext}"], ["step2", "{server}"], ["step3", "{run}"],
      ["delayMsg", "{id}"], ["paypalNote", "{email}"],
      ["balanceOk", "{credits}"], ["balanceOk", "{tokens}"],
    ]) {
      assert.ok(String(d[k]).includes(ph), `${l}.${k} missing ${ph}`);
    }
  }
});

test("non-Korean locales are actually translated", () => {
  for (const l of BUY_LOCALES) {
    if (l === "ko") continue;
    assert.notEqual(BUY_I18N[l].title, BUY_I18N.ko.title, "title not translated: " + l);
    assert.notEqual(BUY_I18N[l].payBtn, BUY_I18N.ko.payBtn, "payBtn not translated: " + l);
  }
});

test("locale normalization and RTL", () => {
  assert.equal(normalizeLocale("en-US"), "en");
  assert.equal(normalizeLocale("pt_BR"), "pt");
  assert.equal(normalizeLocale("zh-Hans"), "zh-CN");
  assert.equal(normalizeLocale("tl"), "fil");
  assert.equal(normalizeLocale("nb"), "no");
  assert.equal(isRtl("ar"), true);
  assert.equal(isRtl("he"), true);
  assert.equal(isRtl("fa"), true);
  assert.equal(isRtl("ur"), true);
  assert.equal(isRtl("en"), false);
});

test("detectLocale precedence: query > cookie > Accept-Language > ko", () => {
  const mk = (headers) => new Request("https://w.example/buy", { headers });
  const url = (q) => new URL("https://w.example" + q);
  assert.equal(detectLocale(mk({ "accept-language": "ja-JP,ja;q=0.9" }), url("/buy")), "ja");
  assert.equal(
    detectLocale(mk({ "accept-language": "ja", cookie: "ytlang=fr" }), url("/buy")),
    "fr"
  );
  assert.equal(
    detectLocale(mk({ "accept-language": "ja", cookie: "ytlang=fr" }), url("/buy?lang=de")),
    "de"
  );
  assert.equal(detectLocale(mk({}), url("/buy")), "ko");
});

test("buyHtml renders translated page + dir/lang", () => {
  const env = { PAYPAL_EMAIL: "hsstaple79@gmail.com" };
  const en = buyHtml(env, "en");
  assert.ok(en.includes('<html lang="en" dir="ltr">'));
  assert.ok(en.includes("Credit top-up"));
  assert.ok(en.includes("PayPal"));
  assert.ok(en.includes("hsstaple79@gmail.com"));
  assert.ok(!en.includes("결제 진행"), "Korean button leaked into en page");
  const ar = buyHtml(env, "ar");
  assert.ok(ar.includes('<html lang="ar" dir="rtl">'));
  const ko = buyHtml(env, "ko");
  assert.ok(ko.includes('<html lang="ko" dir="ltr">'));
  assert.ok(ko.includes("결제 진행"));
  // Language selector lists all 47 locales
  assert.equal((en.match(/<option value=/g) || []).length, 47);
});

test("buyJs embeds locale strings without breaking the script", () => {
  const js = buyJs("ja");
  assert.ok(js.includes("決済完了"));
  assert.ok(!js.includes("</script>"));
  assert.ok(js.includes('var lang = document.documentElement.getAttribute("lang")'));
});

test("T266 pricing wording is ported (₩1,000 ≈ 100h, ₩3,000 ≈ 300h) and no old 90h wording remains", () => {
  const env = { PAYPAL_EMAIL: "hsstaple79@gmail.com" };
  const ko = buyHtml(env, "ko");
  const en = buyHtml(env, "en");
  assert.ok(ko.includes("<b>₩1,000 ≈ 100시간 · ₩3,000(3,200크레딧) ≈ 300시간</b>."));
  assert.ok(ko.includes('<div class="bonus">약 300시간</div>'));
  assert.ok(en.includes("<b>₩1,000 ≈ 100 hours · ₩3,000 (3,200 credits) ≈ 300 hours (a month&#39;s worth)</b>."));
  assert.ok(en.includes('<div class="bonus">~300 hours</div>'));
  assert.ok(!ko.includes("90시간"));
  assert.ok(!en.includes("90 hours"));
  assert.ok(buyHtml(env, "ja").includes("₩1,000 ≈ 100h"));
});

test("T2735: gen-i18n.py template stays on the token rule (0.2 credits / 1K tokens) and /buy sub copies carry it", () => {
  const gen = fs.readFileSync(new URL("../tools/gen-i18n.py", import.meta.url), "utf8");
  assert.ok(!gen.includes("자막 묶음(약 48줄)"), "gen-i18n template still has the old 48-line rule");
  assert.ok(gen.includes("토큰 1K당 0.2크레딧"), "gen-i18n template uses the token rule");
  const rule = "크레딧은 사용한 토큰 1K당 0.2크레딧 차감됩니다(요청당 최소 1크레딧, 1크레딧 ≈ 1원). 잔액은 충전 페이지에서 키로 확인할 수 있습니다.";
  assert.ok(String(BUY_I18N.ko.sub).endsWith(rule), "ko sub must end with the token rule");
  for (const l of BUY_LOCALES) {
    const sub = String(BUY_I18N[l].sub);
    assert.ok(!/48\s*줄|48 lines|48-line|~48|subtitle batch/i.test(sub), `old 48-line wording in ${l}.sub`);
    assert.ok(/[0۰][.,٫][2۲]/.test(sub), `token rate missing in ${l}.sub`); // fa uses Persian digits
  }
  const env = { PAYPAL_EMAIL: "hsstaple79@gmail.com" };
  const ko = buyHtml(env, "ko");
  assert.ok(ko.includes("토큰 1K당 0.2크레딧"));
  assert.ok(ko.includes("요청당 최소 1크레딧"));
  assert.ok(!ko.includes("자막 묶음(약 48줄)당 최소 1크레딧"));
});

test("format fills placeholders", () => {
  assert.equal(format("Balance {credits} · {tokens}", { credits: 10, tokens: 5 }), "Balance 10 · 5");
  assert.equal(format("x {missing} y", {}), "x  y");
});

// ---- runtime harness for the generated /buy.js browser script ---------------
import vm from "node:vm";

function runBuyJs(search, lang = "ko") {
  const js = buyJs(lang);
  const els = {};
  const mkEl = (id) => {
    if (!els[id]) {
      els[id] = {
        id, textContent: "", value: "", disabled: false, checked: false, className: "",
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
        addEventListener() {}, focus() {}, select() {}, remove() {},
        getAttribute() { return null; },
      };
    }
    return els[id];
  };
  const fetches = [];
  const intervals = [];
  const ctx = {
    document: {
      documentElement: { getAttribute: (n) => (n === "lang" ? lang : null) },
      getElementById: mkEl,
      querySelectorAll: () => [],
      createElement: () => mkEl("__tmp"),
      body: { appendChild() {} },
      addEventListener() {},
    },
    location: { search, href: "https://yt-llm-subtitle-proxy.example/buy" + search },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { clipboard: { writeText: async () => {} }, language: lang },
    URLSearchParams,
    fetch: async (u) => {
      fetches.push(String(u));
      return { ok: true, json: async () => ({ status: "pending" }) };
    },
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval() {},
    setTimeout() {},
    console,
  };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.runInNewContext(js, ctx);
  return { els, fetches, intervals };
}

const tick = () => new Promise((r) => setImmediate(r));

test("PayPal cancel_return (?canceled=1) shows canceled state and does not poll", async () => {
  const r = runBuyJs("?order=AAAAAAAAAAAAAAAAAAAAAAAA&canceled=1&lang=ko", "ko");
  await tick();
  assert.equal(r.els.orderTitle.textContent, "결제가 취소되었습니다");
  assert.equal(r.els.orderSub.textContent, "다시 충전하려면 위에서 금액을 선택하세요.");
  assert.deepEqual(r.fetches, [], "canceled return must not hit /api/order");
  assert.equal(r.intervals.length, 0, "canceled return must not start the poll timer");
});

test("normal PayPal return (no canceled flag) still polls /api/order", async () => {
  const r = runBuyJs("?order=AAAAAAAAAAAAAAAAAAAAAAAA&lang=ko", "ko");
  await tick();
  assert.ok(r.fetches.some((u) => u.startsWith("/api/order?id=AAAAAAAAAAAAAAAAAAAAAAAA")), "poll request missing");
  assert.equal(r.intervals.length, 1);
  assert.ok(r.els.orderTitle.textContent.includes("결제 확인 중"));
});

test("ko paypalNote warns about Korea-registered PayPal accounts and all locales carry the PayApp fallback", () => {
  const ko = BUY_I18N.ko.paypalNote;
  assert.ok(ko.includes("한국에 등록된 PayPal 계정"), "ko paypalNote missing Korea-registered account warning");
  assert.ok(ko.includes("PayApp(₩)"), "ko paypalNote missing PayApp fallback");
  assert.ok(ko.includes("{email}"), "ko paypalNote missing {email} placeholder");
  for (const l of BUY_LOCALES) {
    assert.ok(BUY_I18N[l].paypalNote.includes("PayPal"), `${l}.paypalNote lost PayPal`);
    assert.ok(BUY_I18N[l].paypalNote.includes("PayApp(₩)"), `${l}.paypalNote lost PayApp(₩)`);
    if (l !== "ko") assert.notEqual(BUY_I18N[l].paypalNote, ko, `${l}.paypalNote not translated`);
  }
  const env = { PAYPAL_EMAIL: "hsstaple79@gmail.com" };
  const koHtml = buyHtml(env, "ko");
  assert.ok(koHtml.includes("한국에 등록된 PayPal 계정"), "ko /buy HTML missing warning");
  assert.ok(koHtml.includes("hsstaple79@gmail.com"), "ko /buy HTML missing PayPal email");
  assert.ok(!koHtml.includes("{email}"), "unfilled {email} placeholder in ko /buy HTML");
  const enHtml = buyHtml(env, "en");
  assert.ok(enHtml.includes("PayPal (USD)"), "en /buy note not rendered in English");
  assert.ok(!enHtml.includes("한국에 등록된 PayPal 계정"), "ko wording leaked into en /buy HTML");
});
