// Durable Object "Store" — license keys (hashed), credit ledger, orders,
// webhook idempotency and small rate-limit counters. One instance ("main").
// All mutations are serialized by the Durable Object, so credit spends and
// order->license grants cannot race.

// The only buy-page beacon names the worker counts (buy.js bump()).
export const FUNNEL_EVENTS = ["plan_select", "pay_no_plan", "email_invalid", "phone_invalid", "checkout_err"];

const H = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const j = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: H });
const now = () => Date.now();
// Every state transition stamps updatedAt through this one helper so paid /
// refunded / canceled / patched orders all expose when they last changed.
function touch(rec) {
  rec.updatedAt = now();
  return rec;
}

async function get(store, key) {
  const v = await store.state.storage.get(key);
  return v === undefined ? null : v;
}
async function put(store, key, val) {
  await store.state.storage.put(key, val);
  return val;
}

// UTM is analytics-only metadata on an order. Legacy orders (no utm field)
// normalize to null so order_list/order_get stay backward compatible.
const UTM_FIELDS = ["source", "medium", "campaign", "content"];
function normalizeUtm(u) {
  if (!u || typeof u !== "object" || Array.isArray(u)) return null;
  const out = {};
  for (const k of UTM_FIELDS) {
    if (typeof u[k] === "string" && u[k]) out[k] = u[k].slice(0, 64);
  }
  return out;
}


const AI_SERVERS = ["amr", "gemini"];
function normalizeAiSettings(rec) {
  if (!rec || typeof rec !== "object") return null;
  if (rec.servers && typeof rec.servers === "object") {
    return {
      active: AI_SERVERS.includes(rec.active) ? rec.active : "amr",
      servers: {
        amr: (rec.servers.amr && typeof rec.servers.amr === "object") ? rec.servers.amr : {},
        gemini: (rec.servers.gemini && typeof rec.servers.gemini === "object") ? rec.servers.gemini : {},
      },
      updatedAt: rec.updatedAt || 0,
    };
  }
  // Legacy flat record -> its slot, active.
  const slot = String(rec.baseUrl || "").includes("gemini.") ? "gemini" : "amr";
  const servers = { amr: {}, gemini: {} };
  servers[slot] = { baseUrl: rec.baseUrl || "", model: rec.model || "", apiKeyEnc: rec.apiKeyEnc || null, updatedAt: rec.updatedAt || 0 };
  return { active: slot, servers, updatedAt: rec.updatedAt || 0 };
}

const OPS = {
  async ping() {
    return { ok: true, ts: now() };
  },
  // ---- licenses ---------------------------------------------------------
  async license_get(store, p) {
    if (typeof p.hash !== "string" || !/^[0-9a-f]{64}$/.test(p.hash)) return { ok: false, error: "bad_hash" };
    return { ok: true, license: await get(store, "lic:" + p.hash) };
  },

  async license_grant(store, p) {
    if (typeof p.hash !== "string" || !/^[0-9a-f]{64}$/.test(p.hash)) return { ok: false, error: "bad_hash" };
    const credits = Math.floor(Number(p.credits));
    if (!Number.isFinite(credits) || credits < 0 || credits > 50_000_000) return { ok: false, error: "bad_credits" };
    const key = "lic:" + p.hash;
    let rec = await get(store, key);
    let created = false;
    if (!rec) {
      rec = {
        hash: p.hash,
        id: p.hash.slice(0, 10),
        credits: 0,
        totalGranted: 0,
        totalSpent: 0,
        tokens: 0,
        createdAt: now(),
        lastUsedAt: 0,
        disabled: false,
        note: String(p.note || "").slice(0, 80),
        source: String(p.source || "").slice(0, 40),
      };
      created = true;
    }
    rec.credits = Math.max(0, (rec.credits || 0) + credits);
    rec.totalGranted = (rec.totalGranted || 0) + credits;
    rec.lastGrantAt = now();
    if (p.unlimited) rec.unlimited = true;
    if (p.keyEnc && typeof p.keyEnc === "object" && p.keyEnc.iv && p.keyEnc.ct) rec.keyEnc = { iv: String(p.keyEnc.iv).slice(0, 64), ct: String(p.keyEnc.ct).slice(0, 256) };
    if (p.note) rec.lastNote = String(p.note).slice(0, 80);
    await put(store, key, rec);
    return { ok: true, created, license: rec };
  },

  // Deduct credits atomically. Only refuses when the license is missing or
  // disabled; going to 0 (never below) is allowed because the charge is the
  // price of an upstream call that already happened.
  async license_charge(store, p) {
    if (typeof p.hash !== "string" || !/^[0-9a-f]{64}$/.test(p.hash)) return { ok: false, error: "bad_hash" };
    const charge = Math.max(0, Math.floor(Number(p.credits) || 0));
    const tokens = Math.max(0, Math.floor(Number(p.tokens) || 0));
    const key = "lic:" + p.hash;
    const rec = await get(store, key);
    if (!rec) return { ok: false, error: "not_found" };
    if (rec.disabled) return { ok: false, error: "disabled" };
    const charged = rec.unlimited ? 0 : charge;
    // hold:true settles a reservation taken by license_hold before the upstream
    // call: give the reserved credit back, then charge the real amount.
    if (p.hold === true && (rec.heldCredits || 0) > 0) {
      rec.heldCredits = rec.heldCredits - 1;
      rec.credits = (rec.credits || 0) + 1;
    }
    rec.credits = Math.max(0, (rec.credits || 0) - charged);
    rec.totalSpent = (rec.totalSpent || 0) + charged;
    rec.tokens = (rec.tokens || 0) + tokens;
    rec.usageCount = (rec.usageCount || 0) + 1;
    rec.lastUsedAt = now();
    await put(store, key, rec);
    return { ok: true, credits: rec.credits, charged, unlimited: !!rec.unlimited };
  },

  // Reserve 1 credit BEFORE the upstream call (Strix 2027-01 credit race).
  // The DO serializes these calls, so a 1-credit license can only hand out one
  // hold; every concurrent request after that gets insufficient_credits instead
  // of all of them passing the `credits < 1` pre-check.
  async license_hold(store, p) {
    if (typeof p.hash !== "string" || !/^[0-9a-f]{64}$/.test(p.hash)) return { ok: false, error: "bad_hash" };
    const key = "lic:" + p.hash;
    const rec = await get(store, key);
    if (!rec) return { ok: false, error: "not_found" };
    if (rec.disabled) return { ok: false, error: "disabled" };
    if (rec.unlimited) return { ok: true, held: 0, credits: rec.credits || 0, unlimited: true };
    if ((rec.credits | 0) < 1) return { ok: false, error: "insufficient_credits", credits: rec.credits || 0 };
    rec.credits = (rec.credits || 0) - 1;
    rec.heldCredits = (rec.heldCredits || 0) + 1;
    await put(store, key, rec);
    return { ok: true, held: 1, credits: rec.credits, unlimited: false };
  },

  // Release a hold when the upstream call failed (the reserved credit returns).
  async license_unhold(store, p) {
    if (typeof p.hash !== "string" || !/^[0-9a-f]{64}$/.test(p.hash)) return { ok: false, error: "bad_hash" };
    const key = "lic:" + p.hash;
    const rec = await get(store, key);
    if (!rec) return { ok: false, error: "not_found" };
    if ((rec.heldCredits || 0) > 0) {
      rec.heldCredits = rec.heldCredits - 1;
      if (!rec.unlimited) rec.credits = (rec.credits || 0) + 1;
      await put(store, key, rec);
      return { ok: true, released: 1, credits: rec.credits };
    }
    return { ok: true, released: 0, credits: rec.credits || 0 };
  },

  async license_disable(store, p) {
    if (typeof p.hash !== "string" || !/^[0-9a-f]{64}$/.test(p.hash)) return { ok: false, error: "bad_hash" };
    const key = "lic:" + p.hash;
    const rec = await get(store, key);
    if (!rec) return { ok: false, error: "not_found" };
    rec.disabled = !!p.disabled;
    await put(store, key, rec);
    return { ok: true, license: rec };
  },

  // ---- orders -----------------------------------------------------------
  async order_create(store, p) {
    const o = p.order;
    if (!o || typeof o.id !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(o.id)) return { ok: false, error: "bad_order" };
    const key = "ord:" + o.id;
    const existing = await get(store, key);
    if (existing) { existing.duplicate = true; return { ok: true, order: existing }; }
    const rec = { ...o };
    rec.utm = normalizeUtm(o.utm != null ? o.utm : p.utm) || {};
    await put(store, key, rec);
    // keep a short recent list for support lookups (ids only, no secrets)
    const recent = (await get(store, "recent")) || [];
    recent.unshift(rec.id);
    if (recent.length > 200) recent.length = 200;
    await put(store, "recent", recent);
    return { ok: true, order: rec };
  },

  async order_get(store, p) {
    if (typeof p.id !== "string") return { ok: false, error: "bad_id" };
    const rec = await get(store, "ord:" + p.id);
    if (rec && typeof rec === "object") rec.utm = normalizeUtm(rec.utm);
    return { ok: true, order: rec };
  },

  // Admin listing: newest first, capped so the DO response stays small.
  async order_list(store, p) {
    const limit = Math.min(Math.max(Math.floor(Number(p.limit)) || 100, 1), 500);
    const offset = Math.min(Math.max(Math.floor(Number(p.offset)) || 0, 0), 100000);
    const status = typeof p.status === "string" ? p.status.slice(0, 24) : "";
    const map = await store.state.storage.list({ prefix: "ord:", limit: 1000 });
    const orders = [];
    for (const v of map.values()) {
      if (!v || typeof v !== "object") continue;
      if (status && v.status !== status) continue;
      const o = { ...v };
      delete o.licenseEnc;
      o.utm = normalizeUtm(v.utm);
      orders.push(o);
    }
    orders.sort((a, b) => (b.createdAt || b.updatedAt || 0) - (a.createdAt || a.updatedAt || 0));
    return { ok: true, orders: orders.slice(offset, offset + limit), total: orders.length, limit, offset };
  },

  // Admin hard-delete of an order record. License/credits are untouched.
  async order_delete(store, p) {
    if (typeof p.id !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(p.id)) return { ok: false, error: "bad_id" };
    const key = "ord:" + p.id;
    const rec = await get(store, key);
    if (!rec) return { ok: false, error: "not_found" };
    await store.state.storage.delete(key);
    const recent = (await get(store, "recent")) || [];
    const ri = recent.indexOf(p.id);
    if (ri >= 0) { recent.splice(ri, 1); await put(store, "recent", recent); }
    if (rec.emailHash) {
      const mapKey = "eml:" + rec.emailHash;
      const ids = (await get(store, mapKey)) || [];
      const ii = ids.indexOf(p.id);
      if (ii >= 0) { ids.splice(ii, 1); await put(store, mapKey, ids); }
    }
    return { ok: true, deleted: p.id, status: rec.status || "" };
  },

  // Admin bulk delete by status (e.g. clearing test pending orders).
  async order_delete_bulk(store, p) {
    const status = typeof p.status === "string" ? p.status.slice(0, 24) : "";
    if (!status) return { ok: false, error: "bad_status" };
    const map = await store.state.storage.list({ prefix: "ord:", limit: 1000 });
    let deleted = 0;
    const deletedIds = new Set();
    for (const [key, v] of map) {
      if (!v || v.status !== status) continue;
      await store.state.storage.delete(key);
      deleted++;
      deletedIds.add(v.id);
      if (v.emailHash) {
        const mapKey = "eml:" + v.emailHash;
        const ids = (await get(store, mapKey)) || [];
        const kept = ids.filter((x) => x !== v.id);
        if (kept.length !== ids.length) await put(store, mapKey, kept);
      }
    }
    if (deletedIds.size) {
      const recent = (await get(store, "recent")) || [];
      await put(store, "recent", recent.filter((x) => !deletedIds.has(x)));
    }
    return { ok: true, deleted, status };
  },

  // The single admin unlimited-use license, if it exists yet.
  async unlimited_get(store, p) {
    const map = await store.state.storage.list({ prefix: "lic:" });
    for (const [, l] of map) {
      if (l && l.unlimited && !l.disabled) return { ok: true, license: l };
    }
    return { ok: true, license: null };
  },

  // Per-call usage log (where/when each license was used).
  async usage_log(store, p) {
    const ts = now();
    const rec = {
      ts,
      hash: typeof p.hash === "string" ? p.hash.slice(0, 64) : "",
      id: typeof p.hash === "string" ? p.hash.slice(0, 10) : "",
      email: String(p.email || "").slice(0, 120),
      unlimited: !!p.unlimited,
      model: String(p.model || "").slice(0, 80),
      tokens: Math.max(0, Math.floor(Number(p.tokens) || 0)),
      charge: Math.max(0, Math.floor(Number(p.charge) || 0)),
      chars: Math.max(0, Math.floor(Number(p.chars) || 0)),
      ip: String(p.ip || "").slice(0, 64),
      country: String(p.country || "").slice(0, 8),
      ua: String(p.ua || "").slice(0, 160),
      src: String(p.src || "").slice(0, 24),
      fallback: !!p.fallback,
    };
    const key = "use:" + String(ts).padStart(14, "0") + ":" + Math.random().toString(36).slice(2, 10);
    await put(store, key, rec);
    return { ok: true };
  },

  async usage_list(store, p) {
    const limit = Math.min(Math.max(Math.floor(Number(p.limit)) || 20, 1), 200);
    const offset = Math.min(Math.max(Math.floor(Number(p.offset)) || 0, 0), 100000);
    const hash = typeof p.hash === "string" && /^[0-9a-f]{64}$/.test(p.hash) ? p.hash : "";
    const map = await store.state.storage.list({ prefix: "use:" });
    const rows = [];
    for (const [, v] of map) {
      if (!v || typeof v !== "object") continue;
      if (hash && v.hash !== hash) continue;
      rows.push(v);
    }
    rows.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    return { ok: true, usage: rows.slice(offset, offset + limit), total: rows.length, limit, offset };
  },

  async order_update(store, p) {
    if (typeof p.id !== "string") return { ok: false, error: "bad_id" };
    const key = "ord:" + p.id;
    const rec = await get(store, key);
    if (!rec) return { ok: false, error: "not_found" };
    const patch = p.patch && typeof p.patch === "object" ? p.patch : {};
    for (const k of ["payappMulNo", "providerRef", "phoneTail"]) {
      if (patch[k] != null) rec[k] = String(patch[k]).slice(0, 80);
    }
    if (patch.payurlIssuedAt != null) {
      const issued = Math.floor(Number(patch.payurlIssuedAt));
      if (Number.isFinite(issued) && issued > 0) rec.payurlIssuedAt = issued;
    }
    for (const k of ["keyEmailedAt", "keyResendAt"]) {
      if (patch[k] != null) rec[k] = Math.floor(Number(patch[k]) || 0);
    }
    // Only a still-pending order may be marked failed (e.g. provider link failed).
    if (patch.status === "failed" && rec.status === "pending") {
      rec.status = "failed";
      rec.failedAt = Math.floor(Number(patch.failedAt)) || now();
    }
    touch(rec);
    await put(store, key, rec);
    return { ok: true, order: rec };
  },

  // Mark order paid + grant credits. Idempotent: a second call with the same
  // order returns already:true without granting again.
  async order_pay(store, p) {
    if (typeof p.id !== "string") return { ok: false, error: "bad_id" };
    const key = "ord:" + p.id;
    const rec = await get(store, key);
    if (!rec) return { ok: false, reason: "not_found" };
    if (rec.status === "paid") return { ok: true, already: true, order: rec };
    if (rec.status !== "pending") return { ok: false, reason: "bad_status", order: rec };
    const paid = Number(p.paidAmount);
    if (!Number.isFinite(paid) || Math.abs(paid - Number(rec.amount)) > 0.005) {
      return { ok: false, reason: "amount_mismatch", order: rec };
    }
    // idempotency on provider reference (mul_no / txn_id)
    if (p.providerRef) {
      const txKey = "tx:" + rec.provider + ":" + p.providerRef;
      const prev = await get(store, txKey);
      if (prev && prev !== rec.id) return { ok: false, reason: "tx_used" };
      await put(store, txKey, rec.id);
    }
    const licKey = "lic:" + rec.licenseHash;
    let lic = await get(store, licKey);
    let created = false;
    if (!lic) {
      lic = {
        hash: rec.licenseHash,
        id: rec.licenseHash.slice(0, 10),
        credits: 0,
        totalGranted: 0,
        totalSpent: 0,
        tokens: 0,
        createdAt: now(),
        lastUsedAt: 0,
        disabled: false,
        note: rec.plan,
        source: rec.provider,
      };
      created = true;
    }
    lic.credits = Math.max(0, (lic.credits || 0) + rec.credits);
    lic.totalGranted = (lic.totalGranted || 0) + rec.credits;
    lic.lastGrantAt = now();
    if (rec.email) lic.email = rec.email;
    await put(store, licKey, lic);
    rec.status = "paid";
    rec.paidAt = now();
    rec.providerRef = String(p.providerRef || "").slice(0, 80);
    rec.paidAmount = paid;
    touch(rec);
    await put(store, key, rec);
    // remember which orders belong to this contact email so lost keys can be re-sent
    if (rec.emailHash) {
      const mapKey = "eml:" + rec.emailHash;
      const ids = (await get(store, mapKey)) || [];
      if (!ids.includes(rec.id)) {
        ids.unshift(rec.id);
        if (ids.length > 20) ids.length = 20;
        await put(store, mapKey, ids);
      }
    }
    return { ok: true, already: false, created, order: rec, credits: lic.credits };
  },

  // Refund / chargeback: claw back the order's credits (never below zero).
  async order_refund(store, p) {
    if (typeof p.id !== "string") return { ok: false, error: "bad_id" };
    const key = "ord:" + p.id;
    const rec = await get(store, key);
    if (!rec) return { ok: false, reason: "not_found" };
    if (rec.status === "refunded") return { ok: true, already: true, order: rec };
    if (rec.status !== "paid") {
      rec.status = "canceled";
      rec.canceledAt = now();
      touch(rec);
      await put(store, key, rec);
      return { ok: true, canceled: true, order: rec };
    }
    const want = Math.max(0, Math.floor(Number(p.deduct == null ? rec.credits : p.deduct)));
    const licKey = "lic:" + rec.licenseHash;
    const lic = await get(store, licKey);
    const claw = lic ? Math.min(want, rec.credits, lic.credits || 0) : 0;
    if (lic) {
      lic.credits = Math.max(0, (lic.credits || 0) - claw);
      lic.totalRefunded = (lic.totalRefunded || 0) + claw;
      await put(store, licKey, lic);
    }
    rec.status = "refunded";
    rec.refundedAt = now();
    rec.refundReason = String(p.reason || "").slice(0, 80);
    rec.clawedBack = claw;
    touch(rec);
    await put(store, key, rec);
    return { ok: true, order: rec, clawedBack: claw, credits: lic ? lic.credits : 0 };
  },

  // Orders that were paid with this contact email (emailHash = sha256(normalized email)).
  // Returns ids only; the caller reads and decrypts each order's license key.
  async email_orders(store, p) {
    if (typeof p.emailHash !== "string" || !/^[0-9a-f]{64}$/.test(p.emailHash)) return { ok: false, error: "bad_hash" };
    const ids = (await get(store, "eml:" + p.emailHash)) || [];
    return { ok: true, orderIds: ids };
  },

  // ---- dashboard statistics (admin) ------------------------------------
  async stats(store, p) {
    const ordersMap = await store.state.storage.list({ prefix: "ord:" });
    const licMap = await store.state.storage.list({ prefix: "lic:" });
    const t = now();
    const day30 = t - 30 * 86400000;
    const byStatus = { pending: 0, paid: 0, refunded: 0, canceled: 0 };
    const revenue = { KRW: 0, USD: 0 };
    const revenue30 = { KRW: 0, USD: 0 };
    const refunded = { KRW: 0, USD: 0 };
    let totalOrders = 0, paidCount = 0, creditsGranted = 0;
    for (const [, o] of ordersMap) {
      if (!o) continue;
      totalOrders++;
      byStatus[o.status] = (byStatus[o.status] || 0) + 1;
      const cur = o.currency === "USD" ? "USD" : "KRW";
      if (o.status === "paid") {
        paidCount++;
        revenue[cur] += Number(o.amount) || 0;
        creditsGranted += Number(o.credits) || 0;
        if ((o.paidAt || 0) >= day30) revenue30[cur] += Number(o.amount) || 0;
      }
      if (o.status === "refunded") refunded[cur] += Number(o.amount) || 0;
    }
    let licenses = 0, creditsLeft = 0, creditsSpent = 0, tokens = 0, disabled = 0;
    for (const [, l] of licMap) {
      if (!l) continue;
      licenses++;
      creditsLeft += Number(l.credits) || 0;
      creditsSpent += Number(l.totalSpent) || 0;
      tokens += Number(l.tokens) || 0;
      if (l.disabled) disabled++;
    }
    return { ok: true, stats: { totalOrders, byStatus, revenue, revenue30, refunded, paidCount, creditsGranted, licenses, creditsLeft, creditsSpent, tokens, disabled } };
  },

  // ---- admin AI upstream settings --------------------------------------
  // One record ("ai:settings") holding BOTH servers plus which one is
  // active: { active:"amr"|"gemini", servers:{ amr:{baseUrl,model,
  // apiKeyEnc,updatedAt}, gemini:{...} }, updatedAt }. Only the active
  // server is used for translation; switching is one button in admin.
  // API keys are stored AES-GCM encrypted by the caller (index.js); the
  // plaintext never reaches the Store and is never returned to the admin UI.
  // Legacy flat records { baseUrl, model, apiKeyEnc } migrate into the slot
  // their base URL belongs to (gemini.* -> gemini, anything else -> amr).
  async settings_get(store) {
    return { ok: true, settings: normalizeAiSettings(await get(store, "ai:settings")) };
  },

  // Merge semantics per server slot: only non-empty fields overwrite, so
  // saving with a blank API key field keeps that slot's stored key.
  // p.server picks the slot (default: the active one), p.active switches
  // the active server, reset:true clears everything back to env vars.
  async settings_set(store, p) {
    if (p.reset) {
      await store.state.storage.delete("ai:settings");
      return { ok: true, settings: null };
    }
    const rec = normalizeAiSettings(await get(store, "ai:settings")) ||
      { active: "amr", servers: { amr: {}, gemini: {} } };
    const slot = AI_SERVERS.includes(p.server) ? p.server : rec.active;
    const srv = rec.servers[slot] || (rec.servers[slot] = {});
    let touched = false;
    if (typeof p.baseUrl === "string" && p.baseUrl.trim()) { srv.baseUrl = p.baseUrl.trim().slice(0, 300); touched = true; }
    if (typeof p.model === "string" && p.model.trim()) { srv.model = p.model.trim().slice(0, 120); touched = true; }
    if (p.apiKeyEnc && typeof p.apiKeyEnc === "object" && p.apiKeyEnc.iv && p.apiKeyEnc.ct) {
      srv.apiKeyEnc = { iv: String(p.apiKeyEnc.iv).slice(0, 64), ct: String(p.apiKeyEnc.ct).slice(0, 1024) };
      touched = true;
    }
    if (touched) srv.updatedAt = now();
    if (AI_SERVERS.includes(p.active)) rec.active = p.active;
    rec.updatedAt = now();
    await put(store, "ai:settings", rec);
    return { ok: true, settings: rec };
  },

  // ---- rate limiting ----------------------------------------------------
  async rl_hit(store, p) {
    const key = "rl:" + String(p.key || "").slice(0, 160);
    const windowSec = Math.max(1, Math.min(86400, Number(p.windowSec) || 60));
    const limit = Math.max(1, Math.min(1_000_000, Number(p.limit) || 10));
    const t = now();
    let rec = await get(store, key);
    if (!rec || rec.exp < t) rec = { c: 0, exp: t + windowSec * 1000 };
    rec.c += 1;
    await put(store, key, rec);
    return { ok: rec.c <= limit, count: rec.c, limit };
  },
  // Read-only counterpart of rl_hit: lets a handler enforce a counter it wrote
  // on earlier failures (Strix 2027-01: admin auth failure counter was never read).
  async rl_peek(store, p) {
    const key = "rl:" + String(p.key || "").slice(0, 160);
    const limit = Math.max(1, Math.min(1_000_000, Number(p.limit) || 10));
    const rec = await get(store, key);
    if (!rec || rec.exp < now()) return { ok: true, count: 0, limit };
    return { ok: rec.c < limit, count: rec.c, limit };
  },
  // ---- Vercel AI Gateway fallback telemetry (2026-12-27) ----------------
  async fallback_ping(store, p) {
    const rec = (await get(store, "fb:stat")) || { count: 0 };
    rec.count = (rec.count || 0) + 1;
    rec.lastAt = now();
    rec.lastFromStatus = Number(p.fromStatus) || 0;
    rec.lastModel = String(p.model || "").slice(0, 60);
    await put(store, "fb:stat", rec);
    return { ok: true, count: rec.count, stat: rec };
  },

  async fallback_stat(store) {
    return { ok: true, stat: await get(store, "fb:stat") };
  },
  // ---- buy-page funnel beacons (2027-01-01) ------------------------------
  // buy.js sends GET /health?ev=<name>&plan=<plan>&lang=<lang> on every step of
  // the pre-checkout funnel. Only the 5 known names are counted; anything else
  // is ignored so the endpoint cannot be used to grow storage.
  async ev_ping(store, p) {
    const ev = String(p.ev || "");
    if (!FUNNEL_EVENTS.includes(ev)) return { ok: false, error: "bad_event" };
    const rec = (await get(store, "ev:stat")) || {};
    rec.counts = rec.counts || {};
    rec.counts[ev] = (rec.counts[ev] || 0) + 1;
    rec.total = (rec.total || 0) + 1;
    rec.firstAt = rec.firstAt || now();
    rec.lastAt = now();
    const plan = String(p.plan || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24) || "none";
    rec.byPlan = rec.byPlan || {};
    const pk = ev + "|" + plan;
    if (rec.byPlan[pk] !== undefined || Object.keys(rec.byPlan).length < 120) {
      rec.byPlan[pk] = (rec.byPlan[pk] || 0) + 1;
    }
    const day = new Date().toISOString().slice(0, 10);
    rec.byDay = rec.byDay || {};
    rec.byDay[day] = rec.byDay[day] || {};
    rec.byDay[day][ev] = (rec.byDay[day][ev] || 0) + 1;
    const days = Object.keys(rec.byDay).sort();
    for (const d of days.slice(0, Math.max(0, days.length - 31))) delete rec.byDay[d];
    await put(store, "ev:stat", rec);
    return { ok: true, counts: rec.counts, total: rec.total };
  },

  async ev_stat(store) {
    const rec = (await get(store, "ev:stat")) || {};
    return {
      ok: true,
      events: {
        counts: rec.counts || {},
        byPlan: rec.byPlan || {},
        byDay: rec.byDay || {},
        total: rec.total || 0,
        firstAt: rec.firstAt || 0,
        lastAt: rec.lastAt || 0,
      },
    };
  },
};

export class Store {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(req) {
    const op = new URL(req.url).pathname.replace(/^\/+/, "");
    let payload = {};
    try { payload = await req.json(); } catch (_) {}
    const fn = OPS[op];
    if (!fn) return j({ ok: false, error: "unknown_op" }, 404);
    try {
      return j(await fn(this, payload || {}));
    } catch (e) {
      console.error("store_error", op, String((e && e.message) || e));
      return j({ ok: false, error: "store_error" }, 500);
    }
  }
}

export async function storeCall(env, op, payload = {}) {
  if (!env || !env.STORE) throw new Error("store_binding_missing");
  const id = env.STORE.idFromName("main");
  const stub = env.STORE.get(id);
  const res = await stub.fetch("https://store/" + op, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload || {}),
  });
  return await res.json();
}
