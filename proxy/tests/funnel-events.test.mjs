import test from "node:test";
import assert from "node:assert/strict";
import worker, { Store } from "../src/index.js";
import { FUNNEL_EVENTS } from "../src/store.js";
import { buyJs } from "../src/buy.js";

// In-memory Durable Object storage so the worker + Store run the real path.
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

function makeEnv(over = {}) {
  const state = fakeState();
  const store = new Store(state, {});
  return {
    ADMIN_TOKEN: "adm-test-token",
    STORE: {
      idFromName: () => "main",
      get: () => ({
        fetch: async (url, init) => {
          const op = String(url).replace("https://store/", "");
          return store.fetch(new Request("https://store/" + op, { method: "POST", body: (init && init.body) || "{}" }));
        },
      }),
    },
    ...over,
  };
}

const beacon = (q) => new Request("https://worker.test/health?" + q, { method: "GET" });
const admin = (action, token = "adm-test-token") =>
  new Request("https://worker.test/api/admin/" + action, {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: "{}",
  });

test("funnel: 5개 비콘 모두 /health?ev= 로 들어와 카운터에 저장된다", async () => {
  const env = makeEnv();
  for (const ev of FUNNEL_EVENTS) {
    const res = await worker.fetch(beacon("ev=" + ev + "&plan=k1000&lang=ko"), env);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  }
  const f = await (await worker.fetch(admin("funnel"), env)).json();
  assert.equal(f.ok, true);
  for (const ev of FUNNEL_EVENTS) assert.equal(f.funnel.counts[ev], 1, ev);
  assert.equal(f.funnel.total, 5);
  assert.equal(f.funnel.byPlan["plan_select|k1000"], 1);
  const day = new Date().toISOString().slice(0, 10);
  assert.equal(f.funnel.byDay[day].checkout_err, 1);
  assert.ok(f.funnel.lastAt > 0);
});

test("funnel: 모르는 이벤트·빈 값은 저장하지 않는다", async () => {
  const env = makeEnv();
  assert.equal((await worker.fetch(beacon("ev=evil_event"), env)).status, 200);
  assert.equal((await worker.fetch(beacon("ev="), env)).status, 200);
  const f = await (await worker.fetch(admin("funnel"), env)).json();
  assert.equal(f.funnel.total, 0);
  assert.deepEqual(f.funnel.counts, {});
});

test("funnel: 조회는 admin 토큰 없이 403, 있으면 ok", async () => {
  const env = makeEnv();
  const no = await worker.fetch(admin("funnel", "wrong"), env);
  assert.equal(no.status, 403);
  const ok = await worker.fetch(admin("funnel"), env);
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).ok, true);
});

test("funnel: /health?ev= 응답은 전체 설정을 싣지 않는다(작은 200)", async () => {
  const env = makeEnv({ OPENCODE_API_KEY: "x", PAYAPP_USERID: "u" });
  const body = await (await worker.fetch(beacon("ev=plan_select&plan=none&lang=ko"), env)).json();
  assert.deepEqual(Object.keys(body), ["ok"]);
  const full = await (await worker.fetch(new Request("https://worker.test/health"), env)).json();
  assert.equal(full.ok, true);
  assert.equal(full.opencodeKeyConfigured, true);
});

test("funnel: buy.js 출력에 bump 정의는 1개, 5개 이벤트 호출은 모두 남아 있다", async () => {
  const js = buyJs("ko");
  assert.equal((js.match(/function bump\(/g) || []).length, 1, "중복 bump 정의 제거");
  for (const ev of FUNNEL_EVENTS) assert.ok(js.includes('bump("' + ev + '")'), ev);
  assert.ok(js.includes("/health?ev="));
});
