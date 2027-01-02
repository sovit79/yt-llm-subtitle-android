// LLM proxy for the AI 자막 리번역 Android app and Chrome extension.
//   - Android: Google Play purchase token (subscription) -> OpenCode Go upstream
//   - Chrome extension: prepaid license key (ytk_...) with a credit ledger
//   - KRW top-ups via PayApp (payrequest v2 + feedbackurl), USD via PayPal (Buy Now + IPN)
// The upstream API key stays on the server (worker secret OPENCODE_API_KEY).

import { Store, storeCall, FUNNEL_EVENTS } from "./store.js";
import { buyCss, buyHtml, buyJs } from "./buy.js";
import { adminCss, adminHtml, adminJs } from "./admin.js";
import { detectLocale, normalizeLocale, buyStrings, format } from "./i18n.js";
import {
  PLANS, GOODNAME, publicBase, LICENSE_RE, ORDER_RE, resolvePlan,
  sha256Hex, newOrderId, newLicenseKey, ctEq, encryptLicense, decryptLicense,
  payappCreatePayment, payappVerifyFeedback, paypalPayUrl, paypalEmail,
  paypalVerifyIpn, parseForm, normalizeEmail, maskEmail,
} from "./payments.js";
import { notifySale } from "./notify.js";
import { sendKeyMail, emailConfigured } from "./mail.js";

export { Store };

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const HTML_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "content-security-policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; form-action 'self' https://www.paypal.com https://www.payapp.kr https://payapp.kr; base-uri 'none'; frame-ancestors 'none'",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function text(body, status = 200, type = "text/plain; charset=utf-8", extra = {}) {
  return new Response(body, { status, headers: { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra } });
}

function cors(resp) {
  const h = new Headers(resp.headers);
  h.set("access-control-allow-origin", "*");
  h.set("access-control-allow-headers", "authorization, content-type");
  h.set("access-control-allow-methods", "GET, POST, OPTIONS");
  return new Response(resp.body, { status: resp.status, headers: h });
}

function clientIp(req) {
  return req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "0.0.0.0";
}

async function readBodyLimited(req, limit) {
  const raw = await req.text();
  if (raw.length > limit) return { tooBig: true, raw: "" };
  return { tooBig: false, raw };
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
      const qReq = parseInt(url.searchParams.get("req") || "", 10);
      const qChars = parseInt(url.searchParams.get("charsLimit") || "", 10);
      const qConc = parseInt(url.searchParams.get("conc") || "", 10);
      const effReq = Math.min(20000, Number.isFinite(qReq) && qReq > 0 ? Math.max(qReq, limReq) : limReq);
      const effChars = Math.min(20_000_000, Number.isFinite(qChars) && qChars > 0 ? Math.max(qChars, limChars) : limChars);
      const effConc = Math.min(12, Number.isFinite(qConc) && qConc > 0 ? Math.max(qConc, limConc) : limConc);
      const chars = Math.min(parseInt(url.searchParams.get("chars") || "0", 10) || 0, effChars);
      if (d.req + 1 > effReq) return json({ ok: false, reason: "daily_requests" });
      if (d.chars + chars > effChars) return json({ ok: false, reason: "daily_chars" });
      if (d.active.length >= effConc) return json({ ok: false, reason: "concurrency" });
      d.req += 1;
      d.chars += chars;
      const lease = crypto.randomUUID();
      d.active.push({ t: now, id: lease });
      await this.state.storage.put("d", d);
      return json({ ok: true, reqLeft: effReq - d.req, lease });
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
// Google Play subscription verification (Android app)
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

function b64url(bytes) {
  let bin = "";
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64urlStr(s) {
  return b64url(new TextEncoder().encode(s));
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
  const pkg = env.PACKAGE_NAME || "kr.yonglong.ytllmsubtitle";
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

// ---------------------------------------------------------------------------
// AI upstream settings (admin-editable; env vars are the fallback/default)
// ---------------------------------------------------------------------------
// Normalize an admin-entered base URL to a chat-completions endpoint:
// "https://host/v1" and "https://host/v1/" become ".../v1/chat/completions";
// a full endpoint URL is kept as-is. Only https is accepted.
export function normalizeUpstreamBase(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  let u;
  try { u = new URL(s); } catch (_) { return ""; }
  if (u.protocol !== "https:") return "";
  let path = u.pathname.replace(/\/+$/, "");
  if (path.endsWith("/v1")) path += "/chat/completions";
  if (!path) path = "/v1/chat/completions";
  return u.origin + path;
}

// The two switchable upstream servers. Defaults fill a slot that was never
// saved; the admin page edits each slot separately and one is active.
const AI_SERVER_DEFAULTS = {
  amr: { label: "AI 서버 (AMR)", baseUrl: "https://amr-link.open-design.ai/v1/chat/completions", model: "deepseek-v4.1-flash-eco" },
  gemini: { label: "Gemini 웹", baseUrl: "https://gemini.salesconquest.online/openai/v1/chat/completions", model: "gemini-auto" },
};

// Effective upstream config: the ACTIVE server slot from admin settings.
// Env vars only back the AMR slot when nothing was ever saved, so a Gemini
// slot without its own key fails loudly instead of sending the AMR key to
// the wrong server. `forced` is true when an admin record exists: the
// admin model then wins over whatever model the client asked for.
async function resolveUpstream(env, wantServer) {
  let saved = null;
  try {
    const r = await storeCall(env, "settings_get", {});
    saved = (r && r.settings) || null;
  } catch (_) {}
  const envBase = env.OPENCODE_BASE || "https://opencode.ai/inference/go/openai/v1/chat/completions";
  const envModel = env.DEFAULT_MODEL || "deepseek-v4.1-flash";
  const active = (saved && saved.active) || "amr";
  const server = AI_SERVER_DEFAULTS[wantServer] ? wantServer : active;
  const slot = (saved && saved.servers && saved.servers[server]) || {};
  const def = AI_SERVER_DEFAULTS[server];
  let apiKey = "";
  let keySource = "";
  if (slot.apiKeyEnc) {
    const dec = await decryptLicense(env, slot.apiKeyEnc).catch(() => "");
    if (dec) { apiKey = dec; keySource = "admin"; }
  }
  if (!apiKey && server === "amr" && !saved) {
    apiKey = env.OPENCODE_API_KEY || "";
    keySource = apiKey ? "env" : "";
  }
  if (!apiKey && server === "gemini") {
    apiKey = env.GEMINI_PROXY_TOKEN || "";
    keySource = apiKey ? "env" : "";
  }
  return {
    server,
    active,
    label: def.label,
    baseUrl: slot.baseUrl || (server === "amr" && !saved ? envBase : def.baseUrl),
    model: slot.model || (server === "amr" && !saved ? envModel : def.model),
    apiKey,
    keySource,
    forced: !!saved,
    source: saved ? "admin" : "env",
    updatedAt: slot.updatedAt || (saved && saved.updatedAt) || 0,
    envBase,
    envModel,
    saved,
  };
}

// Public (key-free) view for the admin page: both slots + which is active.
async function upstreamView(env) {
  const servers = {};
  for (const name of Object.keys(AI_SERVER_DEFAULTS)) {
    const c = await resolveUpstream(env, name);
    servers[name] = {
      label: c.label, baseUrl: c.baseUrl, model: c.model,
      apiKeySet: !!c.apiKey, keySource: c.keySource, updatedAt: c.updatedAt,
    };
  }
  const act = await resolveUpstream(env);
  return {
    active: act.active,
    servers,
    baseUrl: act.baseUrl,
    model: act.model,
    apiKeySet: !!act.apiKey,
    keySource: act.keySource,
    source: act.source,
    updatedAt: act.updatedAt,
    envBaseUrl: act.envBase,
    envModel: act.envModel,
  };
}

// ---------------------------------------------------------------------------
// Chat completions
// ---------------------------------------------------------------------------
async function handleChat(req, env) {
  const token = bearer(req);
  if (!token) return json({ error: { message: "인증이 필요합니다." } }, 401);

  // Malformed ytk_* keys are license failures, not Play tokens — reject before the UA gate.
  if (token.startsWith("ytk_") && !LICENSE_RE.test(token)) {
    return json({ error: { message: "라이선스 키 형식이 올바르지 않습니다.", code: "invalid_license" } }, 401);
  }
  const isLicense = LICENSE_RE.test(token);
  let licState = "";
  let licHash = "";
  let licEmail = "";
  let licUnlimited = false;

  if (isLicense) {
    licHash = await sha256Hex(token);
    const got = await storeCall(env, "license_get", { hash: licHash }).catch(() => null);
    const rec = got && got.license;
    if (!rec || rec.disabled) {
      return json({ error: { message: "라이선스 키를 찾을 수 없습니다. 충전한 키를 확인하세요.", code: "invalid_license" } }, 401);
    }
    if (!rec.unlimited && (rec.credits | 0) < 1) {
      return json(
        {
          error: {
            message: `크레딧이 부족합니다. 충전하기: ${publicBase(env)}/buy`,
            code: "insufficient_credits",
            buyUrl: `${publicBase(env)}/buy`,
          },
        },
        402
      );
    }
    licState = rec.unlimited ? "UNLIMITED" : "CREDIT";
    licEmail = rec.email || "";
    licUnlimited = !!rec.unlimited;
  } else {
    // Android app path — Play purchase token. Keep the UA gate for this path
    // only; the browser extension sends a Chrome UA and authenticates with its key.
    const ua = req.headers.get("user-agent") || "";
    if (env.REQUIRED_UA && !ua.startsWith(env.REQUIRED_UA)) return json({ error: { message: "forbidden" } }, 403);
    if (token.startsWith("ytk_")) {
      // Malformed ytk key (regex failed) -> treat as invalid license, not a Play lookup.
      return json({ error: { message: "라이선스 키 형식이 올바르지 않습니다.", code: "invalid_license" } }, 401);
    }
    const lic = await verifyLicense(token, env);
    if (!lic.active) {
      return json({ error: { message: "구독이 활성화되어 있지 않습니다. 앱에서 구독 상태를 확인하세요.", code: "subscription_inactive" } }, 402);
    }
    licState = lic.state || "PLAY";
  }

  const upstreamCfg = await resolveUpstream(env);
  if (!upstreamCfg.apiKey && !env.VERCEL_AI_GATEWAY_KEY) return json({ error: { message: "서버 설정 오류" } }, 503);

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
    let qs = `chars=${userChars}`;
    if (isLicense) {
      // Browser extension sends up to 6 parallel chunks; give prepaid licenses more room.
      if (licUnlimited) {
        qs += `&conc=16&req=100000&charsLimit=200000000`;
      } else {
        qs += `&conc=${parseInt(env.LICENSE_MAX_CONCURRENT || "8", 10)}&req=${parseInt(env.LICENSE_DAILY_REQUESTS || "3000", 10)}&charsLimit=${parseInt(env.LICENSE_DAILY_CHARS || "6000000", 10)}`;
      }
    }
    const r = await stub.fetch(`https://do/acquire?${qs}`);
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

  // Reserve the first credit before the upstream call (Strix 2027-01 credit
  // race). The DO serializes license_hold, so concurrent requests on a
  // 1-credit license can no longer all pass the pre-check above and be served.
  // A store outage falls through (same fail-open stance as the limiter).
  let heldCredit = false;
  if (isLicense && !licUnlimited) {
    try {
      const h = await storeCall(env, "license_hold", { hash: licHash });
      if (h && h.ok) heldCredit = Number(h.held) === 1;
      else if (h && h.error === "insufficient_credits") {
        await releaseLease();
        return json(
          {
            error: {
              message: `크레딧이 부족합니다. 충전하기: ${publicBase(env)}/buy`,
              code: "insufficient_credits",
              buyUrl: `${publicBase(env)}/buy`,
            },
          },
          402
        );
      }
    } catch (_) {}
  }
  const releaseHold = async () => {
    if (!heldCredit) return;
    heldCredit = false;
    try { await storeCall(env, "license_unhold", { hash: licHash }); } catch (_) {}
  };

  const allowed = (env.ALLOWED_MODELS || env.DEFAULT_MODEL || "deepseek-v4.1-flash").split(",").map((s) => s.trim()).filter(Boolean);
  // Admin-configured upstream: admin model wins. Otherwise the client's
  // model is honored when it is in the env allow-list (old behavior).
  const model = upstreamCfg.forced
    ? upstreamCfg.model
    : (allowed.includes(body.model) ? body.model : (env.DEFAULT_MODEL || allowed[0]));
  const forward = {
    model,
    messages: body.messages.map((m) => ({ role: m.role, content: m.content })),
    temperature: Math.min(1, Math.max(0, typeof body.temperature === "number" ? body.temperature : 0.2)),
    stream: false,
    max_tokens: Math.min(Math.max(Number(body.max_tokens) || 8192, 8192), 16384),
  };
  if (body.reasoning_effort === "none") forward.reasoning_effort = "none";

  let upstream = null;
  if (upstreamCfg.apiKey) {
    try {
      const upstreamBase = upstreamCfg.baseUrl;
      const upstreamHeaders = {
        "content-type": "application/json",
        authorization: `Bearer ${upstreamCfg.apiKey}`,
      };
      if (upstreamBase.includes("gemini.salesconquest.online")) {
        upstreamHeaders["user-agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
      }
      if (upstreamBase.includes("opencode.ai")) {
        upstreamHeaders["x-opencode-session"] = "ses_" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
      }
      upstream = await fetch(upstreamBase, {
        method: "POST",
        headers: upstreamHeaders,
        body: JSON.stringify(forward),
      });
    } catch (_) {
      await releaseLease();
      await releaseHold();
      return json({ error: { message: "번역 서버에 연결하지 못했습니다." } }, 502);
    }
  }
  await releaseLease();

  // Vercel AI Gateway 폴백 (대표 A 선택, 2026-12-27): OpenCode가 429/402(한도 소진)이면
  // 같은 요청을 게이트웨이 모델 id로 한 번 더 보낸다. 그 외 오류는 기존 그대로.
  const gatewayModel = env.VERCEL_FALLBACK_MODEL || "deepseek/deepseek-v4.1-flash";
  let usedFallback = false;
  if ((!upstream || [401, 402, 403, 429].includes(upstream.status) || upstream.status >= 500) && env.VERCEL_AI_GATEWAY_KEY) {
    const origStatus = upstream ? upstream.status : 0;
    try {
      const fb = await fetch(env.VERCEL_AI_GATEWAY_BASE || "https://ai-gateway.vercel.sh/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${env.VERCEL_AI_GATEWAY_KEY}`,
        },
        body: JSON.stringify({ ...forward, model: gatewayModel }),
      });
      if (fb.ok) {
        upstream = fb;
        usedFallback = true;
        try {
          await storeCall(env, "fallback_ping", { fromStatus: origStatus, model: gatewayModel });
        } catch (_) {}
      }
      try {
        console.log(JSON.stringify({ evt: "chat_fallback", from: "opencode", fromStatus: origStatus, status: fb.status, model: gatewayModel, h: licHash.slice(0, 8) }));
      } catch (_) {}
    } catch (_) { /* 폴백 실패 시 원래 upstream 응답/오류를 그대로 반환 */ }
  }
  if (!upstream) {
    await releaseHold();
    return json({ error: { message: "번역 서버 오류" } }, 502);
  }
  let upstreamText = "";
  try {
    upstreamText = await upstream.text();
  } catch (_) {
    // Body read failure (aborted socket etc.): without this the reserved credit
    // would stay deducted because the throw escapes before charge/unhold.
    await releaseHold();
    return json({ error: { message: "번역 서버에 연결하지 못했습니다." } }, 502);
  }
  if (!upstream.ok) {
    // Never leak provider error bodies / details to clients.
    try { console.log(JSON.stringify({ evt: "chat_fail", lic: licState, status: upstream.status, h: licHash.slice(0, 8) })); } catch (_) {}
    await releaseHold();
    const code = upstream.status === 429 ? 429 : (upstream.status === 402 ? 402 : 502);
    return json({ error: { message: code === 429 ? "번역 서버가 붐빕니다. 잠시 후 다시 시도됩니다." : `번역 서버 오류 (upstream ${upstream.status})`, code: `upstream_${upstream.status}` } }, code);
  }

  let usageTokens = 0;
  let creditsLeft = null;
  try {
    const u = JSON.parse(upstreamText).usage || {};
    usageTokens = Number(u.total_tokens) || ((Number(u.prompt_tokens) || 0) + (Number(u.completion_tokens) || 0));
  } catch (_) {}

  if (isLicense) {
    if (!usageTokens) usageTokens = Math.ceil((userChars + upstreamText.length) / 3);
    const rate = Number(env.CREDITS_PER_1K_TOKENS) > 0 ? Number(env.CREDITS_PER_1K_TOKENS) : 5;
    const charge = Math.max(1, Math.min(2000, Math.ceil((usageTokens / 1000) * rate)));
    try {
      const ch = await storeCall(env, "license_charge", { hash: licHash, credits: charge, tokens: usageTokens, hold: heldCredit });  
      if (ch && ch.ok) {
        heldCredit = false;
        creditsLeft = ch.unlimited ? "unlimited" : ch.credits;
      } else await releaseHold();
      console.log(JSON.stringify({ evt: "chat", lic: licState, model: usedFallback ? gatewayModel : model, status: 200, tokens: usageTokens, charge: licUnlimited ? 0 : charge, left: creditsLeft, h: licHash.slice(0, 8) }));
    } catch (_) {
      console.error("charge_failed", licHash.slice(0, 8));
      await releaseHold();
    }
    try {
      await storeCall(env, "usage_log", {
        hash: licHash, email: licEmail, unlimited: licUnlimited,
        model: usedFallback ? gatewayModel : model,
        tokens: usageTokens, charge: licUnlimited ? 0 : charge, chars: userChars,
        ip: clientIp(req), country: (req.cf && req.cf.country) || "",
        ua: req.headers.get("user-agent") || "", src: classifyUa(req), fallback: usedFallback,
      });
    } catch (_) {}
  } else {
    try { console.log(JSON.stringify({ evt: "chat", lic: licState, model: usedFallback ? gatewayModel : model, status: 200, tokens: usageTokens })); } catch (_) {}
  }

  const headers = { ...JSON_HEADERS };
  if (creditsLeft != null) headers["x-ytllm-credits"] = String(creditsLeft);
  return new Response(upstreamText, { status: 200, headers });
}

// ---------------------------------------------------------------------------
// Checkout / orders / license self-service
// ---------------------------------------------------------------------------
// UTM attribution: analytics-only metadata. Whitelist + 64-char truncation;
// never affects price, plan, credits or the payment flow.
const UTM_FIELDS = ["source", "medium", "campaign", "content"];
const UTM_VALUE_RE = /^[a-zA-Z0-9._-]{1,64}$/;
export function sanitizeUtm(input) {
  const out = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const k of UTM_FIELDS) {
    const v = input[k];
    if (typeof v !== "string") continue;
    const s = v.trim().slice(0, 64);
    if (UTM_VALUE_RE.test(s)) out[k] = s;
  }
  return out;
}

// Coarse client class for order records. This is an auxiliary signal only:
// User-Agent and fetch headers can be spoofed, so test-order decisions also
// require behavioral rules in the snapshot aggregator.
const UA_CURL_RE = /^(curl|wget|httpie|libwww-perl)\b/i;
const UA_SCRIPT_RE = /^(python-requests|python-urllib|python\/|node-fetch|undici|axios|okhttp|go-http-client|java\/|postmanruntime|insomnia|node\/|bun\/|deno\/)/i;
const UA_BROWSER_RE = /(mozilla\/\d|applewebkit\/|chrome\/\d|firefox\/\d|safari\/\d|edg\/\d)/i;
export function classifyUa(req) {
  const headers = req && req.headers;
  const ua = String((headers && headers.get && headers.get("user-agent")) || "").trim();
  if (!ua) return "unknown";
  if (UA_CURL_RE.test(ua)) return "curl";
  if (UA_SCRIPT_RE.test(ua)) return "script";
  if (UA_BROWSER_RE.test(ua)) return "browser";
  // Secondary hint only (still spoofable): browsers attach Fetch Metadata.
  if (headers && headers.get && headers.get("sec-fetch-mode")) return "browser";
  return "unknown";
}

async function handleCheckout(req, env) {
  const ip = clientIp(req);
  const url0 = new URL(req.url);
  let lang = detectLocale(req, url0);
  const T = () => buyStrings(lang);
  try {
    const rl = await storeCall(env, "rl_hit", { key: "co:" + ip, limit: 20, windowSec: 600 });
    if (!rl.ok) return json({ error: { message: T().tooManyRequests } }, 429);
  } catch (_) {}
  const { tooBig, raw } = await readBodyLimited(req, 2048);
  if (tooBig) return json({ error: { message: T().invalidRequest } }, 413);
  let body;
  try { body = JSON.parse(raw || "{}"); } catch (_) { return json({ error: { message: T().invalidRequest } }, 400); }
  lang = normalizeLocale(body && body.lang) || lang;

  const plan = resolvePlan(body.plan);
  if (!plan) return json({ error: { message: T().unknownPlan } }, 400);
  const provider = String(body.provider || plan.provider);
  if (provider !== plan.provider) return json({ error: { message: T().providerMismatch } }, 400);

  // PayPal KR blocks Korean-registered accounts from paying Korean-registered
  // sellers (domestic payments disabled), so hosted `_xclick` dead-ends Korean
  // buyers at paypal.com. Hide/block PayPal on the Korean page by default to
  // stop orphan pending orders; PAYPAL_KO_CHECKOUT=1 restores it if a
  // non-Korean PayPal seller account is ever wired up.
  if (provider === "paypal") {
    if (lang === "ko" && env.PAYPAL_KO_CHECKOUT !== "1") {
      return json({ error: { message: "PayPal은 한국 PayPal 계정 간 결제를 지원하지 않아 현재 사용할 수 없습니다. PayApp(₩)을 이용하세요." } }, 400);
    }
    if (!paypalEmail(env)) return json({ error: { message: T().serverConfigErr } }, 503);
  }

  let phoneDigits = "";
  if (provider === "payapp") {
    phoneDigits = String(body.phone || "").replace(/\D/g, "");
    if (!/^01[0-9]{8,9}$/.test(phoneDigits)) {
      return json({ error: { message: T().phoneErr } }, 400);
    }
  }

  // Buyer contact email: stored with the order so the license key can be re-sent later.
  const email = normalizeEmail(body.email);
  if (!email) {
    return json({ error: { message: lang === "en" ? "Enter a valid email address. It is used to store and re-send your license key." : "이메일 주소를 올바르게 입력하세요. 라이선스 키 보관·재발송에 사용됩니다." } }, 400);
  }
  const mailLang = lang === "en" ? "en" : "ko";

  const id = newOrderId();
  const licenseKey = newLicenseKey();
  const licenseHash = await sha256Hex(licenseKey);
  let licenseEnc;
  try {
    licenseEnc = await encryptLicense(env, licenseKey);
  } catch (_) {
    return json({ error: { message: T().serverConfigErr } }, 503);
  }
  const order = {
    id,
    plan: plan.id,
    provider,
    currency: plan.currency,
    amount: plan.amount,
    credits: plan.credits,
    status: "pending",
    createdAt: Date.now(),
    licenseHash,
    licenseEnc,
    email,
    emailHash: await sha256Hex(email),
    lang: mailLang,
    utm: sanitizeUtm(body.utm),
    uaClass: classifyUa(req),
  };
  if (provider === "payapp") order.phoneTail = phoneDigits.slice(-4);
  const created = await storeCall(env, "order_create", { order });
  if (!created || !created.ok) return json({ error: { message: T().orderCreateFail } }, 500);

  if (provider === "payapp") {
    const pay = await payappCreatePayment(env, order, phoneDigits);
    if (!pay.ok) {
      // Do not leave an orphan "pending" order when the provider link failed.
      await storeCall(env, "order_update", { id, patch: { status: "failed", failedAt: Date.now() } }).catch(() => {});
      return json({ error: { message: T().payappFail } }, 502);
    }
    if (pay.mulNo) await storeCall(env, "order_update", { id, patch: { payappMulNo: pay.mulNo, payurlIssuedAt: Date.now() } }).catch(() => {});
    else await storeCall(env, "order_update", { id, patch: { payurlIssuedAt: Date.now() } }).catch(() => {});
    return json({ orderId: id, payurl: pay.payurl });
  }
  // PayPal payurl is built locally (hosted Buy Now), but stamp issuance for parity
  // with PayApp so the ledger can tell "link issued" from "never started".
  await storeCall(env, "order_update", { id, patch: { payurlIssuedAt: Date.now() } }).catch(() => {});
  return json({ orderId: id, payurl: paypalPayUrl(env, order) });
}

async function handleOrderQuery(req, env) {
  const url = new URL(req.url);
  const lang = detectLocale(req, url);
  const T = buyStrings(lang);
  const id = url.searchParams.get("id") || "";
  if (!ORDER_RE.test(id)) return json({ error: { message: T.badOrderId } }, 400);
  try {
    const rl = await storeCall(env, "rl_hit", { key: "ord:" + clientIp(req), limit: 240, windowSec: 600 });
    if (!rl.ok) return json({ error: { message: T.tooManyRequests } }, 429);
  } catch (_) {}
  const got = await storeCall(env, "order_get", { id });
  const o = got && got.order;
  if (!o) return json({ error: { message: T.orderNotFound } }, 404);
  const plan = PLANS[o.plan] || {};
  const out = {
    status: o.status,
    plan: o.plan,
    credits: o.credits,
    amount: o.amount,
    currency: o.currency,
    label: plan.label || "",
    createdAt: o.createdAt,
    paidAt: o.paidAt || null,
    emailMasked: maskEmail(o.email || ""),
    emailed: !!o.keyEmailedAt,
  };
  if ((o.status === "paid" || o.status === "refunded") && o.licenseEnc) {
    const key = await decryptLicense(env, o.licenseEnc);
    if (key) out.key = key;
  }
  return json(out);
}

// Send the license key of one paid order to the buyer's email (after payment).
// Safe to call repeatedly: only marks keyEmailedAt (and skips if already sent).
async function emailPaidOrder(env, orderId, { force = false } = {}) {
  try {
    const got = await storeCall(env, "order_get", { id: orderId });
    const o = got && got.order;
    if (!o) return { ok: false, error: "not_found" };
    if (!o.email || !o.licenseEnc) return { ok: false, error: "no_email" };
    if (o.keyEmailedAt && !force) return { ok: true, already: true };
    const key = await decryptLicense(env, o.licenseEnc);
    if (!key) return { ok: false, error: "decrypt" };
    const r = await sendKeyMail(env, {
      to: o.email,
      lang: o.lang || "ko",
      items: [{ key, plan: o.plan, credits: o.credits, amount: o.amount, currency: o.currency, paidAt: o.paidAt || o.createdAt, createdAt: o.createdAt, id: o.id }],
      kind: o.keyEmailedAt ? "resend" : "paid",
    });
    if (r.ok) {
      const patch = o.keyEmailedAt ? { keyResendAt: Date.now() } : { keyEmailedAt: Date.now() };
      await storeCall(env, "order_update", { id: o.id, patch }).catch(() => {});
    }
    return r;
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

// One fixed answer for /api/key/resend, identical whether or not the email has
// a paid order (Strix 2027-01: found/count leaked who bought credits).
const RESEND_ANSWER = {
  en: "If that email has a top-up, we sent its license key there. Check your inbox (and spam folder).",
  ko: "입력한 이메일로 충전한 내역이 있으면 라이선스 키를 보내드렸습니다. 받은편지함(스팸함 포함)을 확인하세요.",
};

// POST /api/key/resend {email} — "키를 잃어버렸어요": mail the license keys bought with this email.
async function handleKeyResend(req, env) {
  const ip = clientIp(req);
  try {
    const rl = await storeCall(env, "rl_hit", { key: "kr_ip:" + ip, limit: 15, windowSec: 600 });
    if (!rl.ok) return json({ error: { message: "요청이 너무 많습니다. 잠시 후 다시 시도하세요." } }, 429);
  } catch (_) {}
  const { tooBig, raw } = await readBodyLimited(req, 1024);
  if (tooBig) return json({ error: { message: "잘못된 요청" } }, 413);
  let body;
  try { body = JSON.parse(raw || "{}"); } catch (_) { return json({ error: { message: "잘못된 요청" } }, 400); }
  const email = normalizeEmail(body.email);
  if (!email) return json({ error: { message: "이메일 주소를 올바르게 입력하세요." } }, 400);
  const bl = normalizeLocale(body.lang) || "ko";
  const lang = bl === "en" ? "en" : "ko";
  const emailHash = await sha256Hex(email);
  try {
    const rl = await storeCall(env, "rl_hit", { key: "kr_eml:" + emailHash, limit: 5, windowSec: 3600 });
    if (!rl.ok) return json({ error: { message: "재발송 요청이 너무 잦습니다. 잠시 후 다시 시도하세요." } }, 429);
  } catch (_) {}
  if (!emailConfigured(env)) {
    return json({ ok: true, sent: false, message: lang === "en"
      ? "Email sending is not configured yet. Please contact sovit79@gmail.com."
      : "이메일 발송 설정이 아직 완료되지 않았습니다. sovit79@gmail.com으로 문의해 주세요." });
  }
  const lookup = await storeCall(env, "email_orders", { emailHash });
  const ids = (lookup && lookup.orderIds) || [];
  const items = [];
  for (const id of ids.slice(0, 8)) {
    const got = await storeCall(env, "order_get", { id });
    const o = got && got.order;
    if (!o || !o.licenseEnc) continue;
    if (o.status !== "paid" && o.status !== "refunded") continue;
    const key = await decryptLicense(env, o.licenseEnc);
    if (!key) continue;
    items.push({ key, plan: o.plan, credits: o.credits, amount: o.amount, currency: o.currency, paidAt: o.paidAt || o.createdAt, createdAt: o.createdAt, id: o.id });
  }
  if (!items.length) {
    // Unauthenticated endpoint: never reveal whether this email has a paid
    // order (Strix 2027-01 email enumeration). Answer exactly like a resend.
    return json({ ok: true, sent: true, message: RESEND_ANSWER[lang] });
  }
  const mail = await sendKeyMail(env, { to: email, lang, items, kind: "resend" });
  if (!mail.ok) {
    console.error("key_resend_mail_failed");
    return json({ ok: true, sent: true, message: RESEND_ANSWER[lang] });
  }
  const nowMs = Date.now();
  for (const it of items) await storeCall(env, "order_update", { id: it.id, patch: { keyResendAt: nowMs } }).catch(() => {});
  return json({ ok: true, sent: true, message: RESEND_ANSWER[lang] });
}

async function handleMe(req, env) {
  const lang = detectLocale(req, new URL(req.url));
  const T = buyStrings(lang);
  const token = bearer(req);
  if (!LICENSE_RE.test(token)) {
    return json({ error: { message: T.needLicense } }, 401);
  }
  const hash = await sha256Hex(token);
  const got = await storeCall(env, "license_get", { hash });
  const lic = got && got.license;
  if (!lic || lic.disabled) return json({ error: { message: T.licenseNotFound } }, 404);
  return json({
    credits: lic.credits || 0,
    unlimited: !!lic.unlimited,
    tokens: lic.tokens || 0,
    totalSpent: lic.totalSpent || 0,
    createdAt: lic.createdAt || null,
    lastUsedAt: lic.lastUsedAt || null,
  });
}

// ---------------------------------------------------------------------------
// PayApp feedbackurl webhook
// ---------------------------------------------------------------------------
async function handlePayappWebhook(req, env) {
  if (req.method !== "POST") return text("METHOD_NOT_ALLOWED", 405);
  const { tooBig, raw } = await readBodyLimited(req, 32768);
  if (tooBig) return text("BAD_REQUEST", 413);
  const params = parseForm(raw);
  const payState = String(params.pay_state || "");
  if (payState === "1") return text("SUCCESS", 200);

  const verified = await payappVerifyFeedback(env, params);
  if (!verified.ok) {
    console.warn("payapp_verify_failed", verified.error || "");
    return text("FORBIDDEN", 403);
  }
  const orderId = String(params.var1 || "");
  if (!ORDER_RE.test(orderId)) return text("BAD_REQUEST", 400);

  try {
    const got = await storeCall(env, "order_get", { id: orderId });
    const order = got && got.order;
    if (!order) {
      console.warn("payapp_order_missing", orderId.slice(0, 8));
      return text("SUCCESS", 200);
    }
    if (order.provider !== "payapp") return text("SUCCESS", 200);

    const price = Number(params.price || params.goodprice || 0);
    const mulNo = String(params.mul_no || "").slice(0, 60);

    if (payState === "4") {
      if (!Number.isFinite(price) || Math.abs(price - Number(order.amount)) > 0.5) {
        console.warn("payapp_amount_mismatch", orderId.slice(0, 8), price);
        return text("SUCCESS", 200);
      }
      const r = await storeCall(env, "order_pay", { id: orderId, paidAmount: price, providerRef: mulNo || undefined });
      if (!r || !r.ok) console.warn("payapp_pay_failed", orderId.slice(0, 8), (r && r.reason) || "");
      else {
        console.log(JSON.stringify({ evt: "payapp_paid", order: orderId.slice(0, 8), credits: order.credits, already: !!r.already }));
        if (!r.already) {
          await notifySale(env, { provider: "payapp", orderId, amount: price, credits: order.credits, plan: order.plan, ref: mulNo });
          const m = await emailPaidOrder(env, orderId);
          console.log(JSON.stringify({ evt: "payapp_key_mail", order: orderId.slice(0, 8), ok: !!(m && m.ok), err: (m && (m.error || m.reason)) || "" }));
        }
      }
      return text("SUCCESS", 200);
    }
    if (payState === "9" || payState === "64") {
      await storeCall(env, "order_refund", { id: orderId, reason: "payapp_cancel_" + payState });
      console.log(JSON.stringify({ evt: "payapp_refund", order: orderId.slice(0, 8), state: payState }));
      return text("SUCCESS", 200);
    }
    if (payState === "70" || payState === "71") {
      const cancelPrice = Number(params.cancelprice || params.price || 0);
      let deduct = order.credits;
      if (Number.isFinite(cancelPrice) && cancelPrice > 0 && cancelPrice < order.amount) {
        deduct = Math.round(order.credits * (cancelPrice / order.amount));
      }
      await storeCall(env, "order_refund", { id: orderId, reason: "payapp_partial_" + payState, deduct });
      return text("SUCCESS", 200);
    }
    if (payState === "8" || payState === "32") {
      await storeCall(env, "order_refund", { id: orderId, reason: "payapp_cancelled_" + payState, deduct: 0 });
      return text("SUCCESS", 200);
    }
    return text("SUCCESS", 200);
  } catch (e) {
    console.error("payapp_handler_error", String((e && e.message) || e));
    return text("FAIL", 500);
  }
}

// ---------------------------------------------------------------------------
// PayPal IPN webhook
// ---------------------------------------------------------------------------
async function handlePaypalWebhook(req, env) {
  if (req.method !== "POST") return text("METHOD_NOT_ALLOWED", 405);
  const { tooBig, raw } = await readBodyLimited(req, 32768);
  if (tooBig) return text("BAD_REQUEST", 413);
  const ok = await paypalVerifyIpn(env, raw);
  if (!ok) {
    console.warn("paypal_ipn_invalid");
    return text("INVALID", 400);
  }
  const p = parseForm(raw);
  const receiver = String(p.receiver_email || p.business || "").trim().toLowerCase();
  if (!receiver || receiver !== paypalEmail(env)) {
    console.warn("paypal_receiver_mismatch");
    return text("", 200);
  }
  const status = String(p.payment_status || "");
  const orderId = String(p.custom || "");
  const txnId = String(p.txn_id || "").slice(0, 64);
  try {
    if (!ORDER_RE.test(orderId)) return text("", 200);
    const got = await storeCall(env, "order_get", { id: orderId });
    const order = got && got.order;
    if (!order || order.provider !== "paypal") return text("", 200);
    const gross = Number(p.mc_gross || 0);
    const currency = String(p.mc_currency || "").toUpperCase();

    if (status === "Completed") {
      if (currency !== "USD" || !Number.isFinite(gross) || Math.abs(gross - Number(order.amount)) > 0.005) {
        console.warn("paypal_amount_mismatch", orderId.slice(0, 8), currency, gross);
        return text("", 200);
      }
      const r = await storeCall(env, "order_pay", { id: orderId, paidAmount: gross, providerRef: txnId || undefined });
      if (!r || !r.ok) console.warn("paypal_pay_failed", orderId.slice(0, 8), (r && r.reason) || "");
      else {
        console.log(JSON.stringify({ evt: "paypal_paid", order: orderId.slice(0, 8), credits: order.credits, already: !!r.already }));
        if (!r.already) {
          await notifySale(env, { provider: "paypal", orderId, amount: gross, credits: order.credits, plan: order.plan, ref: txnId });
          const m = await emailPaidOrder(env, orderId);
          console.log(JSON.stringify({ evt: "paypal_key_mail", order: orderId.slice(0, 8), ok: !!(m && m.ok), err: (m && (m.error || m.reason)) || "" }));
        }
      }
      return text("", 200);
    }
    if (status === "Refunded" || status === "Reversed") {
      await storeCall(env, "order_refund", { id: orderId, reason: "paypal_" + status.toLowerCase() });
      console.log(JSON.stringify({ evt: "paypal_refund", order: orderId.slice(0, 8), status }));
      return text("", 200);
    }
    return text("", 200);
  } catch (e) {
    console.error("paypal_handler_error", String((e && e.message) || e));
    return text("ERROR", 500);
  }
}

// ---------------------------------------------------------------------------
// Admin (manual credit grants for support / cash / promo)
// ---------------------------------------------------------------------------
async function handleAdmin(req, env, action) {
  if (!env.ADMIN_TOKEN && !env.ADMIN_PASSWORD) return json({ error: { message: "admin_not_configured" } }, 503);
  // Enforce the wrong-token counter BEFORE comparing the token (Strix 2027-01).
  // Before this guard the admdeny counter was written on every failure but never
  // read, so ADMIN_TOKEN could be brute-forced without limit.
  const adminIp = clientIp(req);
  try {
    const deny = await storeCall(env, "rl_peek", { key: "admdeny:" + adminIp, limit: 30 });
    if (deny && deny.ok === false) return json({ error: { message: "too_many_requests" } }, 429);
  } catch (_) {}
  const token = bearer(req);
  const tokenOk =
    (env.ADMIN_TOKEN && ctEq(token, env.ADMIN_TOKEN)) ||
    (env.ADMIN_PASSWORD && ctEq(token, env.ADMIN_PASSWORD));
  if (!tokenOk) {
    try {
      await storeCall(env, "rl_hit", { key: "admdeny:" + adminIp, limit: 30, windowSec: 600 });
    } catch (_) {}
    return json({ error: { message: "forbidden" } }, 403);
  }
  if (action === "login") {
    try {
      const rl = await storeCall(env, "rl_hit", { key: "admlogin:" + clientIp(req), limit: 20, windowSec: 600 });
      if (!rl.ok) return json({ error: { message: "too_many_requests" } }, 429);
    } catch (_) {}
    return json({ ok: true, admin: true });
  }
  try {
    const rl = await storeCall(env, "rl_hit", { key: "adm:" + clientIp(req), limit: 60, windowSec: 600 });
    if (!rl.ok) return json({ error: { message: "too_many_requests" } }, 429);
  } catch (_) {}
  const { tooBig, raw } = await readBodyLimited(req, 4096);
  if (tooBig) return json({ error: { message: "bad_request" } }, 413);
  let body;
  try { body = JSON.parse(raw || "{}"); } catch (_) { return json({ error: { message: "bad_request" } }, 400); }

  if (action === "grant") {
    const credits = Math.floor(Number(body.credits));
    if (!Number.isFinite(credits) || credits < 1 || credits > 5_000_000) return json({ error: { message: "credits 1..5000000" } }, 400);
    const note = String(body.note || "").slice(0, 80);
    let key = String(body.key || "").trim();
    let created = false;
    if (key) {
      if (!LICENSE_RE.test(key)) return json({ error: { message: "bad_key" } }, 400);
    } else {
      key = newLicenseKey();
      created = true;
    }
    const hash = await sha256Hex(key);
    const r = await storeCall(env, "license_grant", { hash, credits, note, source: "admin" });
    if (!r || !r.ok) return json({ error: { message: "grant_failed" } }, 500);
    return json({ ok: true, created, key: created ? key : undefined, hashPrefix: hash.slice(0, 10), credits: r.license.credits });
  }
  if (action === "revoke") {
    const key = String(body.key || "").trim();
    if (!LICENSE_RE.test(key)) return json({ error: { message: "bad_key" } }, 400);
    const hash = await sha256Hex(key);
    const r = await storeCall(env, "license_disable", { hash, disabled: true });
    if (!r || !r.ok) return json({ error: { message: "not_found" } }, 404);
    return json({ ok: true, hashPrefix: hash.slice(0, 10) });
  }
  if (action === "license") {
    const key = String(body.key || "").trim();
    if (!LICENSE_RE.test(key)) return json({ error: { message: "bad_key" } }, 400);
    const hash = await sha256Hex(key);
    const r = await storeCall(env, "license_get", { hash });
    return json({ ok: true, license: r.license });
  }
  if (action === "order") {
    const id = String(body.id || "").trim();
    if (!ORDER_RE.test(id)) return json({ error: { message: "bad_id" } }, 400);
    const r = await storeCall(env, "order_get", { id });
    if (!r || !r.order) return json({ error: { message: "not_found" } }, 404);
    const o = { ...r.order };
    delete o.licenseEnc;
    return json({ ok: true, order: o });
  }
  if (action === "orders") {
    const r = await storeCall(env, "order_list", { limit: body.limit, offset: body.offset, status: body.status });
    if (!r || !r.ok) return json({ error: { message: "list_failed" } }, 500);
    return json({ ok: true, orders: r.orders, total: r.total, limit: r.limit, offset: r.offset });
  }
  if (action === "order_delete") {
    const id = String(body.id || "").trim();
    if (!ORDER_RE.test(id)) return json({ error: { message: "bad_id" } }, 400);
    const r = await storeCall(env, "order_delete", { id });
    if (!r || !r.ok) return json({ error: { message: (r && r.error) || "delete_failed" } }, 404);
    return json({ ok: true, deleted: r.deleted, status: r.status });
  }
  if (action === "order_delete_bulk") {
    const status = String(body.status || "").trim();
    if (!["pending", "canceled", "refunded", "failed"].includes(status)) {
      return json({ error: { message: "bad_status" } }, 400);
    }
    const r = await storeCall(env, "order_delete_bulk", { status });
    if (!r || !r.ok) return json({ error: { message: (r && r.error) || "delete_failed" } }, 500);
    return json({ ok: true, deleted: r.deleted, status: r.status });
  }
  if (action === "unlimited") {
    let r = await storeCall(env, "unlimited_get", {});
    let lic = r && r.license;
    let created = false;
    // A license created before keyEnc was stored has no displayable key:
    // replace it with a fresh unlimited key and disable the orphan.
    if (lic && body.create && !(lic.keyEnc && lic.keyEnc.iv && lic.keyEnc.ct)) {
      await storeCall(env, "license_disable", { hash: lic.hash, disabled: true });
      lic = null;
    }
    if (!lic && body.create) {
      const key = newLicenseKey();
      const hash = await sha256Hex(key);
      let keyEnc = "";
      try { keyEnc = await encryptLicense(env, key); } catch (_) {}
      const g = await storeCall(env, "license_grant", {
        hash, credits: 0, note: "admin unlimited", source: "admin", unlimited: true, keyEnc,
      });
      if (!g || !g.ok) return json({ error: { message: "grant_failed" } }, 500);
      lic = g.license;
      created = true;
    }
    if (!lic) return json({ ok: true, found: false });
    let key = "";
    if (lic.keyEnc) key = (await decryptLicense(env, lic.keyEnc)) || "";
    return json({
      ok: true, found: true, created, key,
      license: {
        hash: lic.hash, credits: lic.credits || 0, unlimited: true,
        tokens: lic.tokens || 0, usageCount: lic.usageCount || 0,
        createdAt: lic.createdAt || 0, lastUsedAt: lic.lastUsedAt || 0, disabled: !!lic.disabled,
      },
    });
  }
  if (action === "usage") {
    const r = await storeCall(env, "usage_list", { limit: body.limit, offset: body.offset, hash: body.hash });
    if (!r || !r.ok) return json({ error: { message: "list_failed" } }, 500);
    return json({ ok: true, usage: r.usage, total: r.total, limit: r.limit, offset: r.offset });
  }
  if (action === "email_order") {
    const id = String(body.id || "").trim();
    if (!ORDER_RE.test(id)) return json({ error: { message: "bad_id" } }, 400);
    const r = await emailPaidOrder(env, id, { force: !!body.force });
    return json({ ok: !!(r && r.ok), mail: r, emailConfigured: emailConfigured(env) }, r && r.ok ? 200 : 502);
  }
  if (action === "mail_test") {
    const to = normalizeEmail(body.to);
    if (!to) return json({ error: { message: "bad_email" } }, 400);
    const fakeKey = "ytk_" + "0".repeat(40);
    const r = await sendKeyMail(env, { to, lang: body.lang === "en" ? "en" : "ko", kind: "resend",
      items: [{ key: fakeKey, plan: "k1000", credits: 1000, amount: 1000, currency: "KRW", paidAt: Date.now(), createdAt: Date.now(), id: "test" }] });
    return json({ ok: !!(r && r.ok), mail: r, emailConfigured: emailConfigured(env) }, r && r.ok ? 200 : 502);
  }
  if (action === "settings_get") {
    const cfg = await resolveUpstream(env);
    return json({ ok: true, settings: await upstreamView(env) });
  }
  if (action === "settings_set") {
    if (body.reset) {
      const r = await storeCall(env, "settings_set", { reset: true });
      if (!r || !r.ok) return json({ error: { message: "save_failed" } }, 500);
      const cfg = await resolveUpstream(env);
      return json({ ok: true, settings: await upstreamView(env) });
    }
    const patch = {};
    if (AI_SERVER_DEFAULTS[body.server]) patch.server = body.server;
    if (AI_SERVER_DEFAULTS[body.active]) {
      // Switching needs that slot to actually have a key (AMR may ride env
      // only before anything was saved; once saved, each slot needs its own).
      const target = await resolveUpstream(env, body.active);
      const hasFormKey = typeof body.apiKey === "string" && body.apiKey.trim();
      if (!target.apiKey && !hasFormKey) {
        return json({ error: { message: target.label + " API 키가 먼저 저장되어 있어야 전환할 수 있습니다." } }, 400);
      }
      patch.active = body.active;
    }
    if (typeof body.baseUrl === "string" && body.baseUrl.trim()) {
      const base = normalizeUpstreamBase(body.baseUrl);
      if (!base) return json({ error: { message: "Base URL은 https 주소여야 합니다. 예: https://amr-link.open-design.ai/v1" } }, 400);
      patch.baseUrl = base;
    }
    if (typeof body.model === "string" && body.model.trim()) {
      const m = body.model.trim();
      if (m.length > 120 || /\s/.test(m)) return json({ error: { message: "모델 이름이 올바르지 않습니다." } }, 400);
      patch.model = m;
    }
    if (typeof body.apiKey === "string" && body.apiKey.trim()) {
      const k = body.apiKey.trim();
      if (k.length > 500 || /\s/.test(k)) return json({ error: { message: "API 키 형식이 올바르지 않습니다." } }, 400);
      try {
        patch.apiKeyEnc = await encryptLicense(env, k);
      } catch (_) {
        return json({ error: { message: "키 암호화에 실패했습니다. 서버 설정을 확인하세요." } }, 500);
      }
    }
    if (!Object.keys(patch).length) return json({ error: { message: "변경할 값을 입력하세요. (API 키를 비우면 기존 키 유지)" } }, 400);
    const r = await storeCall(env, "settings_set", patch);
    if (!r || !r.ok) return json({ error: { message: "save_failed" } }, 500);
    const cfg = await resolveUpstream(env);
    return json({ ok: true, settings: await upstreamView(env) });
  }
  if (action === "settings_test") {
    // Test the values currently in the form when given, else the effective
    // saved config. A blank key field tests with the stored/env key.
    const cfg = await resolveUpstream(env, AI_SERVER_DEFAULTS[body.server] ? body.server : undefined);
    let base = cfg.baseUrl;
    let model = cfg.model;
    let apiKey = cfg.apiKey;
    if (typeof body.baseUrl === "string" && body.baseUrl.trim()) {
      base = normalizeUpstreamBase(body.baseUrl);
      if (!base) return json({ error: { message: "Base URL은 https 주소여야 합니다." } }, 400);
    }
    if (typeof body.model === "string" && body.model.trim()) model = body.model.trim().slice(0, 120);
    if (typeof body.apiKey === "string" && body.apiKey.trim()) apiKey = body.apiKey.trim();
    if (!apiKey) return json({ ok: false, error: { message: "API 키가 설정되어 있지 않습니다." } }, 400);
    const started = Date.now();
    let res = null;
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 30000);
      try {
        const headers = { "content-type": "application/json", authorization: `Bearer ${apiKey}` };
        if (base.includes("gemini.salesconquest.online")) headers["user-agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
        if (base.includes("opencode.ai")) headers["x-opencode-session"] = "ses_" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
        res = await fetch(base, {
          method: "POST",
          headers,
          body: JSON.stringify({ model, messages: [{ role: "user", content: "ping" }], max_tokens: 16, stream: false }),
          signal: ctl.signal,
        });
      } finally { clearTimeout(timer); }
    } catch (_) {
      return json({ ok: false, status: 0, elapsedMs: Date.now() - started, model, error: { message: "연결하지 못했습니다. Base URL을 확인하세요." } });
    }
    const elapsedMs = Date.now() - started;
    let respModel = "";
    let errCode = "";
    try {
      const data = JSON.parse(await res.text());
      respModel = String(data.model || "").slice(0, 120);
      if (data.error) errCode = String(data.error.code || data.error.type || "").slice(0, 80);
    } catch (_) {}
    return json({
      ok: res.ok,
      status: res.status,
      elapsedMs,
      model: respModel || model,
      baseUrl: base,
      error: res.ok ? undefined : { message: `업스트림이 HTTP ${res.status}로 거부했습니다.${errCode ? " (" + errCode + ")" : ""}` },
    });
  }
  if (action === "stats") {
    const r = await storeCall(env, "stats", {});
    if (!r || !r.ok) return json({ error: { message: "stats_failed" } }, 500);
    return json({ ok: true, stats: r.stats });
  }
  if (action === "funnel") {
    const r = await storeCall(env, "ev_stat", {});
    if (!r || !r.ok) return json({ error: { message: "funnel_failed" } }, 500);
    return json({ ok: true, funnel: r.events });
  }
  if (action === "buyer") {
    const email = normalizeEmail(body.email);
    if (!email) return json({ error: { message: "이메일을 입력하세요." } }, 400);
    const emailHash = await sha256Hex(email);
    const lk = await storeCall(env, "email_orders", { emailHash });
    const ids = [];
    for (const id of (lk && lk.orderIds) || []) ids.push(id);
    const all = await storeCall(env, "order_list", { limit: 500 });
    for (const o of (all && all.orders) || []) {
      if (o && String(o.email || "").toLowerCase() === email && !ids.includes(o.id)) ids.push(o.id);
    }
    const orders = [];
    let license = null;
    for (const id of ids.slice(0, 20)) {
      const got = await storeCall(env, "order_get", { id });
      const o = got && got.order;
      if (!o) continue;
      let key = "";
      if (o.licenseEnc) key = (await decryptLicense(env, o.licenseEnc)) || "";
      orders.push({ id: o.id, plan: o.plan, provider: o.provider, amount: o.amount, currency: o.currency, credits: o.credits, status: o.status, createdAt: o.createdAt, paidAt: o.paidAt || null, key, keyEmailedAt: o.keyEmailedAt || 0, keyResendAt: o.keyResendAt || 0 });
      if (!license && o.licenseHash) {
        const lg = await storeCall(env, "license_get", { hash: o.licenseHash });
        if (lg && lg.license) {
          const l = lg.license;
          license = { hash: l.hash, credits: l.credits || 0, totalGranted: l.totalGranted || 0, totalSpent: l.totalSpent || 0, tokens: l.tokens || 0, createdAt: l.createdAt || 0, lastUsedAt: l.lastUsedAt || 0, disabled: !!l.disabled };
        }
      }
    }
    return json({ ok: true, found: orders.length > 0, email, orders, license });
  }
  if (action === "buyer_credit") {
    const hash = String(body.hash || "").trim();
    if (!/^[0-9a-f]{64}$/.test(hash)) return json({ error: { message: "bad_hash" } }, 400);
    const credits = Math.floor(Number(body.credits));
    if (!Number.isFinite(credits) || credits < 1 || credits > 5_000_000) return json({ error: { message: "credits 1..5000000" } }, 400);
    const r = await storeCall(env, "license_grant", { hash, credits, note: String(body.note || "admin buyer_credit").slice(0, 80), source: "admin" });
    if (!r || !r.ok) return json({ error: { message: "grant_failed" } }, 500);
    return json({ ok: true, credits: r.license.credits });
  }
  if (action === "buyer_disable") {
    const hash = String(body.hash || "").trim();
    if (!/^[0-9a-f]{64}$/.test(hash)) return json({ error: { message: "bad_hash" } }, 400);
    const r = await storeCall(env, "license_disable", { hash, disabled: !!body.disabled });
    if (!r || !r.ok) return json({ error: { message: "not_found" } }, 404);
    return json({ ok: true, disabled: !!r.license.disabled, credits: r.license.credits });
  }
  return json({ error: { message: "unknown_action" } }, 404);
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return cors(new Response(null, { status: 204 }));
    try {
      if (url.pathname === "/health") {
        const ev = url.searchParams.get("ev");
        if (ev) {
          if (FUNNEL_EVENTS.includes(ev)) {
            try {
              await storeCall(env, "ev_ping", {
                ev,
                plan: url.searchParams.get("plan") || "none",
                lang: url.searchParams.get("lang") || "",
              });
            } catch (_) {}
          }
          return cors(json({ ok: true }));
        }
        let fbStat = null;
        try {
          const s = await storeCall(env, "fallback_stat", {});
          fbStat = (s && s.stat) || null;
        } catch (_) {}
        let aiCfg = null;
        try { aiCfg = await resolveUpstream(env); } catch (_) {}
        return cors(json({
          ok: true,
          aiServerConfigured: !!(aiCfg && aiCfg.apiKey),
          aiServerSource: aiCfg ? aiCfg.source : "env",
          aiServer: aiCfg ? aiCfg.server : "amr",
          aiModel: aiCfg ? aiCfg.model : (env.DEFAULT_MODEL || ""),
          opencodeKeyConfigured: !!env.OPENCODE_API_KEY,
          geminiKeyConfigured: !!env.GEMINI_PROXY_TOKEN,
          vercelKeyConfigured: !!env.VERCEL_AI_GATEWAY_KEY,
          playConfigured: !!env.GOOGLE_SERVICE_ACCOUNT_JSON,
          devTokenEnabled: env.ENABLE_DEV_TOKEN === "1",
          creditsConfigured: !!env.STORE && !!env.LICENSE_ENC_KEY,
          payappConfigured: !!(env.PAYAPP_USERID && env.PAYAPP_LINKKEY && env.PAYAPP_LINKVAL),
          paypalConfigured: !!env.PAYPAL_EMAIL,
          emailConfigured: emailConfigured(env),
          adminConfigured: !!(env.ADMIN_TOKEN || env.ADMIN_PASSWORD),
          creditRatePer1kTokens: Number(env.CREDITS_PER_1K_TOKENS) || 0.2,
          fallbackCount: (fbStat && fbStat.count) || 0,
          fallbackLastAt: (fbStat && fbStat.lastAt) || 0,
          fallbackLastFromStatus: (fbStat && fbStat.lastFromStatus) || 0,
        }));
      }

      // ---- Chrome extension credit store front-end -----------------------
      // PayApp's skip_cstpage=y returns the buyer with a POST to returnurl (/buy?order=…);
      // answer it with 303 so the browser lands on the normal GET page and sees the key.
      if (req.method === "POST" && (url.pathname === "/buy" || url.pathname === "/buy/")) {
        const loc = "/buy" + (url.search || "");
        return new Response(null, { status: 303, headers: { location: loc, "cache-control": "no-store" } });
      }
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/buy" || url.pathname === "/buy/")) {
        const lang = detectLocale(req, url);
        const headers = { ...HTML_HEADERS };
        if (url.searchParams.has("lang")) {
          headers["set-cookie"] = "ytlang=" + encodeURIComponent(lang) + "; Path=/; Max-Age=31536000; SameSite=Lax";
        }
        return new Response(buyHtml(env, lang), { status: 200, headers });
      }
      if (req.method === "GET" && url.pathname === "/buy.css") {
        return text(buyCss(), 200, "text/css; charset=utf-8");
      }
      if (req.method === "GET" && url.pathname === "/buy.js") {
        return text(buyJs(detectLocale(req, url)), 200, "application/javascript; charset=utf-8");
      }
      if (req.method === "GET" && url.pathname === "/admin") {
        return new Response(adminHtml(), { status: 200, headers: HTML_HEADERS });
      }
      if (req.method === "GET" && url.pathname === "/admin.css") {
        return text(adminCss(), 200, "text/css; charset=utf-8");
      }
      if (req.method === "GET" && url.pathname === "/admin.js") {
        return text(adminJs(), 200, "application/javascript; charset=utf-8");
      }
      if (req.method === "POST" && url.pathname === "/api/checkout") {
        return cors(await handleCheckout(req, env));
      }
      if (req.method === "GET" && url.pathname === "/api/order") {
        return cors(await handleOrderQuery(req, env));
      }
      if (req.method === "GET" && url.pathname === "/api/me") {
        return cors(await handleMe(req, env));
      }
      if (req.method === "POST" && url.pathname === "/api/key/resend") {
        return cors(await handleKeyResend(req, env));
      }

      // ---- webhooks (no CORS, text responses) ---------------------------
      if (req.method === "POST" && (url.pathname === "/webhook/payapp" || url.pathname === "/api/payapp/feedback")) {
        return await handlePayappWebhook(req, env);
      }
      if (req.method === "POST" && (url.pathname === "/webhook/paypal" || url.pathname === "/api/paypal/ipn")) {
        return await handlePaypalWebhook(req, env);
      }

      // ---- admin ---------------------------------------------------------
      if (req.method === "POST" && url.pathname.startsWith("/api/admin/")) {
        const action = url.pathname.slice("/api/admin/".length);
        return cors(await handleAdmin(req, env, action));
      }

      // ---- Android app (Play subscription) ------------------------------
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
        return cors(await handleChat(req, env));
      }
      return cors(json({ error: "not_found" }, 404));
    } catch (e) {
      console.error("proxy_error", String((e && e.message) || e));
      let el = "ko";
      try { el = detectLocale(req, new URL(req.url)); } catch (_) {}
      return cors(json({ error: { message: buyStrings(el).serverErr } }, 500));
    }
  },
};
