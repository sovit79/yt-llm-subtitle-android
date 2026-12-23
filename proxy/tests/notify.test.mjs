import test from "node:test";
import assert from "node:assert/strict";
import { saleAlertText, notifySale } from "../src/notify.js";

test("saleAlertText formats payapp KRW", () => {
  const t = saleAlertText({ provider: "payapp", amount: 3000, credits: 3200, plan: "k3000", orderId: "ord1234567890", ref: "123456789" });
  assert.match(t, /결제 완료 · 페이앱/);
  assert.match(t, /₩3,000 → 3,200크레딧 \(k3000\)/);
  assert.match(t, /주문 ord12345 · ref 123456789/);
});

test("saleAlertText formats paypal USD", () => {
  const t = saleAlertText({ provider: "paypal", amount: 5, credits: 6000, plan: "u5", orderId: "abcdefghijk", ref: "TXN-1" });
  assert.match(t, /결제 완료 · PayPal/);
  assert.match(t, /\$5\.00 → 6,000크레딧 \(u5\)/);
  assert.match(t, /주문 abcdefgh · ref TXN-1/);
});

test("notifySale skips without env and does not call fetch", async () => {
  const orig = globalThis.fetch;
  let called = 0;
  globalThis.fetch = async () => { called++; return { ok: true, status: 200 }; };
  try {
    assert.deepEqual(await notifySale({}, {}), { ok: false, skipped: true });
    assert.deepEqual(await notifySale({ SALE_TG_TOKEN: "x" }, {}), { ok: false, skipped: true });
    assert.equal(called, 0);
  } finally { globalThis.fetch = orig; }
});

test("notifySale posts sendMessage to Telegram", async () => {
  const orig = globalThis.fetch;
  let got = null;
  globalThis.fetch = async (url, init) => { got = { url: String(url), init }; return { ok: true, status: 200 }; };
  try {
    const r = await notifySale({ SALE_TG_TOKEN: "123:abc", SALE_TG_CHAT: "7310336211" },
      { provider: "payapp", amount: 10000, credits: 12000, plan: "k10000", orderId: "abc12345", ref: "9" });
    assert.equal(r.ok, true);
    assert.match(got.url, /api\.telegram\.org\/bot123:abc\/sendMessage$/);
    const body = JSON.parse(got.init.body);
    assert.equal(body.chat_id, "7310336211");
    assert.match(body.text, /₩10,000 → 12,000크레딧/);
    assert.equal(got.init.method, "POST");
  } finally { globalThis.fetch = orig; }
});

test("notifySale never throws on HTTP failure or network error", async () => {
  const orig = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ ok: false, status: 500 });
    assert.deepEqual(await notifySale({ SALE_TG_TOKEN: "t", SALE_TG_CHAT: "c" }, { provider: "paypal", amount: 5, credits: 1 }), { ok: false });
    globalThis.fetch = async () => { throw new Error("boom"); };
    assert.deepEqual(await notifySale({ SALE_TG_TOKEN: "t", SALE_TG_CHAT: "c" }, { provider: "paypal", amount: 5, credits: 1 }), { ok: false });
  } finally { globalThis.fetch = orig; }
});
