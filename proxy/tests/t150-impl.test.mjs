import test from "node:test";
import assert from "node:assert/strict";
import { Store, classifyUa } from "../src/index.js";
import { BUY_I18N, BUY_LOCALES } from "../src/i18n.js";

function fakeState() {
  const map = new Map();
  return {
    storage: {
      async get(k) { return map.has(k) ? structuredClone(map.get(k)) : undefined; },
      async put(k, v) { map.set(k, structuredClone(v)); },
      async delete(k) { map.delete(k); },
    },
  };
}

function store() {
  const s = new Store(fakeState(), {});
  return async (op, payload = {}) => {
    const res = await s.fetch(new Request("https://store/" + op, { method: "POST", body: JSON.stringify(payload) }));
    return await res.json();
  };
}

const H = "a".repeat(64);

test("classifyUa separates browsers, curl and scripts", () => {
  const req = (ua, extra = {}) => new Request("https://example.test/buy", {
    headers: { ...(ua ? { "user-agent": ua } : {}), ...extra },
  });
  assert.equal(classifyUa(req("curl/8.5.0")), "curl");
  assert.equal(classifyUa(req("Wget/1.21.4")), "curl");
  assert.equal(classifyUa(req("python-requests/2.31.0")), "script");
  assert.equal(classifyUa(req("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36")), "browser");
  assert.equal(classifyUa(req("")), "unknown");
  assert.equal(classifyUa(req("odd-client", { "sec-fetch-mode": "navigate" })), "browser");
  assert.equal(classifyUa(req("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36")), "browser");
});

test("finally block sanity: missing UA never throws", () => {
  assert.equal(classifyUa({ headers: new Headers() }), "unknown");
  assert.equal(classifyUa(undefined), "unknown");
});

test("every locale PayApp tab drops Kakao and offers Apple Pay", () => {
  assert.equal(BUY_LOCALES.length, 47);
  for (const l of BUY_LOCALES) {
    const s = String(BUY_I18N[l].payappTab || "");
    assert.ok(s.includes("PayApp"), `${l}: no PayApp`);
    assert.ok(/Apple Pay|애플페이/i.test(s), `${l}: no Apple Pay`);
    assert.ok(!s.toLowerCase().includes("kakao") && !s.includes("카카오"), `${l}: stale Kakao`);
  }
});

test("order_update stamps payurlIssuedAt and updatedAt; pay/refund stamp updatedAt", async () => {
  const call = store();
  const base = {
    id: "ORDER1234567890abcdef", plan: "k5000", provider: "payapp", currency: "KRW",
    amount: 5000, credits: 5500, status: "pending", createdAt: 1, updatedAt: 1, licenseHash: H,
  };
  assert.equal((await call("order_create", { order: base })).ok, true);
  await new Promise((r) => setTimeout(r, 4));
  let r = await call("order_update", {
    id: base.id,
    patch: { payappMulNo: "MUL-1", payurlIssuedAt: 1700000000123, phoneTail: "0100" },
  });
  assert.equal(r.ok, true);
  assert.equal(r.order.payurlIssuedAt, 1700000000123);
  assert.ok(r.order.updatedAt > 1);

  // invalid payurlIssuedAt must be ignored, not stored as NaN/string
  r = await call("order_update", { id: base.id, patch: { payurlIssuedAt: "nope" } });
  assert.equal(r.order.payurlIssuedAt, 1700000000123);

  const beforePay = r.order.updatedAt;
  await new Promise((r2) => setTimeout(r2, 4));
  r = await call("order_pay", { id: base.id, paidAmount: 5000, providerRef: "MUL-1" });
  assert.equal(r.ok, true);
  assert.ok(r.order.updatedAt > beforePay, "paidAt transition updates updatedAt");

  const beforeRefund = r.order.updatedAt;
  await new Promise((r2) => setTimeout(r2, 4));
  r = await call("order_refund", { id: base.id, reason: "qa" });
  assert.equal(r.ok, true);
  assert.ok(r.order.updatedAt > beforeRefund, "refund transition updates updatedAt");
});
