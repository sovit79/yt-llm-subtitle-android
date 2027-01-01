// Strix MEDIUM 2/3/4 regression tests (2027-01):
//   2. admin auth failure lockout is actually enforced
//   3. credit is reserved before the upstream call (no 1-credit race)
//   4. /api/key/resend answers identically for known and unknown emails
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { Store } from "../src/store.js";
import { encryptLicense, sha256Hex } from "../src/payments.js";

function fakeState() {
  const map = new Map();
  return {
    map,
    storage: {
      async get(k) { return map.has(k) ? structuredClone(map.get(k)) : undefined; },
      async put(k, v) { map.set(k, structuredClone(v)); },
      async delete(k) { map.delete(k); },
      async list({ prefix }) {
        const m = new Map();
        for (const [k, v] of map) if (k.startsWith(prefix)) m.set(k, v);
        return m;
      },
    },
  };
}

// The real Durable Object serializes ops; chain our stub calls the same way so
// a concurrent-request test sees the same ordering.
function makeStore() {
  const s = new Store(fakeState(), {});
  let chain = Promise.resolve();
  const call = (op, payload = {}) => {
    const run = async () => {
      const res = await s.fetch(new Request("https://store/" + op, { method: "POST", body: JSON.stringify(payload) }));
      return res.json();
    };
    const out = chain.then(run, run);
    chain = out.catch(() => {});
    return out;
  };
  return {
    store: s,
    call,
    env: {
      STORE: { idFromName: () => "main", get: () => ({ fetch: (url, init) => s.fetch(new Request(url, init)) }) },
    },
  };
}

const H = "c".repeat(64);

test("credit race: 1-credit license hands out exactly one hold", async () => {
  const { call } = makeStore();
  await call("license_grant", { hash: H, credits: 1 });

  const holds = await Promise.all(Array.from({ length: 8 }, () => call("license_hold", { hash: H })));
  const granted = holds.filter((r) => r.ok && r.held === 1);
  const refused = holds.filter((r) => !r.ok && r.error === "insufficient_credits");
  assert.equal(granted.length, 1, "only one concurrent request may reserve the last credit");
  assert.equal(refused.length, 7);
  assert.equal((await call("license_get", { hash: H })).license.credits, 0);
  assert.equal((await call("license_get", { hash: H })).license.heldCredits, 1);
});

test("hold -> charge settles to the real charge, never double-charges", async () => {
  const { call } = makeStore();
  await call("license_grant", { hash: H, credits: 100 });
  let r = await call("license_hold", { hash: H });
  assert.equal(r.ok, true);
  assert.equal(r.credits, 99);

  r = await call("license_charge", { hash: H, credits: 30, tokens: 6000, hold: true });
  assert.equal(r.ok, true);
  assert.equal(r.credits, 70, "99 held-1 back to 100, minus the 30 charge");
  assert.equal(r.charged, 30);
  const lic = (await call("license_get", { hash: H })).license;
  assert.equal(lic.credits, 70);
  assert.equal(lic.totalSpent, 30);
  assert.equal(lic.heldCredits || 0, 0);
});

test("failed upstream releases the hold (credit comes back)", async () => {
  const { call } = makeStore();
  await call("license_grant", { hash: H, credits: 5 });
  await call("license_hold", { hash: H });
  const r = await call("license_unhold", { hash: H });
  assert.equal(r.ok, true);
  assert.equal(r.released, 1);
  const lic = (await call("license_get", { hash: H })).license;
  assert.equal(lic.credits, 5);
  assert.equal(lic.heldCredits, 0);
});

test("unlimited license: hold is a no-op and never blocks", async () => {
  const { call } = makeStore();
  await call("license_grant", { hash: H, credits: 0, unlimited: true });
  const r = await call("license_hold", { hash: H });
  assert.equal(r.ok, true);
  assert.equal(r.held, 0);
  assert.equal(r.unlimited, true);
});

test("admin brute force: wrong-token attempts are locked out after 30", async () => {
  const { env } = makeStore();
  const fullEnv = { ...env, ADMIN_TOKEN: "s3cret-admin-token-xyz" };
  const req = (tok) =>
    new Request("https://worker.test/api/admin/login", {
      method: "POST",
      headers: { authorization: `Bearer ${tok}`, "cf-connecting-ip": "9.9.9.9" },
    });
  for (let i = 0; i < 30; i++) {
    const res = await worker.fetch(req("wrong-" + i), fullEnv);
    assert.equal(res.status, 403, "failure #" + (i + 1));
  }
  // 31st attempt is rejected BEFORE the token is even compared — even a valid one.
  const locked = await worker.fetch(req("s3cret-admin-token-xyz"), fullEnv);
  assert.equal(locked.status, 429);
  // A different client IP is unaffected.
  const other = new Request("https://worker.test/api/admin/login", {
    method: "POST",
    headers: { authorization: "Bearer s3cret-admin-token-xyz", "cf-connecting-ip": "8.8.8.8" },
  });
  assert.equal((await worker.fetch(other, fullEnv)).status, 200);
});

test("upstream body read failure releases the reserved credit (money path)", async () => {
  const { call, env } = makeStore();
  const key = "ytk_" + "ab12cd34ef".repeat(4);
  const hash = await sha256Hex(key);
  await call("license_grant", { hash, credits: 1 });
  const chatEnv = {
    ...env,
    OPENCODE_API_KEY: "oc-test",
    OPENCODE_BASE: "https://opencode.test/v1/chat/completions",
    ALLOWED_MODELS: "deepseek-v4.1-flash",
    DEFAULT_MODEL: "deepseek-v4.1-flash",
  };
  const orig = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(new ReadableStream({ start(c) { c.error(new Error("socket aborted")); } }), { status: 200 });
  try {
    const res = await worker.fetch(
      new Request("https://worker.test/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ model: "deepseek-v4.1-flash", messages: [{ role: "user", content: "hi" }] }),
      }),
      chatEnv
    );
    assert.equal(res.status, 502);
  } finally {
    globalThis.fetch = orig;
  }
  const lic = (await call("license_get", { hash })).license;
  assert.equal(lic.credits, 1, "credit must come back when the upstream body fails");
  assert.equal(lic.heldCredits || 0, 0);
});

test("resend: identical response for a buyer email and an unknown email", async () => {
  const { call, env } = makeStore();
  const fullEnv = { ...env, RESEND_API_KEY: "re_test", LICENSE_ENC_KEY: "unit-test-license-enc-key-123456" };
  const key = "ytk_testlicensekey_for_uniformity_0123456789abcdef";
  const enc = await encryptLicense(fullEnv, key);
  const email = "buyer@example.com";
  const emailHash = await sha256Hex(email);
  const created = await call("order_create", {
    order: {
      id: "ord_uniformity_test_0001",
      status: "pending",
      plan: "k1000",
      amount: 1000,
      currency: "KRW",
      credits: 1000,
      licenseHash: await sha256Hex(key),
      licenseEnc: enc,
      email,
      emailHash,
      paidAt: Date.now(),
      createdAt: Date.now(),
    },
  });
  assert.equal(created.ok, true);
  // order_pay keeps the eml:<hash> index the resend endpoint reads.
  await call("order_pay", { id: "ord_uniformity_test_0001", paidAmount: 1000, providerRef: "uniq-ref-1" });

  const mails = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    mails.push({ url: String(url), init });
    return new Response(JSON.stringify({ id: "mail-1" }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const post = (em, ip) =>
      worker.fetch(
        new Request("https://worker.test/api/key/resend", {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": ip },
          body: JSON.stringify({ email: em, lang: "ko" }),
        }),
        fullEnv
      );
    const known = await post(email, "1.1.1.1");
    const unknown = await post("nobody@example.com", "2.2.2.2");
    const knownBody = await known.json();
    const unknownBody = await unknown.json();
    assert.equal(known.status, unknown.status, "status must not differ");
    assert.equal(knownBody.sent, true);
    assert.equal(unknownBody.sent, true);
    assert.deepEqual(knownBody, unknownBody, "response body must be identical (no found/count oracle)");
    assert.equal(mails.length, 1, "mail only goes to the address that has an order");
  } finally {
    globalThis.fetch = orig;
  }
});
