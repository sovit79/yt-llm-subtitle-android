/* Admin dashboard for the AI 자막 리번역 credit store (buyers + purchase stats).
   Served at GET /admin (+/admin.css, /admin.js). All data comes from /api/admin/*
   with the admin password as a Bearer token; the page itself holds no secrets. */

export function adminCss() {
  return `*{box-sizing:border-box}
:root{--bg:#0b0d10;--panel:#12161c;--panel2:#181d26;--ink:#eef1f6;--mut:#a9b4c4;--line:#252c38;--acc:#ffc46b;--ok:#7ee2b8;--err:#ff8f8f;--blue:#7ab7ff}
html,body{margin:0;padding:0;background:var(--bg);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Malgun Gothic","Apple SD Gothic Neo",sans-serif;font-size:15px;line-height:1.5}
.wrap{max-width:1180px;margin:0 auto;padding:22px 16px 60px}
h1{font-size:22px;margin:0 0 4px}
.sub{color:var(--mut);font-size:13.5px;margin:0 0 14px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:16px;margin-top:14px}
.card h2{font-size:16px;margin:0 0 10px}
input,button{font:inherit}
input[type=password],input[type=email],input[type=number],input[type=text]{background:#0d1116;border:1px solid var(--line);color:var(--ink);border-radius:10px;padding:10px 12px;outline:none}
input:focus{border-color:var(--acc)}
.btn{border:0;border-radius:10px;background:var(--acc);color:#211603;font-weight:800;padding:10px 16px;cursor:pointer}
.btn:disabled{opacity:.5;cursor:default}
.btn.sec{background:var(--panel2);color:var(--ink);border:1px solid var(--line);font-weight:600}
.btn.sm{padding:6px 10px;font-size:12.5px;border-radius:8px}
.btn.danger{background:#3a1c1f;color:#ffb3bb;border:1px solid #6a2b31}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.msg{font-size:13px;min-height:18px;margin-top:8px}
.msg.err{color:var(--err)}
.msg.ok{color:var(--ok)}
.hide{display:none!important}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.kpi{background:var(--panel2);border:1px solid var(--line);border-radius:12px;padding:12px}
.kpi .k{font-size:12px;color:var(--mut)}
.kpi .v{font-size:20px;font-weight:800;margin-top:2px}
.kpi .v small{font-size:12px;color:var(--mut);font-weight:600}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{border-bottom:1px solid var(--line);padding:8px 6px;text-align:left;vertical-align:top}
th{color:var(--mut);font-weight:600;white-space:nowrap}
td.mono,span.mono,code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}
.st{display:inline-block;border-radius:999px;padding:2px 8px;font-size:12px;border:1px solid var(--line)}
.st.paid{color:var(--ok);border-color:#2c6a55}
.st.pending{color:var(--acc);border-color:#6a5426}
.st.refunded,.st.canceled{color:var(--err);border-color:#6a2b31}
.buyer{background:var(--panel2);border:1px solid var(--line);border-radius:12px;padding:12px;margin-top:10px}
.buyer .head{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center}
.buyer .email{font-weight:700}
.buyer .keys{font-size:12.5px;color:var(--mut);margin-top:6px;word-break:break-all}
.buyer .keys code{color:#dbe8ff}
.buyer .actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;align-items:center}
#pw{min-width:240px}
#buyerEmail{min-width:260px}
#addCr{width:130px;padding:6px 8px}
#statusFilter{background:#0d1116;border:1px solid var(--line);color:var(--ink);border-radius:10px;padding:8px 10px}
.row.between{justify-content:space-between;margin-top:14px}
.row.mb8{margin-bottom:8px}
.scrollx{overflow-x:auto}
small.muted{color:var(--mut);font-weight:400}
.muted{color:var(--mut)}
.err{color:var(--err)}
@media (max-width:760px){table.resp thead{display:none}table.resp tr{display:block;border-bottom:1px solid var(--line);padding:6px 0}table.resp td{display:block;border:0;padding:2px 0}}`;
}

export function adminHtml() {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>AI 자막 리번역 · 관리자</title>
<link rel="stylesheet" href="/admin.css">
</head>
<body>
<div class="wrap">
  <h1>AI 자막 리번역 · 관리자</h1>
  <p class="sub">구매자 관리와 구매 통계</p>

  <section class="card" id="loginCard">
    <h2>관리자 로그인</h2>
    <div class="row">
      <input id="pw" type="password" placeholder="관리자 비밀번호" autocomplete="current-password">
      <button class="btn" id="loginBtn" type="button">로그인</button>
    </div>
    <div class="msg" id="loginMsg"></div>
  </section>

  <div id="app" class="hide">
    <div class="row between">
      <div class="row">
        <button class="btn sec sm" id="reloadBtn" type="button">새로고침</button>
      </div>
      <button class="btn sec sm" id="logoutBtn" type="button">로그아웃</button>
    </div>

    <section class="card">
      <h2>구매 통계</h2>
      <div class="grid" id="statsGrid"></div>
      <div class="msg" id="statsMsg"></div>
    </section>

    <section class="card">
      <h2>구매자 찾기</h2>
      <div class="row">
        <input id="buyerEmail" type="email" placeholder="구매자 이메일" autocomplete="off">
        <button class="btn" id="buyerSearchBtn" type="button">찾기</button>
        <button class="btn sec" id="buyerClearBtn" type="button">지우기</button>
      </div>
      <div class="msg" id="buyerMsg"></div>
      <div id="buyerResults"></div>
    </section>

    <section class="card">
      <h2>주문 목록 <small class="muted">(최근 100건)</small></h2>
      <div class="row mb8">
        <select id="statusFilter">
          <option value="">전체 상태</option>
          <option value="paid">paid</option>
          <option value="pending">pending</option>
          <option value="refunded">refunded</option>
          <option value="canceled">canceled</option>
        </select>
      </div>
      <div class="scrollx"><table class="resp" id="ordersTable">
        <thead><tr><th>시각</th><th>주문</th><th>이메일</th><th>플랜</th><th>금액</th><th>크레딧</th><th>상태</th><th>작업</th></tr></thead>
        <tbody id="ordersBody"></tbody>
      </table></div>
      <div class="msg" id="ordersMsg"></div>
    </section>
  </div>
</div>
<script src="/admin.js"></script>
</body>
</html>`;
}

export function adminJs() {
  return `(function () {
  "use strict";
  var PW_KEY = "ytllm_admin_pw";
  var pwInput = document.getElementById("pw");
  var loginCard = document.getElementById("loginCard");
  var app = document.getElementById("app");
  var loginMsg = document.getElementById("loginMsg");
  var saved = "";
  try { saved = sessionStorage.getItem(PW_KEY) || ""; } catch (e) {}

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function fmtTime(ms) {
    if (!ms) return "";
    try { return new Date(ms).toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch (e) { return String(ms); }
  }
  function shortId(id) { return String(id || "").slice(0, 8); }
  function money(amount, currency) {
    var n = Number(amount || 0);
    return currency === "USD" ? "$" + n.toLocaleString("en-US") : "₩" + n.toLocaleString("ko-KR");
  }
  function api(action, body) {
    return fetch("/api/admin/" + action, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + saved },
      body: JSON.stringify(body || {}),
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, status: r.status, data: d }; }); });
  }
  function msg(el, text, cls) { el.textContent = text || ""; el.className = "msg" + (cls ? " " + cls : ""); }

  function renderStats(st) {
    var grid = document.getElementById("statsGrid");
    if (!st) { grid.innerHTML = ""; return; }
    var kpis = [
      ["총 주문", st.totalOrders || 0, "건"],
      ["결제 완료", st.paidCount || 0, "건"],
      ["매출 (KRW)", "₩" + Number((st.revenue && st.revenue.KRW) || 0).toLocaleString("ko-KR"), ""],
      ["매출 (USD)", "$" + Number((st.revenue && st.revenue.USD) || 0).toLocaleString("en-US"), ""],
      ["최근 30일", "₩" + Number((st.revenue30 && st.revenue30.KRW) || 0).toLocaleString("ko-KR") + " / $" + Number((st.revenue30 && st.revenue30.USD) || 0).toLocaleString("en-US"), ""],
      ["환불", "₩" + Number((st.refunded && st.refunded.KRW) || 0).toLocaleString("ko-KR") + " / $" + Number((st.refunded && st.refunded.USD) || 0).toLocaleString("en-US"), ""],
      ["지급 크레딧", Number(st.creditsGranted || 0).toLocaleString("ko-KR"), "cr"],
      ["남은 크레딧", Number(st.creditsLeft || 0).toLocaleString("ko-KR"), "cr"],
      ["사용 크레딧", Number(st.creditsSpent || 0).toLocaleString("ko-KR"), "cr"],
      ["토큰 사용", Number(st.tokens || 0).toLocaleString("ko-KR"), ""],
      ["라이선스", st.licenses || 0, "개"],
    ];
    grid.innerHTML = kpis.map(function (k) {
      return '<div class="kpi"><div class="k">' + esc(k[0]) + '</div><div class="v">' + esc(k[1]) + ' <small>' + esc(k[2]) + '</small></div></div>';
    }).join("");
  }

  function renderOrders(orders) {
    var body = document.getElementById("ordersBody");
    var filter = document.getElementById("statusFilter").value;
    var list = (orders || []).filter(function (o) { return !filter || o.status === filter; });
    if (!list.length) { body.innerHTML = '<tr><td colspan="8" class="muted">주문이 없습니다.</td></tr>'; return; }
    body.innerHTML = list.map(function (o) {
      return "<tr>" +
        "<td>" + esc(fmtTime(o.createdAt)) + "</td>" +
        '<td class="mono"><span title="' + esc(o.id) + '">' + esc(shortId(o.id)) + "</span></td>" +
        "<td>" + esc(o.email || "") + "</td>" +
        "<td>" + esc(o.plan) + "</td>" +
        "<td>" + esc(money(o.amount, o.currency)) + "</td>" +
        "<td>" + Number(o.credits || 0).toLocaleString("ko-KR") + "</td>" +
        '<td><span class="st ' + esc(o.status) + '">' + esc(o.status) + "</span></td>" +
        '<td><button class="btn sec sm" data-act="mail" data-id="' + esc(o.id) + '" type="button">키 메일 재발송</button></td>' +
        "</tr>";
    }).join("");
  }

  function renderBuyer(res) {
    var box = document.getElementById("buyerResults");
    if (!res || !res.found) { box.innerHTML = ""; return; }
    var lic = res.license;
    var html = '<div class="buyer">' +
      '<div class="head"><div class="email">' + esc(res.email) + '</div>' +
      (lic ? '<div>크레딧 <b>' + Number(lic.credits || 0).toLocaleString("ko-KR") + '</b> · 사용 ' + Number(lic.totalSpent || 0).toLocaleString("ko-KR") + ' · 토큰 ' + Number(lic.tokens || 0).toLocaleString("ko-KR") + (lic.disabled ? ' · <span class="err">비활성</span>' : '') + '</div>' : '') +
      '</div>';
    (res.orders || []).forEach(function (o) {
      html += '<div class="keys">' + esc(fmtTime(o.createdAt)) + ' · ' + esc(o.plan) + ' · ' + esc(money(o.amount, o.currency)) + ' · ' + esc(o.status) + ' · 주문 <span class="mono">' + esc(shortId(o.id)) + '</span>' + (o.key ? '<br><code>' + esc(o.key) + '</code>' : '') + '</div>';
    });
    if (lic && lic.hash) {
      html += '<div class="actions">' +
        '<input type="number" id="addCr" min="1" step="100" placeholder="추가 크레딧">' +
        '<button class="btn sm" id="addCrBtn" type="button">크레딧 추가</button>' +
        '<button class="btn sec sm" id="toggleLicBtn" type="button">' + (lic.disabled ? "라이선스 활성화" : "라이선스 비활성화") + '</button>' +
        '</div><div class="msg" id="buyerActMsg"></div>';
    }
    html += "</div>";
    box.innerHTML = html;
    var hash = lic && lic.hash;
    var addBtn = document.getElementById("addCrBtn");
    if (addBtn) addBtn.addEventListener("click", function () {
      var n = Number(document.getElementById("addCr").value || 0);
      var m = document.getElementById("buyerActMsg");
      if (!(n > 0)) { msg(m, "추가할 크레딧을 입력하세요.", "err"); return; }
      api("buyer_credit", { hash: hash, credits: Math.floor(n), email: res.email }).then(function (r) {
        msg(m, r.ok ? "+" + Math.floor(n) + " 크레딧 지급 완료 (잔액 " + (r.data.credits || 0) + ")" : ((r.data.error && r.data.error.message) || "실패"), r.ok ? "ok" : "err");
        if (r.ok) loadBuyer(res.email);
      });
    });
    var tBtn = document.getElementById("toggleLicBtn");
    if (tBtn) tBtn.addEventListener("click", function () {
      api("buyer_disable", { hash: hash, disabled: !lic.disabled, email: res.email }).then(function (r) {
        if (r.ok) loadBuyer(res.email);
        else msg(document.getElementById("buyerActMsg"), (r.data.error && r.data.error.message) || "실패", "err");
      });
    });
  }

  function loadBuyer(email) {
    api("buyer", { email: email }).then(function (r) {
      if (!r.ok) { msg(document.getElementById("buyerMsg"), (r.data.error && r.data.error.message) || "조회 실패", "err"); return; }
      if (!r.data.found) { renderBuyer(null); msg(document.getElementById("buyerMsg"), "이 이메일로 구매한 내역이 없습니다.", ""); return; }
      msg(document.getElementById("buyerMsg"), "", "");
      renderBuyer(r.data);
    });
  }

  var allOrders = [];
  function loadAll() {
    api("stats", {}).then(function (r) { if (r.ok) renderStats(r.data.stats); else msg(document.getElementById("statsMsg"), (r.data.error && r.data.error.message) || "통계를 불러오지 못했습니다.", "err"); });
    api("orders", { limit: 100 }).then(function (r) {
      if (!r.ok) { msg(document.getElementById("ordersMsg"), (r.data.error && r.data.error.message) || "주문을 불러오지 못했습니다.", "err"); return; }
      allOrders = r.data.orders || [];
      renderOrders(allOrders);
      msg(document.getElementById("ordersMsg"), "", "");
    });
  }

  function enterApp() {
    loginCard.classList.add("hide");
    app.classList.remove("hide");
    loadAll();
  }

  function login() {
    var v = (pwInput.value || "").trim();
    if (!v) { msg(loginMsg, "비밀번호를 입력하세요.", "err"); return; }
    saved = v;
    api("login", {}).then(function (r) {
      if (r.ok && r.data && r.data.ok) {
        try { sessionStorage.setItem(PW_KEY, saved); } catch (e) {}
        msg(loginMsg, "", "");
        enterApp();
      } else {
        saved = "";
        msg(loginMsg, "비밀번호가 올바르지 않습니다.", "err");
      }
    }).catch(function () { msg(loginMsg, "서버에 연결하지 못했습니다.", "err"); });
  }

  document.getElementById("loginBtn").addEventListener("click", login);
  pwInput.addEventListener("keydown", function (e) { if (e.key === "Enter") login(); });
  document.getElementById("logoutBtn").addEventListener("click", function () {
    saved = "";
    try { sessionStorage.removeItem(PW_KEY); } catch (e) {}
    app.classList.add("hide");
    loginCard.classList.remove("hide");
    pwInput.value = "";
  });
  document.getElementById("reloadBtn").addEventListener("click", loadAll);
  document.getElementById("statusFilter").addEventListener("change", function () { renderOrders(allOrders); });
  document.getElementById("buyerSearchBtn").addEventListener("click", function () {
    var em = (document.getElementById("buyerEmail").value || "").trim();
    if (!em) { msg(document.getElementById("buyerMsg"), "이메일을 입력하세요.", "err"); return; }
    loadBuyer(em);
  });
  document.getElementById("buyerClearBtn").addEventListener("click", function () {
    document.getElementById("buyerEmail").value = "";
    document.getElementById("buyerResults").innerHTML = "";
    msg(document.getElementById("buyerMsg"), "", "");
  });
  document.getElementById("ordersBody").addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("button[data-act=mail]");
    if (!b) return;
    var id = b.getAttribute("data-id");
    b.disabled = true;
    api("email_order", { id: id, force: true }).then(function (r) {
      b.textContent = r.ok ? "발송됨" : "실패";
      setTimeout(function () { b.disabled = false; b.textContent = "키 메일 재발송"; }, 2500);
      msg(document.getElementById("ordersMsg"), r.ok ? "주문 " + shortId(id) + " 키 메일을 다시 보냈습니다." : ((r.data.mail && r.data.mail.error) || "발송 실패"), r.ok ? "ok" : "err");
    });
  });

  if (saved) api("login", {}).then(function (r) { if (r.ok && r.data && r.data.ok) enterApp(); else { saved = ""; try { sessionStorage.removeItem(PW_KEY); } catch (e) {} } });
})();`;
}
