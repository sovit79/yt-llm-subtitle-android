import test from "node:test";
import assert from "node:assert/strict";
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
  "needLicense", "licenseNotFound", "tooManyRequests", "serverConfigErr",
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

test("format fills placeholders", () => {
  assert.equal(format("Balance {credits} · {tokens}", { credits: 10, tokens: 5 }), "Balance 10 · 5");
  assert.equal(format("x {missing} y", {}), "x  y");
});
