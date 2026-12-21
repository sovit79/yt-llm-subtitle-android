/* Buy / recharge page for AI 자막 리번역 credits. Served at GET /buy (+/buy.css,/buy.js). */
import { PLANS } from "./payments.js";

export function buyCss() {
  return `*{box-sizing:border-box}
:root{--bg:#0b0d10;--panel:#12161c;--panel2:#181d26;--ink:#eef1f6;--mut:#a9b4c4;--line:#252c38;--acc:#ffc46b;--acc2:#ffe0a8;--ok:#7ee2b8;--err:#ff8f8f}
html,body{margin:0;padding:0;background:var(--bg);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Malgun Gothic","Apple SD Gothic Neo",sans-serif;font-size:16px;line-height:1.55}
a{color:var(--acc2)}
.wrap{max-width:920px;margin:0 auto;padding:28px 18px 64px}
header h1{font-size:26px;line-height:1.3;margin:0 0 6px;letter-spacing:-.02em}
header p{margin:0;color:var(--mut);font-size:14.5px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:18px 18px 16px;margin-top:18px}
.card h2{font-size:17px;margin:0 0 4px}
.card .sub{color:var(--mut);font-size:13.5px;margin:0 0 12px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px}
.plan{appearance:none;border:1px solid var(--line);background:var(--panel2);color:var(--ink);border-radius:14px;padding:14px 12px;text-align:left;cursor:pointer;transition:border-color .12s,transform .12s;min-height:92px}
.plan:hover{border-color:var(--acc);transform:translateY(-1px)}
.plan:disabled{opacity:.55;cursor:default;transform:none}
.plan .price{font-size:22px;font-weight:800;letter-spacing:-.02em}
.plan .cr{font-size:13.5px;color:var(--acc2);margin-top:2px}
.plan .bonus{font-size:12.5px;color:var(--ok);margin-top:2px}
.plan .cr small{color:var(--mut)}
.tabs{display:flex;gap:8px;margin:4px 0 12px;flex-wrap:wrap}
.tab{appearance:none;border:1px solid var(--line);background:transparent;color:var(--mut);border-radius:999px;padding:7px 14px;font-size:13.5px;cursor:pointer}
.tab.on{border-color:var(--acc);color:var(--ink);background:rgba(255,196,107,.1)}
label.f{display:block;font-size:13px;color:var(--mut);margin:6px 0 4px}
input[type=tel]{width:100%;max-width:320px;background:#0d1116;border:1px solid var(--line);color:var(--ink);border-radius:10px;padding:11px 12px;font-size:15px;outline:none}
input[type=tel]:focus{border-color:var(--acc)}
.row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px}
.btn{appearance:none;border:0;border-radius:12px;background:var(--acc);color:#211603;font-weight:800;font-size:15px;padding:12px 18px;cursor:pointer}
.btn:disabled{opacity:.5;cursor:default}
.btn.sec{background:var(--panel2);color:var(--ink);border:1px solid var(--line);font-weight:600}
.msg{font-size:13.5px;margin-top:10px;min-height:20px}
.msg.err{color:var(--err)}
.msg.ok{color:var(--ok)}
pre.key{background:#0d1116;border:1px dashed var(--acc);border-radius:12px;padding:14px 12px;font-size:16px;letter-spacing:.02em;white-space:pre-wrap;word-break:break-all;margin:10px 0 8px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
.hide{display:none !important}
.steps{margin:8px 0 0;padding-left:20px;color:var(--mut);font-size:14px}
.steps b{color:var(--ink)}
.big{font-size:18px;font-weight:700}
.pill{display:inline-block;font-size:12px;border:1px solid var(--line);border-radius:999px;padding:3px 9px;color:var(--mut);margin-left:6px;vertical-align:middle}
footer{margin-top:24px;color:var(--mut);font-size:12.5px;line-height:1.6}
.flex2{display:flex;gap:16px;flex-wrap:wrap}
.flex2>div{flex:1 1 260px}
`;
}

export function buyHtml(env) {
  const email = String(env.PAYPAL_EMAIL || "");
  const plans = Object.values(PLANS || {});
  const krw = plans.filter((p) => p.provider === "payapp");
  const usd = plans.filter((p) => p.provider === "paypal");
  const planBtn = (p) =>
    `<button class="plan" type="button" data-plan="${p.id}" data-provider="${p.provider}">` +
    `<div class="price">${p.label}</div>` +
    `<div class="cr">${p.credits.toLocaleString()} 크레딧${p.provider === "paypal" ? " <small>USD</small>" : ""}</div>` +
    (p.bonus ? `<div class="bonus">보너스 ${p.bonus}</div>` : "") +
    `</button>`;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>AI 자막 리번역 — 크레딧 충전</title>
<link rel="stylesheet" href="/buy.css">
</head>
<body>
<div class="wrap">
<header>
  <h1>AI 자막 리번역 — 크레딧 충전</h1>
  <p>크레딧을 충전하면 내 API 키 없이 유튜브 자막을 바로 번역할 수 있습니다. 크레딧 1 = ₩1 상당, 1,000토큰당 약 5크레딧 차감.</p>
</header>

<section class="card hide" id="orderCard" aria-live="polite">
  <h2 id="orderTitle">결제 확인 중…</h2>
  <p class="sub" id="orderSub">결제가 완료되면 자동으로 라이선스 키가 표시됩니다. 이 화면을 닫지 마세요.</p>
  <div id="orderKeyBox" class="hide">
    <div class="big">라이선스 키 <span class="pill" id="orderCredits"></span></div>
    <pre class="key" id="orderKey"></pre>
    <div class="row">
      <button class="btn" type="button" id="copyKeyBtn">키 복사</button>
      <a class="btn sec" href="/buy" style="text-decoration:none">새로 충전하기</a>
    </div>
    <ol class="steps">
      <li>유튜브에서 <b>AI 자막 리번역</b> 확장의 패널을 엽니다.</li>
      <li>LLM 목록에서 <b>AI 자막 크레딧 서버</b>를 선택합니다.</li>
      <li>API 키 칸에 위 라이선스 키를 붙여넣고 <b>번역 다시 실행</b>을 누릅니다.</li>
    </ol>
    <div class="msg ok" id="copyMsg"></div>
  </div>
  <div class="msg" id="orderMsg"></div>
</section>

<section class="card">
  <h2>충전 금액 선택</h2>
  <p class="sub">결제 후 크레딧이 즉시 지급됩니다. 환불은 사용 전 크레딧에 한해 문의해 주세요.</p>
  <div class="flex2">
    <div>
      <div class="tabs"><span class="tab on">🇰🇷 원화 — PayApp (카드·카카오페이·휴대폰 등)</span></div>
      <div class="grid">${krw.map(planBtn).join("")}</div>
      <label class="f" for="phone">휴대폰 번호 (PayApp 결제 요청에 필요, 숫자만)</label>
      <input id="phone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="01012345678" maxlength="13">
    </div>
    <div>
      <div class="tabs"><span class="tab on">🌎 USD — PayPal</span></div>
      <div class="grid">${usd.map(planBtn).join("")}</div>
      <p class="sub" style="margin-top:10px">PayPal 결제(USD)는 계정 이메일 <b>${escapeHtml(email)}</b>로 청구됩니다. 결제 후 키가 자동 표시됩니다.</p>
    </div>
  </div>
  <div class="row">
    <button class="btn" type="button" id="payBtn" disabled>결제 진행</button>
    <span class="msg" id="payMsg"></span>
  </div>
</section>

<section class="card">
  <h2>이미 키가 있나요?</h2>
  <p class="sub">충전한 크레딧 잔액은 여기서 확인할 수 있습니다.</p>
  <div class="row">
    <input id="checkKey" type="tel" placeholder="ytk_..." style="max-width:420px" autocomplete="off" spellcheck="false">
    <button class="btn sec" type="button" id="checkBtn">잔액 확인</button>
  </div>
  <div class="msg" id="checkMsg"></div>
</section>

<footer>
  <p>문의·환불: <a href="mailto:sovit79@gmail.com">sovit79@gmail.com</a> · 이용약관: 충전한 크레딧은 API 사용료로 차감되며, 사용 전 크레딧은 결제 후 7일 내 전액 환불 가능합니다.</p>
  <p>결제는 PayApp(원화) / PayPal(USD)를 통해 처리하며, 카드 정보는 판매자 서버에 저장되지 않습니다.</p>
</footer>
</div>
<script src="/buy.js"></script>
</body>
</html>`;
}

export function escapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function buyJs() {
  return `(function () {
  "use strict";
  var qs = new URLSearchParams(location.search);
  var orderId = qs.get("order") || "";
  var selected = null;
  var payMsg = document.getElementById("payMsg");
  var payBtn = document.getElementById("payBtn");
  var phone = document.getElementById("phone");

  function text(el, s) { if (el) el.textContent = s; }

  document.querySelectorAll(".plan").forEach(function (btn) {
    btn.addEventListener("click", function () {
      selected = { plan: btn.getAttribute("data-plan"), provider: btn.getAttribute("data-provider") };
      document.querySelectorAll(".plan").forEach(function (b) { b.style.borderColor = ""; });
      btn.style.borderColor = "#ffc46b";
      payBtn.disabled = false;
      text(payMsg, "");
      if (selected.provider === "payapp" && phone) phone.focus();
    });
  });

  if (payBtn) payBtn.addEventListener("click", async function () {
    if (!selected) return;
    var body = { plan: selected.plan, provider: selected.provider };
    if (selected.provider === "payapp") {
      var digits = (phone && phone.value ? phone.value : "").replace(/\\D/g, "");
      if (!/^01[0-9]{8,9}$/.test(digits)) {
        text(payMsg, "휴대폰 번호를 01012345678 형식으로 입력하세요.");
        payMsg.className = "msg err";
        return;
      }
      body.phone = digits;
    }
    payBtn.disabled = true;
    payMsg.className = "msg";
    text(payMsg, "결제 페이지를 여는 중…");
    try {
      var res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.payurl) throw new Error((data.error && data.error.message) || "결제를 시작하지 못했습니다.");
      location.href = data.payurl;
    } catch (e) {
      payBtn.disabled = false;
      payMsg.className = "msg err";
      text(payMsg, String((e && e.message) || e));
    }
  });

  // ---- order polling -----------------------------------------------------
  var orderCard = document.getElementById("orderCard");
  if (orderId && orderCard) {
    orderCard.classList.remove("hide");
    var timer = null;
    var tries = 0;
    var poll = async function () {
      tries += 1;
      try {
        var res = await fetch("/api/order?id=" + encodeURIComponent(orderId), { cache: "no-store" });
        var data = await res.json().catch(function () { return {}; });
        if (res.ok && data.status === "paid" && data.key) {
          document.getElementById("orderTitle").textContent = "결제 완료";
          document.getElementById("orderSub").textContent = "아래 라이선스 키를 복사해 확장 설정에 붙여넣으세요. 키는 비밀번호처럼 보관하세요.";
          document.getElementById("orderCredits").textContent = "+" + Number(data.credits).toLocaleString() + " 크레딧";
          text(document.getElementById("orderKey"), data.key);
          document.getElementById("orderKeyBox").classList.remove("hide");
          if (timer) clearInterval(timer);
          return;
        }
        if (res.ok && (data.status === "refunded" || data.status === "canceled")) {
          document.getElementById("orderTitle").textContent = "결제가 취소되었습니다";
          document.getElementById("orderSub").textContent = "다시 충전하시려면 위에서 금액을 선택하세요.";
          if (timer) clearInterval(timer);
          return;
        }
        if (res.ok && data.status === "pending") {
          document.getElementById("orderTitle").textContent = "결제 확인 중… (" + tries + ")";
          text(document.getElementById("orderMsg"), "결제를 마치셨다면 잠시만 기다려 주세요. 자동으로 확인됩니다.");
          if (tries > 200 && timer) { clearInterval(timer); text(document.getElementById("orderMsg"), "결제 확인이 지연되고 있습니다. sovit79@gmail.com으로 주문번호 " + orderId + " 를 보내주세요."); }
        }
        if (!res.ok && data && data.error) text(document.getElementById("orderMsg"), data.error.message || "주문을 찾을 수 없습니다.");
      } catch (e) { /* keep polling */ }
    };
    poll();
    timer = setInterval(poll, 3000);
  }

  var copyBtn = document.getElementById("copyKeyBtn");
  if (copyBtn) copyBtn.addEventListener("click", async function () {
    var key = document.getElementById("orderKey").textContent.trim();
    var msg = document.getElementById("copyMsg");
    try {
      await navigator.clipboard.writeText(key);
      msg.textContent = "복사됨";
    } catch (e) {
      var ta = document.createElement("textarea");
      ta.value = key; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); msg.textContent = "복사됨"; } catch (e2) { msg.textContent = "길게 눌러 복사하세요"; }
      ta.remove();
    }
  });

  var checkBtn = document.getElementById("checkBtn");
  if (checkBtn) checkBtn.addEventListener("click", async function () {
    var key = (document.getElementById("checkKey").value || "").trim();
    var msg = document.getElementById("checkMsg");
    msg.className = "msg";
    if (!/^ytk_[0-9a-f]{40}$/.test(key)) { msg.className = "msg err"; text(msg, "키 형식이 올바르지 않습니다. (ytk_ 로 시작하는 44자)"); return; }
    text(msg, "확인 중…");
    try {
      var res = await fetch("/api/me", { headers: { authorization: "Bearer " + key } });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error((data.error && data.error.message) || "키를 확인하지 못했습니다.");
      msg.className = "msg ok";
      text(msg, "잔액 " + Number(data.credits).toLocaleString() + " 크레딧 · 사용한 토큰 " + Number(data.tokens || 0).toLocaleString());
    } catch (e) {
      msg.className = "msg err";
      text(msg, String((e && e.message) || e));
    }
  });
})();`;
}
