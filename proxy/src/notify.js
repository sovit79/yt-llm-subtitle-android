// Sale alert to the owner via Telegram.
// Disabled unless both SALE_TG_TOKEN (bot token) and SALE_TG_CHAT (chat id) are set.
// Never throws: a failed alert must never fail a payment webhook.

const TG_API = "https://api.telegram.org";

function krw(n) {
  const num = Math.round(Number(n) || 0);
  return "₩" + String(num).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function usd(n) {
  return "$" + (Number(n) || 0).toFixed(2);
}

function compact(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

// Pure text builder (unit-tested).
export function saleAlertText(sale) {
  const s = sale || {};
  const provider = s.provider === "paypal" ? "PayPal" : s.provider === "payapp" ? "페이앱" : String(s.provider || "");
  const amount = s.provider === "paypal" ? usd(s.amount) : krw(s.amount);
  const lines = [
    "💰 결제 완료 · " + provider,
    amount + " → " + compact(s.credits) + "크레딧" + (s.plan ? " (" + String(s.plan).slice(0, 24) + ")" : ""),
    "주문 " + String(s.orderId || "").slice(0, 8) + (s.ref ? " · ref " + String(s.ref).slice(0, 24) : ""),
  ];
  return lines.join("\n");
}

// Sends the alert. Returns { ok, skipped?, reason? }; never rejects.
export async function notifySale(env, sale) {
  const token = String((env && env.SALE_TG_TOKEN) || "").trim();
  const chat = String((env && env.SALE_TG_CHAT) || "").trim();
  if (!token || !chat) return { ok: false, skipped: true };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(TG_API + "/bot" + token + "/sendMessage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chat, text: saleAlertText(sale), disable_web_page_preview: true }),
      signal: controller.signal,
    });
    if (!res || !res.ok) {
      console.warn("sale_notify_failed", res ? res.status : 0);
      return { ok: false };
    }
    return { ok: true };
  } catch (e) {
    console.warn("sale_notify_error", String((e && e.message) || e).slice(0, 120));
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}
