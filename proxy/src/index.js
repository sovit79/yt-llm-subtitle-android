// License-gated LLM proxy for the AI 자막 리번역 Android app.
// The OpenCode API key stays on the server (worker secret OPENCODE_API_KEY);
// clients authenticate with their Google Play purchase token.

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function cors(resp) {
  const h = new Headers(resp.headers);
  h.set("access-control-allow-origin", "*");
  h.set("access-control-allow-headers", "authorization, content-type");
  h.set("access-control-allow-methods", "GET, POST, OPTIONS");
  return new Response(resp.body, { status: resp.status, headers: h });
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function b64url(bytes) {
  let bin = "";
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64urlStr(s) {
  return b64url(new TextEncoder().encode(s));
}

// ---------------------------------------------------------------------------
// Rate limiter (Durable Object): per license-token daily request/char budget
// + short-window concurrency guard.
// ---------------------------------------------------------------------------
export class RateLimiter {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(req) {
    const url = new URL(req.url);
    const now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10);
    let d = (await this.state.storage.get("d")) || { day, req: 0, chars: 0, active: [] };
    if (d.day !== day) d = { day, req: 0, chars: 0, active: [] };
    // Slots are leases {t, id}: the caller releases them when its upstream call finishes.
    // The 90s expiry only reclaims slots from crashed/aborted requests.
    d.active = d.active
      .map((a) => (a && typeof a === "object" ? a : { t: a, id: "" }))
      .filter((a) => now - a.t < 90000);
    const limReq = parseInt(this.env.DAILY_REQUESTS || "800", 10);
    const limChars = parseInt(this.env.DAILY_CHARS || "1800000", 10);
    const limConc = parseInt(this.env.MAX_CONCURRENT || "5", 10);
    if (url.pathname === "/acquire") {
      const chars = Math.min(parseInt(url.searchParams.get("chars") || "0", 10) || 0, limChars);
      if (d.req + 1 > limReq) return json({ ok: false, reason: "daily_requests" });
      if (d.chars + chars > limChars) return json({ ok: false, reason: "daily_chars" });
      if (d.active.length >= limConc) return json({ ok: false, reason: "concurrency" });
      d.req += 1;
      d.chars += chars;
      const lease = crypto.randomUUID();
      d.active.push({ t: now, id: lease });
      await this.state.storage.put("d", d);
      return json({ ok: true, reqLeft: limReq - d.req, lease });
    }
    if (url.pathname === "/release") {
      const lease = url.searchParams.get("lease") || "";
      if (lease) {
        d.active = d.active.filter((a) => a.id !== lease);
        await this.state.storage.put("d", d);
      }
      return json({ ok: true });
    }
    return json({ ok: true });
  }
}

// ---------------------------------------------------------------------------
// Google Play subscription verification
// ---------------------------------------------------------------------------
let cachedGoogleToken = { token: null, exp: 0 };

async function googleAccessToken(env) {
  if (cachedGoogleToken.token && cachedGoogleToken.exp > Date.now() + 60_000) return cachedGoogleToken.token;
  const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const now = Math.floor(Date.now() / 1000);
  const header = b64urlStr(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64urlStr(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/androidpublisher",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  );
  const signingInput = `${header}.${claim}`;
  const pem = sa.private_key.replace(/\\n/g, "\n");
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput));
  const jwt = `${signingInput}.${b64url(sig)}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error("google_token_failed");
  cachedGoogleToken = { token: data.access_token, exp: Date.now() + (data.expires_in || 3600) * 1000 };
  return data.access_token;
}

function evaluateSubscription(sub) {
  const state = sub.subscriptionState;
  const lines = sub.lineItems || [];
  let expiry = 0;
  for (const li of lines) {
    const t = Date.parse(li.expiryTime || "");
    if (Number.isFinite(t) && t > expiry) expiry = t;
  }
  const now = Date.now();
  let active = false;
  if (state === "SUBSCRIPTION_STATE_ACTIVE" || state === "SUBSCRIPTION_STATE_IN_GRACE_PERIOD") active = true;
  if (state === "SUBSCRIPTION_STATE_CANCELED" && expiry > now) active = true;
  const productId = lines[0]?.productId || sub.productId || "";
  return {
    active,
    state,
    productId,
    expiresAt: expiry ? new Date(expiry).toISOString() : null,
    latestOrderId: sub.latestOrderId || null,
  };
}

async function verifyPlayToken(token, env) {
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON) return { active: false, error: "play_verification_not_configured" };
  const access = await googleAccessToken(env);
  const pkg = env.PACKAGE_NAME || "com.sovit.ytllmsubtitle";
  const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(pkg)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(token)}`;
  const res = await fetch(url, { headers: { authorization: `Bearer ${access}` } });
  if (res.status === 404 || res.status === 400) return { active: false, state: "NOT_FOUND" };
  if (!res.ok) throw new Error(`play_verify_failed_${res.status}`);
  return evaluateSubscription(await res.json());
}

async function verifyLicense(token, env) {
  if (!token || token.length < 16 || token.length > 4096) return { active: false, error: "invalid_token" };
  if (env.ENABLE_DEV_TOKEN === "1" && env.DEV_TEST_TOKEN && token === env.DEV_TEST_TOKEN) {
    return { active: true, state: "DEV_TEST", productId: "dev", expiresAt: null };
  }
  const cacheKey = `https://license-cache.internal/${await sha256Hex(token)}`;
  const cache = caches.default;
  try {
    const hit = await cache.match(cacheKey);
    if (hit) return await hit.json();
  } catch (_) {}
  let result;
  try {
    result = await verifyPlayToken(token, env);
  } catch (e) {
    console.error("verify_error", String((e && e.message) || e));
    return { active: false, error: "verification_unavailable" };
  }
  try {
    const ttl = result.active ? 600 : 60;
    await cache.put(cacheKey, new Response(JSON.stringify(result), { headers: { "content-type": "application/json", "cache-control": `max-age=${ttl}` } }));
  } catch (_) {}
  return result;
}

function bearer(req) {
  const h = req.headers.get("authorization") || "";
  const m = h.match(/^Bearer\s+([^\s]+)$/i);
  return m ? m[1] : "";
}

function validMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 8) return false;
  for (const m of messages) {
    if (!m || typeof m.content !== "string") return false;
    if (!["system", "user", "assistant"].includes(m.role)) return false;
    if (m.content.length > 60000) return false;
  }
  return true;
}

async function handleChat(req, env) {
  const token = bearer(req);
  if (!token) return json({ error: { message: "인증이 필요합니다." } }, 401);
  const lic = await verifyLicense(token, env);
  if (!lic.active) {
    return json({ error: { message: "구독이 활성화되어 있지 않습니다. 앱에서 구독 상태를 확인하세요.", code: "subscription_inactive" } }, 402);
  }
  if (!env.OPENCODE_API_KEY) return json({ error: { message: "서버 설정 오류" } }, 503);

  const raw = await req.text();
  const maxChars = parseInt(env.MAX_BODY_CHARS || "120000", 10);
  if (raw.length > maxChars) return json({ error: { message: "요청이 너무 큽니다." } }, 413);
  let body;
  try { body = JSON.parse(raw); } catch (_) { return json({ error: { message: "잘못된 요청" } }, 400); }
  if (!validMessages(body.messages)) return json({ error: { message: "잘못된 요청" } }, 400);

  const userChars = body.messages.reduce((n, m) => n + m.content.length, 0);

  // per-license budget + concurrency
  let limiterStub = null;
  let lease = null;
  try {
    const id = env.RATE_LIMITER.idFromName(await sha256Hex(token));
    const stub = env.RATE_LIMITER.get(id);
    const r = await stub.fetch(`https://do/acquire?chars=${userChars}`);
    const q = await r.json();
    if (!q.ok) {
      const msg = q.reason === "concurrency"
        ? "동시 번역 요청이 많습니다. 잠시 후 저절로 이어집니다."
        : "오늘 번역 한도를 모두 사용했습니다. 내일 다시 이어집니다.";
      return json({ error: { message: msg, code: q.reason } }, 429);
    }
    limiterStub = stub;
    lease = q.lease || null;
  } catch (_) { /* limiter failure should not block paying users */ }

  const releaseLease = async () => {
    if (!limiterStub || !lease) return;
    try { await limiterStub.fetch(`https://do/release?lease=${encodeURIComponent(lease)}`); } catch (_) {}
  };

  const allowed = (env.ALLOWED_MODELS || env.DEFAULT_MODEL || "deepseek-v4.1-flash").split(",").map((s) => s.trim()).filter(Boolean);
  const model = allowed.includes(body.model) ? body.model : (env.DEFAULT_MODEL || allowed[0]);
  const forward = {
    model,
    messages: body.messages.map((m) => ({ role: m.role, content: m.content })),
    temperature: Math.min(1, Math.max(0, typeof body.temperature === "number" ? body.temperature : 0.2)),
    stream: false,
    max_tokens: Math.min(Number(body.max_tokens) || 4096, 8192),
  };
  if (body.reasoning_effort === "none") forward.reasoning_effort = "none";

  let upstream;
  try {
    upstream = await fetch(env.OPENCODE_BASE || "https://opencode.ai/inference/go/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env.OPENCODE_API_KEY}`,
        "x-opencode-session": "ses_" + crypto.randomUUID().replace(/-/g, "").slice(0, 16),
      },
      body: JSON.stringify(forward),
    });
  } catch (_) {
    await releaseLease();
    return json({ error: { message: "번역 서버에 연결하지 못했습니다." } }, 502);
  }
  await releaseLease();
  const text = await upstream.text();
  try {
    const u = JSON.parse(text).usage || {};
    console.log(JSON.stringify({ evt: "chat", lic: lic.state, model, status: upstream.status, in: u.prompt_tokens || 0, out: u.completion_tokens || 0, token: (await sha256Hex(token)).slice(0, 8) }));
  } catch (_) {}
  if (!upstream.ok) {
    // Never leak provider error bodies / details to clients.
    const code = upstream.status === 429 ? 429 : (upstream.status === 402 ? 402 : 502);
    return json({ error: { message: code === 429 ? "번역 서버가 붐빕니다. 잠시 후 다시 시도됩니다." : "번역 서버 오류" } }, code);
  }
  return new Response(text, { status: 200, headers: JSON_HEADERS });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return cors(new Response(null, { status: 204 }));
    try {
      if (url.pathname === "/health") {
        return cors(json({
          ok: true,
          opencodeKeyConfigured: !!env.OPENCODE_API_KEY,
          playConfigured: !!env.GOOGLE_SERVICE_ACCOUNT_JSON,
          devTokenEnabled: env.ENABLE_DEV_TOKEN === "1",
        }));
      }
      if (req.method === "POST" && url.pathname === "/api/license/activate") {
        // Only the official app may probe licenses (keeps scanners from using this as an oracle).
        const ua = req.headers.get("user-agent") || "";
        if (env.REQUIRED_UA && !ua.startsWith(env.REQUIRED_UA)) return cors(json({ error: "forbidden" }, 403));
        const body = await req.json().catch(() => ({}));
        const token = String(body.purchaseToken || body.token || "");
        const lic = await verifyLicense(token, env);
        return cors(json(lic, lic.active ? 200 : 402));
      }
      if (req.method === "POST" && (url.pathname === "/v1/chat/completions" || url.pathname === "/chat/completions")) {
        const ua = req.headers.get("user-agent") || "";
        if (env.REQUIRED_UA && !ua.startsWith(env.REQUIRED_UA)) return cors(json({ error: { message: "forbidden" } }, 403));
        return cors(await handleChat(req, env));
      }
      return cors(json({ error: "not_found" }, 404));
    } catch (e) {
      console.error("proxy_error", String(e && e.message || e));
      return cors(json({ error: { message: "서버 오류" } }, 500));
    }
  },
};
