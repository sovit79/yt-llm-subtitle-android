import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Store } from "../src/index.js";

function fakeState() {
  const map = new Map();
  return {
    storage: {
      async get(k) { return map.has(k) ? structuredClone(map.get(k)) : undefined; },
      async put(k, v) { map.set(k, structuredClone(v)); },
      async delete(k) { map.delete(k); },
      async list({ prefix = "" } = {}) {
        const out = new Map();
        for (const [k, v] of map) if (k.startsWith(prefix)) out.set(k, structuredClone(v));
        return out;
      },
    },
  };
}

const H = "b".repeat(64);

test("T283: order_list exposes T150+T282 fields (phoneTail, payappMulNo, payurlIssuedAt, updatedAt) from stored records", async () => {
  const s = new Store(fakeState(), {});
  const call = async (op, payload = {}) => {
    const r = await s.fetch(new Request("https://store/" + op, { method: "POST", body: JSON.stringify(payload) }));
    return await r.json();
  };
  const id = "ORDER283TEST0000001";
  await call("order_create", { order: {
    id, plan: "k1000", provider: "payapp", currency: "KRW", amount: 1000, credits: 1000,
    status: "pending", createdAt: 1, updatedAt: 1, licenseHash: H, phoneTail: "1234",
  } });
  await call("order_update", { id, patch: { payappMulNo: "MUL-283", payurlIssuedAt: 1700000000999 } });
  const list = await call("order_list", { limit: 10 });
  const o = list.orders.find((x) => x.id === id);
  assert.ok(o, "listed");
  for (const f of ["phoneTail", "payappMulNo", "payurlIssuedAt", "updatedAt"]) {
    assert.ok(o[f] !== undefined && o[f] !== null, `${f} exposed in list`);
  }
  assert.equal(o.phoneTail, "1234");
  assert.equal(o.payappMulNo, "MUL-283");
});

test("T283: wrangler.toml sets CREDITS_PER_1K_TOKENS = 0.2 (T266 live rate parity)", () => {
  const toml = fs.readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.match(toml, /^\s*CREDITS_PER_1K_TOKENS\s*=\s*"0\.2"\s*$/m);
});
