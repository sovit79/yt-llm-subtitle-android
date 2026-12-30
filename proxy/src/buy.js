/* Buy / recharge page for AI 자막 리번역 credits. Served at GET /buy (+/buy.css,/buy.js). */
import { PLANS } from "./payments.js";
import { buyStrings, format, isRtl, localeOptions } from "./i18n.js";

export function buyCss() {
  return `*{box-sizing:border-box}
:root{--bg:#0b0d10;--panel:#12161c;--panel2:#181d26;--ink:#eef1f6;--mut:#a9b4c4;--line:#252c38;--acc:#ffc46b;--acc2:#ffe0a8;--ok:#7ee2b8;--err:#ff8f8f}
html,body{margin:0;padding:0;background:var(--bg);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Malgun Gothic","Apple SD Gothic Neo",sans-serif;font-size:16px;line-height:1.55}
a{color:var(--acc2)}
.wrap{max-width:920px;margin:0 auto;padding:28px 18px 64px}
header h1{font-size:26px;line-height:1.3;margin:0 0 6px;letter-spacing:-.02em}
header p{margin:0;color:var(--mut);font-size:14.5px}
.langbar{display:flex;justify-content:flex-end;margin-bottom:10px}
.langbar select{background:var(--panel2);color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:7px 10px;font-size:13.5px;max-width:220px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:18px 18px 16px;margin-top:18px}
.card h2{font-size:17px;margin:0 0 4px}
.card .sub{color:var(--mut);font-size:13.5px;margin:0 0 12px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px}
.plan{appearance:none;border:1px solid var(--line);background:var(--panel2);color:var(--ink);border-radius:14px;padding:14px 12px;text-align:left;cursor:pointer;transition:border-color .12s,transform .12s;min-height:92px}
.plan:hover{border-color:var(--acc);transform:translateY(-1px)}
.plan.sel{border-color:var(--acc)}
.plan:disabled{opacity:.55;cursor:default;transform:none}
.plan .price{font-size:22px;font-weight:800;letter-spacing:-.02em}
.plan .cr{font-size:13.5px;color:var(--acc2);margin-top:2px}
.plan .bonus{font-size:12.5px;color:var(--ok);margin-top:2px}
.plan .cr small{color:var(--mut)}
.tabs{display:flex;gap:8px;margin:4px 0 12px;flex-wrap:wrap}
.tab{appearance:none;border:1px solid var(--line);background:transparent;color:var(--mut);border-radius:999px;padding:7px 14px;font-size:13.5px;cursor:pointer}
.tab.on{border-color:var(--acc);color:var(--ink);background:rgba(255,196,107,.1)}
label.f{display:block;font-size:13px;color:var(--mut);margin:6px 0 4px}
input[type=tel],input[type=email]{width:100%;max-width:320px;background:#0d1116;border:1px solid var(--line);color:var(--ink);border-radius:10px;padding:11px 12px;font-size:15px;outline:none}
input[type=tel]:focus,input[type=email]:focus{border-color:var(--acc)}
.row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px}
.btn{appearance:none;border:0;border-radius:12px;background:var(--acc);color:#211603;font-weight:800;font-size:15px;padding:12px 18px;cursor:pointer}
.btn:disabled{opacity:.5;cursor:default}
.btn.sec{background:var(--panel2);color:var(--ink);border:1px solid var(--line);font-weight:600}
a.btn{text-decoration:none}
#checkKey{max-width:420px}
.note{margin-top:10px}
.msg{font-size:13.5px;margin-top:10px;min-height:20px}
.msg.err{color:var(--err)}
.msg.ok{color:var(--ok)}
pre.key{background:#0d1116;border:1px dashed var(--acc);border-radius:12px;padding:14px 12px;font-size:16px;letter-spacing:.02em;white-space:pre-wrap;word-break:break-all;margin:10px 0 8px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
.hide{display:none !important}
.steps{margin:8px 0 0;padding-left:20px;color:var(--mut);font-size:14px}
html[dir=rtl] .steps{padding-left:0;padding-right:20px}
.steps b{color:var(--ink)}
.big{font-size:18px;font-weight:700}
.pill{display:inline-block;font-size:12px;border:1px solid var(--line);border-radius:999px;padding:3px 9px;color:var(--mut);margin-left:6px;vertical-align:middle}
footer{margin-top:24px;color:var(--mut);font-size:12.5px;line-height:1.6}
.flex2{display:flex;gap:16px;flex-wrap:wrap}
.flex2>div{flex:1 1 260px}
`;
}

export function buyHtml(env, lang = "ko") {
  const t = buyStrings(lang);
  const email = String(env.PAYPAL_EMAIL || "");
  const plans = Object.values(PLANS || {});
  const krw = plans.filter((p) => p.provider === "payapp");
  const usd = plans.filter((p) => p.provider === "paypal");
  // Korean PayPal accounts cannot pay Korean-registered sellers, so the hosted
  // PayPal buttons dead-end ko buyers. Keep the warning note, hide the buttons.
  const paypalOff = lang === "ko" && env.PAYPAL_KO_CHECKOUT !== "1";
  const dir = isRtl(lang) ? "rtl" : "ltr";
  const planBtn = (p) =>
    `<button class="plan" type="button" data-plan="${p.id}" data-provider="${p.provider}">` +
    `<div class="price">${escapeHtml(p.label)}</div>` +
    `<div class="cr">${p.credits.toLocaleString("en-US")} ${escapeHtml(t.credits)}${p.provider === "paypal" ? " <small>USD</small>" : ""}</div>` +
    (p.bonus ? `<div class="bonus">${escapeHtml(t.bonus)} +${p.bonus}</div>` : "") +
    (p.id === "k3000" ? `<div class="bonus">${escapeHtml(t.monthWorth)}</div>` : "") +
    `</button>`;
  const contactLink = `<a href="mailto:sovit79@gmail.com">sovit79@gmail.com</a>`;
  const L = lang === "ko"
    ? { emailLabel: "이메일 (라이선스 키 보관 · 잃어버리면 재발송)", resendTitle: "라이선스 키를 잃어버렸나요?", resendSub: "충전할 때 입력한 이메일을 넣으면 그 이메일로 결제한 라이선스 키를 다시 보내드립니다.", resendBtn: "이메일로 키 다시 받기" }
    : { emailLabel: "Email (we store your license key and re-send it if you lose it)", resendTitle: "Lost your license key?", resendSub: "Enter the email you used at checkout and we will re-send the license key bought with it.", resendBtn: "Email me the key" };
  const footer1 = escapeHtml(t.footer1).replace(/sovit79@gmail\.com/g, contactLink);
  const steps = [
    format(escapeHtml(t.step1), { ext: `<b>${escapeHtml(t.extName)}</b>` }),
    format(escapeHtml(t.step2), { server: `<b>${escapeHtml(t.serverName)}</b>` }),
    format(escapeHtml(t.step3), { run: `<b>${escapeHtml(t.runBtn)}</b>` }),
  ];
  return `<!doctype html>
<html lang="${escapeHtml(lang)}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(t.title)}</title>
<link rel="stylesheet" href="/buy.css">
</head>
<body>
<div class="wrap">
<header>
  <div class="langbar"><select id="langSel" aria-label="Language">${localeOptions(lang)}</select></div>
  <h1>${escapeHtml(t.title)}</h1>
  <p>${escapeHtml(t.sub)} <b>${escapeHtml(t.priceHint)}</b>.</p>
</header>

<section class="card hide" id="orderCard" aria-live="polite">
  <h2 id="orderTitle">${escapeHtml(t.orderChecking)}</h2>
  <p class="sub" id="orderSub">${escapeHtml(t.orderSub)}</p>
  <div id="orderKeyBox" class="hide">
    <div class="big">${escapeHtml(t.licenseKey)} <span class="pill" id="orderCredits"></span></div>
    <pre class="key" id="orderKey"></pre>
    <div class="row">
      <button class="btn" type="button" id="copyKeyBtn">${escapeHtml(t.copyKey)}</button>
      <a class="btn sec" href="/buy${lang === "ko" ? "" : `?lang=${encodeURIComponent(lang)}`}">${escapeHtml(t.buyAgain)}</a>
    </div>
    <ol class="steps">
      <li>${steps[0]}</li>
      <li>${steps[1]}</li>
      <li>${steps[2]}</li>
    </ol>
    <div class="msg ok" id="copyMsg"></div>
  </div>
  <div class="msg" id="orderMsg"></div>
  <div class="msg ok" id="mailMsg"></div>
</section>

<section class="card">
  <h2>${escapeHtml(t.chooseAmount)}</h2>
  <p class="sub">${escapeHtml(t.planSub)}</p>
  <div class="flex2">
    <div>
      <div class="tabs"><span class="tab on">🇰🇷 ${escapeHtml(t.payappTab)}</span></div>
      <div class="grid">${krw.map(planBtn).join("")}</div>
      <label class="f" for="phone">${escapeHtml(t.phoneLabel)}</label>
      <input id="phone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="01012345678" maxlength="13">
    </div>
    <div>
      ${paypalOff ? "" : `<div class="tabs"><span class="tab on">🌎 USD — PayPal</span></div>
      <div class="grid">${usd.map(planBtn).join("")}</div>`}
      <p class="sub note">${escapeHtml(format(t.paypalNote, { email }))}</p>
    </div>
  </div>
  <div style="margin-top:14px">
    <label class="f" for="email">${escapeHtml(L.emailLabel)}</label>
    <input id="email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" maxlength="254">
  </div>
  <div class="row">
    <button class="btn" type="button" id="payBtn" disabled>${escapeHtml(t.payBtn)}</button>
    <span class="msg" id="payMsg"></span>
  </div>
</section>

<section class="card">
  <h2>${escapeHtml(t.haveKey)}</h2>
  <p class="sub">${escapeHtml(t.haveKeySub)}</p>
  <div class="row">
    <input id="checkKey" type="tel" placeholder="ytk_..." autocomplete="off" spellcheck="false">
    <button class="btn sec" type="button" id="checkBtn">${escapeHtml(t.checkBtn)}</button>
  </div>
  <div class="msg" id="checkMsg"></div>
</section>

<section class="card">
  <h2>${escapeHtml(L.resendTitle)}</h2>
  <p class="sub">${escapeHtml(L.resendSub)}</p>
  <div class="row">
    <input id="resendEmail" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" maxlength="254" style="max-width:420px">
    <button class="btn sec" type="button" id="resendBtn">${escapeHtml(L.resendBtn)}</button>
  </div>
  <div class="msg" id="resendMsg"></div>
</section>

<footer>
  <p>${footer1}</p>
  <p>${escapeHtml(t.footer2)}</p>
</footer>
</div>
<script src="/buy.js?lang=${encodeURIComponent(lang)}"></script>
</body>
</html>`;
}

export function escapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function buyJs(lang = "ko") {
  const t = buyStrings(lang);
  const jsKeys = [
    "phoneErr", "opening", "startFail", "paidTitle", "paidSub", "refundedTitle", "refundedSub",
    "waitMsg", "delayMsg", "orderNotFound", "keyFormatErr", "checkingBalance", "balanceErr",
    "balanceOk", "copied", "copyLong", "credits", "orderChecking",
  ];
  const dict = {};
  for (const k of jsKeys) dict[k] = t[k];
  const L = lang === "ko"
    ? { emailInvalid: "이메일 주소를 올바르게 입력하세요.", mailedNote: "라이선스 키를 {}로도 보내드렸습니다. 메일함(스팸함 포함)을 확인하세요.", resendFailed: "메일을 보내지 못했습니다.", resendInvalid: "이메일 주소를 올바르게 입력하세요." }
    : { emailInvalid: "Enter a valid email address.", mailedNote: "We also emailed the license key to {}. Check your inbox (and spam).", resendFailed: "Could not send the email.", resendInvalid: "Enter a valid email address." };
  dict.emailInvalid = L.emailInvalid;
  dict.mailedNote = L.mailedNote;
  dict.resendFailed = L.resendFailed;
  dict.resendInvalid = L.resendInvalid;
  const i18nJson = JSON.stringify(dict).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `(function () {
  "use strict";
  var I18N = ${i18nJson};
  function fmt(s, vars) {
    return String(s == null ? "" : s).replace(/\\{(\\w+)\\}/g, function (_, k) { return vars && vars[k] != null ? String(vars[k]) : ""; });
  }
  var lang = document.documentElement.getAttribute("lang") || ${JSON.stringify(lang)};
  var qs = new URLSearchParams(location.search);
  var orderId = qs.get("order") || "";
  // ---- UTM attribution (7-day localStorage TTL, never blocks checkout) ----
  var UTM_KEYS = ["source", "medium", "campaign", "content"];
  var UTM_RE = /^[a-zA-Z0-9._-]{1,64}$/;
  var UTM_TTL = 7 * 24 * 60 * 60 * 1000;
  function readUtm() {
    try {
      var raw = localStorage.getItem("yt_utm");
      if (!raw) return {};
      var o = JSON.parse(raw);
      if (!o || typeof o !== "object" || !o.ts || (Date.now() - Number(o.ts)) > UTM_TTL) {
        localStorage.removeItem("yt_utm");
        return {};
      }
      var out = {};
      for (var i = 0; i < UTM_KEYS.length; i++) {
        var k = UTM_KEYS[i];
        if (typeof o[k] === "string" && UTM_RE.test(o[k])) out[k] = o[k];
      }
      return out;
    } catch (e) { return {}; }
  }
  function captureUtm() {
    try {
      var found = {};
      var any = false;
      for (var i = 0; i < UTM_KEYS.length; i++) {
        var k = UTM_KEYS[i];
        var v = qs.get("utm_" + k);
        if (!v) continue;
        v = String(v).trim().slice(0, 64);
        if (UTM_RE.test(v)) { found[k] = v; any = true; }
      }
      if (any) {
        found.ts = Date.now();
        localStorage.setItem("yt_utm", JSON.stringify(found));
      }
    } catch (e) { /* private mode / disabled storage: ignore */ }
  }
  captureUtm();
  var selected = null;
  var payMsg = document.getElementById("payMsg");
  var payBtn = document.getElementById("payBtn");
  var phone = document.getElementById("phone");
  var emailInput = document.getElementById("email");

  // ---- pre-validation funnel counters (client-only; no order created, GET beacon only) ----
  var EV_KEY = "yt_buy_ev";
  function bump(ev) {
    try {
      var o = {};
      try { o = JSON.parse(localStorage.getItem(EV_KEY) || "{}") || {}; } catch (_) { o = {}; }
      o[ev] = (o[ev] || 0) + 1;
      o.lastAt = Date.now();
      localStorage.setItem(EV_KEY, JSON.stringify(o));
    } catch (_) {}
    try {
      var evPlan = (selected && selected.plan) || "none";
      fetch("/health?ev=" + encodeURIComponent(ev) + "&plan=" + encodeURIComponent(evPlan) + "&lang=" + encodeURIComponent(lang), { method: "GET", keepalive: true }).catch(function () {});
    } catch (_) {}
  }

  // ---- pre-validation funnel counters (client-only; no order created, GET beacon only) ----
  var EV_KEY = "yt_buy_ev";
  function bump(ev) {
    try {
      var o = {};
      try { o = JSON.parse(localStorage.getItem(EV_KEY) || "{}") || {}; } catch (_) { o = {}; }
      o[ev] = (o[ev] || 0) + 1;
      o.lastAt = Date.now();
      localStorage.setItem(EV_KEY, JSON.stringify(o));
    } catch (_) {}
    try {
      var evPlan = (selected && selected.plan) || "none";
      fetch("/health?ev=" + encodeURIComponent(ev) + "&plan=" + encodeURIComponent(evPlan) + "&lang=" + encodeURIComponent(lang), { method: "GET", keepalive: true }).catch(function () {});
    } catch (_) {}
  }

  function text(el, s) { if (el) el.textContent = s; }

  var langSel = document.getElementById("langSel");
  if (langSel) langSel.addEventListener("change", function () {
    var u = new URL(location.href);
    u.searchParams.set("lang", langSel.value);
    location.href = u.toString();
  });

  document.querySelectorAll(".plan").forEach(function (btn) {
    btn.addEventListener("click", function () {
      selected = { plan: btn.getAttribute("data-plan"), provider: btn.getAttribute("data-provider") };
      document.querySelectorAll(".plan").forEach(function (b) { b.classList.remove("sel"); });
      btn.classList.add("sel");
      bump("plan_select");
      payBtn.disabled = false;
      text(payMsg, "");
      if (selected.provider === "payapp" && phone) phone.focus();
    });
  });

  if (payBtn) payBtn.addEventListener("click", async function () {
    if (!selected) { bump("pay_no_plan"); return; }
    var em = (emailInput && emailInput.value ? emailInput.value : "").trim();
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(em)) {
      bump("email_invalid");
      text(payMsg, I18N.emailInvalid);
      payMsg.className = "msg err";
      if (emailInput) emailInput.focus();
      return;
    }
    var body = { plan: selected.plan, provider: selected.provider, lang: lang, utm: readUtm(), email: em };
    if (selected.provider === "payapp") {
      var digits = (phone && phone.value ? phone.value : "").replace(/\\D/g, "");
      if (!/^01[0-9]{8,9}$/.test(digits)) {
        bump("phone_invalid");
        text(payMsg, I18N.phoneErr);
        payMsg.className = "msg err";
        return;
      }
      body.phone = digits;
    }
    payBtn.disabled = true;
    payMsg.className = "msg";
    text(payMsg, I18N.opening);
    try {
      var res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.payurl) {
        // Keep the API's message when present; otherwise show the localized "could not start" text.
        var msg = (data && data.error && data.error.message) || I18N.startFail || "startFail";
        throw new Error(msg);
      }
      location.href = data.payurl;
    } catch (e) {
      bump("checkout_err");
      payBtn.disabled = false;
      payMsg.className = "msg err";
      text(payMsg, String((e && e.message) || e));
    }
  });

  // ---- order polling -----------------------------------------------------
  var orderCard = document.getElementById("orderCard");
  if (orderId && orderCard) {
    orderCard.classList.remove("hide");
    if (qs.get("canceled") === "1") {
      // Buyer came back from PayPal via cancel_return (?order=..&canceled=1).
      // PayPal returns no status change for an abandoned checkout, so show the
      // canceled state right away instead of polling "checking" for 10 minutes.
      document.getElementById("orderTitle").textContent = I18N.refundedTitle;
      document.getElementById("orderSub").textContent = I18N.refundedSub;
      text(document.getElementById("orderMsg"), "");
    } else {
    var timer = null;
    var tries = 0;
    var poll = async function () {
      tries += 1;
      try {
        var res = await fetch("/api/order?id=" + encodeURIComponent(orderId) + "&lang=" + encodeURIComponent(lang), { cache: "no-store" });
        var data = await res.json().catch(function () { return {}; });
        if (res.ok && data.status === "paid" && data.key) {
          document.getElementById("orderTitle").textContent = I18N.paidTitle;
          document.getElementById("orderSub").textContent = I18N.paidSub;
          document.getElementById("orderCredits").textContent = "+" + Number(data.credits).toLocaleString() + " " + I18N.credits;
          text(document.getElementById("orderKey"), data.key);
          document.getElementById("orderKeyBox").classList.remove("hide");
          if (data.emailMasked) {
            var mm = document.getElementById("mailMsg");
            if (mm) mm.textContent = String(I18N.mailedNote || "").replace("{}", data.emailMasked);
          }
          if (timer) clearInterval(timer);
          return;
        }
        if (res.ok && (data.status === "refunded" || data.status === "canceled")) {
          document.getElementById("orderTitle").textContent = I18N.refundedTitle;
          document.getElementById("orderSub").textContent = I18N.refundedSub;
          if (timer) clearInterval(timer);
          return;
        }
        if (res.ok && data.status === "pending") {
          document.getElementById("orderTitle").textContent = I18N.orderChecking + " (" + tries + ")";
          text(document.getElementById("orderMsg"), I18N.waitMsg);
          if (tries > 200 && timer) { clearInterval(timer); text(document.getElementById("orderMsg"), fmt(I18N.delayMsg, { id: orderId })); }
        }
        if (!res.ok && data && data.error) text(document.getElementById("orderMsg"), data.error.message || I18N.orderNotFound);
      } catch (e) { /* keep polling */ }
    };
    poll();
    timer = setInterval(poll, 3000);
    }
  }

  var copyBtn = document.getElementById("copyKeyBtn");
  if (copyBtn) copyBtn.addEventListener("click", async function () {
    var key = document.getElementById("orderKey").textContent.trim();
    var msg = document.getElementById("copyMsg");
    try {
      await navigator.clipboard.writeText(key);
      msg.textContent = I18N.copied;
    } catch (e) {
      var ta = document.createElement("textarea");
      ta.value = key; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); msg.textContent = I18N.copied; } catch (e2) { msg.textContent = I18N.copyLong; }
      ta.remove();
    }
  });

  var checkBtn = document.getElementById("checkBtn");
  if (checkBtn) checkBtn.addEventListener("click", async function () {
    var key = (document.getElementById("checkKey").value || "").trim();
    var msg = document.getElementById("checkMsg");
    msg.className = "msg";
    if (!/^ytk_[0-9a-f]{40}$/.test(key)) { msg.className = "msg err"; text(msg, I18N.keyFormatErr); return; }
    text(msg, I18N.checkingBalance);
    try {
      var res = await fetch("/api/me?lang=" + encodeURIComponent(lang), { headers: { authorization: "Bearer " + key } });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error((data.error && data.error.message) || I18N.balanceErr);
      msg.className = "msg ok";
      text(msg, fmt(I18N.balanceOk, { credits: Number(data.credits).toLocaleString(), tokens: Number(data.tokens || 0).toLocaleString() }));
    } catch (e) {
      msg.className = "msg err";
      text(msg, String((e && e.message) || e));
    }
  });
  var resendBtn = document.getElementById("resendBtn");
  if (resendBtn) resendBtn.addEventListener("click", async function () {
    var em = (document.getElementById("resendEmail").value || "").trim();
    var msg = document.getElementById("resendMsg");
    msg.className = "msg";
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(em)) { msg.className = "msg err"; text(msg, I18N.resendInvalid); return; }
    resendBtn.disabled = true;
    try {
      var res = await fetch("/api/key/resend", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: em, lang: lang }),
      });
      var data = await res.json().catch(function () { return {}; });
      if (data.ok) { msg.className = "msg ok"; text(msg, data.message || I18N.mailedNote.replace("{}", em)); }
      else { msg.className = "msg err"; text(msg, data.message || (data.error && data.error.message) || I18N.resendFailed); }
    } catch (e) {
      msg.className = "msg err";
      text(msg, String((e && e.message) || e));
    }
    resendBtn.disabled = false;
  });
})();`;
}
