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
.pager{display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap}
.keybox{word-break:break-all;background:#0d1116;border:1px solid var(--line);border-radius:10px;padding:10px 12px}
.keybox code{color:#dbe8ff;font-size:13px}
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
.field{display:block;margin-top:10px}
.field span{display:block;font-size:12.5px;color:var(--mut);margin-bottom:4px}
.field input{width:100%}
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
<link rel="stylesheet" href="/admin.css?v=4">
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
      <h2>AI 서버</h2>
      <div id="aiCurrent" class="muted">불러오는 중…</div>
      <div class="row" style="margin:12px 0" role="tablist" aria-label="AI 서버 전환">
        <button class="btn sec" type="button" data-ai-server="amr">AI 서버 (AMR)</button>
        <button class="btn sec" type="button" data-ai-server="gemini">Gemini 웹</button>
      </div>
      <div class="muted">두 서버 설정을 각각 저장해 두고, 활성 서버만 번역에 씁니다. 탭을 눌러 편집할 서버를 고르고, '이 서버로 전환'을 누르면 그 서버가 활성이 됩니다. API 키 칸을 비워 두면 그 서버의 기존 키가 유지됩니다.</div>
      <div class="row" id="aiModelPresets" style="margin:8px 0">
        <button class="btn sec" type="button" data-ai-model="deepseek-v4.1-flash-eco">eco</button>
        <button class="btn sec" type="button" data-ai-model="deepseek-v4.1-flash-1214">1214</button>
      </div>
      <label class="field"><span>Base URL (예: https://amr-link.open-design.ai/v1)</span>
        <input id="aiBase" type="text" placeholder="https://…/v1" autocomplete="off" spellcheck="false"></label>
      <label class="field"><span>모델</span>
        <input id="aiModel" type="text" placeholder="deepseek-v4.1-flash-1214" autocomplete="off" spellcheck="false"></label>
      <label class="field"><span>API 키 (비워 두면 기존 키 유지)</span>
        <input id="aiKey" type="password" placeholder="" autocomplete="new-password"></label>
      <div class="row" style="margin-top:12px">
        <button class="btn" id="aiSaveBtn" type="button">저장</button>
        <button class="btn" id="aiActivateBtn" type="button">이 서버로 전환</button>
        <button class="btn sec" id="aiTestBtn" type="button">연결 테스트</button>
        <button class="btn sec" id="aiResetBtn" type="button">기본값(env)으로 되돌리기</button>
      </div>
      <div class="msg" id="aiMsg"></div>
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
      <h2>무한사용 키</h2>
      <div id="unlimitedBox" class="muted">불러오는 중…</div>
      <div class="msg" id="unlimitedMsg"></div>
    </section>

    <section class="card">
      <h2>사용내역 <small class="muted" id="usageTotal"></small></h2>
      <div class="scrollx"><table class="resp" id="usageTable">
        <thead><tr><th>시각</th><th>키/이메일</th><th>모델</th><th>토큰</th><th>차감</th><th>글자수</th><th>IP</th><th>국가</th><th>접속</th></tr></thead>
        <tbody id="usageBody"></tbody>
      </table></div>
      <div class="pager">
        <button class="btn sec sm" id="usagePrev" type="button">이전</button>
        <span class="muted" id="usagePage"></span>
        <button class="btn sec sm" id="usageNext" type="button">다음</button>
      </div>
      <div class="msg" id="usageMsg"></div>
    </section>

    <section class="card">
      <h2>주문 목록 <small class="muted" id="ordersTotal"></small></h2>
      <div class="row mb8">
        <select id="statusFilter">
          <option value="">전체 상태</option>
          <option value="paid">paid</option>
          <option value="pending">pending</option>
          <option value="refunded">refunded</option>
          <option value="canceled">canceled</option>
        </select>
        <button class="btn danger sm" id="deletePendingBtn" type="button">pending 일괄 삭제</button>
      </div>
      <div class="scrollx"><table class="resp" id="ordersTable">
        <thead><tr><th>시각</th><th>주문</th><th>이메일</th><th>플랜</th><th>금액</th><th>크레딧</th><th>상태</th><th>작업</th></tr></thead>
        <tbody id="ordersBody"></tbody>
      </table></div>
      <div class="pager">
        <button class="btn sec sm" id="ordersPrev" type="button">이전</button>
        <span class="muted" id="ordersPage"></span>
        <button class="btn sec sm" id="ordersNext" type="button">다음</button>
      </div>
      <div class="msg" id="ordersMsg"></div>
    </section>
  </div>
</div>
<script src="/admin.js?v=6"></script>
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
    var list = orders || [];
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
        '<td><button class="btn sec sm" data-act="mail" data-id="' + esc(o.id) + '" type="button">키 메일 재발송</button> ' +
        '<button class="btn danger sm" data-act="del" data-id="' + esc(o.id) + '" type="button">삭제</button></td>' +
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

  var PAGE = 20;
  var ordersOffset = 0, ordersTotal = 0;
  var usageOffset = 0, usageTotal = 0;

  function pager(prefix, offset, total) {
    var page = Math.floor(offset / PAGE) + 1;
    var pages = Math.max(1, Math.ceil(total / PAGE));
    document.getElementById(prefix + "Page").textContent = page + " / " + pages + " 페이지";
    document.getElementById(prefix + "Prev").disabled = offset <= 0;
    document.getElementById(prefix + "Next").disabled = offset + PAGE >= total;
  }

  function loadOrders() {
    var filter = document.getElementById("statusFilter").value;
    api("orders", { limit: PAGE, offset: ordersOffset, status: filter }).then(function (r) {
      if (!r.ok) { msg(document.getElementById("ordersMsg"), (r.data.error && r.data.error.message) || "주문을 불러오지 못했습니다.", "err"); return; }
      ordersTotal = r.data.total || 0;
      if (ordersOffset > 0 && ordersOffset >= ordersTotal) { ordersOffset = Math.max(0, ordersOffset - PAGE); loadOrders(); return; }
      renderOrders(r.data.orders || []);
      document.getElementById("ordersTotal").textContent = "(총 " + ordersTotal.toLocaleString("ko-KR") + "건)";
      pager("orders", ordersOffset, ordersTotal);
      msg(document.getElementById("ordersMsg"), "", "");
    });
  }

  function loadUsage() {
    api("usage", { limit: PAGE, offset: usageOffset }).then(function (r) {
      var body = document.getElementById("usageBody");
      if (!r.ok) { msg(document.getElementById("usageMsg"), (r.data.error && r.data.error.message) || "사용내역을 불러오지 못했습니다.", "err"); return; }
      usageTotal = r.data.total || 0;
      var rows = r.data.usage || [];
      if (!rows.length) {
        body.innerHTML = '<tr><td colspan="9" class="muted">아직 사용내역이 없습니다. 배포 이후 번역부터 기록됩니다.</td></tr>';
      } else {
        body.innerHTML = rows.map(function (u) {
          var who = (u.unlimited ? "무한 " : "") + (u.email || u.id || "");
          return "<tr>" +
            "<td>" + esc(fmtTime(u.ts)) + "</td>" +
            '<td class="mono">' + esc(who) + "</td>" +
            "<td>" + esc(u.model) + (u.fallback ? " (폴백)" : "") + "</td>" +
            "<td>" + Number(u.tokens || 0).toLocaleString("ko-KR") + "</td>" +
            "<td>" + (u.unlimited ? "무한" : Number(u.charge || 0).toLocaleString("ko-KR")) + "</td>" +
            "<td>" + Number(u.chars || 0).toLocaleString("ko-KR") + "</td>" +
            '<td class="mono">' + esc(u.ip || "") + "</td>" +
            "<td>" + esc(u.country || "") + "</td>" +
            "<td>" + esc(u.src || "") + "</td>" +
            "</tr>";
        }).join("");
      }
      document.getElementById("usageTotal").textContent = "(총 " + usageTotal.toLocaleString("ko-KR") + "건)";
      pager("usage", usageOffset, usageTotal);
      msg(document.getElementById("usageMsg"), "", "");
    });
  }

  function loadUnlimited() {
    api("unlimited", { create: true }).then(function (r) {
      var box = document.getElementById("unlimitedBox");
      if (!r.ok || !r.data.found) {
        box.textContent = "무한사용 키를 불러오지 못했습니다.";
        msg(document.getElementById("unlimitedMsg"), (r.data.error && r.data.error.message) || "", "err");
        return;
      }
      var lic = r.data.license || {};
      box.innerHTML =
        '<div class="keybox"><code id="unlimitedKey">' + esc(r.data.key || "(키 복호화 실패)") + "</code></div>" +
        '<div class="row" style="margin-top:8px">' +
        '<button class="btn sm" id="copyUnlimited" type="button">복사</button>' +
        '<span class="muted">크레딧 차감 없이 무제한 · 사용 ' + Number(lic.usageCount || 0).toLocaleString("ko-KR") + "회 · 토큰 " +
        Number(lic.tokens || 0).toLocaleString("ko-KR") + (lic.lastUsedAt ? " · 마지막 사용 " + esc(fmtTime(lic.lastUsedAt)) : "") +
        (lic.disabled ? ' · <span class="err">비활성</span>' : "") + "</span></div>";
      var btn = document.getElementById("copyUnlimited");
      if (btn) btn.addEventListener("click", function () {
        var k = document.getElementById("unlimitedKey").textContent;
        if (navigator.clipboard) navigator.clipboard.writeText(k);
        btn.textContent = "복사됨";
        setTimeout(function () { btn.textContent = "복사"; }, 2000);
      });
      if (r.data.created) msg(document.getElementById("unlimitedMsg"), "무한사용 키를 새로 발급했습니다.", "ok");
    });
  }

  var aiState = null;      // last settings view from the server
  var aiEditing = "amr";   // which slot the form is editing

  function aiSlot(name) {
    return (aiState && aiState.servers && aiState.servers[name]) || {};
  }

  function renderAiSettings(s) {
    if (!s) return;
    aiState = s;
    if (!s.servers || !s.servers[aiEditing]) aiEditing = s.active || "amr";
    var act = aiSlot(s.active);
    document.getElementById("aiCurrent").innerHTML =
      "활성 서버: <strong>" + esc(act.label || s.active) + "</strong> · <code>" + esc(act.baseUrl || "") +
      "</code> · 모델 <code>" + esc(act.model || "") + "</code> · API 키 " +
      (act.apiKeySet ? "설정됨" : '<span class="err">미설정</span>');
    Array.prototype.forEach.call(document.querySelectorAll("[data-ai-server]"), function (btn) {
      var name = btn.getAttribute("data-ai-server");
      var slot = aiSlot(name);
      btn.textContent = (slot.label || name) + (name === s.active ? " ● 활성" : "") + (slot.apiKeySet ? "" : " (키 없음)");
      btn.className = "btn" + (name === aiEditing ? "" : " sec");
    });
    document.getElementById("aiModelPresets").style.display = aiEditing === "amr" ? "" : "none";
    var slot = aiSlot(aiEditing);
    document.getElementById("aiBase").value = slot.baseUrl || "";
    document.getElementById("aiModel").value = slot.model || "";
    var keyInput = document.getElementById("aiKey");
    keyInput.value = "";
    keyInput.placeholder = slot.apiKeySet ? "설정됨 — 바꿀 때만 입력" : "미설정 — 키를 입력하세요";
    document.getElementById("aiActivateBtn").disabled = aiEditing === s.active;
    document.getElementById("aiActivateBtn").textContent =
      aiEditing === s.active ? "지금 이 서버 사용 중" : "이 서버로 전환";
  }

  function loadAiSettings() {
    api("settings_get", {}).then(function (r) {
      if (r.ok) { aiEditing = (r.data.settings && r.data.settings.active) || "amr"; renderAiSettings(r.data.settings); }
      else msg(document.getElementById("aiMsg"), (r.data.error && r.data.error.message) || "AI 서버 설정을 불러오지 못했습니다.", "err");
    });
  }

  function aiForm() {
    return {
      server: aiEditing,
      baseUrl: document.getElementById("aiBase").value.trim(),
      model: document.getElementById("aiModel").value.trim(),
      apiKey: document.getElementById("aiKey").value.trim()
    };
  }

  function loadAll() {
    api("stats", {}).then(function (r) { if (r.ok) renderStats(r.data.stats); else msg(document.getElementById("statsMsg"), (r.data.error && r.data.error.message) || "통계를 불러오지 못했습니다.", "err"); });
    loadAiSettings();
    loadUnlimited();
    loadUsage();
    loadOrders();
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
  Array.prototype.forEach.call(document.querySelectorAll("[data-ai-server]"), function (btn) {
    btn.addEventListener("click", function () {
      aiEditing = btn.getAttribute("data-ai-server");
      if (aiState) renderAiSettings(aiState);
      msg(document.getElementById("aiMsg"),
        aiEditing === (aiState && aiState.active)
          ? "활성 서버를 편집 중입니다. 저장하면 다음 번역부터 적용됩니다."
          : "비활성 서버를 편집 중입니다. 저장만으로는 바뀌지 않고, \\"이 서버로 전환\\"을 눌러야 적용됩니다.", "ok");
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll("[data-ai-model]"), function (btn) {
    btn.addEventListener("click", function () {
      document.getElementById("aiModel").value = btn.getAttribute("data-ai-model");
    });
  });
  document.getElementById("aiActivateBtn").addEventListener("click", function () {
    var btn = document.getElementById("aiActivateBtn");
    var m = document.getElementById("aiMsg");
    btn.disabled = true;
    var form = aiForm();
    form.active = aiEditing;
    api("settings_set", form).then(function (r) {
      btn.disabled = false;
      if (r.ok) { renderAiSettings(r.data.settings); msg(m, "전환 완료. 다음 번역부터 이 서버를 사용합니다.", "ok"); }
      else msg(m, (r.data.error && r.data.error.message) || "전환 실패", "err");
    }).catch(function () { btn.disabled = false; msg(m, "서버에 연결하지 못했습니다.", "err"); });
  });
  document.getElementById("aiSaveBtn").addEventListener("click", function () {
    var btn = document.getElementById("aiSaveBtn");
    var m = document.getElementById("aiMsg");
    btn.disabled = true;
    msg(m, "저장 중…", "");
    api("settings_set", aiForm()).then(function (r) {
      btn.disabled = false;
      if (r.ok) { renderAiSettings(r.data.settings); msg(m, aiEditing === r.data.settings.active ? "저장 완료. 다음 번역부터 이 서버를 사용합니다." : "저장 완료. 아직 비활성 서버라 \\"이 서버로 전환\\"을 눌러야 적용됩니다.", "ok"); }
      else msg(m, (r.data.error && r.data.error.message) || "저장 실패", "err");
    }).catch(function () { btn.disabled = false; msg(m, "서버에 연결하지 못했습니다.", "err"); });
  });
  document.getElementById("aiTestBtn").addEventListener("click", function () {
    var btn = document.getElementById("aiTestBtn");
    var m = document.getElementById("aiMsg");
    btn.disabled = true;
    msg(m, "연결 테스트 중…", "");
    api("settings_test", aiForm()).then(function (r) {
      btn.disabled = false;
      var d = r.data || {};
      if (d.ok) msg(m, "연결 성공 · HTTP " + d.status + " · " + d.elapsedMs + "ms · 모델 " + (d.model || ""), "ok");
      else msg(m, "연결 실패 · " + ((d.error && d.error.message) || ("HTTP " + (d.status || r.status))) + (d.elapsedMs ? " · " + d.elapsedMs + "ms" : ""), "err");
    }).catch(function () { btn.disabled = false; msg(m, "서버에 연결하지 못했습니다.", "err"); });
  });
  document.getElementById("aiResetBtn").addEventListener("click", function () {
    var btn = document.getElementById("aiResetBtn");
    var m = document.getElementById("aiMsg");
    if (btn.getAttribute("data-armed") !== "1") {
      btn.setAttribute("data-armed", "1");
      btn.textContent = "정말 기본값으로? 한 번 더 클릭";
      setTimeout(function () { btn.removeAttribute("data-armed"); btn.textContent = "기본값(env)으로 되돌리기"; }, 4000);
      return;
    }
    btn.removeAttribute("data-armed");
    btn.textContent = "기본값(env)으로 되돌리기";
    btn.disabled = true;
    api("settings_set", { reset: true }).then(function (r) {
      btn.disabled = false;
      if (r.ok) { renderAiSettings(r.data.settings); msg(m, "기본값(env)으로 되돌렸습니다.", "ok"); }
      else msg(m, (r.data.error && r.data.error.message) || "실패", "err");
    }).catch(function () { btn.disabled = false; msg(m, "서버에 연결하지 못했습니다.", "err"); });
  });
  document.getElementById("statusFilter").addEventListener("change", function () { ordersOffset = 0; loadOrders(); });
  document.getElementById("deletePendingBtn").addEventListener("click", function () {
    var btn = document.getElementById("deletePendingBtn");
    if (btn.getAttribute("data-armed") !== "1") {
      btn.setAttribute("data-armed", "1");
      btn.textContent = "정말 전부 삭제? 한 번 더 클릭";
      setTimeout(function () { btn.removeAttribute("data-armed"); btn.textContent = "pending 일괄 삭제"; }, 4000);
      return;
    }
    btn.removeAttribute("data-armed");
    btn.textContent = "pending 일괄 삭제";
    btn.disabled = true;
    api("order_delete_bulk", { status: "pending" }).then(function (r) {
      btn.disabled = false;
      if (r.ok) {
        ordersOffset = 0;
        msg(document.getElementById("ordersMsg"), "pending 주문 " + (r.data.deleted || 0) + "건 삭제 완료", "ok");
        loadOrders();
        api("stats", {}).then(function (s) { if (s.ok) renderStats(s.data.stats); });
      } else {
        msg(document.getElementById("ordersMsg"), (r.data.error && r.data.error.message) || "삭제 실패", "err");
      }
    });
  });
  document.getElementById("ordersPrev").addEventListener("click", function () { ordersOffset = Math.max(0, ordersOffset - PAGE); loadOrders(); });
  document.getElementById("ordersNext").addEventListener("click", function () { ordersOffset += PAGE; loadOrders(); });
  document.getElementById("usagePrev").addEventListener("click", function () { usageOffset = Math.max(0, usageOffset - PAGE); loadUsage(); });
  document.getElementById("usageNext").addEventListener("click", function () { usageOffset += PAGE; loadUsage(); });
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
    var del = e.target.closest && e.target.closest("button[data-act=del]");
    if (del) {
      var did = del.getAttribute("data-id");
      if (del.getAttribute("data-armed") !== "1") {
        del.setAttribute("data-armed", "1");
        del.textContent = "정말 삭제?";
        setTimeout(function () { del.removeAttribute("data-armed"); del.textContent = "삭제"; }, 4000);
        return;
      }
      del.disabled = true;
      del.textContent = "삭제 중…";
      api("order_delete", { id: did }).then(function (r) {
        if (r.ok) { msg(document.getElementById("ordersMsg"), "주문 " + shortId(did) + " 삭제 완료", "ok"); loadOrders(); }
        else { del.disabled = false; msg(document.getElementById("ordersMsg"), (r.data.error && r.data.error.message) || "삭제 실패", "err"); }
      });
      return;
    }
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
