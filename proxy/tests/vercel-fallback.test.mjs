import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const TOKEN = "devtoken-0123456789abcdef";
const OPENCODE_URL = "https://opencode.test/v1/chat/completions";
const GATEWAY_URL = "https://ai-gateway.vercel.sh/v1/chat/completions";

function makeEnv(over = {}) {
  return {
    ENABLE_DEV_TOKEN: "1",
    DEV_TEST_TOKEN: TOKEN,
    REQUIRED_UA: "AIJaumak-Android",
    OPENCODE_API_KEY: "oc-test-key",
    OPENCODE_BASE: OPENCODE_URL,
    VERCEL_AI_GATEWAY_KEY: "vgw-test-key",
    MAX_BODY_CHARS: "20000",
    ALLOWED_MODELS: "deepseek-v4.1-flash",
    DEFAULT_MODEL: "deepseek-v4.1-flash",
    RATE_LIMITER: {
      idFromName: () => "id",
      get: () => ({
        fetch: async () => new Response(JSON.stringify({ ok: true, lease: "L1" }), { headers: { "content-type": "application/json" } }),
      }),
    },
    ...over,
  };
}

function chatReq(body = { model: "deepseek-v4.1-flash", messages: [{ role: "user", content: "hi" }] }) {
  return new Request("https://worker.test/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${TOKEN}`,
      "user-agent": "AIJaumak-Android/2.0",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

const jsonRes = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
const okBody = (text) => JSON.stringify({ choices: [{ message: { content: text } }], usage: { total_tokens: 10 } });

async function withFetch(handler, fn) {
  const orig = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    return await fn();
  } finally {
    globalThis.fetch = orig;
  }
}

test("fallback: OpenCode 429 -> Vercel AI Gateway로 재시도, 200 그대로 반환", async () => {
  const calls = [];
  const env = makeEnv();
  const res = await withFetch(
    async (url, init) => {
      calls.push({ url: String(url), init });
      if (String(url).startsWith("https://opencode.test")) return jsonRes(429, { error: "quota" });
      return jsonRes(200, JSON.parse(okBody("from-gateway")));
    },
    () => worker.fetch(chatReq(), env)
  );
  assert.equal(res.status, 200);
  assert.equal(await res.text(), okBody("from-gateway"));
  assert.equal(calls.length, 2, "opencode 1회 + gateway 1회");
  assert.equal(calls[0].url, OPENCODE_URL);
  assert.equal(calls[1].url, GATEWAY_URL);
  assert.equal(calls[1].init.headers.authorization, "Bearer vgw-test-key");
  const gb = JSON.parse(calls[1].init.body);
  assert.equal(gb.model, "deepseek/deepseek-v4.1-flash");
  assert.deepEqual(gb.messages, [{ role: "user", content: "hi" }]);
});

test("fallback: OpenCode 402(한도 소진)도 게이트웨이로 폴백", async () => {
  const calls = [];
  await withFetch(
    async (url) => {
      calls.push(String(url));
      if (String(url).startsWith("https://opencode.test")) return jsonRes(402, { error: "payment" });
      return jsonRes(200, JSON.parse(okBody("fb402")));
    },
    async () => {
      const res = await worker.fetch(chatReq(), makeEnv());
      assert.equal(res.status, 200);
    }
  );
  assert.equal(calls.length, 2);
  assert.equal(calls[1], GATEWAY_URL);
});

test("fallback 없음: OpenCode 500은 그대로 502 (게이트웨이 호출 안 함)", async () => {
  const calls = [];
  await withFetch(
    async (url) => {
      calls.push(String(url));
      return jsonRes(500, { error: "boom" });
    },
    async () => {
      const res = await worker.fetch(chatReq(), makeEnv());
      assert.equal(res.status, 502);
    }
  );
  assert.equal(calls.length, 1);
});

test("fallback 비활성: VERCEL_AI_GATEWAY_KEY 없으면 기존처럼 429", async () => {
  const calls = [];
  await withFetch(
    async (url) => {
      calls.push(String(url));
      return jsonRes(429, { error: "quota" });
    },
    async () => {
      const res = await worker.fetch(chatReq(), makeEnv({ VERCEL_AI_GATEWAY_KEY: "" }));
      assert.equal(res.status, 429);
    }
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0], OPENCODE_URL);
});

test("fallback 실패: 게이트웨이도 5xx면 원래 429 반환", async () => {
  await withFetch(
    async (url) => {
      if (String(url).startsWith("https://opencode.test")) return jsonRes(429, { error: "quota" });
      return jsonRes(503, { error: "gateway down" });
    },
    async () => {
      const res = await worker.fetch(chatReq(), makeEnv());
      assert.equal(res.status, 429);
    }
  );
});

test("health: vercelKeyConfigured 노출", async () => {
  const withKey = await worker.fetch(new Request("https://worker.test/health"), makeEnv());
  const a = await withKey.json();
  assert.equal(a.vercelKeyConfigured, true);
  assert.equal(a.opencodeKeyConfigured, true);

  const noKey = await worker.fetch(new Request("https://worker.test/health"), makeEnv({ VERCEL_AI_GATEWAY_KEY: "" }));
  const b = await noKey.json();
  assert.equal(b.vercelKeyConfigured, false);
});
