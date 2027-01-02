import assert from 'node:assert';
import { Store } from './src/store.js';
import { adminHtml, adminJs } from './src/admin.js';
import { normalizeUpstreamBase } from './src/index.js';

const data = new Map();
const state = { storage: {
  async get(k) { return data.get(k); },
  async put(k, v) { data.set(k, v); },
  async delete(k) { data.delete(k); },
  async list({ prefix }) {
    const m = new Map();
    for (const [k, v] of data) if (k.startsWith(prefix)) m.set(k, v);
    return m;
  },
} };
const store = new Store(state, {});
async function op(name, payload) {
  const r = await store.fetch(new Request('https://store/' + name, {
    method: 'POST', body: JSON.stringify(payload || {}),
  }));
  return r.json();
}

const hash = 'a'.repeat(64);
// unlimited grant + charge does not deduct
let r = await op('license_grant', { hash, credits: 0, unlimited: true, keyEnc: 'enc', note: 'admin unlimited' });
assert.equal(r.ok, true); assert.equal(r.license.unlimited, true);
r = await op('license_charge', { hash, credits: 50, tokens: 1000 });
assert.equal(r.charged, 0); assert.equal(r.unlimited, true); assert.equal(r.credits, 0);
r = await op('unlimited_get', {});
assert.equal(r.license.hash, hash); assert.equal(r.license.usageCount, 1); assert.equal(r.license.tokens, 1000);

// normal license still deducts
const hash2 = 'b'.repeat(64);
await op('license_grant', { hash: hash2, credits: 100 });
r = await op('license_charge', { hash: hash2, credits: 30, tokens: 500 });
assert.equal(r.charged, 30); assert.equal(r.credits, 70);

// usage log + pagination
for (let i = 0; i < 25; i++) {
  await op('usage_log', { hash, unlimited: true, model: 'm' + i, tokens: i, charge: 0, chars: 10, ip: '1.2.3.4', country: 'KR', ua: 'Chrome', src: 'browser' });
}
r = await op('usage_list', { limit: 20, offset: 0 });
assert.equal(r.total, 25); assert.equal(r.usage.length, 20);
r = await op('usage_list', { limit: 20, offset: 20 });
assert.equal(r.usage.length, 5);
r = await op('usage_list', { limit: 20, offset: 0, hash: hash2 });
assert.equal(r.total, 0);

// orders pagination + status filter + delete
for (let i = 0; i < 25; i++) {
  await op('order_create', { order: {
    id: 'order_' + String(i).padStart(12, '0'), status: i % 5 === 0 ? 'paid' : 'pending',
    email: 'a@b.c', emailHash: 'c'.repeat(64), plan: 'k1000', amount: 1000, currency: 'KRW',
    credits: 1000, licenseHash: hash2, createdAt: 1000 + i,
  } });
}
r = await op('order_list', { limit: 20, offset: 0 });
assert.equal(r.total, 25); assert.equal(r.orders.length, 20);
assert.equal(r.orders[0].createdAt, 1024);
r = await op('order_list', { limit: 20, offset: 20 });
assert.equal(r.orders.length, 5);
r = await op('order_list', { limit: 20, offset: 0, status: 'paid' });
assert.equal(r.total, 5);
const delId = 'order_' + String(24).padStart(12, '0');
r = await op('order_delete', { id: delId });
assert.equal(r.ok, true);
r = await op('order_list', { limit: 20, offset: 0 });
assert.equal(r.total, 24);
r = await op('order_delete', { id: delId });
assert.equal(r.ok, false);

// admin AI upstream settings: two slots + active toggle, blank key keeps
r = await op('settings_get', {});
assert.equal(r.ok, true); assert.equal(r.settings, null);
r = await op('settings_set', { server: 'amr', baseUrl: 'https://amr-link.open-design.ai/v1/chat/completions', model: 'deepseek-v4.1-flash-1214', apiKeyEnc: { iv: 'iv1', ct: 'ct1' } });
assert.equal(r.ok, true); assert.equal(r.settings.active, 'amr');
assert.equal(r.settings.servers.amr.model, 'deepseek-v4.1-flash-1214');
r = await op('settings_set', { server: 'amr', model: 'deepseek-v4.1-flash-eco' });
assert.equal(r.settings.servers.amr.model, 'deepseek-v4.1-flash-eco');
assert.equal(r.settings.servers.amr.apiKeyEnc.ct, 'ct1'); // blank key keeps stored key
assert.equal(r.settings.servers.amr.baseUrl, 'https://amr-link.open-design.ai/v1/chat/completions');
// gemini slot saved separately, switching does not lose the amr slot
r = await op('settings_set', { server: 'gemini', baseUrl: 'https://gemini.salesconquest.online/openai/v1/chat/completions', model: 'gemini-auto', apiKeyEnc: { iv: 'iv2', ct: 'ct2' }, active: 'gemini' });
assert.equal(r.settings.active, 'gemini');
assert.equal(r.settings.servers.gemini.apiKeyEnc.ct, 'ct2');
assert.equal(r.settings.servers.amr.apiKeyEnc.ct, 'ct1');
r = await op('settings_set', { active: 'amr' });
assert.equal(r.settings.active, 'amr');
assert.equal(r.settings.servers.gemini.model, 'gemini-auto');
// legacy flat record migrates into its slot
data.set('ai:settings', { baseUrl: 'https://amr-link.open-design.ai/v1/chat/completions', model: 'deepseek-v4.1-flash-eco', apiKeyEnc: { iv: 'iv9', ct: 'ct9' }, updatedAt: 1 });
r = await op('settings_get', {});
assert.equal(r.settings.active, 'amr');
assert.equal(r.settings.servers.amr.apiKeyEnc.ct, 'ct9');
assert.deepEqual(r.settings.servers.gemini, {});
r = await op('settings_set', { reset: true });
assert.equal(r.settings, null);
r = await op('settings_get', {});
assert.equal(r.settings, null);

// base URL normalization
assert.equal(normalizeUpstreamBase('https://amr-link.open-design.ai/v1'), 'https://amr-link.open-design.ai/v1/chat/completions');
assert.equal(normalizeUpstreamBase('https://amr-link.open-design.ai/v1/'), 'https://amr-link.open-design.ai/v1/chat/completions');
assert.equal(normalizeUpstreamBase('https://api.example.com/v1/chat/completions'), 'https://api.example.com/v1/chat/completions');
assert.equal(normalizeUpstreamBase('http://api.example.com/v1'), '');
assert.equal(normalizeUpstreamBase('not a url'), '');
assert.equal(normalizeUpstreamBase(''), '');

// admin page pieces
const html = adminHtml(); const js = adminJs();
for (const needle of ['무한사용 키', '사용내역', 'ordersPrev', 'usagePrev', '주문 목록', 'AI 서버', 'data-ai-server', 'aiActivateBtn', 'aiBase', 'aiModel', 'aiKey', '연결 테스트']) assert.ok(html.includes(needle), needle);
for (const needle of ['order_delete', 'unlimited', 'usage', 'loadOrders', 'loadUsage', '삭제', 'settings_get', 'settings_set', 'settings_test', 'loadAiSettings']) assert.ok(js.includes(needle), needle);
new Function(js); // syntax check

console.log('ALL PROXY LOCAL TESTS PASSED');
