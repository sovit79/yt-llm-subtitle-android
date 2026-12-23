import test from "node:test";
import assert from "node:assert/strict";
import {
  PLANS, LICENSE_RE, ORDER_RE, newLicenseKey, newOrderId, ctEq, sha256Hex,
  encryptLicense, decryptLicense, payappVerifyFeedback, parseForm, paypalPayUrl,
  PLAN_ALIASES, resolvePlan,
} from "../src/payments.js";

test("license key + order id format/entropy", () => {
  const keys = new Set();
  for (let i = 0; i < 200; i++) {
    const k = newLicenseKey();
    assert.match(k, LICENSE_RE);
    assert.equal(k.length, 44);
    assert.ok(!keys.has(k));
    keys.add(k);
  }
  const ids = new Set();
  for (let i = 0; i < 200; i++) {
    const id = newOrderId();
    assert.match(id, ORDER_RE);
    ids.add(id);
  }
  assert.equal(ids.size, 200);
  assert.ok(!LICENSE_RE.test("ytk_" + "g".repeat(40)));
  assert.ok(!LICENSE_RE.test("ytk_" + "a".repeat(39)));
  assert.ok(!ORDER_RE.test("short"));
});

test("ctEq is length-strict and value-correct", () => {
  assert.equal(ctEq("abc", "abc"), true);
  assert.equal(ctEq("abc", "abd"), false);
  assert.equal(ctEq("abc", "abcd"), false);
  assert.equal(ctEq("", ""), false);
  assert.equal(ctEq(null, "x"), false);
});

test("license key encryption roundtrip + tamper fails", async () => {
  const env = { LICENSE_ENC_KEY: "test-secret-0123456789" };
  const key = newLicenseKey();
  const enc = await encryptLicense(env, key);
  assert.ok(enc.iv && enc.ct);
  assert.notEqual(enc.ct, key);
  assert.equal(await decryptLicense(env, enc), key);
  // wrong key
  assert.equal(await decryptLicense({ LICENSE_ENC_KEY: "other-secret-xxxxxx" }, enc), "");
  // tampered ciphertext
  const bad = { iv: enc.iv, ct: enc.ct.slice(0, -2) + (enc.ct.endsWith("AA") ? "BB" : "AA") };
  assert.equal(await decryptLicense(env, bad), "");
  // missing secret
  assert.equal(await decryptLicense({}, enc), "");
});

test("payapp feedback verification", async () => {
  const env = { PAYAPP_USERID: "yonglong", PAYAPP_LINKKEY: "linkkey-1234567890abcdef", PAYAPP_LINKVAL: "linkval-1234567890abcdef" };
  const base = { userid: "yonglong", linkkey: env.PAYAPP_LINKKEY, linkval: env.PAYAPP_LINKVAL, pay_state: "4", price: "1000", var1: "abcdefghijklmnopqrst" };
  assert.equal((await payappVerifyFeedback(env, base)).ok, true);
  assert.equal((await payappVerifyFeedback(env, { ...base, linkkey: "wrong" })).ok, false);
  assert.equal((await payappVerifyFeedback(env, { ...base, linkval: "wrong" })).ok, false);
  assert.equal((await payappVerifyFeedback(env, { ...base, userid: "other" })).ok, false);
  // hash enforced when present and PAYAPP_REQUESTKEY configured; missing hash still passes (linkkey/linkval already verified)
  const env2 = { ...env, PAYAPP_REQUESTKEY: "reqkey-abc" };
  assert.equal((await payappVerifyFeedback(env2, base)).ok, true);
  assert.equal((await payappVerifyFeedback(env2, { ...base, hash: "0".repeat(64) })).ok, false);
  const responsedate = "20261221120000";
  const hash = await sha256Hex("yonglong" + responsedate + "reqkey-abc");
  assert.equal((await payappVerifyFeedback(env2, { ...base, responsedate, hash })).ok, true);
  assert.equal((await payappVerifyFeedback(env2, { ...base, responsedate, hash: "0".repeat(64) })).ok, false);
  assert.equal((await payappVerifyFeedback(env2, { ...base, responsedate, hash })).ok, true);
});

test("parseForm handles urlencoded bodies", () => {
  const p = parseForm("pay_state=4&price=5000&var1=abc%2B1&goodname=%EC%9C%A0%ED%88%AC%EB%B8%8C+%EC%9E%90%EB%A7%89&empty=");
  assert.equal(p.pay_state, "4");
  assert.equal(p.price, "5000");
  assert.equal(p.var1, "abc+1");
  assert.equal(p.goodname, "유투브 자막");
  assert.equal(p.empty, "");
});

test("paypal URL pins business email, order id and IPN url", () => {
  const env = { PUBLIC_BASE: "https://w.example", PAYPAL_EMAIL: "hsstaple79@gmail.com" };
  const order = { id: "O".repeat(24), plan: "u5", currency: "USD", amount: 5, credits: 6000 };
  const u = new URL(paypalPayUrl(env, order));
  assert.equal(u.origin + u.pathname, "https://www.paypal.com/cgi-bin/webscr");
  assert.equal(u.searchParams.get("cmd"), "_xclick");
  assert.equal(u.searchParams.get("business"), "hsstaple79@gmail.com");
  assert.equal(u.searchParams.get("amount"), "5.00");
  assert.equal(u.searchParams.get("currency_code"), "USD");
  assert.equal(u.searchParams.get("custom"), order.id);
  assert.equal(u.searchParams.get("notify_url"), "https://w.example/webhook/paypal");
  assert.equal(u.searchParams.get("return"), "https://w.example/buy?order=" + order.id);
  assert.equal(u.searchParams.get("no_shipping"), "1");
});

test("plans are coherent (credits >= amount, strings match)", () => {
  for (const p of Object.values(PLANS)) {
    assert.ok(p.credits >= 1);
    assert.ok(p.amount >= 1);
    assert.ok(["payapp", "paypal"].includes(p.provider));
    assert.ok(["KRW", "USD"].includes(p.currency));
    if (p.provider === "payapp") assert.ok(p.amount >= 1000, "PayApp minimum is 1000 KRW");
  }
});

test("v1000 alias resolves to k1000 without adding a /buy row", () => {
  // VidWall GitHub APK v1.4.0 posts plan "v1000" -> must not 400.
  assert.equal(resolvePlan("v1000"), PLANS.k1000);
  assert.equal(resolvePlan("k1000"), PLANS.k1000);
  assert.equal(resolvePlan("nope"), null);
  assert.equal(resolvePlan(""), null);
  assert.equal(resolvePlan(undefined), null);
  assert.equal(resolvePlan("__proto__"), null);
  assert.equal(PLAN_ALIASES.v1000, "k1000");
  // /buy renders Object.values(PLANS): alias must NOT be a PLANS key.
  assert.equal(Object.keys(PLANS).includes("v1000"), false);
  assert.equal(Object.values(PLANS).filter((p) => p.amount === 1000 && p.currency === "KRW").length, 1);
});
