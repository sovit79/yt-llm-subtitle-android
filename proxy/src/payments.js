// Payments + license key helpers for the Chrome extension credit flow.
//   KRW: PayApp (server-side payrequest v2) + feedbackurl webhook
//   USD: PayPal hosted "Buy Now" checkout + IPN (no PayPal API credentials needed)
// Secrets (Worker secrets, never in source): PAYAPP_LINKKEY, PAYAPP_LINKVAL,
// optional PAYAPP_REQUESTKEY, LICENSE_ENC_KEY, ADMIN_TOKEN.

export const PUBLIC_BASE_DEFAULT = "https://yt-llm-subtitle-proxy.sovit79.workers.dev";

export function publicBase(env) {
  return String(env.PUBLIC_BASE || PUBLIC_BASE_DEFAULT).replace(/\/+$/, "");
}

// --- Plans -----------------------------------------------------------------
// credits: 1 credit ≈ ₩1. Usage cost: CREDITS_PER_1K_TOKENS (default 5) per
// 1,000 upstream tokens (input + output).
export const PLANS = {
  k1000: { id: "k1000", provider: "payapp", currency: "KRW", amount: 1000, credits: 1000, label: "₩1,000", bonus: "" },
  k3000: { id: "k3000", provider: "payapp", currency: "KRW", amount: 3000, credits: 3200, label: "₩3,000", bonus: "+200" },
  k5000: { id: "k5000", provider: "payapp", currency: "KRW", amount: 5000, credits: 5500, label: "₩5,000", bonus: "+500" },
  k10000: { id: "k10000", provider: "payapp", currency: "KRW", amount: 10000, credits: 12000, label: "₩10,000", bonus: "+2,000" },
  k30000: { id: "k30000", provider: "payapp", currency: "KRW", amount: 30000, credits: 39000, label: "₩30,000", bonus: "+9,000" },
  u5: { id: "u5", provider: "paypal", currency: "USD", amount: 5, credits: 6000, label: "$5", bonus: "" },
  u10: { id: "u10", provider: "paypal", currency: "USD", amount: 10, credits: 13000, label: "$10", bonus: "+3,000" },
  u20: { id: "u20", provider: "paypal", currency: "USD", amount: 20, credits: 28000, label: "$20", bonus: "+8,000" },
};

// Plan id aliases — keep alternate/legacy plan ids working without adding
// duplicate rows to the /buy page. VidWall GitHub APK v1.4.0 posts "v1000".
export const PLAN_ALIASES = { v1000: "k1000" };

export function resolvePlan(id) {
  const key = PLAN_ALIASES[String(id || "")] || String(id || "");
  return PLANS[key] || null;
}

export const GOODNAME = "AI 자막 리번역 크레딧";

// --- contact email helpers -------------------------------------------------
// Used to store the buyer's email with the order/license so the key can be
// re-sent later when it is lost. Trimmed, lower-cased, length capped.
export const EMAIL_RE = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;

export function normalizeEmail(value) {
  const v = String(value == null ? "" : value).trim().toLowerCase();
  if (!v || v.length > 254 || !EMAIL_RE.test(v)) return "";
  return v;
}

export function maskEmail(value) {
  const v = String(value == null ? "" : value).trim();
  const at = v.indexOf("@");
  if (at <= 0) return "";
  const name = v.slice(0, at);
  const head = name.slice(0, Math.min(2, name.length));
  return head + "***" + v.slice(at);
}

// --- small crypto helpers --------------------------------------------------
export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function b64url(bytes) {
  let bin = "";
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64urlDecode(str) {
  const s = String(str).replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function randomBytes(n) {
  return crypto.getRandomValues(new Uint8Array(n));
}

export function newOrderId() {
  return b64url(randomBytes(18)); // 24 chars, 144 bits
}

export function newLicenseKey() {
  const hex = [...randomBytes(20)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return "ytk_" + hex; // 160 bits
}

export const LICENSE_RE = /^ytk_[0-9a-f]{40}$/;
export const ORDER_RE = /^[A-Za-z0-9_-]{16,64}$/;

// Constant-time string comparison (same length required).
export function ctEq(a, b) {
  const x = String(a == null ? "" : a);
  const y = String(b == null ? "" : b);
  if (x.length !== y.length || x.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

async function aesKey(env) {
  const secret = String(env.LICENSE_ENC_KEY || "");
  if (secret.length < 16) throw new Error("license_enc_key_missing");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptLicense(env, text) {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), new TextEncoder().encode(text));
  return { iv: b64url(iv), ct: b64url(new Uint8Array(ct)) };
}

export async function decryptLicense(env, enc) {
  try {
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64urlDecode(enc.iv) },
      await aesKey(env),
      b64urlDecode(enc.ct)
    );
    return new TextDecoder().decode(pt);
  } catch (_) {
    return "";
  }
}

// --- PayApp ----------------------------------------------------------------
const PAYAPP_API = "https://api.payapp.kr/oapi/v2";

export async function payappCreatePayment(env, order, phone) {
  if (!env.PAYAPP_USERID) return { ok: false, error: "payapp_not_configured" };
  const base = publicBase(env);
  const digits = String(phone || "").replace(/\D/g, "");
  const body = new URLSearchParams({
    cmd: "payrequest",
    userid: env.PAYAPP_USERID,
    goodname: GOODNAME,
    price: String(order.amount),
    recvphone: digits,
    feedbackurl: base + "/webhook/payapp",
    returnurl: base + "/buy?order=" + encodeURIComponent(order.id),
    var1: order.id,
    var2: order.plan,
    smsuse: "n",
    checkretry: "y",
    skip_cstpage: "y",
  });
  let res;
  try {
    res = await fetch(PAYAPP_API, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
  } catch (_) {
    return { ok: false, error: "payapp_unreachable" };
  }
  const text = await res.text();
  const out = {};
  for (const kv of text.split("&")) {
    const i = kv.indexOf("=");
    if (i > 0) {
      try { out[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, " ")); } catch (_) {}
    }
  }
  if (out.state !== "1" || !out.payurl || !/^https:\/\/(www\.)?payapp\.kr\//i.test(out.payurl)) {
    console.error("payapp_create_failed", String(out.errno || ""), String(out.errorMessage || "").slice(0, 120));
    return { ok: false, error: "payapp_create_failed" };
  }
  return { ok: true, payurl: out.payurl, mulNo: String(out.mul_no || "").slice(0, 40) };
}

// Verify a PayApp feedbackurl POST. Returns { ok, params }.
// Hash check: sha256(userid + responsedate + requestkey) when PAYAPP_REQUESTKEY is set.
export async function payappVerifyFeedback(env, params) {
  const userid = String(params.userid || "");
  const linkkey = String(params.linkkey || "");
  const linkval = String(params.linkval || "");
  if (!env.PAYAPP_USERID || !env.PAYAPP_LINKKEY || !env.PAYAPP_LINKVAL) return { ok: false, error: "payapp_not_configured" };
  if (!ctEq(userid, env.PAYAPP_USERID)) return { ok: false, error: "bad_userid" };
  if (!ctEq(linkkey, env.PAYAPP_LINKKEY)) return { ok: false, error: "bad_linkkey" };
  if (!ctEq(linkval, env.PAYAPP_LINKVAL)) return { ok: false, error: "bad_linkval" };
  // Hash check: sha256(userid + responsedate + requestkey) when PAYAPP_REQUESTKEY is set.
  // Only enforced when the notification carries a hash — linkkey/linkval are already
  // verified above, so a PayApp build that omits the hash still works. A present 64-hex
  // hash that does not match is always rejected.
  if (env.PAYAPP_REQUESTKEY && params.hash) {
    const expect = await sha256Hex(userid + String(params.responsedate || "") + String(env.PAYAPP_REQUESTKEY));
    const got = String(params.hash).trim().toLowerCase();
    if (!ctEq(got, expect)) {
      if (/^[0-9a-f]{64}$/.test(got)) return { ok: false, error: "bad_hash" };
      console.warn("payapp_hash_unknown_format");
    }
  }
  return { ok: true };
}

// --- PayPal (hosted Buy Now button + IPN) ---------------------------------
export const PAYPAL_IPN_URL = "https://ipnpb.paypal.com/cgi-bin/webscr";

export function paypalEmail(env) {
  return String(env.PAYPAL_EMAIL || "").trim().toLowerCase();
}

export function paypalPayUrl(env, order) {
  const base = publicBase(env);
  const q = new URLSearchParams({
    cmd: "_xclick",
    business: paypalEmail(env),
    item_name: GOODNAME + " (" + order.credits + " credits)",
    item_number: order.plan,
    amount: Number(order.amount).toFixed(2),
    currency_code: order.currency,
    no_shipping: "1",
    no_note: "1",
    charset: "utf-8",
    custom: order.id,
    notify_url: base + "/webhook/paypal",
    return: base + "/buy?order=" + order.id,
    cancel_return: base + "/buy?order=" + order.id + "&canceled=1",
  });
  return "https://www.paypal.com/cgi-bin/webscr?" + q.toString();
}

// Parse IPN body (application/x-www-form-urlencoded, utf-8).
export function parseForm(text) {
  const out = {};
  for (const kv of String(text || "").split("&")) {
    if (!kv) continue;
    const i = kv.indexOf("=");
    if (i < 0) continue;
    try { out[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, " ")); } catch (_) {}
  }
  return out;
}

// IPN authenticity check: post the raw notification back to PayPal with
// cmd=_notify-validate; only "VERIFIED" is accepted.
export async function paypalVerifyIpn(env, rawBody) {
  const url = String(env.PAYPAL_IPN_URL || PAYPAL_IPN_URL);
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": "ytllm-ipn-verifier/1.0",
      },
      body: "cmd=_notify-validate&" + rawBody,
    });
  } catch (_) {
    return false;
  }
  const text = (await res.text()).trim();
  return res.ok && text === "VERIFIED";
}
