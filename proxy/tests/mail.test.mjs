import test from "node:test";
import assert from "node:assert/strict";
import { normalizeEmail, maskEmail } from "../src/payments.js";
import { buildKeyMail, sendKeyMail, emailConfigured } from "../src/mail.js";
import { Store } from "../src/store.js";

test("normalizeEmail trims, lower-cases, rejects bad input", () => {
  assert.equal(normalizeEmail("  Buyer@Example.COM "), "buyer@example.com");
  assert.equal(normalizeEmail("a.b+c@sub.domain.co.kr"), "a.b+c@sub.domain.co.kr");
  for (const bad of ["", "no-at", "a@b", "a@b.c", "a b@c.com", "a@b..com", "@x.com", "x@.com", "x".repeat(300) + "@a.com", null, undefined, 123]) {
    assert.equal(normalizeEmail(bad), "", "should reject " + String(JSON.stringify(bad)).slice(0, 40));
  }
  assert.equal(maskEmail("buyer@example.com"), "bu***@example.com");
  assert.equal(maskEmail(""), "");
});

test("buildKeyMail ko/en contains key, plan meta and steps", () => {
  const items = [{ key: "ytk_" + "a".repeat(40), plan: "k3000", credits: 3200, amount: 3000, currency: "KRW", paidAt: Date.UTC(2026, 11, 28) }];
  for (const [lang, word] of [["ko", "라이선스 키"], ["en", "License key"]]) {
    const m = buildKeyMail(lang, items, "paid", "https://example.test/buy");
    assert.ok(m.subject.length > 5);
    assert.ok(m.html.includes("ytk_aaaa"));
    assert.ok(m.html.includes("https://example.test/buy"));
    assert.ok(m.text.includes("ytk_aaaa"));
    assert.ok(m.html.includes(word) || m.text.includes(word));
    assert.ok(m.html.includes("3,200") || m.text.includes("3,200"));
  }
  const resend = buildKeyMail("ko", items, "resend");
  assert.notEqual(resend.subject, buildKeyMail("ko", items, "paid").subject);
});

test("sendKeyMail uses Cloudflare EMAIL binding and reports ok", async () => {
  const sent = [];
  const env = { EMAIL: { async send(msg) { sent.push(msg); return { messageId: "m1" }; } }, PUBLIC_BASE: "https://x.test", MAIL_FROM: "A <a@b.test>" };
  assert.equal(emailConfigured(env), true);
  const r = await sendKeyMail(env, { to: "Buyer@Example.com", lang: "en", kind: "paid", items: [{ key: "ytk_" + "b".repeat(40), plan: "u5", credits: 6000, amount: 5, currency: "USD" }] });
  assert.equal(r.ok, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "Buyer@Example.com");
  assert.equal(sent[0].from, "A <a@b.test>");
  assert.ok(sent[0].html.includes("ytk_bbbb"));
  assert.ok(sent[0].html.includes("https://x.test/buy"));
  // missing transport -> not ok, no throw
  const r2 = await sendKeyMail({}, { to: "a@b.com", lang: "ko", kind: "paid", items: [{ key: "ytk_" + "c".repeat(40) }] });
  assert.equal(r2.ok, false);
  assert.equal(r2.error, "mail_not_configured");
});

test("store indexes paid orders by email and returns them via email_orders", async () => {
  const map = new Map();
  const state = { storage: { async get(k) { return map.has(k) ? structuredClone(map.get(k)) : undefined; }, async put(k, v) { map.set(k, structuredClone(v)); }, async delete(k) { map.delete(k); } } };
  const st = new Store(state, {});
  const call = async (op, p) => await (await st.fetch(new Request("https://store/" + op, { method: "POST", body: JSON.stringify(p) }))).json();
  const emailHash = "e".repeat(64);
  await call("order_create", { order: { id: "ORDER0000000000000001", plan: "k1000", provider: "payapp", currency: "KRW", amount: 1000, credits: 1000, status: "pending", createdAt: 1, licenseHash: "a".repeat(64), licenseEnc: { iv: "x", ct: "y" }, email: "buyer@example.com", emailHash } });
  // pending orders are not indexed yet
  let r = await call("email_orders", { emailHash });
  assert.deepEqual(r.orderIds, []);
  r = await call("order_pay", { id: "ORDER0000000000000001", paidAmount: 1000, providerRef: "tx1" });
  assert.equal(r.ok, true);
  r = await call("email_orders", { emailHash });
  assert.deepEqual(r.orderIds, ["ORDER0000000000000001"]);
  const lic = await call("license_get", { hash: "a".repeat(64) });
  assert.equal(lic.license.email, "buyer@example.com");
  // re-paying does not duplicate the index entry
  await call("order_pay", { id: "ORDER0000000000000001", paidAmount: 1000, providerRef: "tx1" });
  r = await call("email_orders", { emailHash });
  assert.deepEqual(r.orderIds, ["ORDER0000000000000001"]);
  // update keyEmailedAt whitelist
  const up = await call("order_update", { id: "ORDER0000000000000001", patch: { keyEmailedAt: 12345 } });
  assert.equal(up.order.keyEmailedAt, 12345);
});
