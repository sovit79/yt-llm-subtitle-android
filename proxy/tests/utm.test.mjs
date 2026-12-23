import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "../src/store.js";
import { sanitizeUtm } from "../src/index.js";
import { buyJs } from "../src/buy.js";

// In-memory stand-in for the Durable Object storage API (incl. list()).
function fakeState() {
  const map = new Map();
  return {
    map,
    storage: {
      async get(k) { return map.has(k) ? structuredClone(map.get(k)) : undefined; },
      async put(k, v) { map.set(k, structuredClone(v)); },
      async delete(k) { map.delete(k); },
      async list({ prefix = "", limit = 1000 } = {}) {
        const out = new Map();
        for (const [k, v] of map) {
          if (k.startsWith(prefix)) out.set(k, structuredClone(v));
          if (out.size >= limit) break;
        }
        return out;
      },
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

test("utm sanitize: whitelist keeps valid fields, drops bad shapes/chars, buy.js captures yt_utm", () => {
  const clean = sanitizeUtm({ source: "threads", medium: "social", campaign: "launch-2026", content: "post_1.a-b" });
  assert.deepEqual(clean, { source: "threads", medium: "social", campaign: "launch-2026", content: "post_1.a-b" });

  // invalid characters, wrong types, unknown keys, non-objects
  assert.deepEqual(sanitizeUtm({ source: "bad value!", medium: "ok", campaign: 123, content: null, extra: "x" }), { medium: "ok" });
  assert.deepEqual(sanitizeUtm({ source: "<script>" }), {});
  assert.deepEqual(sanitizeUtm(null), {});
  assert.deepEqual(sanitizeUtm("nope"), {});
  assert.deepEqual(sanitizeUtm(["threads"]), {});
  assert.deepEqual(sanitizeUtm(undefined), {});

  // generated /buy script parses and wires localStorage['yt_utm'] + body.utm
  const js = buyJs("ko");
  assert.ok(js.includes('localStorage.getItem("yt_utm")'));
  assert.ok(js.includes('localStorage.setItem("yt_utm"'));
  assert.ok(js.includes("utm: readUtm()"));
  assert.doesNotThrow(() => new Function(js));
});

test("order_list utm null compatibility for legacy orders", async () => {
  const call = store();
  const legacy = { id: "LEGACY1234567890abcdef", plan: "k5000", provider: "payapp", amount: 5000, credits: 5500, status: "paid", createdAt: 1, licenseHash: "a".repeat(64) };
  await call("order_create", { order: legacy });
  // simulate a pre-UTM stored record (no utm key at all)
  const st = fakeState();
  const s = new Store(st, {});
  await st.storage.put("ord:OLDORDER1234567890abc", { id: "OLDORDER1234567890abc", plan: "k1000", status: "paid", createdAt: 2 });
  const res = await s.fetch(new Request("https://store/order_list", { method: "POST", body: JSON.stringify({ limit: 10 }) }));
  const body = await res.json();
  const old = body.orders.find((o) => o.id === "OLDORDER1234567890abc");
  assert.equal(old.utm, null, "legacy order without utm returns null");
  const gotOld = await (await s.fetch(new Request("https://store/order_get", { method: "POST", body: JSON.stringify({ id: "OLDORDER1234567890abc" }) }))).json();
  assert.equal(gotOld.order.utm, null, "order_get also normalizes legacy utm to null");

  // new order with utm round-trips via order_list
  const fresh = { id: "FRESH1234567890abcdef", plan: "u5", provider: "paypal", amount: 5, credits: 6000, status: "pending", createdAt: 3, licenseHash: "b".repeat(64), utm: { source: "threads", content: "hook1" } };
  await call("order_create", { order: fresh });
  const list = await call("order_list", { limit: 10 });
  const got = list.orders.find((o) => o.id === fresh.id);
  assert.deepEqual(got.utm, { source: "threads", content: "hook1" });
  const legacyGot = list.orders.find((o) => o.id === legacy.id);
  assert.deepEqual(legacyGot.utm, {}, "new order created without utm stores empty object");
});

test("utm values over 64 chars are truncated to 64", async () => {
  const long = "a".repeat(100);
  const clean = sanitizeUtm({ source: long, content: "x".repeat(64) + "TAIL" });
  assert.equal(clean.source.length, 64);
  assert.equal(clean.source, "a".repeat(64));
  assert.equal(clean.content, "x".repeat(64));

  // store also clamps on write
  const call = store();
  const order = { id: "LONGUTM1234567890abcdef", plan: "u5", provider: "paypal", amount: 5, credits: 6000, status: "pending", licenseHash: "c".repeat(64), utm: { source: long } };
  const r = await call("order_create", { order });
  assert.equal(r.ok, true);
  assert.equal(r.order.utm.source.length, 64);
  const list = await call("order_list", { limit: 10 });
  assert.equal(list.orders.find((o) => o.id === order.id).utm.source, "a".repeat(64));
});
