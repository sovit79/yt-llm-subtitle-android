import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "../src/store.js";

// In-memory stand-in for the Durable Object storage API used by Store.
function fakeState() {
  const map = new Map();
  return {
    map,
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
const H2 = "b".repeat(64);

test("license grant -> charge -> floor at zero", async () => {
  const call = store();
  let r = await call("license_grant", { hash: H, credits: 100, note: "test", source: "admin" });
  assert.equal(r.ok, true);
  assert.equal(r.created, true);
  assert.equal(r.license.credits, 100);

  r = await call("license_charge", { hash: H, credits: 30, tokens: 6000 });
  assert.equal(r.ok, true);
  assert.equal(r.credits, 70);
  assert.equal(r.charged, 30);

  r = await call("license_charge", { hash: H, credits: 500, tokens: 1000 });
  assert.equal(r.credits, 0, "never below zero");

  r = await call("license_get", { hash: H });
  assert.equal(r.license.totalSpent, 530);
  assert.equal(r.license.tokens, 7000);

  r = await call("license_charge", { hash: H2, credits: 1 });
  assert.equal(r.ok, false, "unknown license refused");
});

test("license grant accumulates + rejects bad input", async () => {
  const call = store();
  await call("license_grant", { hash: H, credits: 10 });
  const r = await call("license_grant", { hash: H, credits: 20 });
  assert.equal(r.license.credits, 30);
  assert.equal(r.created, false);
  assert.equal((await call("license_grant", { hash: "x", credits: 1 })).ok, false);
  assert.equal((await call("license_grant", { hash: H, credits: -5 })).ok, false);
  assert.equal((await call("license_grant", { hash: H, credits: 1e9 })).ok, false);
});

test("order lifecycle: pending -> paid (idempotent) -> refund", async () => {
  const call = store();
  const order = { id: "ORDER1234567890abcdef", plan: "k5000", provider: "payapp", currency: "KRW", amount: 5000, credits: 5500, status: "pending", createdAt: 1, licenseHash: H };
  let r = await call("order_create", { order });
  assert.equal(r.ok, true);

  // cannot refund pending -> cancels it; use a fresh order for paid path
  const order2 = { ...order, id: "ORDER2234567890abcdef" };
  await call("order_create", { order: order2 });

  // amount mismatch must not pay
  r = await call("order_pay", { id: order2.id, paidAmount: 4999, providerRef: "m1" });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "amount_mismatch");

  r = await call("order_pay", { id: order2.id, paidAmount: 5000, providerRef: "mul_1" });
  assert.equal(r.ok, true);
  assert.equal(r.already, false);
  assert.equal(r.order.status, "paid");
  assert.equal(r.credits, 5500);

  // duplicate webhook -> already, no double credit
  r = await call("order_pay", { id: order2.id, paidAmount: 5000, providerRef: "mul_1" });
  assert.equal(r.ok, true);
  assert.equal(r.already, true);
  const lic = await call("license_get", { hash: H });
  assert.equal(lic.license.credits, 5500);

  // same provider ref reused for another order -> refused
  const order3 = { ...order, id: "ORDER3234567890abcdef" };
  await call("order_create", { order: order3 });
  r = await call("order_pay", { id: order3.id, paidAmount: 5000, providerRef: "mul_1" });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "tx_used");

  // spend some, then refund order2 -> clawback clamped at available
  await call("license_charge", { hash: H, credits: 1000 });
  r = await call("order_refund", { id: order2.id, reason: "test_refund" });
  assert.equal(r.ok, true);
  assert.equal(r.order.status, "refunded");
  assert.equal(r.clawedBack, 4500);
  assert.equal(r.credits, 0);
  // second refund is a no-op
  r = await call("order_refund", { id: order2.id, reason: "again" });
  assert.equal(r.already, true);
});

test("order_refund on pending order marks canceled without touching credits", async () => {
  const call = store();
  const order = { id: "ORDERX234567890abcdef", plan: "u5", provider: "paypal", currency: "USD", amount: 5, credits: 6000, status: "pending", licenseHash: H2 };
  await call("order_create", { order });
  const r = await call("order_refund", { id: order.id, deduct: 0 });
  assert.equal(r.canceled, true);
  assert.equal(r.order.status, "canceled");
  const lic = await call("license_get", { hash: H2 });
  assert.equal(lic.license, null);
});

test("partial refund deducts proportional credits", async () => {
  const call = store();
  const order = { id: "ORDERP234567890abcdef", plan: "k10000", provider: "payapp", currency: "KRW", amount: 10000, credits: 12000, status: "pending", licenseHash: H };
  await call("order_create", { order });
  await call("order_pay", { id: order.id, paidAmount: 5000 - 5000 + 10000, providerRef: "mul_p" });
  const r = await call("order_refund", { id: order.id, deduct: 3000, reason: "payapp_partial_71" });
  assert.equal(r.ok, true);
  assert.equal(r.clawedBack, 3000);
  assert.equal(r.credits, 9000);
});

test("order_create is idempotent by id; order_get returns undefined for missing", async () => {
  const call = store();
  const order = { id: "ORDERD234567890abcdef", plan: "u5", provider: "paypal", amount: 5, credits: 6000, status: "pending", licenseHash: H };
  await call("order_create", { order });
  const r = await call("order_create", { order: { ...order, credits: 999999 } });
  assert.equal(r.order.duplicate, true);
  assert.equal(r.order.credits, 6000);
  assert.equal((await call("order_get", { id: "nope" })).order, null);
  assert.equal((await call("order_create", { order: { id: "bad id!" } })).ok, false);
});

test("rate limit counter enforces window and limit", async () => {
  const call = store();
  let r;
  for (let i = 0; i < 3; i++) r = await call("rl_hit", { key: "co:1.2.3.4", limit: 3, windowSec: 60 });
  assert.equal(r.ok, true);
  r = await call("rl_hit", { key: "co:1.2.3.4", limit: 3, windowSec: 60 });
  assert.equal(r.ok, false);
  r = await call("rl_hit", { key: "co:9.9.9.9", limit: 3, windowSec: 60 });
  assert.equal(r.ok, true);
});

test("license_disable blocks charges", async () => {
  const call = store();
  await call("license_grant", { hash: H, credits: 100 });
  await call("license_disable", { hash: H, disabled: true });
  const r = await call("license_charge", { hash: H, credits: 10 });
  assert.equal(r.ok, false);
  assert.equal(r.error, "disabled");
});
