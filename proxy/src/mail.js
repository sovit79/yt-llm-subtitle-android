// Transactional email for the Chrome extension credit store.
// Sends the license key to the buyer's email right after payment and again
// when the buyer asks for a re-send ("키를 잃어버렸어요").
//
// Transport (checked in order):
//   1. FORMSUBMIT_TO   -> formsubmit.co form POST (owner gets a copy + buyer gets an autoresponse)
//   2. RESEND_API_KEY  -> POST https://api.resend.com/emails  (MAIL_FROM must be a Resend-verified sender)
//   3. env.EMAIL       -> Cloudflare Email Sending binding ([[send_email]] name = "EMAIL")
// A missing transport is not an error: callers log it and the key is still shown on the page.

import { PLANS, maskEmail, publicBase } from "./payments.js";

export const DEFAULT_MAIL_FROM = "AI 자막 리번역 <noreply@myskill.cloud>";
export const DEFAULT_REPLY_TO = "sovit79@gmail.com";

export function mailFrom(env) {
  return String(env.MAIL_FROM || DEFAULT_MAIL_FROM);
}

export function emailConfigured(env) {
  return !!(env && (env.FORMSUBMIT_TO || env.RESEND_API_KEY || env.EMAIL));
}

// FormSubmit (formsubmit.co): one form POST delivers a copy to the owner inbox AND,
// via _autoresponse, a copy to the buyer address in the `email` field. Autoresponse
// only works on non-AJAX submissions with reCAPTCHA left enabled (FormSubmit rule).
// The owner must click the "Activate Form" link mailed on the first submission.
export async function sendFormSubmit(env, { to, subject, text }) {
  const owner = String(env.FORMSUBMIT_TO || "").trim();
  if (!owner) return { ok: false, error: "formsubmit_not_configured" };
  const form = new URLSearchParams();
  form.set("email", to);
  form.set("to_email", to);
  form.set("_subject", subject);
  form.set("_template", "table");
  form.set("_autoresponse", text);
  form.set("message", text);
  const ccAddr = String(env.FORMSUBMIT_CC || env.MAIL_BCC || "").trim();
  if (ccAddr) form.set("_cc", ccAddr);
  const res = await fetch("https://formsubmit.co/" + encodeURIComponent(owner), {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "text/html,application/xhtml+xml",
      origin: "https://yt-llm-subtitle-proxy.sovit79.workers.dev",
      referer: "https://yt-llm-subtitle-proxy.sovit79.workers.dev/buy",
    },
    body: form.toString(),
  });
  const body = (await res.text()).slice(0, 4000);
  const low = body.toLowerCase();
  if (!res.ok) return { ok: false, error: "formsubmit_" + res.status + "_" + low.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) };
  if (low.includes("needs activation") || low.includes("activate form")) return { ok: false, error: "formsubmit_needs_activation" };
  if (low.includes("reCAPTCHA") && low.includes("verify")) return { ok: false, error: "formsubmit_captcha" };
  // FormSubmit answers a good non-AJAX submission with a thank-you page.
  const ok = low.includes("thank") || low.includes("success") || res.status === 200;
  return ok ? { ok: true, id: "formsubmit" } : { ok: false, error: "formsubmit_rejected" };
}

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function fmtDate(ms, lang) {
  try {
    return new Date(Number(ms) || Date.now()).toLocaleDateString(lang === "en" ? "en-US" : "ko-KR", {
      year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Seoul",
    });
  } catch (_) {
    return "";
  }
}

/**
 * Build the license-key email.
 * @param {"ko"|"en"} lang
 * @param {{key:string, plan?:string, credits?:number, amount?:number, currency?:string, paidAt?:number, createdAt?:number, id?:string}[]} items
 * @param {"paid"|"resend"} kind
 */
export function buildKeyMail(lang, items, kind, buyUrl) {
  const en = lang === "en";
  const pageUrl = buyUrl || (publicBase({}) + "/buy");
  const list = (items || []).filter((it) => it && it.key);
  const rows = list.map((it) => {
    const plan = PLANS[it.plan] || {};
    const label = plan.label || (it.currency === "USD" ? "$" + it.amount : "₩" + it.amount) || "";
    const date = fmtDate(it.paidAt || it.createdAt, lang);
    const meta = [label, (Number(it.credits) || plan.credits || 0).toLocaleString() + (en ? " credits" : "크레딧"), date].filter(Boolean).join(" · ");
    return { key: it.key, meta };
  });

  const subject = kind === "resend"
    ? (en ? "[AI Subtitle Retranslate] Your license key (re-sent)" : "[AI 자막 리번역] 라이선스 키 재발송 안내")
    : (en ? "[AI Subtitle Retranslate] Payment complete — your license key" : "[AI 자막 리번역] 크레딧 충전 완료 — 라이선스 키 안내");

  const t = en
    ? {
        hi: "Hello,",
        intro: kind === "resend"
          ? "Here are the license keys we found for this email address."
          : "Thanks for your top-up! Your license key is below and your credits are ready.",
        keyLabel: "License key",
        stepsTitle: "How to use it",
        s1: "Open a YouTube video and open the <b>AI Subtitle Retranslate</b> extension panel.",
        s2: "In the LLM list, choose <b>AI Subtitle Credit Server</b>.",
        s3: "Paste the license key into the API key field and press <b>Run translation</b>.",
        keep: "Keep this key like a password. You can also check your balance or get the key re-sent any time on the top-up page.",
        open: "Open the top-up / key page →",
        help: "Questions or refunds:",
      }
    : {
        hi: "안녕하세요,",
        intro: kind === "resend"
          ? "이 이메일로 결제한 라이선스 키를 다시 보내드립니다."
          : "크레딧 충전이 완료되었습니다. 아래 라이선스 키로 바로 번역할 수 있습니다.",
        keyLabel: "라이선스 키",
        stepsTitle: "사용 방법",
        s1: "유튜브 영상에서 <b>AI 자막 리번역</b> 확장의 패널을 엽니다.",
        s2: "LLM 목록에서 <b>AI 자막 크레딧 서버</b>를 선택합니다.",
        s3: "API 키 칸에 아래 라이선스 키를 붙여넣고 <b>번역 다시 실행</b>을 누릅니다.",
        keep: "키는 비밀번호처럼 보관하세요. 충전 페이지에서 잔액 확인과 키 재발송을 언제든 할 수 있습니다.",
        open: "충전·키 확인 페이지 열기 →",
        help: "문의·환불:",
      };

  const keyBlocksHtml = rows
    .map(
      (r) =>
        `<div style="margin:14px 0 0"><div style="font-size:12px;color:#666">${esc(r.meta)}</div>` +
        `<div style="margin-top:4px;padding:12px 14px;border:1px dashed #f0a23a;border-radius:10px;background:#fffaf0;` +
        `font-family:Consolas,Menlo,monospace;font-size:16px;letter-spacing:.5px;word-break:break-all">${esc(r.key)}</div></div>`
    )
    .join("");

  const html = `<!doctype html><html><body style="margin:0;background:#f4f5f7;padding:24px 12px;font-family:-apple-system,Segoe UI,Roboto,'Malgun Gothic',sans-serif;color:#1b1f27;line-height:1.55">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:14px;padding:24px 22px;border:1px solid #e3e6ec">
  <div style="font-size:18px;font-weight:800;margin-bottom:6px">AI 자막 리번역</div>
  <p style="margin:10px 0 0">${esc(t.hi)}</p>
  <p style="margin:6px 0 0">${esc(t.intro)}</p>
  <h3 style="margin:18px 0 0;font-size:15px">${esc(t.keyLabel)}</h3>
  ${keyBlocksHtml}
  <h3 style="margin:22px 0 6px;font-size:15px">${esc(t.stepsTitle)}</h3>
  <ol style="margin:0;padding-left:20px;font-size:14px;color:#3b4351">
    <li>${t.s1}</li><li>${t.s2}</li><li>${t.s3}</li>
  </ol>
  <p style="margin:16px 0 0;font-size:13px;color:#55607a">${esc(t.keep)}</p>
  <p style="margin:14px 0 0"><a href="${esc(pageUrl)}" style="color:#1f5fe0">${esc(t.open)}</a></p>
  <p style="margin:18px 0 0;font-size:12px;color:#7b8496">${esc(t.help)} <a href="mailto:sovit79@gmail.com" style="color:#1f5fe0">sovit79@gmail.com</a></p>
</div>
</body></html>`;

  const textLines = [
    en ? "AI Subtitle Retranslate" : "AI 자막 리번역",
    "",
    t.hi,
    t.intro,
    "",
    ...rows.flatMap((r) => [r.meta, r.key, ""]),
    t.stepsTitle + ":",
    "1. " + t.s1.replace(/<[^>]+>/g, ""),
    "2. " + t.s2.replace(/<[^>]+>/g, ""),
    "3. " + t.s3.replace(/<[^>]+>/g, ""),
    "",
    t.keep,
    t.open.replace(" →", "") + ": " + pageUrl,
    "",
    t.help + " sovit79@gmail.com",
  ];
  const text = textLines.join("\n");
  return { subject, html, text };
}

/**
 * Send one email. Returns {ok, id?, error?}. Never throws.
 */
export async function sendMail(env, { to, subject, html, text }) {
  const replyTo = String(env.MAIL_REPLY_TO || DEFAULT_REPLY_TO);
  const bcc = String(env.MAIL_BCC || "").trim();
  try {
    if (env.FORMSUBMIT_TO) {
      const r = await sendFormSubmit(env, { to, subject, text });
      if (!r.ok) console.warn(JSON.stringify({ evt: "mail_fail", transport: "formsubmit", err: r.error }));
      return r;
    }
    if (env.RESEND_API_KEY) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: "Bearer " + env.RESEND_API_KEY,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from: mailFrom(env), to: [to], subject, html, text, reply_to: replyTo,
          ...(bcc ? { bcc: bcc.split(",").map((x) => x.trim()).filter(Boolean) } : {}),
        }),
      });
      const body = await res.text();
      if (!res.ok) {
        console.warn(JSON.stringify({ evt: "mail_fail", transport: "resend", status: res.status }));
        return { ok: false, error: "resend_" + res.status };
      }
      let id = "";
      try { id = JSON.parse(body).id || ""; } catch (_) {}
      return { ok: true, id };
    }
    if (env.EMAIL && typeof env.EMAIL.send === "function") {
      const r = await env.EMAIL.send({ from: mailFrom(env), to, replyTo, subject, html, text });
      return { ok: true, id: (r && r.messageId) || "" };
    }
    return { ok: false, error: "mail_not_configured" };
  } catch (e) {
    console.warn(JSON.stringify({ evt: "mail_fail", error: String((e && e.message) || e).slice(0, 120) }));
    return { ok: false, error: String((e && e.message) || e).slice(0, 120) };
  }
}

/** Send the license-key mail for one or more paid orders. */
export async function sendKeyMail(env, { to, lang, items, kind }) {
  const addr = String(to || "").trim();
  if (!addr) return { ok: false, error: "no_email" };
  const { subject, html, text } = buildKeyMail(lang === "en" ? "en" : "ko", items, kind === "resend" ? "resend" : "paid", publicBase(env) + "/buy");
  const r = await sendMail(env, { to: addr, subject, html, text });
  try {
    console.log(JSON.stringify({ evt: "mail", kind: kind || "paid", ok: !!r.ok, to: maskEmail(addr), items: (items || []).length, err: r.error || "" }));
  } catch (_) {}
  return r;
}
