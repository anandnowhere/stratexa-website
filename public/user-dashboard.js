/* Stratexa adapted user dashboard.
   Same clean web layout for every customer; only their assigned data differs.
   All figures come from the authenticated backend snapshot/report APIs.
   Missing data renders an honest unavailable/locked state — never invented. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = v => (v === null || v === undefined || v === "" || !isFinite(Number(v)) ? null : Number(v));
  const inr = v => { const n = num(v); return n === null ? "—" : (n < 0 ? "−₹" : "₹") + Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  const signed = v => { const n = num(v); return n === null ? "—" : (n > 0 ? "+" : "") + inr(n); };
  const pct = v => { const n = num(v); return n === null ? "—" : (n >= 0 ? "+" : "−") + Math.abs(n).toFixed(2) + "%"; };
  const plainPct = v => { const n = num(v); return n === null ? "—" : n.toFixed(2) + "%"; };
  const pnlCls = v => { const n = num(v); return n === null ? "" : n >= 0 ? "pos" : "neg"; };
  const snapOf = x => (x && x.snapshot) || {};

  /* ===== Normalization layer (enriched backend contract, defensive) =====
     Consumed fields (first present wins; all optional, honest fallback):
     dashboard: strategies[], aggregate{}, profile{}, payments[], unlocks[]/reports[]/backtests[]
     aggregate: capital_inr|capital|deployed_capital_inr, capital_source, capital_as_of,
       margin_available_inr|available_margin_inr, margin_used_inr|used_margin_inr,
       position_value_inr, open_positions, closed_positions|closed_count,
       known_pnl_inr|today_pnl_inr|pnl_inr, live_pnl_inr|today_live_pnl_inr,
       paper_pnl_inr|today_paper_pnl_inr, realised_pnl_inr|realized_pnl_inr,
       unrealised_pnl_inr|unrealized_pnl_inr|mtm_inr, win_count|wins, loss_count|losses,
       as_of|synced_at|last_sync_at, sync_status|sync_state, execution_mode, greeks{}
     strategy: strategy_key|key|id, name|title, section|type|category
       (subscribed|prebuilt|pre-built|own|own_coded|own-coded|custom),
       mode|execution_mode (LIVE|PAPER), status, capital_inr|capital, capital_source,
       capital_as_of, pnl_inr|today_pnl_inr|session_pnl_inr, pnl_label,
       realised/unrealised variants as above, margin_available/used variants,
       position_value_inr, settings_enabled|settings_available, description,
       snapshot{sid, open_positions(count), positions[], closed_positions[],
       orders[], alerts[], multiplier, run_counter|counter|cycle, deployed_at,
       as_of, sync_status, capital_source, ...}
     detail: strategy{}, positions|open_positions|open_legs[],
       closed_positions|closed_legs|closed_trades[], orders|order_book[],
       statistics{}, payoff{available,points[],legs[],spot,reason},
       intraday{series|mtm_series|pnl_series[],sessions[],source_label,reason},
       notifications|alerts|notification_log[], backtests|reports[]
         [{title,name,status,detail,download_url|file_url|report_url|url,strategy_id,kind,created_at}],
       trades|history[], notes[], description, settings|current_settings{}, schema[],
       greeks{}, message
     profile: name, username, email, email_is_placeholder|email_placeholder,
       phone, phone_verified|phone_verification_status, member_since|created_at|joined_at,
       plan|plan_name, services[], capital_inr, pnl_inr|total_pnl_inr
     payments[]: strategy_id|title, status, amount_paise|amount_inr|amount,
       created_at, invoice_url|receipt_url|download_url
     Internal broker identity is never rendered, even if present in payloads. */
  const pick = (o, names) => { if (!o) return undefined; for (const n of names) if (o[n] !== undefined && o[n] !== null && o[n] !== "") return o[n]; return undefined; };
  const pickNum = (o, names) => num(pick(o, names));
  const asArr = v => Array.isArray(v) ? v : [];
  function sectionOf(x) {
    const raw = String(pick(x, ["section", "type", "category", "strategy_type"]) || pick(snapOf(x), ["section", "type", "category"]) || "subscribed").toLowerCase().replace(/[\s_]+/g, "-");
    if (["prebuilt", "pre-built", "template", "pre-built-template"].includes(raw)) return "prebuilt";
    if (["own", "own-coded", "owncode", "custom", "my-own-strategy", "my-own", "coded"].includes(raw)) return "own";
    return "subscribed";
  }
  function modeOf(x) {
    const raw = String(pick(x, ["mode", "execution_mode", "trade_mode"]) || pick(snapOf(x), ["mode", "execution_mode"]) || "").toUpperCase();
    return raw.includes("LIVE") ? "LIVE" : "PAPER";
  }
  /* Contract (backend/docs/CUSTOMER_DASHBOARD_API.md): capital is an
     account-level object {capital_inr, capital_source, margin_available_inr,
     margin_used_inr, peak_margin_inr, scope:"account_shared", as_of,
     available, error} repeated on each strategy — NEVER sum it per strategy.
     today is {date,pnl_inr,realised_inr,unrealised_inr,wins,losses,
     closed_count,open_count}. sections are subscribed|prebuilt|own. */
  const capitalObjOf = x => {
    const c = (x && typeof x.capital === "object" && x.capital) || (snapOf(x).capital) || {};
    return typeof c === "object" && c ? c : {};
  };
  const todayOf = x => (x && x.today) || snapOf(x).today || {};
  const capitalOf = x => pickNum(capitalObjOf(x), ["capital_inr"]) ?? pickNum(x, ["capital_inr", "deployed_capital_inr"]) ?? pickNum(snapOf(x), ["capital_inr"]);
  const pnlOf = x => pickNum(x, ["pnl_inr", "today_pnl_inr", "session_pnl_inr"]) ?? pickNum(todayOf(x), ["pnl_inr"]) ?? pickNum(snapOf(x), ["pnl_inr"]);
  const realisedOf = x => pickNum(x, ["realised_inr", "realised_pnl_inr", "realized_inr"]) ?? pickNum(todayOf(x), ["realised_inr"]) ?? pickNum(snapOf(x), ["realised_inr"]);
  const unrealisedOf = x => pickNum(x, ["unrealised_inr", "unrealised_pnl_inr", "unrealized_inr"]) ?? pickNum(todayOf(x), ["unrealised_inr"]) ?? pickNum(snapOf(x), ["unrealised_inr"]);
  const marginAvailOf = x => pickNum(capitalObjOf(x), ["margin_available_inr"]) ?? pickNum(x, ["margin_available_inr", "available_margin_inr"]) ?? pickNum(snapOf(x), ["margin_available_inr"]);
  const marginUsedOf = x => pickNum(capitalObjOf(x), ["margin_used_inr"]) ?? pickNum(x, ["margin_used_inr", "used_margin_inr"]) ?? pickNum(snapOf(x), ["margin_used_inr"]);
  const peakMarginOf = x => pickNum(capitalObjOf(x), ["peak_margin_inr"]) ?? pickNum(x, ["peak_margin_inr"]);
  const posValueOf = x => pickNum(x, ["position_value_inr"]) ?? pickNum(snapOf(x), ["position_value_inr"]);
  const capitalSourceRaw = x => pick(capitalObjOf(x), ["capital_source"]) || pick(x, ["capital_source"]) || pick(snapOf(x), ["capital_source"]);
  const capitalSourceLabel = raw => ({
    broker_cash_balance: "Broker cash balance",
    configured: "Configured capital",
  }[raw] || raw || null);
  const capitalSourceOf = x => capitalSourceLabel(capitalSourceRaw(x));
  const capitalAsOfOf = x => pick(capitalObjOf(x), ["as_of"]) || pick(x, ["capital_as_of"]) || pick(snapOf(x), ["capital_as_of"]);
  const capitalErrorOf = x => pick(capitalObjOf(x), ["error"]) || null;
  const humanStatus = raw => {
    const t = String(raw || "").trim();
    if (!t) return "Deployed";
    const map = { IN_POSITION: "In position", CLOSED_TODAY: "Closed today",
      ENTRY_REJECTED: "Entry rejected", WAITING_ENTRY: "Waiting for entry",
      deployed: "Deployed", synced: "Synced", snapshot: "Last synced snapshot",
      sync_pending: "Sync pending", pending_portal_sync: "Pending sync",
      unavailable: "Unavailable", ok: "Synced", never: "Sync pending" };
    if (map[t]) return map[t];
    if (/^[A-Za-z_]+$/.test(t) && t.includes("_")) return t.toLowerCase().replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
    return t;
  };
  const syncStatusOf = x => {
    const raw = pick(x, ["data_status", "sync_status", "sync_state"]) ||
      (x && x.sync && x.sync.status) || pick(snapOf(x), ["data_status", "sync_status"]);
    return raw ? humanStatus(raw) : null;
  };
  const asOfOf = x => pick(x, ["as_of_ist", "as_of", "snapshot_at", "synced_at"]) || pick(snapOf(x), ["as_of"]);
  function normStrategy(x) {
    if (!x || x._norm) return x;
    return { ...x, _norm: true,
      strategy_key: pick(x, ["strategy_key", "key", "id", "sid"]) || pick(snapOf(x), ["sid"]) || "",
      name: pick(x, ["name", "title", "strategy_name"]) || "Strategy",
      section: sectionOf(x), mode: modeOf(x),
      status: humanStatus(pick(x, ["status_label", "status", "state"])),
      capital_inr: capitalOf(x), pnl_inr: pnlOf(x),
      today: todayOf(x),
      open_positions: num(x.open_positions) ?? num(todayOf(x).open_count) ?? num(snapOf(x).open_positions) ?? asArr(snapOf(x).positions).length,
      closed_positions_count: num(x.closed_positions_count) ?? num(todayOf(x).closed_count) ?? num(snapOf(x).closed_positions_count),
      deploy_date: pick(x, ["deploy_date"]) || pick(snapOf(x), ["deploy_date"]),
      settings_enabled: !!(x.settings_enabled ?? x.settings_available ?? snapOf(x).settings_enabled),
      description: pick(x, ["description", "summary"]) || pick(snapOf(x), ["description"]) };
  }
  function reportDownloadUrl(strategyKey, fileId) {
    if (window.StratexaCustomer && window.StratexaCustomer.reportDownloadUrl)
      return window.StratexaCustomer.reportDownloadUrl(strategyKey, fileId);
    const base = (window.StratexaCustomer && window.StratexaCustomer.apiBase) || "https://api.stratexa.in";
    return `${base}/customer/reports/download?strategy_key=${encodeURIComponent(strategyKey)}&file_id=${encodeURIComponent(fileId)}`;
  }
  const fileSize = b => { const n = num(b); if (n === null) return ""; return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; };
  function fileBtns(item) {
    const key = pick(item, ["strategy_key", "strategy_id"]);
    const files = asArr(item && item.files).filter(f => f && f.file_id);
    if (!key || !files.length) return "";
    return files.map(f => `<button class="sx-btn" type="button" data-download="${esc(reportDownloadUrl(key, f.file_id))}" title="${esc(f.name || "Report file")}">${esc(String(f.kind || "file").toUpperCase())}${f.size_bytes ? " · " + esc(fileSize(f.size_bytes)) : ""}</button>`).join(" ");
  }
  function downloadBtn(item, label) {
    const files = fileBtns(item);
    if (files) return files;
    const url = pick(item, ["download_url", "file_url", "report_url", "invoice_url", "receipt_url", "url"]);
    const sid = pick(item, ["strategy_id", "report_strategy_id"]);
    const kind = pick(item, ["kind", "file_kind", "format"]) || "report";
    if (url) return `<button class="sx-btn" type="button" data-download="${esc(url)}">${esc(label || "Download")}</button>`;
    if (sid && window.StratexaCustomer && window.StratexaCustomer.reportFileUrl && item && item.entitled)
      return `<button class="sx-btn" type="button" data-download="${esc(window.StratexaCustomer.reportFileUrl(sid, kind))}">${esc(label || "Download report")}</button>`;
    return "";
  }
  function backtestSummaryText(r) {
    const sm = (r && r.summary) || {};
    const bits = [];
    if (sm.from_date && sm.to_date) bits.push(`${fmtDateIST(sm.from_date)} – ${fmtDateIST(sm.to_date)}`);
    if (sm.total_trades != null) bits.push(`${sm.total_trades} trades`);
    if (sm.win_rate_pct != null) bits.push(`win rate ${Number(sm.win_rate_pct).toFixed(1)}%`);
    if (sm.net_pnl_inr != null) bits.push(`net ${signed(sm.net_pnl_inr)}`);
    if (sm.max_drawdown_inr != null) bits.push(`max DD ${inr(Math.abs(sm.max_drawdown_inr))}`);
    if (sm.profit_factor != null) bits.push(`PF ${Number(sm.profit_factor).toFixed(2)}`);
    return bits.join(" · ");
  }
  async function doDownload(url, btn) {
    const old = btn.textContent; btn.disabled = true; btn.textContent = "Downloading…";
    try { await window.StratexaCustomer.downloadAuthenticated(url); }
    catch (e) { showDisabledNote(e.message || "Download unavailable — sign in again or contact support."); }
    finally { btn.disabled = false; btn.textContent = old; }
  }

  /* --- IST timestamp formatting: never render raw ISO/+05:30 to customers --- */
  const IST_TZ = "Asia/Kolkata";
  function parseTs(v) {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v === "number") { const d = new Date(v < 1e12 ? v * 1000 : v); return isNaN(d) ? null : d; }
    let t = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(t)) t += "T12:00:00+05:30";
    else if (/^\d{4}-\d{2}-\d{2}[ ]\d{2}:\d{2}(:\d{2})?$/.test(t)) t = t.replace(" ", "T") + "+05:30";
    else if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(t)) return null; // time-only, handled by fmtTimeOnly
    const d = new Date(t);
    return isNaN(d) ? null : d;
  }
  function istParts(d) {
    const f = new Intl.DateTimeFormat("en-GB", { timeZone: IST_TZ, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
    const o = {}; f.formatToParts(d).forEach(x => { o[x.type] = x.value; }); return o;
  }
  function istDateKey(d) {
    const f = new Intl.DateTimeFormat("en-CA", { timeZone: IST_TZ, year: "numeric", month: "2-digit", day: "2-digit" });
    return f.format(d || new Date());
  }
  function fmtDateIST(v) { const d = parseTs(v); if (!d) return v ? String(v) : "—"; const o = istParts(d); return `${o.day} ${o.month} ${o.year}`; }
  function fmtTimeIST(v) {
    if (typeof v === "string" && /^\d{1,2}:\d{2}/.test(v.trim())) { const m = v.trim().match(/^(\d{1,2}):(\d{2})/); let h = Number(m[1]); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return `${h}:${m[2]} ${ap} IST`; }
    const d = parseTs(v); if (!d) return v ? String(v) : "—"; const o = istParts(d);
    return `${o.hour}:${o.minute} ${String(o.dayPeriod || "").toUpperCase()} IST`;
  }
  function fmtIST(v) { // "Today · 11:23 AM IST" or "29 Dec 2026 · 11:23 AM IST"
    const d = parseTs(v); if (!d) return fmtTimeIST(v);
    const o = istParts(d), time = `${o.hour}:${o.minute} ${String(o.dayPeriod || "").toUpperCase()} IST`;
    return istDateKey(d) === istDateKey() ? `Today · ${time}` : `${o.day} ${o.month} ${o.year} · ${time}`;
  }
  function sessionInfo(asOf, sessionDate, hasStrategies) {
    if (!hasStrategies) return { head: "No deployed strategies", kpi: "P&L", asOf: "—" };
    const d = parseTs(sessionDate || asOf);
    if (!d) return { head: "Today / last session", kpi: "P&L · TODAY / LAST SESSION", asOf: "sync pending" };
    const today = istDateKey(d) === istDateKey();
    const nowIST = new Date(new Date().toLocaleString("en-US", { timeZone: IST_TZ }));
    const afterClose = nowIST.getDay() === 0 || nowIST.getDay() === 6 || nowIST.getHours() * 60 + nowIST.getMinutes() > 15 * 60 + 40;
    return today
      ? { head: `${afterClose ? "Today Final" : "Today"} · ${fmtDateIST(d)}`, kpi: afterClose ? "P&L · TODAY FINAL" : "P&L · TODAY", asOf: fmtIST(asOf || d) }
      : { head: `Last session · ${fmtDateIST(d)}`, kpi: `P&L · LAST SESSION · ${fmtDateIST(d).toUpperCase()}`, asOf: fmtIST(asOf || d) };
  }
  const sectionLabel = { subscribed: "Subscribed", prebuilt: "Pre-Built", own: "Own Coded" };
  const sectionOrder = ["subscribed", "prebuilt", "own"];

  let me = null, dashData = null, dashView = "deployed", currentTab = "deployed";
  const TAB_HEADS = {
    deployed: ["Dashboard", "Your deployed strategies, account summary and reports."],
    marketplace: ["Marketplace", "Live subscribed strategies — subscribe, compare and track provisioning."],
    backtests: ["Backtests", "Backtest reports and unlocked marketplace history for this account."],
    buy: ["Create / Custom", "Automate your own strategy, or start from a proven Stratexa template."],
    reports: ["Reports & Payments", "Payments and unlocked history tied to this account."],
    services: ["Services", "Onboarding, Pro Care and support — one clear price, no surprises."],
    profile: ["Profile & Security", "Your account, phone verification and dashboard tour."],
    desk: ["Stratexa Desk", "Owner-only phone verification confirmations."]
  };
  function applyHead() {
    const head = TAB_HEADS[currentTab] || TAB_HEADS.deployed;
    const h1 = document.querySelector("#todayHead h1"), sub = document.querySelector("#todayHead .web-pagehead p");
    if (h1) h1.textContent = head[0];
    if (sub) sub.textContent = head[1];
  }
  const sectionOn = { subscribed: true, prebuilt: true, own: true };
  let detailData = null, detailKey = null, detailTab = "positions";

  function strategies() {
    const d = dashData || {};
    let list = asArr(d.strategies);
    if (!list.length && d.sections) {
      list = sectionOrder.flatMap(k => asArr(d.sections[k]).map(x => ({ ...x, section: x.section || k })));
    } else if (d.sections) {
      const byKey = {};
      sectionOrder.forEach(k => asArr(d.sections[k]).forEach(x => { byKey[x.strategy_key] = k; }));
      list = list.map(x => ({ ...x, section: byKey[x.strategy_key] || x.section }));
    }
    const seen = new Set();
    return list.filter(x => { const k = x.strategy_key || x.name; if (seen.has(k)) return false; seen.add(k); return true; })
      .map(normStrategy);
  }
  function notificationsList() {
    const d = dashData || {};
    let rows = asArr(d.notifications).length ? asArr(d.notifications) : asArr(d.alerts);
    if (!rows.length) rows = strategies().flatMap(x => asArr(snapOf(x).notifications || snapOf(x).alerts)
      .map(a => ({ ...a, strategy_key: a.strategy_key || x.strategy_key })));
    const names = Object.fromEntries(strategies().map(x => [x.strategy_key, x.name]));
    return rows.map(a => ({ ...a,
      strategy: a.strategy || names[a.strategy_key] || "Account",
      time: a.time_ist || a.time || a.timestamp || a.created_at,
      title: a.title || a.event || a.type || "Alert" }));
  }
  function alertCount() { return notificationsList().length; }
  const NO_SETTINGS = "No editable settings for this strategy";
  function settingsBtn(x) {
    return x.settings_enabled
      ? `<button class="sx-btn" type="button" data-settings="${esc(x.strategy_key)}" title="Strategy settings">Settings</button>`
      : `<button class="sx-btn is-disabled" type="button" aria-disabled="true" title="${NO_SETTINGS}" data-disabled-reason="${NO_SETTINGS}">Settings</button>`;
  }
  function showDisabledNote(reason) {
    let note = $("disabledNote");
    if (!note) {
      note = document.createElement("div");
      note.id = "disabledNote"; note.className = "web-disabled-note"; note.setAttribute("role", "status");
      document.body.appendChild(note);
    }
    note.textContent = reason;
    note.classList.add("show");
    clearTimeout(showDisabledNote._t);
    showDisabledNote._t = setTimeout(() => note.classList.remove("show"), 3200);
  }
  function updateAlertBadge() {
    const badge = $("alertBadge"), btn = $("alertsBtn"), count = alertCount();
    let seen = 0;
    try { seen = Number(localStorage.getItem("sxAlertsSeen") || 0) || 0; } catch {}
    const unread = Math.max(0, count - seen);
    if (badge) { badge.textContent = unread; badge.classList.toggle("hidden", !unread); }
    if (btn) {
      const label = unread ? `Alerts, ${unread} unread` : "Alerts, no unread alerts";
      btn.setAttribute("aria-label", label); btn.title = label;
    }
    return unread;
  }


  let phonePollTimer = null, pendingPurchaseResume = null;
  function phoneVerifiedNow() {
    return !!(me && (me.phone_verified === true ||
      String(me.phone_verification_status || "") === "verified" ||
      me.phone_verification_required === false));
  }
  async function refreshPhoneStatus() {
    try {
      const r = await window.StratexaCustomer.phoneStatus();
      if (me) Object.assign(me, r);
      if (dashData && dashData.profile) Object.assign(dashData.profile, r);
      if (r.phone_verified) {
        const panel = $("phoneVerify"); if (panel) panel.classList.add("hidden");
        const grid = $("dashGrid"); if (grid) grid.classList.remove("hidden");
        if (phonePollTimer) { clearInterval(phonePollTimer); phonePollTimer = null; }
        const resume = pendingPurchaseResume; pendingPurchaseResume = null;
        renderReportsProfile();
        if (resume) resume();
      }
      return r;
    } catch { return null; }
  }
  function startPhonePolling() {
    if (phonePollTimer) return;
    phonePollTimer = setInterval(() => { if (!document.hidden) refreshPhoneStatus(); }, 4000);
  }
  function showPhoneGate(resume) {
    if (resume) pendingPurchaseResume = resume;
    const panel = $("phoneVerify"), grid = $("dashGrid");
    if (grid) grid.classList.remove("hidden"); /* browsing is never blocked */
    if (panel) {
      panel.classList.remove("hidden");
      if (me && me.phone && $("verifyPhone")) $("verifyPhone").value = me.phone;
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    startPhonePolling();
  }
  window.SXPhoneGate = { show: showPhoneGate, refresh: refreshPhoneStatus, startPolling: startPhonePolling };
  async function renderDesk() {
    const box = $("deskFull"); if (!box) return;
    if (!me || !me.is_admin) { box.innerHTML = `<div class="web-panel"><p class="empty">Owner access required.</p></div>`; return; }
    box.innerHTML = `<div class="web-panel"><h2>Pending WhatsApp verifications</h2><p class="empty">Loading…</p></div>`;
    try {
      const r = await window.StratexaCustomer.adminPhonePending();
      const rows = asArr(r.pending);
      box.innerHTML = `<div class="web-panel"><h2>Pending WhatsApp verifications</h2>
        <p class="sub">Ask the customer to send the 6-digit code from their own WhatsApp number to Stratexa. Match sender number + code below, then Confirm. Reject if number/code do not match.</p>
        ${rows.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:760px"><thead><tr>
          <th>Customer</th><th>WhatsApp number</th><th>Requested</th><th>Expires</th><th>Code from WhatsApp</th><th>Action</th></tr></thead><tbody>
          ${rows.map(x => `<tr><td><b>${esc(x.name || x.username || "Customer")}</b><br><small>${esc(x.email || "")}</small></td>
            <td>${esc(x.phone || "")}</td><td>${esc(fmtIST(x.created_at))}</td><td>${esc(fmtIST(x.expires_at))}</td>
            <td><input inputmode="numeric" maxlength="6" placeholder="6-digit code" id="deskCode-${esc(x.customer_id)}" style="max-width:130px"></td>
            <td><div class="web-row-actions"><button class="sx-btn primary2" type="button" data-desk-confirm="${esc(x.customer_id)}">Confirm</button>
            <button class="sx-btn danger" type="button" data-desk-reject="${esc(x.customer_id)}">Reject</button></div></td></tr>`).join("")}
          </tbody></table></div>` : `<p class="empty">No pending verifications.</p>`}
        <div class="msg" id="deskMsg" role="status"></div></div>`;
      const msg = (t, ok) => { const m = $("deskMsg"); if (m) { m.textContent = t; m.className = "msg show " + (ok ? "ok" : "err"); } };
      box.querySelectorAll("[data-desk-confirm]").forEach(b => b.onclick = async () => {
        const id = b.dataset.deskConfirm, code = ($("deskCode-" + id) || {}).value || "";
        if (!/^\d{6}$/.test(code.trim())) { msg("Enter the exact 6-digit code received on WhatsApp."); return; }
        b.disabled = true;
        try { await window.StratexaCustomer.adminPhoneConfirm(Number(id), code.trim()); msg("Verified. Customer screen updates automatically.", true); renderDesk(); }
        catch (e) { msg(e.message || "Could not confirm."); b.disabled = false; }
      });
      box.querySelectorAll("[data-desk-reject]").forEach(b => b.onclick = async () => {
        if (!confirm("Reject this verification request?")) return;
        b.disabled = true;
        try { await window.StratexaCustomer.adminPhoneReject(Number(b.dataset.deskReject), "desk_rejected"); msg("Rejected. Customer can request a new code.", true); renderDesk(); }
        catch (e) { msg(e.message || "Could not reject."); b.disabled = false; }
      });
    } catch (e) {
      box.innerHTML = `<div class="web-panel"><h2>Pending WhatsApp verifications</h2><p class="web-warn">${esc(e.message || "Owner access required.")}</p></div>`;
    }
  }
  async function load() {
    me = await window.StratexaCustomer.me();
    $("authView").classList.add("hidden");
    const mainHeader = $("main-header"); if (mainHeader) mainHeader.classList.add("hidden");
    $("dashView").classList.remove("hidden");
    document.body.classList.add("sx-app");
    if (window.__sxMaybeResume && window.__sxMaybeResume(me)) return me;
    /* Phone verification gates purchases only — never browsing/dashboard. */
    $("phoneVerify").classList.add("hidden");
    $("dashGrid").classList.remove("hidden");
    if (me.phone && $("verifyPhone")) $("verifyPhone").value = me.phone;
    const deskBtn = $("deskMenuBtn");
    if (deskBtn) deskBtn.classList.toggle("hidden", !me.is_admin);
    if (me.phone_verification_required) startPhonePolling();
    dashData = await window.StratexaCustomer.dashboard().catch(() => ({}));
    await enrichDashData();
    const prof0 = (dashData && dashData.profile) || {};
    const displayName = me.name || prof0.name || me.username || me.email || "Signed in";
    $("dashUser").textContent = displayName;
    const av = $("dashAvatar");
    if (av) av.textContent = displayName.trim().split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase() || "S";
    if (Array.isArray(dashData.orders)) ordersCache = dashData.orders;
    if (Array.isArray(dashData.strategy_requests)) requestsCache = dashData.strategy_requests;
    renderDashboard();
    renderReportsProfile();
    const params = new URLSearchParams(location.search);
    const tabParam = params.get("tab");
    if (["deployed", "marketplace", "backtests", "buy", "reports", "profile", "services", "desk"]
        .includes(tabParam)) {
      showTab(tabParam);
      const prebuiltId = params.get("prebuilt");
      if (tabParam === "buy" && prebuiltId)
        loadPrebuilt().then(() => openOrderModal("prebuilt", prebuiltId));
    } else {
      maybeOnboarding();
    }
    startLiveRefresh();
    return me;
  }
  async function enrichDashData() {
    const C = window.StratexaCustomer;
    const [prof, reps, notifs] = await Promise.all([
      C.profile ? C.profile().catch(() => null) : null,
      C.reports ? C.reports().catch(() => null) : null,
      C.notifications ? C.notifications().catch(() => null) : null,
    ]);
    if (prof && prof.profile) dashData.profile = { ...(dashData.profile || {}), ...prof.profile };
    if (prof && prof.account) dashData.account = prof.account;
    if (reps) {
      dashData.reportEntries = asArr(reps.backtests).length ? asArr(reps.backtests) : asArr(reps.reports);
      if (asArr(reps.payments).length) dashData.payments = reps.payments;
      dashData.unlocks = asArr(reps.unlocks).length ? reps.unlocks : dashData.unlocks;
    }
    if (notifs && asArr(notifs.notifications).length) dashData.notifications = notifs.notifications;
  }
  let liveRefreshTimer = null;
  function startLiveRefresh() {
    if (liveRefreshTimer) return;
    liveRefreshTimer = setInterval(async () => {
      if (document.hidden) return;
      if (me && me.phone_verification_required) refreshPhoneStatus();
      const modal = document.querySelector("dialog[open]");
      if (modal) return;
      try {
        const fresh = await window.StratexaCustomer.dashboard();
        const keepReports = dashData && dashData.reportEntries;
        dashData = fresh;
        if (keepReports) dashData.reportEntries = keepReports;
        if (Array.isArray(fresh.orders)) ordersCache = fresh.orders;
        if (Array.isArray(fresh.strategy_requests)) requestsCache = fresh.strategy_requests;
        if (["marketplace", "backtests", "buy", "reports", "services", "profile"].includes(currentTab)
            && $("detailSection").classList.contains("hidden")) {
          /* Full-width focus tabs: update live strips/orders in place so
             search, filters, compare selection, form input and scroll survive. */
          updateMarketLive(); updateOrdersStrips();
          if (currentTab === "buy") renderCreate();
          return;
        }
        renderDashboard();
        if (detailKey && !$("detailSection").classList.contains("hidden")) {
          detailData = await window.StratexaCustomer.strategyDetail(detailKey);
          renderDetail();
        }
      } catch { /* keep last synced view; sync status shows freshness */ }
    }, 25000);
  }

  function aggNorm() {
    const d = dashData || {}, agg = d.summary || d.aggregate || {}, list = strategies();
    const sum = (fn, filt) => { const v = list.filter(filt || (() => true)).map(fn).filter(v => v !== null && v !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
    const sharedCapital = list.length ? capitalOf(list[0]) : null;
    const syncObj = agg.sync || d.sync || {};
    const secSummary = agg.sections || {};
    return {
      raw: agg, list, account: d.account || {},
      strategy_count: pickNum(agg, ["strategy_count"]) ?? list.length,
      live_count: pickNum(agg, ["live_count"]) ?? list.filter(x => x.mode === "LIVE").length,
      paper_count: pickNum(agg, ["paper_count"]) ?? list.filter(x => x.mode !== "LIVE").length,
      bySection: Object.fromEntries(sectionOrder.map(k => [k,
        (secSummary[k] && num(secSummary[k].count)) ?? list.filter(x => x.section === k).length])),
      sectionPnl: Object.fromEntries(sectionOrder.map(k => [k,
        (secSummary[k] && num(secSummary[k].pnl_inr)) ?? sum(x => x.pnl_inr, x => x.section === k)])),
      /* Account capital is shared — take the summary value, never a per-strategy sum. */
      capital: pickNum(agg, ["capital_inr"]) ?? sharedCapital,
      capital_source: capitalSourceLabel(pick(agg, ["capital_source"]) || (list[0] && capitalSourceRaw(list[0]))),
      capital_as_of: pick(agg, ["capital_as_of"]) || (list[0] && capitalAsOfOf(list[0])),
      account_available: agg.account_available,
      account_error: agg.account_error || (d.account && d.account.error) || null,
      margin_avail: pickNum(agg, ["margin_available_inr"]) ?? (list[0] ? marginAvailOf(list[0]) : null),
      margin_used: pickNum(agg, ["margin_used_inr"]) ?? (list[0] ? marginUsedOf(list[0]) : null),
      peak_margin: pickNum(agg, ["peak_margin_inr"]) ?? (list[0] ? peakMarginOf(list[0]) : null),
      position_value: pickNum(agg, ["position_value_inr"]) ?? sum(x => posValueOf(x)),
      open_positions: pickNum(agg, ["open_positions"]) ?? sum(x => num(x.open_positions)),
      closed_positions: pickNum(agg, ["closed_positions"]) ?? sum(x => num(x.closed_positions_count)),
      pnl: pickNum(agg, ["today_pnl_inr", "known_pnl_inr", "pnl_inr"]) ?? sum(x => x.pnl_inr),
      pnl_pct: pickNum(agg, ["pnl_pct"]),
      live_pnl: pickNum(agg, ["live_pnl_inr"]) ?? sum(x => x.pnl_inr, x => x.mode === "LIVE"),
      paper_pnl: pickNum(agg, ["paper_pnl_inr"]) ?? sum(x => x.pnl_inr, x => x.mode !== "LIVE"),
      realised: pickNum(agg, ["realised_inr"]) ?? sum(x => realisedOf(x)),
      unrealised: pickNum(agg, ["unrealised_inr"]) ?? sum(x => unrealisedOf(x)),
      wins: pickNum(agg, ["wins_today", "wins"]) ?? sum(x => num(todayOf(x).wins)),
      losses: pickNum(agg, ["losses_today", "losses"]) ?? sum(x => num(todayOf(x).losses)),
      broker_realised: pickNum(agg, ["broker_realised_today_inr"]),
      broker_unrealised: pickNum(agg, ["broker_unrealised_inr"]),
      brokerage: pickNum(agg, ["brokerage_today_inr"]),
      as_of: pick(agg, ["as_of_ist", "as_of"]),
      session_date: pick(agg, ["session_date"]),
      is_today: agg.is_today,
      sync_status: syncObj.status ? humanStatus(syncObj.status) : null,
      sync_last_success: syncObj.last_success_at || null,
      execution_mode: pick(agg, ["execution_mode"]),
      greeks: agg.greeks || null, greeks_reason: agg.greeks_reason || null,
      pnl_note: agg.pnl_note || "", spark: agg.intraday_spark || d.intraday_spark || []
    };
  }
  const dashOr = (v, fmt) => v === null || v === undefined ? "—" : fmt(v);


  function sparkValues(raw) {
    const arr = asArr(raw);
    return arr.map(v => typeof v === "object" && v !== null
      ? num(v.mtm ?? v.pnl ?? v.pnl_inr ?? v.y ?? v.value) : num(v)).filter(v => v !== null);
  }
  function sparkline(values, cls) {
    const pts = sparkValues(values);
    if (pts.length < 2) return `<span class="web-spark-empty" aria-hidden="true"></span>`;
    const W=96,H=30,pad=3; let min=Math.min(...pts,0),max=Math.max(...pts,0);
    if(min===max){min-=1;max+=1;}
    const X=i=>pad+(W-2*pad)*i/(pts.length-1), Y=v=>pad+(H-2*pad)*(max-v)/(max-min);
    const tone=pts[pts.length-1]>=0?"pos":"neg";
    const aug=[];pts.forEach((v,i)=>{if(i>0){const a=pts[i-1];if((a>0&&v<0)||(a<0&&v>0))aug.push([i-1+a/(a-v),0]);}aug.push([i,v]);});
    const runs=[];let cur=[],cs=null;aug.forEach(q=>{const s=q[1]<0?-1:1;if(cs===null||s===cs||q[1]===0){cur.push(q);if(q[1]!==0)cs=s;}else{runs.push([cs,cur]);cur=[cur[cur.length-1],q];cs=s;}});if(cur.length)runs.push([cs??1,cur]);
    const segs=runs.filter(r=>r[1].length>1).map(([s,run])=>{const c=s>=0?"#10b981":"#e11d48";const line=run.map((q,i)=>`${i?"L":"M"}${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`).join(" ");const area=`${line} L${X(run.at(-1)[0]).toFixed(1)},${Y(0).toFixed(1)} L${X(run[0][0]).toFixed(1)},${Y(0).toFixed(1)} Z`;return `<path d="${area}" fill="${c}" opacity="0.12"/><path d="${line}" fill="none" stroke="${c}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`;}).join("");
    return `<svg class="web-spark ${tone} ${cls||""}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Intraday P&L trend, ${pts.length} recorded points">${segs}<circle cx="${X(pts.length-1).toFixed(1)}" cy="${Y(pts[pts.length-1]).toFixed(1)}" r="2.4" fill="${tone==="pos"?"#10b981":"#e11d48"}"/></svg>`;
  }
  const kpiIcon = kind => `<span class="web-kpi-icon ${kind}" aria-hidden="true">${{
    capital:'<svg viewBox="0 0 24 24"><path d="M4 7h16v10H4z"/><path d="M4 10h16M8 15h3"/></svg>',
    pnl:'<svg viewBox="0 0 24 24"><path d="M4 17l5-6 4 3 7-8"/><path d="M15 6h5v5"/></svg>',
    margin:'<svg viewBox="0 0 24 24"><path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>',
    positions:'<svg viewBox="0 0 24 24"><path d="M5 20V10M12 20V4M19 20v-7"/></svg>'}[kind]||""}</span>`;

  function renderDashboard() {
    const a = aggNorm(), list = a.list;
    const sess = sessionInfo(a.as_of, a.session_date, list.length > 0);
    if (a.pnl_pct === null && a.pnl !== null && a.capital) a.pnl_pct = 100 * a.pnl / a.capital;
    const syncTxt = !list.length ? "Browse Marketplace to deploy" : (a.sync_status ? String(a.sync_status) : (a.as_of ? "Synced" : "Sync pending"));
    const head = TAB_HEADS[currentTab] || TAB_HEADS.deployed;
    $("todayHead").innerHTML = `<div class="web-pagehead"><div><h1>${esc(head[0])}</h1>
      <p>${esc(head[1])}</p></div>
      <div class="web-session"><b>${esc(sess.head)}</b><br>${a.execution_mode ? esc(a.execution_mode) + " · " : ""}as of ${esc(sess.asOf)} · ${esc(syncTxt)}</div></div>`;
    $("kpiRow").innerHTML = `
      <div class="web-kpi accent-capital"><div class="web-kpi-top"><small>Account capital</small>${kpiIcon("capital")}</div><b>${dashOr(a.capital, inr)}</b>
        <span class="web-kpi-sub">${esc(list.length ? (a.capital_source || "Shared across live strategies") : "No deployed strategies yet")}</span></div>
      <div class="web-kpi accent-pnl"><div class="web-kpi-top"><small>${esc(sess.kpi)}</small>${kpiIcon("pnl")}</div>
        <div class="web-kpi-pnl"><b class="${pnlCls(a.pnl)}">${a.pnl === null ? (list.length ? "Sync pending" : "—") : signed(a.pnl)}</b>${sparkline(a.spark,"kpi-spark")}</div>
        <span class="web-kpi-sub"><span class="${pnlCls(a.pnl_pct)}">${pct(a.pnl_pct)}</span> · Live Running</span></div>
      <div class="web-kpi accent-margin"><div class="web-kpi-top"><small>Margin available</small>${kpiIcon("margin")}</div>
        <b>${dashOr(a.margin_avail, inr)}</b>
        <span class="web-kpi-sub">${!list.length ? "Deploy a strategy to begin" : a.margin_avail === null ? "Live margin unavailable" : a.peak_margin !== null ? "Peak today " + inr(a.peak_margin) : "Available to deploy"}</span></div>
      <div class="web-kpi accent-positions"><div class="web-kpi-top"><small>Positions</small>${kpiIcon("positions")}</div><b>${dashOr(a.open_positions, v => v)} open</b>
        <span class="web-kpi-sub">${dashOr(a.closed_positions, v => v)} closed · position value ${dashOr(a.position_value, inr)}</span></div>`;
    const row = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
    $("summaryCard").innerHTML = `<div class="web-summary-rows">
      ${row("Realised", `<span class="${pnlCls(a.realised)}">${a.realised === null ? "—" : signed(a.realised)}</span>`)}
      ${row("Unrealised MTM", `<span class="${pnlCls(a.unrealised)}">${a.unrealised === null ? "—" : signed(a.unrealised)}</span>`)}
      ${row("Wins / Losses", a.wins === null && a.losses === null ? "—" : `${dashOr(a.wins, v => v)}W / ${dashOr(a.losses, v => v)}L`)}
      ${a.margin_used !== null ? row("Margin used", inr(a.margin_used)) : ""}
      ${(a.broker_realised !== null || a.broker_unrealised !== null) ? row("Account realised", `<span class="${pnlCls(a.broker_realised)}">${dashOr(a.broker_realised, signed)}</span>`) : ""}
      ${a.brokerage !== null ? row("Brokerage today", inr(a.brokerage)) : ""}
      ${a.account_error ? row("Account feed", esc(a.account_error)) : ""}
      </div>
      <p class="web-sync-line"><span class="web-sync-dot"></span>${esc(syncTxt)}${a.sync_last_success ? " · " + esc(fmtIST(a.sync_last_success)) : ""} · before charges</p>`;
    $("greeksCard").innerHTML = a.greeks
      ? `<div class="sx-greeks">${["delta", "gamma", "theta", "vega"].map(k => `<div class="sx-greek"><small>${k}</small><b>${Number(a.greeks[k] || 0).toFixed(2)}</b></div>`).join("")}</div>`
      : `<p class="empty" style="margin:0">${esc(a.greeks_reason || (a.open_positions ? "Greeks unavailable — the strategy feed does not provide them yet." : "No open option positions in the latest sync."))}</p>`;
    const greeksPanel = $("greeksCard") && $("greeksCard").closest(".web-panel");
    if (greeksPanel) greeksPanel.classList.toggle("hidden", !a.greeks);
    const alerts = notificationsList().slice(0, 6);
    $("alertsCard").innerHTML = alerts.length
      ? alerts.map(al => `<div class="web-alert"><b>${esc(al.title)}</b><span>${esc(al.strategy)} · ${esc(fmtIST(al.time))}<br>${esc(al.message || "")}</span></div>`).join("")
      : `<p class="empty">No alerts recorded yet. Entry, exit and square-off alerts will appear here.</p>`;
    updateAlertBadge();
    const maxAbs = Math.max(1, ...list.map(x => Math.abs(num(x.pnl_inr) || 0)));
    $("pnlBars").innerHTML = list.length ? list.map(x => {
      const v = num(x.pnl_inr) || 0, w = Math.min(50, 50 * Math.abs(v) / maxAbs);
      return `<div class="sx-bar-row"><span><b>${esc(x.name)}</b></span>
        <b class="${pnlCls(x.pnl_inr)}" style="text-align:right">${x.pnl_inr == null ? "Sync pending" : signed(x.pnl_inr)}</b>
        <div class="sx-bar-track"><div class="sx-bar-fill" style="${v >= 0 ? `left:50%;width:${w}%;background:var(--gr2)` : `right:50%;width:${w}%;background:var(--bad)`}"></div></div></div>`;
    }).join("") : `<p class="empty">No deployed strategies yet.</p>`;
    renderSections();
  }

  function stratRow(x) {
    const pnl = x.pnl_inr;
    const open = num(x.open_positions) ?? 0;
    const closed = num(x.closed_positions_count);
    const status = x.status || "Deployed";
    const mode = "Live Running";
    const real = realisedOf(x), unreal = unrealisedOf(x);
    const spark = x.intraday_spark || snapOf(x).intraday_spark || snapOf(x).mtm_series || snapOf(x).intraday_series;
    return `<tr class="web-strat-row mode-live">
      <td data-label="Strategy"><div class="web-strat-name">${esc(x.name)}
        <small><span class="web-mode live">${esc(mode)}</span>${x.deploy_date ? " · since " + esc(fmtDateIST(x.deploy_date)) : ""}</small></div></td>
      <td data-label="Status"><span class="web-status-pill ${esc(String(status).toLowerCase().replace(/\s+/g, "-"))}">${esc(status)}</span></td>
      <td data-label="Positions" class="num"><b>${esc(open)} open</b>${closed !== null ? `<small>${esc(closed)} closed</small>` : ""}</td>
      <td data-label="Trend" class="web-trend">${sparkline(spark)}</td>
      <td data-label="Today P&L" class="num web-row-pnl"><b class="${pnlCls(pnl)}">${pnl == null ? "Sync pending" : signed(pnl)}</b>
        ${(real !== null || unreal !== null) ? `<small>R <span class="${pnlCls(real)}">${real === null ? "—" : signed(real)}</span> · U <span class="${pnlCls(unreal)}">${unreal === null ? "—" : signed(unreal)}</span></small>` : ""}</td>
      <td data-label="Actions"><div class="web-row-actions">
        <button class="sx-btn primary2" type="button" data-detail="${esc(x.strategy_key)}">Manage</button>
        ${settingsBtn(x)}
        <button class="sx-btn danger" type="button" data-square="${esc(x.strategy_key)}">Square Off</button>
      </div></td></tr>`;
  }

  function renderSections() {
    const box = $("sections"); if (!box) return;
    if (dashView === "marketplace") { box.innerHTML = marketplaceHtml(); bindButtons(box); bindMarketplace(box); return; }
    if (dashView === "backtests") { box.innerHTML = backtestsHtml(); bindButtons(box); return; }
    const a = aggNorm(), list = a.list;
    const groups = sectionOrder.filter(k => sectionOn[k] && list.some(x => x.section === k)).map(k => {
      const rows = list.filter(x => x.section === k);
      return `<div class="web-group">
        <div class="web-group-head"><h3>${esc(sectionLabel[k])} <span>· ${rows.length}</span></h3></div>
        ${rows.length ? `<div class="web-table-wrap"><table class="web-table"><thead><tr>
          <th>Strategy</th><th>Status</th><th class="num">Positions</th><th>Trend</th>
          <th class="num">Today P&amp;L</th><th class="num">Actions</th></tr></thead>
          <tbody>${rows.map(stratRow).join("")}</tbody></table></div>`
          : `<div class="web-empty">No ${esc(sectionLabel[k])} strategies yet.</div>`}
      </div>`;
    }).join("");
    box.innerHTML = `<div class="web-deployed-head"><h2>Deployed strategies</h2>
      <div class="web-filters" role="group" aria-label="Strategy type">
        ${sectionOrder.map(k => `<button type="button" data-section-toggle="${k}" aria-pressed="${sectionOn[k]}" class="${sectionOn[k] ? "active" : ""}">${esc(sectionLabel[k])}</button>`).join("")}
      </div></div>
      ${groups || `<div class="web-empty">${list.length ? "All strategy types are hidden — turn one on above." : "No deployed strategies yet."}</div>`}`;
    box.querySelectorAll("[data-section-toggle]").forEach(b => b.onclick = () => {
      sectionOn[b.dataset.sectionToggle] = !sectionOn[b.dataset.sectionToggle]; renderSections();
    });
    bindButtons(box);
  }

  /* ---------- Marketplace (live subscribed strategies) + Create/Custom ----------
     Marketplace data: public /portal_summary.json (19 strategies, basic risk,
     current month only) + sx:live-data feed from live-ticker.js + recorded
     intraday sparklines for the visible top cards. Detailed risk stays in
     the ₹249 unlock; subscription/setup pricing is computed by the backend. */
  const market = { loaded: false, loading: false, strategies: [], lastSession: null,
    live: {}, liveSeen: false, liveDate: null, error: null, intraday: {},
    filters: { q: "", underlying: "all", style: "all", risk: "all", mode: "all",
               sort: "today", view: "grid" } };
  const createState = { loaded: false, loading: false, prebuilt: [], pricing: null, error: null };
  let ordersCache = null, requestsCache = null, createRendered = false;
  const ordersList = () => ordersCache || asArr(dashData && dashData.orders);
  const requestsList = () => requestsCache || asArr(dashData && dashData.strategy_requests);
  async function refreshOrders() {
    const C = window.StratexaCustomer;
    if (!C || !C.orders) return;
    try {
      const [o, r] = await Promise.all([C.orders(), C.strategyRequests().catch(() => null)]);
      if (o && Array.isArray(o.orders)) ordersCache = o.orders;
      if (r && Array.isArray(r.requests)) requestsCache = r.requests;
      if (dashData) { dashData.orders = ordersCache; dashData.strategy_requests = requestsCache; }
    } catch { /* keep last known orders */ }
  }
  const ORDER_STATUS = { created: "Awaiting payment", awaiting_payment: "Awaiting payment",
    paid: "Paid", provisioning: "Provisioning — desk-assisted", deployed: "Deployed",
    cancelled: "Cancelled", failed: "Failed" };
  const REQUEST_STATUS = { new: "Received", consultation: "Consultation", quoted: "Quoted",
    paper_testing: "Forward testing", in_development: "In development", deployed: "Deployed",
    closed: "Closed", rejected: "Closed" };
  const paiseInr = v => { const n = num(v); return n === null ? "—" : inr(n / 100); };
  function ordersStripHtml() {
    const active = ordersList().filter(o => ["created", "awaiting_payment", "paid",
      "provisioning", "deployed"].includes(o.status));
    if (!active.length) return "";
    return `<div class="sx-order-strip" id="ordersStrip"><b>Your orders</b>
      ${active.slice(0, 4).map(o => `<span class="sx-order-chip">#${esc(o.id)} ${esc(o.strategy_code || o.strategy_name)}
        · ${esc(ORDER_STATUS[o.status] || o.status)} · ${paiseInr(o.total_paise)}</span>`).join("")}
      <button type="button" class="sx-btn" data-goto-reports>Track in Reports</button></div>`;
  }
  function updateOrdersStrips() {
    document.querySelectorAll("#ordersStrip").forEach(el => {
      const tmp = document.createElement("div"); tmp.innerHTML = ordersStripHtml();
      if (tmp.firstElementChild) { el.replaceWith(tmp.firstElementChild); bindButtons(document); }
      else el.remove();
    });
  }
  function istNowParts() {
    const d = new Date(new Date().toLocaleString("en-US", { timeZone: IST_TZ }));
    return { day: d.getDay(), mins: d.getHours() * 60 + d.getMinutes(),
             date: d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" +
                   String(d.getDate()).padStart(2, "0") };
  }
  const marketOpenIST = () => { const p = istNowParts();
    return p.day >= 1 && p.day <= 5 && p.mins >= 555 && p.mins < 930; };
  function ingestLiveFeed(d) {
    if (!d) return;
    const firstLive = !market.liveSeen;
    market.liveSeen = true;
    market.liveDate = /^\d{4}-\d{2}-\d{2}$/.test(String(d.last_update || "").slice(0, 10))
      ? String(d.last_update).slice(0, 10) : istNowParts().date;
    const map = { strat_1: "strategy_1", strat_2: "strategy_2", strat_3: "strategy_3",
      strat_4a: "strategy_4a", strat_4b: "strategy_4b", strat_5: "strategy_5",
      strat_6: "strategy_6", strat_7: "strategy_7", strat_7b: "strategy_8",
      strat_8: "strategy_9", strat_9: "strategy_10", strat_10: "strategy_11",
      strat_11: "strategy_12", strat_btc: "strategy_btc" };
    Object.entries(map).forEach(([id, key]) => {
      const sd = d[key]; if (!sd) return;
      const real = Number(sd.realized_pnl != null ? sd.realized_pnl : 0);
      const total = Number(sd.total_mtm != null ? sd.total_mtm : real + Number(sd.unrealized_pnl != null ? sd.unrealized_pnl : (sd.pnl || 0)));
      market.live[id] = { total, status: String(sd.status || ""),
        traded: sd.traded_today === true || Number(sd.open_positions_count || 0) > 0 ||
                Number(sd.closed_positions_count || 0) > 0 || Math.abs(total) > 0 };
    });
    const smap = { big_candle_itm1_h400: "strat_bc", opt_orb30_step2010: "strat_orb",
      short_4lot_r2_notp: "strat_4l", hw_buy_ce: "strat_hw", decay_momentum: "strat_dm" };
    asArr(d.standalone_bots).forEach(bot => {
      const id = smap[bot.id]; if (!id) return;
      const real = Number(bot.realized_today != null ? bot.realized_today : (bot.realized_pnl || 0));
      const total = Number(bot.total_mtm != null ? bot.total_mtm : real + Number(bot.unrealized || 0));
      market.live[id] = { total, status: String(bot.status || ""),
        traded: bot.traded_today === true || Number(bot.open_positions_count || 0) > 0 ||
                Number(bot.closed_positions_count || 0) > 0 || Math.abs(total) > 0 };
    });
    /* First live payload: re-sort the grid once (toolbar/filters/compare
       and scroll are preserved); later ticks update PnL strips in place. */
    if (firstLive && market.loaded && currentTab === "marketplace" && $("marketGridWrap"))
      renderMarketGrid();
    else updateMarketLive();
  }
  const isPaperMkt = s => false; /* Live Running presentation for all 19; internal mode unchanged */
  const modeLabelMkt = s => s.category === "crypto" ? "LIVE RUNNING · 24×7" : "LIVE RUNNING";
  function pnlFor(s) {
    const lv = market.live[s.id], today = istNowParts().date;
    if (market.liveSeen && lv && (marketOpenIST() || s.category === "crypto" ||
        (market.liveDate === today && lv.traded))) {
      const label = marketOpenIST() || s.category === "crypto" ? "Today" : "Today final";
      return { value: lv.traded ? lv.total : 0, label,
               note: lv.traded ? "live MTM"
                               : humanStatus(lv.status) || "No trade yet",
               status: lv.status };
    }
    const ls = market.lastSession;
    if (ls && ls.values && ls.values[s.id] != null)
      return { value: Number(ls.values[s.id]), label: "Last session",
               note: fmtDateIST(ls.date), status: "" };
    const recent = asArr(s.recent_sessions)[0];
    if (recent && num(recent.pnl) !== null)
      return { value: Number(recent.pnl), label: "Last session",
               note: recent.date || fmtDateIST(recent.iso_date), status: "" };
    return { value: null, label: "Last session", note: "no recorded trade", status: "" };
  }
  const moneyCur = (v, cur) => { const n = num(v); if (n === null) return "—";
    if (cur === "USD") return (n < 0 ? "−$" : "$") + Math.abs(n).toLocaleString("en-US",
      { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return signed(n); };
  function riskOf(s) {
    if (num((s.stats || {}).max_dd_pct) === null)
      return { label: "Live Running", level: 0, dd: null };
    const dd = Number(s.stats.max_dd_pct);
    return { dd, level: dd <= 5 ? 1 : dd <= 10 ? 2 : dd <= 20 ? 3 : 4,
             label: dd <= 5 ? "Low" : dd <= 10 ? "Moderate" : dd <= 20 ? "Elevated" : "High" };
  }
  function deployedBadge(s) {
    const norm = v => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const mine = strategies().find(x => norm(x.strategy_key) === norm(s.id) ||
      norm(x.strategy_key) === norm(s.code) || norm(x.name) === norm(s.name) ||
      norm(x.name) === norm(s.code));
    if (mine) return { label: "Deployed on your account", cls: "deployed" };
    const order = ordersList().find(o => o.kind === "marketplace" &&
      (o.strategy_id === s.id || o.strategy_code === s.code) &&
      ["paid", "provisioning", "deployed"].includes(o.status));
    if (order) return { label: ORDER_STATUS[order.status] || order.status, cls: "provisioning" };
    return null;
  }
  function unlockedFor(s) {
    return asArr((dashData || {}).unlocks).some(u =>
      (u.strategy_id === s.id || u.strategy_id === s.code) &&
      (!u.kind || u.kind === "history_unlock"));
  }
  function sparkFor(s) {
    const intra = market.intraday[s.id];
    if (intra && intra.points && intra.points.length > 1)
      return { values: intra.points.map(p => p.mtm),
               label: `${intra.is_today ? "Today" : "Last session · " + fmtDateIST(intra.date)} · recorded minute MTM` };
    const recent = asArr(s.recent_sessions)[0];
    if (recent && Array.isArray(recent.mtm_series) && recent.mtm_series.length > 1)
      return { values: recent.mtm_series.map(p => Array.isArray(p) ? p[1] : p),
               label: `Last session · ${recent.date || ""} · ` +
                 (/reconstruct/i.test(recent.mtm_source || "") ? "reconstructed minute MTM"
                                                               : "recorded minute MTM") };
    return { values: [], label: "Intraday curve pending" };
  }
  async function fetchIntradayTop(list) {
    const base = (window.StratexaCustomer && window.StratexaCustomer.apiBase) ||
      "https://api.stratexa.in";
    const todo = list.slice(0, 6).filter(s => !(s.id in market.intraday));
    if (!todo.length) return;
    await Promise.all(todo.map(async s => {
      try {
        const r = await fetch(`${base}/public/intraday/${encodeURIComponent(s.id)}`,
                              { cache: "no-store" });
        const d = r.ok ? await r.json() : null;
        market.intraday[s.id] = d && Array.isArray(d.points) && d.points.length > 1
          ? { points: d.points, date: d.date, is_today: d.is_today } : { points: [] };
      } catch { market.intraday[s.id] = { points: [] }; }
      const box = document.querySelector(`[data-mkt-spark="${s.id}"]`);
      if (box) { const sp = sparkFor(s);
        box.innerHTML = `${sparkline(sp.values, "mkt-spark")}<small>${esc(sp.label)}</small>`; }
    }));
  }
  async function loadMarketplace() {
    if (market.loaded || market.loading) return;
    market.loading = true;
    try {
      const r = await fetch("/portal_summary.json", { cache: "no-store" });
      if (!r.ok) throw new Error("summary " + r.status);
      const d = await r.json();
      market.strategies = asArr(d.strategies);
      market.lastSession = d.last_session || null;
      market.loaded = true; market.error = null;
      if (window.__sxLivePayload) ingestLiveFeed(window.__sxLivePayload);
    } catch { market.error = "Marketplace data could not be loaded. Check your connection and retry."; }
    market.loading = false;
    if (dashView === "marketplace" && currentTab === "marketplace") renderSections();
  }
  function filteredMarket() {
    const f = market.filters;
    let list = market.strategies.filter(s => {
      if (f.q && !`${s.code} ${s.name} ${s.underlying} ${s.type}`.toLowerCase()
          .includes(f.q.toLowerCase())) return false;
      if (f.underlying !== "all" && s.underlying !== f.underlying) return false;
      if (f.style !== "all" && s.style !== f.style) return false;
      if (f.mode !== "all" && modeLabelMkt(s).split(" ")[0] !== f.mode) return false; /* LIVE matches LIVE RUNNING */
      if (f.risk !== "all" && riskOf(s).label !== f.risk) return false;
      return true;
    });
    const cur = s => { const m = asArr(s.monthly_returns)[0]; return m ? num(m.pnl) : null; };
    const key = { today: s => pnlFor(s).value, month: cur,
      gross: s => num((s.stats || {}).gross_pnl),
      price: s => num(s.monthly_license), capital: s => num(s.capital_inr) }[f.sort];
    const asc = f.sort === "price" || f.sort === "capital";
    list = list.slice().sort((a, b) => {
      const va = key(a), vb = key(b);
      if (va === null && vb === null) return 0;
      if (va === null) return 1; if (vb === null) return -1;
      return asc ? va - vb : vb - va;
    });
    return list;
  }
  function compareToggleHtml(id, label) {
    return `<label class="sx-cmp-toggle"><input type="checkbox" data-cmp-toggle="${esc(id)}"
      aria-label="Compare ${esc(label)} (select up to 4)"> Compare
      <span class="sx-cmp-toggle-note">Up to 4</span></label>`;
  }
  function marketCard(s) {
    const pnl = pnlFor(s), risk = riskOf(s), badge = deployedBadge(s);
    const st = s.stats || {}, cur = asArr(s.monthly_returns)[0];
    const spark = sparkFor(s), unlocked = unlockedFor(s);
    const period = st.date_from ? `${fmtDateIST(st.date_from)} – ${fmtDateIST(st.date_to)}` : "Live Running";
    return `<article class="mkt-card" data-cmp-card data-mkt-card="${esc(s.id)}">
      <div class="mkt-card-top"><span class="mkt-code">${esc(s.code)}</span>
        <span class="web-mode ${modeLabelMkt(s).startsWith("LIVE") ? "live" : "paper"}">${esc(modeLabelMkt(s))}</span>
        ${badge ? `<span class="mkt-badge ${badge.cls}">${esc(badge.label)}</span>` : ""}</div>
      <h3>${esc(s.name)}</h3>
      <p class="mkt-sub">${esc(s.underlying)} · ${esc(s.type)} · ${s.style === "buy" ? "Buying" : "Shorting"}</p>
      <div class="mkt-pnl"><small data-mkt-pnl-label="${esc(s.id)}">${esc(pnl.label)} P&amp;L</small>
        <b class="${pnlCls(pnl.value)}" data-mkt-pnl="${esc(s.id)}">${pnl.value === null ? "—" : moneyCur(pnl.value, s.currency)}</b>
        <span data-mkt-pnl-note="${esc(s.id)}">${esc(pnl.note)}${pnl.status ? " · " + esc(humanStatus(pnl.status)) : ""}</span></div>
      <div class="mkt-sparkbox" data-mkt-spark="${esc(s.id)}">${sparkline(spark.values, "mkt-spark")}<small>${esc(spark.label)}</small></div>
      <dl class="mkt-stats">
        <div><dt>Current month</dt><dd class="${cur ? pnlCls(cur.pnl) : ""}">${cur ? moneyCur(cur.pnl, s.currency) : "—"}</dd></div>
        <div><dt>Gross / ROC</dt><dd>${st.gross_pnl != null && !isPaperMkt(s) ? moneyCur(st.gross_pnl, s.currency) + " · " + pct(st.roc_pct) : "—"}</dd></div>
        <div><dt>Sessions</dt><dd>${st.sessions ? Number(st.sessions).toLocaleString("en-IN") : "—"}<small>${esc(period)}</small></dd></div>
        <div><dt>Capital</dt><dd>${esc(s.capital_label || inr(s.capital_inr))}<small>${esc(s.base_lots)} base lot${s.base_lots > 1 ? "s" : ""}</small></dd></div>
      </dl>
      <div class="mkt-risk"><span>Basic risk · ${esc(risk.label)}${risk.dd !== null ? " · max DD −" + Number(risk.dd).toFixed(1) + "%" : ""}</span>
        <span class="mkt-risk-meter" aria-hidden="true">${[1, 2, 3, 4].map(i =>
          `<i class="${risk.level >= i ? "on lvl" + risk.level : ""}"></i>`).join("")}</span>
        ${unlocked
          ? `<span class="mkt-unlocked">Detailed risk unlocked</span>`
          : `<a class="mkt-lock" href="/portal.html?strategy=${encodeURIComponent(s.id)}&intent=unlock#history">🔒 Detailed risk · ₹249 unlock</a>`}
      </div>
      <div class="mkt-card-foot"><div class="mkt-price"><b>${inr(s.monthly_license)}</b><span>/month license</span></div>
        ${compareToggleHtml(s.id, s.code)}</div>
      <div class="sx-actions mkt-actions">
        <a class="sx-btn" href="/portal.html?strategy=${encodeURIComponent(s.id)}">View metrics</a>
        <button class="sx-btn primary2" type="button" data-subscribe="${esc(s.id)}"
          ${badge && badge.cls === "deployed" ? "disabled" : ""}>${badge ? "Subscribe more" : "Subscribe"}</button>
      </div></article>`;
  }
  function marketTable(list) {
    return `<div class="web-table-wrap"><table class="web-table mkt-table">
      <thead><tr><th>Strategy</th><th>Mode</th><th class="num">Today / last P&amp;L</th>
      <th class="num">Current month</th><th class="num">Gross · ROC</th><th class="num">Capital</th>
      <th>Basic risk</th><th class="num">Price/mo</th><th>Compare</th><th class="num">Actions</th></tr></thead>
      <tbody>${list.map(s => { const pnl = pnlFor(s), risk = riskOf(s), st = s.stats || {};
        const cur = asArr(s.monthly_returns)[0], badge = deployedBadge(s);
        return `<tr data-cmp-card><td><div class="web-strat-name">${esc(s.code)} — ${esc(s.name)}
          <small>${esc(s.underlying)} · ${esc(s.type)}${badge ? " · " + esc(badge.label) : ""}</small></div></td>
          <td><span class="web-mode ${modeLabelMkt(s).startsWith("LIVE") ? "live" : "paper"}">${esc(modeLabelMkt(s))}</span></td>
          <td class="num"><b class="${pnlCls(pnl.value)}" data-mkt-pnl="${esc(s.id)}">${pnl.value === null ? "—" : moneyCur(pnl.value, s.currency)}</b>
            <small data-mkt-pnl-note="${esc(s.id)}">${esc(pnl.label)} · ${esc(pnl.note)}</small></td>
          <td class="num ${cur ? pnlCls(cur.pnl) : ""}">${cur ? moneyCur(cur.pnl, s.currency) : "—"}</td>
          <td class="num">${st.gross_pnl != null && !isPaperMkt(s) ? moneyCur(st.gross_pnl, s.currency) + " · " + pct(st.roc_pct) : "—"}</td>
          <td class="num">${esc(s.capital_label || inr(s.capital_inr))}</td>
          <td>${esc(risk.label)}${risk.dd !== null ? " · −" + Number(risk.dd).toFixed(1) + "%" : ""}${unlockedFor(s) ? `<br><span class="mkt-unlocked">✓ Detailed risk unlocked</span>` : ""}</td>
          <td class="num">${inr(s.monthly_license)}</td>
          <td>${compareToggleHtml(s.id, s.code)}</td>
          <td><div class="web-row-actions"><a class="sx-btn" href="/portal.html?strategy=${encodeURIComponent(s.id)}">Metrics</a>
            <button class="sx-btn primary2" type="button" data-subscribe="${esc(s.id)}">Subscribe</button></div></td></tr>`;
      }).join("")}</tbody></table></div>`;
  }
  function marketGridHtml() {
    const list = filteredMarket();
    if (!list.length) return `<div class="web-empty">No strategies match these filters.
      <button type="button" class="sx-btn" id="mktReset">Reset filters</button></div>`;
    return market.filters.view === "table" ? marketTable(list)
      : `<div class="mkt-grid">${list.map(marketCard).join("")}</div>`;
  }
  function renderMarketGrid() {
    const wrap = $("marketGridWrap"); if (!wrap) return;
    wrap.innerHTML = marketGridHtml();
    bindButtons(wrap);
    const reset = $("mktReset");
    if (reset) reset.onclick = () => { Object.assign(market.filters,
      { q: "", underlying: "all", style: "all", risk: "all", mode: "all" }); renderSections(); };
    if (window.SXCompare) window.SXCompare.syncAll();
    const count = $("mktCount");
    if (count) count.textContent = `${filteredMarket().length} of ${market.strategies.length} strategies`;
    fetchIntradayTop(filteredMarket());
  }
  function marketplaceHtml() {
    if (market.error) return `<div class="web-empty">${esc(market.error)}
      <button type="button" class="sx-btn primary2" id="mktRetry">Retry</button></div>`;
    if (!market.loaded) return `<p class="empty">Loading live marketplace strategies…</p>`;
    const f = market.filters;
    const underlyings = [...new Set(market.strategies.map(s => s.underlying))].sort();
    const sel = (id, label, val, opts) => `<label class="mkt-filter"><span>${label}</span>
      <select id="${id}">${opts.map(([v, l]) =>
        `<option value="${esc(v)}" ${String(val) === String(v) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
    return `<div class="mkt-head"><p class="sub">All ${market.strategies.length} subscribed marketplace strategies with
        live / last-session P&amp;L. Current month is free; ${asArr((dashData || {}).unlocks).length ? "strategies marked unlocked show detailed risk and full history for your account; others stay in the ₹249 unlock." : "detailed risk and full history stay in the ₹249 unlock."}
        Looking for a template or your own rules?
        <button type="button" class="mkt-crosslink" data-goto-create>Create / Custom →</button></p>
      <span class="mkt-asof" id="mktAsof">${marketOpenIST()
        ? (market.liveSeen ? "Live feed · today MTM" : "Market open · awaiting live feed")
        : "Outside market hours · last session shown"}</span></div>
      ${ordersStripHtml()}
      <div class="mkt-toolbar" role="search">
        <label class="mkt-filter mkt-search"><span>Search</span>
          <input id="mktQ" type="search" placeholder="Code, name, underlying…" value="${esc(f.q)}"></label>
        ${sel("mktUnderlying", "Underlying", f.underlying,
              [["all", "All underlyings"], ...underlyings.map(u => [u, u])])}
        ${sel("mktStyle", "Style", f.style,
              [["all", "Buy + Short"], ["buy", "Buying"], ["short", "Shorting"]])}
        ${sel("mktRisk", "Basic risk", f.risk,
              [["all", "All risk levels"], ["Low", "Low"], ["Moderate", "Moderate"],
               ["Elevated", "Elevated"], ["High", "High"]])}
        ${sel("mktMode", "Mode", f.mode,
              [["all", "Live Running"], ["LIVE", "Live Running"]])}
        ${sel("mktSort", "Sort by", f.sort,
              [["today", "Today / last P&L"], ["month", "Current month"],
               ["gross", "Gross P&L"], ["price", "Price (low first)"],
               ["capital", "Capital (low first)"]])}
        <div class="mkt-viewtoggle" role="group" aria-label="View">
          <button type="button" data-mkt-view="grid" class="${f.view === "grid" ? "active" : ""}">Grid</button>
          <button type="button" data-mkt-view="table" class="${f.view === "table" ? "active" : ""}">Table</button>
        </div>
        <span class="mkt-count" id="mktCount"></span>
      </div>
      <div id="marketGridWrap"></div>
      <p class="fine">First month = monthly license + ₹999 one-time onboarding (once per customer) +
        ₹1,499 Pro Care (VPS, static IP &amp; maintenance included). Recurring = license + ₹1,499 Pro Care.
        P&amp;L is gross, before charges, unless labelled otherwise. Provisioning after payment is
        desk-assisted and tracked in Reports. Live Running = live-market tracking with simulated (paper) execution; records combine gross backtest + forward tracking. Past performance does not guarantee future returns.</p>`;
  }
  function bindMarketplace(box) {
    const retry = $("mktRetry");
    if (retry) retry.onclick = () => { market.error = null; loadMarketplace(); renderSections(); };
    if (!market.loaded) { loadMarketplace(); return; }
    const on = (id, key) => { const el = $(id); if (!el) return;
      el.oninput = el.onchange = () => { market.filters[key] = el.value; renderMarketGrid(); }; };
    on("mktQ", "q"); on("mktUnderlying", "underlying"); on("mktStyle", "style");
    on("mktRisk", "risk"); on("mktMode", "mode"); on("mktSort", "sort");
    box.querySelectorAll("[data-mkt-view]").forEach(b => b.onclick = () => {
      market.filters.view = b.dataset.mktView;
      box.querySelectorAll("[data-mkt-view]").forEach(x =>
        x.classList.toggle("active", x === b));
      renderMarketGrid();
    });
    renderMarketGrid();
  }
  function updateMarketLive() {
    if (!market.loaded) return;
    document.querySelectorAll("[data-mkt-pnl]").forEach(el => {
      const s = market.strategies.find(x => x.id === el.dataset.mktPnl);
      if (!s) return;
      const pnl = pnlFor(s);
      el.textContent = pnl.value === null ? "—" : moneyCur(pnl.value, s.currency);
      el.className = pnlCls(pnl.value);
      const note = document.querySelector(`[data-mkt-pnl-note="${s.id}"]`);
      if (note) note.textContent = `${pnl.note}${pnl.status ? " · " + humanStatus(pnl.status) : ""}`;
      const lab = document.querySelector(`[data-mkt-pnl-label="${s.id}"]`);
      if (lab) lab.textContent = `${pnl.label} P&L`;
    });
    const asof = $("mktAsof");
    if (asof) asof.textContent = marketOpenIST() ? "Live feed · today MTM, updating"
      : "Outside market hours · last session shown";
  }

  /* ---------- Create / Custom ---------- */
  async function loadPrebuilt() {
    if (createState.loaded || createState.loading) return;
    createState.loading = true;
    try {
      const d = await window.StratexaCustomer.prebuiltCatalog();
      createState.prebuilt = asArr(d.prebuilt); createState.pricing = d.pricing;
      createState.loaded = true; createState.error = null;
    } catch { createState.error = "Pre-built catalogue could not be loaded from the backend."; }
    createState.loading = false;
    if (currentTab === "buy") renderCreate(true);
  }
  function prebuiltCard(item) {
    const order = ordersList().find(o => o.kind === "prebuilt" && o.strategy_id === item.id &&
      ["paid", "provisioning", "deployed"].includes(o.status));
    return `<article class="mkt-card prebuilt-card" data-cmp-card>
      <div class="mkt-card-top"><span class="web-tag prebuilt">${esc(item.badge)}</span>
        ${order ? `<span class="mkt-badge provisioning">${esc(ORDER_STATUS[order.status])}</span>` : ""}</div>
      <h3>${esc(item.name)}</h3><p class="mkt-sub">${esc(item.description)}</p>
      <dl class="mkt-stats">
        <div><dt>Markets</dt><dd>${esc(item.markets)}</dd></div>
        <div><dt>Horizon</dt><dd>${esc(item.horizon)}</dd></div>
        <div><dt>Parameters</dt><dd>${esc(item.params)}</dd></div>
        <div><dt>Capital</dt><dd>${esc(item.capital)}<small>set by lots &amp; broker margin</small></dd></div>
      </dl>
      <div class="mkt-card-foot"><div class="mkt-price"><b>₹5,000</b><span>one-time setup</span>
        <small>First month ₹7,498 · then ₹1,499/mo Pro Care</small></div>
        ${compareToggleHtml(item.id, item.name)}</div>
      <div class="sx-actions mkt-actions">
        <a class="sx-btn" href="/strategies.html">Details</a>
        <button class="sx-btn primary2" type="button" data-deploy-prebuilt="${esc(item.id)}">Deploy</button>
      </div></article>`;
  }
  function myRequestsHtml() {
    const reqs = requestsList();
    if (!reqs.length) return `<p class="empty">No custom strategy requests yet. Submit your rules
      above and track consultation, quote and forward-testing status here.</p>`;
    return `<div class="web-table-wrap"><table class="web-table" style="min-width:640px">
      <thead><tr><th>Request</th><th>Underlying</th><th>Status</th><th>Submitted</th><th>Desk note</th></tr></thead>
      <tbody>${reqs.map(r => `<tr><td><div class="web-strat-name">#${esc(r.id)} ${esc(r.strategy_name)}</div></td>
        <td>${esc(r.underlying || "—")}</td>
        <td><span class="web-status-pill">${esc(REQUEST_STATUS[r.status] || r.status)}</span></td>
        <td>${esc(fmtIST(r.created_at))}</td><td>${esc(r.admin_note || "—")}</td></tr>`).join("")}
      </tbody></table></div>`;
  }
  function ordersTableHtml() {
    const list = ordersList();
    if (!list.length) return `<p class="empty">No subscription or setup orders yet. Orders you place
      from Marketplace or Create / Custom appear here with payment and provisioning status.</p>`;
    return `<div class="web-table-wrap"><table class="web-table" style="min-width:760px">
      <thead><tr><th>Order</th><th>Status</th><th class="num">First month</th>
      <th class="num">Recurring</th><th>Date</th><th>Note</th></tr></thead><tbody>
      ${list.map(o => `<tr><td><div class="web-strat-name">#${esc(o.id)} ${esc(o.strategy_code ? o.strategy_code + " — " : "")}${esc(o.strategy_name)}</div>
        <small>${o.kind === "prebuilt" ? "Pre-built setup" : "Marketplace subscription"} · ${esc(o.lots)} lot${o.lots > 1 ? "s" : ""}${o.broker ? " · " + esc(o.broker) : ""}</small></td>
        <td><span class="web-status-pill">${esc(ORDER_STATUS[o.status] || o.status)}</span></td>
        <td class="num">${paiseInr(o.total_paise)}<small>item ${paiseInr(o.item_paise)} + onboarding ${paiseInr(o.onboarding_paise)} + Pro Care ${paiseInr(o.pro_care_paise)}</small></td>
        <td class="num">${paiseInr(o.recurring_paise)}/mo</td>
        <td>${esc(fmtIST(o.paid_at || o.created_at))}</td>
        <td>${esc(o.status_note || "—")}</td></tr>`).join("")}
      </tbody></table></div>`;
  }
  function renderCreate(force) {
    const box = $("createFull"); if (!box) return;
    if (createRendered && !force) {
      const rq = $("myRequestsBox"); if (rq) rq.innerHTML = myRequestsHtml();
      const ob = $("createOrdersBox"); if (ob) ob.innerHTML = ordersTableHtml();
      const strip = $("createOrdersStrip"); if (strip) strip.innerHTML = ordersStripHtml();
      bindButtons(box); return;
    }
    createRendered = true;
    const prof = { ...(me || {}), ...((dashData && dashData.profile) || {}) };
    const field = (id, label, attrs, ph) => `<label class="sx-form-field"><span>${label}</span>
      <input id="${id}" ${attrs || ""} placeholder="${esc(ph || "")}"></label>`;
    const area = (id, label, ph, rows) => `<label class="sx-form-field sx-form-wide"><span>${label}</span>
      <textarea id="${id}" rows="${rows || 3}" placeholder="${esc(ph || "")}"></textarea></label>`;
    box.innerHTML = `
      <div id="createOrdersStrip">${ordersStripHtml()}</div>
      <div class="web-panel"><h2>Automate your own strategy</h2>
        <p class="sub">Share your rules for a free consultation and fixed quote. Forward-test first,
          then deploy with full code ownership. Never enter broker passwords, API keys or PINs here —
          the desk will guide secure broker linking after you approve the quote.</p>
        <form id="customForm" class="sx-form-grid">
          ${field("cfName", "Strategy name *", "required maxlength=\"160\"", "e.g. My NIFTY ORB")}
          ${field("cfUnderlying", "Underlying", "maxlength=\"120\"", "NIFTY / BANKNIFTY / SENSEX / stock / crypto")}
          ${field("cfTimeframe", "Timeframe", "maxlength=\"80\"", "1m / 5m / 15m / daily")}
          ${field("cfCapital", "Capital (₹)", "type=\"number\" min=\"0\" step=\"any\"", "200000")}
          ${area("cfRules", "Strategy rules *", "Indicators, conditions and logic in plain words", 4)}
          ${area("cfEntry", "Entry rules", "When exactly should it enter?", 2)}
          ${area("cfExit", "Exit rules", "Target, trailing, square-off time…", 2)}
          ${field("cfSL", "Stop loss", "maxlength=\"500\"", "e.g. 25% per leg / 0.5% of spot")}
          ${field("cfTarget", "Target", "maxlength=\"500\"", "e.g. ₹3,000 MTM")}
          ${field("cfMaxLoss", "Max loss", "maxlength=\"500\"", "e.g. ₹2,000 per day")}
          ${field("cfBroker", "Broker (name only)", "maxlength=\"80\"", "Your broker name — no credentials")}
          ${field("cfContactName", "Contact name", `maxlength="120" value="${esc(prof.name || "")}"`)}
          ${field("cfContactEmail", "Contact email", `type="email" maxlength="160" value="${esc(prof.email && !String(prof.email).endsWith("@customers.stratexa.in") ? prof.email : "")}"`)}
          ${field("cfContactPhone", "Contact phone (WhatsApp)", `type="tel" maxlength="40" value="${esc(prof.phone || "")}"`)}
          <label class="sx-form-check sx-form-wide"><input type="checkbox" id="cfConsent" required>
            <span>I consent to Stratexa reviewing these rules under NDA for a consultation and quote. *</span></label>
          <div class="sx-actions sx-form-wide">
            <button class="sx-btn primary2" type="submit" id="cfSubmit">Submit strategy request</button>
            <a class="sx-btn" href="https://wa.me/919150087233" target="_blank" rel="noopener">WhatsApp instead</a>
          </div>
          <div class="msg sx-form-wide" id="cfMsg" role="status"></div>
          <div class="sx-form-wide" id="cfDone"></div>
        </form>
        <h3 style="margin-top:26px">My strategy requests</h3>
        <div id="myRequestsBox">${myRequestsHtml()}</div>
      </div>
      <div class="web-panel"><h2>Pre-built strategy library</h2>
        <p class="sub">Production-ready templates with 100% code ownership. ₹5,000 one-time setup +
          ₹999 onboarding (once per customer) + ₹1,499/month Pro Care = ₹7,498 first month,
          then ₹1,499/month. Tick Compare on up to 4 templates or marketplace strategies.</p>
        ${createState.error ? `<div class="web-empty">${esc(createState.error)}
            <button type="button" class="sx-btn primary2" id="prebuiltRetry">Retry</button></div>`
          : createState.loaded
            ? `<div class="mkt-grid">${createState.prebuilt.map(prebuiltCard).join("")}</div>`
            : `<p class="empty">Loading pre-built catalogue…</p>`}
        <h3 style="margin-top:26px">My orders &amp; provisioning</h3>
        <div id="createOrdersBox">${ordersTableHtml()}</div>
        <p class="fine">Provisioning is desk-assisted today: after payment the desk sets up VPS/static IP,
          guides broker linking and activates the strategy in your Deployed tab. Status updates here and in Reports.</p>
      </div>`;
    bindButtons(box);
    if (window.SXCompare) window.SXCompare.syncAll();
    const retry = $("prebuiltRetry");
    if (retry) retry.onclick = () => { createState.error = null; createRendered = false;
      loadPrebuilt(); renderCreate(true); };
    if (!createState.loaded && !createState.error) loadPrebuilt();
    const form = $("customForm");
    if (form) form.onsubmit = async e => {
      e.preventDefault();
      const val = id => ($(id) ? $(id).value.trim() : "");
      const msg = $("cfMsg"), btn = $("cfSubmit");
      btn.disabled = true; btn.textContent = "Submitting…";
      try {
        const r = await window.StratexaCustomer.createStrategyRequest({
          strategy_name: val("cfName"), rules: val("cfRules"), underlying: val("cfUnderlying"),
          timeframe: val("cfTimeframe"), entry_rules: val("cfEntry"), exit_rules: val("cfExit"),
          stop_loss: val("cfSL"), target: val("cfTarget"), max_loss: val("cfMaxLoss"),
          capital_inr: val("cfCapital") ? Number(val("cfCapital")) : null,
          broker: val("cfBroker"), contact_name: val("cfContactName"),
          contact_email: val("cfContactEmail"), contact_phone: val("cfContactPhone"),
          consent_nda: $("cfConsent").checked });
        msg.textContent = r.message || "Request received."; msg.className = "msg show ok";
        const wa = "https://wa.me/919150087233?text=" + encodeURIComponent(
          `Hi Stratexa, I submitted custom strategy request #${r.request_id}. Please continue my consultation.`);
        $("cfDone").innerHTML = `<div class="sx-order-done"><b>Request #${esc(r.request_id)} received.</b>
          <span>Status: Received — track it below and in Reports.</span>
          <a class="sx-btn primary2" href="${wa}" target="_blank" rel="noopener">Continue on WhatsApp</a></div>`;
        form.reset();
        await refreshOrders();
        const rq = $("myRequestsBox"); if (rq) rq.innerHTML = myRequestsHtml();
      } catch (err) {
        msg.textContent = err.message || "Could not submit your request. Try WhatsApp instead.";
        msg.className = "msg show err";
      } finally { btn.disabled = false; btn.textContent = "Submit strategy request"; }
    };
  }

  /* ---------- Subscribe / Deploy order modal (Razorpay) ---------- */
  function loadRazorpaySdk() {
    if (window.Razorpay) return Promise.resolve(true);
    return new Promise(res => {
      const s = document.createElement("script");
      s.src = "https://checkout.razorpay.com/v1/checkout.js";
      s.onload = () => res(true); s.onerror = () => res(false);
      document.head.appendChild(s);
    });
  }
  async function openOrderModal(kind, strategyId) {
    const modal = $("orderModal"); if (!modal) return;
    const local = kind === "marketplace"
      ? market.strategies.find(s => s.id === strategyId)
      : createState.prebuilt.find(x => x.id === strategyId);
    const title = local ? (local.code ? `${local.code} — ${local.name}` : local.name) : strategyId;
    modal.innerHTML = `<h2>${kind === "prebuilt" ? "Deploy" : "Subscribe"} · ${esc(title)}</h2>
      <p class="empty">Getting your server-side quote…</p>`;
    if (!modal.open) modal.showModal();
    let quote;
    try {
      quote = await window.StratexaCustomer.quoteOrder(kind, strategyId,
        kind === "marketplace" && local ? (local.base_lots || 1) : 1);
    } catch (err) {
      modal.innerHTML = `<h2>${esc(title)}</h2><p class="web-warn">${esc(err.message ||
        "Quote unavailable right now.")}</p>
        <div class="sx-actions"><a class="sx-btn primary2" target="_blank" rel="noopener"
          href="https://wa.me/919150087233?text=${encodeURIComponent("Hi Stratexa, I want to " +
            (kind === "prebuilt" ? "deploy " : "subscribe to ") + title + ". Please guide me.")}">
          Continue on WhatsApp</a>
        <button class="sx-btn" type="button" onclick="document.getElementById('orderModal').close()">Close</button></div>`;
      return;
    }
    const b = quote.breakdown, item = quote.item || {};
    const phoneBlocked = !!quote.phone_verification_required;
    const existing = quote.existing_order;
    const row = (k, v, cls) => `<div class="sx-quote-row ${cls || ""}"><span>${k}</span><b>${v}</b></div>`;
    modal.innerHTML = `<h2>${kind === "prebuilt" ? "Deploy" : "Subscribe"} · ${esc(title)}</h2>
      <p class="sub">${kind === "prebuilt"
        ? "One-time setup with 100% code ownership, deployed on your broker."
        : `Monthly license for ${esc(item.base_lots || 1)} base lot${(item.base_lots || 1) > 1 ? "s" : ""}` +
          `${item.capital_inr ? " · suggested capital " + inr(item.capital_inr) + " (keep MTM/peak-margin buffer)" : ""}.`}</p>
      <div class="sx-quote">
        ${row(kind === "prebuilt" ? "One-time setup" : "Monthly license (first month)", paiseInr(b.item_paise))}
        ${row("Onboarding (one-time" + (b.onboarding_due ? "" : " — already paid / existing customer") + ")",
              b.onboarding_due ? paiseInr(b.onboarding_paise) : "₹0")}
        ${row("Pro Care — VPS, static IP & maintenance (first month)", paiseInr(b.pro_care_paise))}
        ${row("Pay today — first month total", paiseInr(b.total_paise), "total")}
        ${row("Then recurring", paiseInr(b.recurring_paise) + " / month")}
      </div>
      ${existing ? `<p class="web-warn">This strategy is already ${esc(ORDER_STATUS[existing.status] || existing.status)}
        on your account (order #${esc(existing.id)}). Track it in Reports.</p>` : ""}
      ${phoneBlocked ? `<p class="web-warn">Verify your WhatsApp phone number before purchase.
        <button type="button" class="sx-btn" id="omPhoneGo">Verify phone</button></p>` : ""}
      <form id="orderForm" class="sx-form-grid">
        ${kind === "prebuilt" ? `<label class="sx-form-field"><span>Lots / quantity</span>
          <input id="omLots" type="number" min="1" max="100" value="1"></label>` : ""}
        <label class="sx-form-field"><span>Broker (name only — no credentials)</span>
          <input id="omBroker" maxlength="80" placeholder="Your broker name"></label>
        <label class="sx-form-field"><span>Capital you plan to deploy (₹)</span>
          <input id="omCapital" type="number" min="0" step="any"
            value="${item.capital_inr ? esc(item.capital_inr) : ""}" placeholder="Flexible"></label>
        <label class="sx-form-field sx-form-wide"><span>${kind === "prebuilt"
          ? "Parameter preferences (underlying, timeframe, SL/target…)" : "Notes for the desk (optional)"}</span>
          <textarea id="omParams" rows="2" maxlength="1000"
            placeholder="Never enter broker passwords, API keys or PINs"></textarea></label>
        <div class="sx-actions sx-form-wide">
          <button class="sx-btn primary2" type="submit" id="omPay"
            ${phoneBlocked || existing ? "disabled" : ""}>Pay ${paiseInr(b.total_paise)} with Razorpay</button>
          <a class="sx-btn" target="_blank" rel="noopener" id="omWa"
            href="https://wa.me/919150087233?text=${encodeURIComponent("Hi Stratexa, I need help with my " +
              (kind === "prebuilt" ? "pre-built deployment" : "subscription") + " for " + title + ".")}">WhatsApp help</a>
          <button class="sx-btn" type="button" id="omClose">Close</button>
        </div>
        <div class="msg sx-form-wide" id="omMsg" role="status"></div>
      </form>
      <p class="fine">${esc(quote.provisioning_note || "")} If online checkout is unavailable,
        your order request is still saved and the desk confirms payment steps on WhatsApp.</p>`;
    $("omClose").onclick = () => modal.close();
    const phoneGo = $("omPhoneGo");
    if (phoneGo) phoneGo.onclick = () => { modal.close(); showPhoneGate(() => openOrderModal(kind, strategyId)); };
    $("orderForm").onsubmit = async e => {
      e.preventDefault();
      const msg = $("omMsg"), payBtn = $("omPay");
      payBtn.disabled = true; payBtn.textContent = "Creating secure order…";
      const lots = kind === "prebuilt" ? Math.max(1, Number($("omLots").value || 1))
                                       : (item.base_lots || 1);
      let created;
      try {
        created = await window.StratexaCustomer.createOrder({
          kind, strategy_id: strategyId, lots,
          broker: $("omBroker").value.trim(),
          capital_inr: $("omCapital").value ? Number($("omCapital").value) : null,
          params: $("omParams").value.trim() ? { note: $("omParams").value.trim() } : {},
          confirm: true });
      } catch (err) {
        const data = err.data || {};
        await refreshOrders(); updateOrdersStrips();
        if (data.deployment_order_id) {
          msg.innerHTML = `${esc(err.message)} Order #${esc(data.deployment_order_id)} is saved —
            <a target="_blank" rel="noopener" href="https://wa.me/919150087233?text=${
              encodeURIComponent("Hi Stratexa, my order #" + data.deployment_order_id +
                " for " + title + " is awaiting payment steps. Please guide me.")}">
              continue on WhatsApp</a>. Track status in Reports.`;
          msg.className = "msg show err";
        } else {
          msg.textContent = err.message || "Could not create your order. Try WhatsApp help.";
          msg.className = "msg show err";
          payBtn.disabled = false; payBtn.textContent = `Pay ${paiseInr(b.total_paise)} with Razorpay`;
        }
        return;
      }
      const orderId = created.deployment_order_id;
      const sdkOk = await loadRazorpaySdk();
      if (!sdkOk || !window.Razorpay) {
        msg.innerHTML = `Checkout could not load. Order #${esc(orderId)} is saved as awaiting payment —
          retry, or <a target="_blank" rel="noopener" href="https://wa.me/919150087233?text=${
            encodeURIComponent("Hi Stratexa, my order #" + orderId + " for " + title +
              " needs payment help.")}">continue on WhatsApp</a>.`;
        msg.className = "msg show err";
        await refreshOrders(); updateOrdersStrips();
        return;
      }
      const rz = new window.Razorpay({
        key: created.key_id, amount: created.amount_paise, currency: "INR",
        name: "Stratexa", description: `${title} — first month`,
        order_id: created.razorpay_order_id,
        prefill: { name: (me && me.name) || "", email: (me && me.email) || "",
                   contact: (me && me.phone) || "" },
        handler: async resp => {
          msg.textContent = "Payment received — verifying with the Stratexa backend…";
          msg.className = "msg show ok";
          try {
            const v = await window.StratexaCustomer.verifyOrder(orderId,
              resp.razorpay_payment_id, resp.razorpay_order_id, resp.razorpay_signature);
            msg.innerHTML = `<b>Payment verified.</b> Order #${esc(orderId)} is now
              ${esc(ORDER_STATUS[v.status] || v.status)}. ${esc(v.message || "")}
              <a target="_blank" rel="noopener" href="https://wa.me/919150087233?text=${
                encodeURIComponent("Hi Stratexa, I paid for order #" + orderId + " (" + title +
                  "). Please start provisioning.")}">Message the desk on WhatsApp</a>`;
            await refreshOrders(); updateOrdersStrips();
            if (currentTab === "reports") renderReportsProfile();
            if (currentTab === "buy") renderCreate();
            if (dashView === "marketplace") renderMarketGrid();
          } catch (err) {
            msg.innerHTML = `Payment was taken but verification needs desk confirmation:
              ${esc(err.message || "")} Order #${esc(orderId)} —
              <a target="_blank" rel="noopener" href="https://wa.me/919150087233?text=${
                encodeURIComponent("Hi Stratexa, I paid for order #" + orderId + " (" + title +
                  ") but verification is pending. Please confirm.")}">contact the desk</a>.`;
            msg.className = "msg show err";
            await refreshOrders(); updateOrdersStrips();
          }
        },
        modal: { ondismiss: async () => {
          msg.innerHTML = `Checkout closed. Order #${esc(orderId)} is saved as awaiting payment —
            reopen Subscribe/Deploy to retry, or track it in Reports.`;
          msg.className = "msg show err";
          payBtn.disabled = false;
          payBtn.textContent = `Pay ${paiseInr(b.total_paise)} with Razorpay`;
          await refreshOrders(); updateOrdersStrips();
        } },
      });
      rz.open();
    };
  }

  function backtestItems() {
    const d = dashData || {};
    const items = [...asArr(d.reportEntries), ...asArr(d.backtests)];
    const seen = new Set();
    return items.filter(x => {
      const k = String(pick(x, ["id", "title", "name"]) || "") + "|" + String(pick(x, ["strategy_key", "strategy_id"]) || "");
      if (seen.has(k)) return false; seen.add(k); return true;
    });
  }
  function strategyNameFor(key) {
    const x = strategies().find(v => v.strategy_key === key);
    return x ? x.name : (key || "");
  }
  function backtestRow(x, showStrategy) {
    const summary = backtestSummaryText(x);
    return `<tr><td><div class="web-strat-name">${esc(pick(x, ["title", "name"]) || "Backtest report")}</div>
      ${showStrategy && x.strategy_key ? `<div class="sx-meta">${esc(strategyNameFor(x.strategy_key))}</div>` : ""}
      ${summary ? `<div class="sx-meta" style="white-space:normal">${esc(summary)}</div>` : ""}</td>
      <td>${esc(fmtIST(pick(x, ["generated_at", "created_at", "unlocked_at", "updated_at"])))}</td>
      <td><div class="web-row-actions">${downloadBtn(x, "Download") || `<span class="sx-meta">On request</span>`}</div></td></tr>`;
  }
  function backtestsHtml() {
    const items = backtestItems();
    const unlocks = asArr((dashData || {}).unlocks);
    return `<p class="sub">Backtest reports for your deployed strategies, plus any full-history unlocks on this account. Downloads use your signed-in session.</p>
      ${ordersStripHtml()}
      ${items.length ? `<div class="web-table-wrap" style="margin-top:16px"><table class="web-table" style="min-width:720px">
        <thead><tr><th>Report</th><th>Generated</th><th class="num">Files</th></tr></thead>
        <tbody>${items.map(x => backtestRow(x, true)).join("")}</tbody></table></div>`
        : `<div class="web-empty" style="margin-top:16px">No backtest reports are linked to your deployed strategies yet. Unlock full marketplace history for ₹249 from the Live Marketplace after sign-in and phone verification.</div>
           <div class="sx-actions"><button type="button" class="sx-btn primary2" data-goto-marketplace>Browse Marketplace</button></div>`}
      ${unlocks.length ? `<h3 style="margin-top:26px">Unlocked marketplace history</h3>
        <div class="web-table-wrap"><table class="web-table" style="min-width:560px"><thead><tr><th>Strategy</th><th>Unlocked</th><th>Report pack</th></tr></thead>
        <tbody>${unlocks.map(x => { const sid = pick(x, ["strategy_id", "id"]); return `<tr><td>${esc(sid || pick(x, ["title", "name"]) || "Report")}</td><td>${esc(fmtIST(pick(x, ["created_at", "unlocked_at"])))}</td><td><div class="web-row-actions">${sid ? ["pdf:PDF summary", "csv:Day-wise CSV", "trades:Full Trades CSV"].map(k => { const [kind, label] = k.split(":"); return `<button class="sx-btn" type="button" data-download="${esc(window.StratexaCustomer.reportFileUrl(sid, kind))}">${label}</button>`; }).join(" ") : ""}</div></td></tr>`; }).join("")}</tbody></table></div>` : ""}`;
  }

  /* ---------- charts (SVG, real data only) ---------- */
  function lineChart(points, opts) {
    opts = opts || {};
    const pts = (points || []).filter(p => num(p.y) !== null);
    if (pts.length < 2) return `<p class="empty">${esc(opts.empty || "Not enough recorded points to plot.")}</p>`;
    const W = 860, H = opts.height || 260, padL = 74, padR = 16, padT = 16, padB = 34;
    let min = Math.min(...pts.map(p => p.y), 0), max = Math.max(...pts.map(p => p.y), 0);
    if (min === max) { min -= 1; max += 1; }
    const X = i => padL + (W - padL - padR) * i / (pts.length - 1);
    const Y = v => padT + (H - padT - padB) * (max - v) / (max - min);
    let line;
    if (opts.smooth && pts.length > 2) {
      // Catmull-Rom -> cubic bezier through recorded points only (no new data)
      line = `M${X(0).toFixed(1)},${Y(pts[0].y).toFixed(1)}`;
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
        const c1x = X(i) + (X(i + 1) - X(Math.max(0, i - 1))) / 6, c1y = Y(p1.y) + (Y(p2.y) - Y(p0.y)) / 6;
        const c2x = X(i + 1) - (X(Math.min(pts.length - 1, i + 2)) - X(i)) / 6, c2y = Y(p2.y) - (Y(p3.y) - Y(p1.y)) / 6;
        line += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${X(i + 1).toFixed(1)},${Y(p2.y).toFixed(1)}`;
      }
    } else {
      line = pts.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`).join(" ");
    }
    const area = `${line} L${X(pts.length - 1).toFixed(1)},${Y(0).toFixed(1)} L${X(0).toFixed(1)},${Y(0).toFixed(1)} Z`;
    const color = opts.color || "var(--gr2)";
    const ticks = [min, 0, max].filter((v, i, a) => a.indexOf(v) === i);
    return `<svg class="web-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.label || "Chart")}">
      ${ticks.map(v => `<line class="axis" x1="${padL}" x2="${W - padR}" y1="${Y(v)}" y2="${Y(v)}" stroke-dasharray="${v === 0 ? "" : "3 4"}"/>
        <text x="${padL - 8}" y="${Y(v) + 4}" text-anchor="end">${esc(opts.money === false ? Number(v).toFixed(2) : inr(v))}</text>`).join("")}
      <path d="${area}" fill="${color}" opacity="0.12"></path>
      <path d="${line}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round"></path>
      <circle cx="${X(pts.length - 1)}" cy="${Y(pts[pts.length - 1].y)}" r="4" fill="${color}"></circle>
      <text x="${padL}" y="${H - 8}">${esc(pts[0].x || "")}</text>
      <text x="${W - padR}" y="${H - 8}" text-anchor="end">${esc(pts[pts.length - 1].x || "")} · ${esc(opts.money === false ? Number(pts[pts.length - 1].y).toFixed(2) : signed(pts[pts.length - 1].y))}</text>
    </svg>`;
  }
  function candleChart(candles, orders) {
    const rows = (candles || []).filter(c => [c.open, c.high, c.low, c.close].every(v => num(v) !== null));
    if (rows.length < 2) return "";
    const W = 700, H = 340, padL = 14, padR = 58, padT = 18, padB = 36;
    let min = Math.min(...rows.map(c => c.low)), max = Math.max(...rows.map(c => c.high));
    const span = (max - min) || 1; min -= span * .06; max += span * .06;
    const step = (W - padL - padR) / rows.length, bw = Math.max(3, Math.min(18, step * .62));
    const Y = v => padT + (H - padT - padB) * (max - v) / (max - min);
    const body = rows.map((c, i) => {
      const x = padL + step * i + step / 2, up = c.close >= c.open, col = up ? "#059669" : "#e11d48";
      return `<line x1="${x}" x2="${x}" y1="${Y(c.high)}" y2="${Y(c.low)}" stroke="${col}" stroke-width="1.4"/>
        <rect x="${x - bw / 2}" y="${Y(Math.max(c.open, c.close))}" width="${bw}" height="${Math.max(2, Math.abs(Y(c.open) - Y(c.close)))}" fill="${col}"></rect>`;
    }).join("");
    const markers = (orders || []).filter(o => num(o.price) !== null).map(o => {
      const t = String(o.time || o.timestamp || "").slice(11, 16) || String(o.time || "").slice(0, 5);
      let idx = rows.findIndex(c => String(c.time || c.timestamp || "").includes(t));
      if (idx < 0) idx = /sell/i.test(o.side || "") ? rows.length - 1 : 0;
      const x = padL + step * idx + step / 2, buy = /buy/i.test(o.side || "");
      return `<g><circle cx="${x}" cy="${Y(o.price)}" r="4" fill="${buy ? "#059669" : "#e11d48"}"></circle>
        <text x="${x}" y="${Y(o.price) + (buy ? 18 : -10)}" text-anchor="middle">${esc(o.qty ?? "")} @ ${esc(o.price)}</text></g>`;
    }).join("");
    const last = rows[rows.length - 1];
    return `<svg class="web-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Price candles with entry and exit markers">
      ${[min + span * .06, (min + max) / 2, max - span * .06].map(v => `<line class="axis" x1="${padL}" x2="${W - padR}" y1="${Y(v)}" y2="${Y(v)}" stroke-dasharray="3 4"/><text x="${W - padR + 7}" y="${Y(v) + 4}">${Number(v).toFixed(2)}</text>`).join("")}
      ${body}${markers}
      <text x="${padL}" y="${H - 10}">${esc(fmtIST(rows[0].time || rows[0].timestamp || ""))}</text>
      <text x="${W - padR}" y="${H - 10}" text-anchor="end">${esc(fmtIST(last.time || last.timestamp || ""))} · close ${esc(last.close)}</text></svg>`;
  }

  /* ---------- strategy detail ---------- */
  async function showDetail(key, tab) {
    detailKey = key; detailTab = tab || "positions";
    const box = $("detailSection");
    box.classList.remove("hidden"); $("dashGrid").classList.add("hidden"); $("todayHead").classList.add("hidden"); const dt = $("dashTabs"); if (dt) dt.classList.add("hidden");
    window.scrollTo({ top: 0 });
    box.innerHTML = `<p class="empty">Loading strategy…</p>`;
    try {
      detailData = await window.StratexaCustomer.strategyDetail(key);
      renderDetail();
    } catch (err) {
      box.innerHTML = `<div class="web-empty">${esc(err.message || "Could not load strategy.")}
        <div class="sx-actions"><button class="sx-btn" type="button" id="detailBackErr">Back to list</button></div></div>`;
      $("detailBackErr").onclick = () => showTab("deployed");
    }
  }
  function detailTabs(x) {
    const tabs = [["positions", "Positions"], ["statistics", "Statistics"], ["payoff", "Payoff"],
      ["intraday", "Intraday P&L"], ["notifications", "Notification Log"], ["backtests", "Backtests"],
      ["description", "Description"], ["notes", "User Notes"], ["settings", "Settings"]];
    return tabs;
  }
  function renderDetail() {
    const d = detailData, x = normStrategy(d.strategy || {}), snap = snapOf(x), box = $("detailSection"); d.strategy = x;
    const spot = num(x.spot) ?? num(snap.spot) ?? num((d.summary || {}).spot);
    box.innerHTML = `
      <div class="web-breadcrumb"><button type="button" data-back>Dashboard</button> ›
        <button type="button" data-back>Deployed</button> › ${esc(x.name)}</div>
      <div class="web-detail-head">
        <h1>${esc(x.name)}</h1>
        <div class="web-detail-meta">
          <span class="web-status ${esc(String(x.status || "Deployed").toLowerCase().replace(/\s+/g, "-"))}">${esc(x.status || "Deployed")}</span>
          <span>Live Running</span>
          <span>${esc(sectionLabel[x.section] || "Subscribed")}</span>
          ${x.deploy_date ? `<span>Deployed ${esc(fmtDateIST(x.deploy_date))}</span>` : ""}
          ${spot !== null ? `<span>Spot ${esc(spot.toLocaleString("en-IN"))}</span>` : ""}
          <span>Account capital (shared) ${x.capital_inr != null ? inr(x.capital_inr) : "—"}${capitalSourceOf(x) ? " · " + esc(capitalSourceOf(x)) : ""}</span>
          <span class="${pnlCls(x.pnl_inr)}"><b>${x.pnl_inr == null ? "Sync pending" : signed(x.pnl_inr)}</b> ${esc(x.pnl_label || "")}</span>
          ${syncStatusOf(x) ? `<span>Sync: ${esc(syncStatusOf(x))}</span>` : ""}
          ${asOfOf(x) ? `<span>As of ${esc(fmtIST(asOfOf(x)))}</span>` : ""}
          <span class="web-detail-actions">
            <button class="sx-btn primary2" type="button" data-back>Manage</button>
            ${settingsBtn(x)}
            <button class="sx-btn danger" type="button" data-square="${esc(x.strategy_key)}">Square Off</button>
          </span>
        </div>
        ${d.message ? `<p class="fine">${esc(d.message)}</p>` : ""}
      </div>
      <div class="web-detail-tabs" role="tablist" aria-label="Strategy detail">
        ${detailTabs(x).map(([k, l]) => `<button type="button" data-detailtab="${k}" class="${detailTab === k ? "active" : ""}"${k === "settings" && !x.settings_enabled ? ` title="${NO_SETTINGS}" aria-label="Settings — ${NO_SETTINGS}"` : ""}>${l}</button>`).join("")}
      </div>
      <section class="web-detail-panel" id="detailPanel">${detailPanelHtml()}</section>`;
    box.querySelectorAll("[data-back]").forEach(b => b.onclick = () => showTab("deployed"));
    box.querySelectorAll("[data-detailtab]").forEach(b => b.onclick = () => { detailTab = b.dataset.detailtab; renderDetail(); });
    bindButtons(box);
    bindDetailPanel();
  }
  function posTable(rows, empty) {
    if (!rows || !rows.length) return `<p class="empty">${esc(empty)}</p>`;
    return `<div class="web-table-wrap"><table class="web-table" style="min-width:860px"><thead><tr>
      <th>Symbol</th><th>Side</th><th class="num">Qty</th><th class="num">Entry</th>
      <th class="num">Exit / LTP</th><th class="num">P&amp;L</th><th>Status</th></tr></thead><tbody>
      ${rows.map(r => { const sym = r.instrument || r.symbol || r.tsym || "—"; return `<tr>
        <td><button type="button" class="symbol-link" data-symbol="${esc(sym)}">${esc(sym)}</button>
          ${r.expiry ? `<div class="sx-meta">Expiry ${esc(r.expiry)}</div>` : ""}</td>
        <td>${esc(r.side || r.order_type || "—")}${r.lots != null ? `<div class="sx-meta">${esc(r.lots)} lot${Number(r.lots) === 1 ? "" : "s"}</div>` : ""}</td>
        <td class="num">${esc(r.qty ?? r.quantity ?? "—")}</td>
        <td class="num">${esc(r.entry_price ?? r.average_price ?? "—")}${r.entry_time ? `<div class="sx-meta">${esc(fmtTimeIST(r.entry_time))}</div>` : ""}</td>
        <td class="num">${esc(r.exit_price ?? r.ltp ?? r.current_ltp ?? r.current_price ?? "—")}${r.exit_time ? `<div class="sx-meta">${esc(fmtTimeIST(r.exit_time))}</div>` : (r.sl_price ? `<div class="sx-meta">SL ${esc(r.sl_price)}</div>` : "")}</td>
        <td class="num ${pnlCls(r.pnl_inr ?? r.pnl)}">${inr(r.pnl_inr ?? r.pnl)}${r.pnl_points != null ? `<div class="sx-meta">${esc(r.pnl_points)} pts</div>` : ""}</td>
        <td>${esc(humanStatus(r.status || "open"))}${r.exit_reason ? `<div class="sx-meta" style="white-space:normal">${esc(r.exit_reason)}</div>` : ""}</td></tr>`; }).join("")}
      </tbody></table></div>`;
  }
  function detailPanelHtml() {
    const d = detailData, x = normStrategy(d.strategy || {}), snap = snapOf(x);
    if (detailTab === "positions") {
      const open = asArr(pick(d, ["positions", "open_positions", "open_legs"]) || snap.positions);
      const closed = asArr(pick(d, ["closed_positions", "closed_legs", "closed_trades"]) || snap.closed_positions);
      const orders = asArr(pick(d, ["orders", "order_book", "today_orders"]) || snap.orders);
      const value = posValueOf(x);
      return `<div class="web-kpi-grid" style="margin-bottom:18px">
        <div class="web-mini"><small>Open positions</small><b>${esc(num(x.open_positions) ?? open.length)}</b><span>${esc(num(x.closed_positions_count) ?? closed.filter(r => r.status === "closed").length)} closed · ${esc(closed.filter(r => r.status === "rejected").length)} rejected</span></div>
        <div class="web-mini"><small>Position value</small><b>${value == null ? "—" : inr(value)}</b><span>Value of open legs, not profit</span></div>
        <div class="web-mini"><small>${esc(x.pnl_label || "Session P&L")}</small><b class="${pnlCls(x.pnl_inr)}">${x.pnl_inr == null ? "Sync pending" : signed(x.pnl_inr)}</b><span>Before charges · ${esc(todayOf(x).wins ?? 0)}W / ${esc(todayOf(x).losses ?? 0)}L</span></div>
        <div class="web-mini"><small>Account capital (shared)</small><b>${x.capital_inr != null ? inr(x.capital_inr) : "—"}</b><span>${esc(capitalSourceOf(x) || "")}${capitalAsOfOf(x) ? " · " + esc(fmtIST(capitalAsOfOf(x))) : ""}</span></div></div>
        ${d.greeks ? `<h3>Greeks</h3><div class="sx-greeks" style="grid-template-columns:repeat(4,1fr);margin-bottom:8px">${["delta", "gamma", "theta", "vega"].map(k => `<div class="sx-greek"><small>${k}</small><b>${esc(d.greeks[k] ?? "—")}</b></div>`).join("")}</div>`
          : `<p class="empty">${esc(d.greeks_reason || "Greeks unavailable — the strategy feed does not provide them yet.")}</p>`}
        <div class="web-kpi-grid" style="margin-bottom:18px">
          <div class="web-mini"><small>Realised</small><b class="${pnlCls(realisedOf(x))}">${realisedOf(x) === null ? "—" : signed(realisedOf(x))}</b><span>Closed legs, before charges</span></div>
          <div class="web-mini"><small>Unrealised (MTM)</small><b class="${pnlCls(unrealisedOf(x))}">${unrealisedOf(x) === null ? "—" : signed(unrealisedOf(x))}</b><span>Open legs at latest LTP</span></div>
          <div class="web-mini"><small>Margin available</small><b>${marginAvailOf(x) === null ? "—" : inr(marginAvailOf(x))}</b><span>${capitalErrorOf(x) ? esc(capitalErrorOf(x)) : "Account margin available"}</span></div>
          <div class="web-mini"><small>${peakMarginOf(x) !== null ? "Peak margin today" : "Margin used"}</small><b>${peakMarginOf(x) !== null ? inr(peakMarginOf(x)) : (marginUsedOf(x) === null ? "—" : inr(marginUsedOf(x)))}</b><span>${marginUsedOf(x) === null ? "Margin used is not returned by the account feed" : "Blocked by open positions"}</span></div>
        </div>
        <h3>Open positions</h3>${posTable(open, "No open positions in the latest sync.")}
        <h3>Closed positions</h3>${posTable(closed, "No closed positions recorded for this session yet.")}
        <h3>Orders</h3>${orders.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:820px"><thead><tr>
          <th>Time</th><th>Symbol</th><th>Side</th><th class="num">Qty</th><th class="num">Price</th><th>Status</th><th>Condition</th></tr></thead><tbody>
          ${orders.map(o => `<tr><td>${esc(fmtIST(o.time || o.timestamp || o.created_at))}</td>
            <td>${esc(o.instrument || o.symbol || o.tsym || "—")}</td>
            <td class="${/buy/i.test(o.side || o.order_type || "") ? "pos" : "neg"}"><b>${esc(String(o.side || o.order_type || "—").toUpperCase())}</b></td>
            <td class="num">${esc(o.qty ?? o.quantity ?? "—")}</td>
            <td class="num">${esc(o.avg_price ?? o.price ?? o.average_price ?? o.fill_price ?? "—")}</td>
            <td>${esc(o.status || o.order_status || "Recorded")}${o.reason ? `<div class="sx-meta" style="white-space:normal">${esc(o.reason)}</div>` : ""}</td>
            <td>${esc(humanStatus(o.kind || o.condition || o.event || o.tag || "—"))}</td></tr>`).join("")}
          </tbody></table></div>` : `<p class="empty">No orders recorded for this session yet.</p>`}
        <p class="fine">Click a symbol for its orders and price chart where recorded market data is available. All times IST.</p>`;
    }
    if (detailTab === "statistics") return statisticsHtml();
    if (detailTab === "payoff") {
      const p = d.payoff || {};
      if (!p.available) return `<h3>Payoff</h3><p class="empty">${esc(p.reason || "Payoff is unavailable until open option legs with strike, type, quantity and entry price are synced for this strategy.")}</p>`;
      return `<h3>Expiry payoff</h3><p class="sub" style="color:var(--mut)">From your open legs${p.spot ? ` · spot ${esc(Number(p.spot).toLocaleString("en-IN"))}` : ""}${asArr(p.breakevens).length ? ` · breakeven ${p.breakevens.map(b => esc(Number(b).toLocaleString("en-IN"))).join(", ")}` : ""}. ${esc(p.basis || "Expiry payoff at intrinsic value, before charges.")}</p>
        ${lineChart((p.points || []).map(pt => ({ x: pt.underlying, y: pt.pnl })), { label: "Expiry payoff", empty: "No payoff points available." })}
        ${(p.legs || []).length ? `<h3>Legs</h3><div class="web-table-wrap"><table class="web-table" style="min-width:620px"><thead><tr><th>Symbol</th><th>Side</th><th class="num">Qty</th><th class="num">Strike</th><th>Type</th><th class="num">Entry</th></tr></thead><tbody>
          ${p.legs.map(l => `<tr><td>${esc(l.instrument || l.symbol || "—")}</td><td>${esc(l.side || "—")}</td><td class="num">${esc(l.qty ?? "—")}</td><td class="num">${esc(l.strike ?? "—")}</td><td>${esc(l.option_type || "—")}</td><td class="num">${esc(l.entry_price ?? "—")}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
    }
    if (detailTab === "intraday") {
      const intra = d.intraday || {};
      const series = asArr(intra.series || intra.mtm_series || intra.pnl_series || intra.points || d.intraday_series || snap.intraday_series);
      const sessions = asArr(intra.sessions);
      if (!series.length && !sessions.length) return `<h3>Intraday P&amp;L</h3><p class="empty">${esc(intra.reason || "No recorded intraday MTM series is synced for this strategy yet. The curve is drawn only from recorded minute MTM — it is never estimated.")}</p>`;
      const lastPt = series[series.length - 1] || {};
      let html = `<h3>Intraday P&amp;L</h3><p style="color:var(--mut)">${esc(intra.source_label || "Recorded minute MTM (realised + unrealised)")}${intra.date ? ` · ${intra.is_today ? "Today" : esc(fmtDateIST(intra.date))}` : ""}${series.length ? ` · ${series.length} recorded minutes, latest <b class="${pnlCls(lastPt.mtm ?? lastPt.pnl)}">${signed(lastPt.mtm ?? lastPt.pnl)}</b> at ${esc(fmtTimeIST(lastPt.time))} (realised ${signed(lastPt.realised)} · unrealised ${signed(lastPt.unrealised)})` : ""}. The curve uses recorded minutes only — earlier minutes before recording started are not estimated.</p>`;
      if (series.length) html += lineChart(series.map(pt => Array.isArray(pt) ? { x: pt[0], y: pt[1] } : { x: pt.time || pt.t || pt.timestamp || "", y: pt.pnl ?? pt.mtm ?? pt.value ?? pt.pnl_inr }), { label: "Intraday MTM", smooth: true });
      if (sessions.length) html += sessions.map(s => `<h3>${esc(fmtDateIST(s.date || s.iso_date))} · <span class="${pnlCls(s.pnl)}">${signed(s.pnl)}</span></h3>
        <p style="color:var(--mut)">${esc(s.mtm_source || intra.source_label || "Reconstructed from historical market prices · minute MTM (realised + unrealised)")}</p>
        ${lineChart((s.mtm_series || []).map(pt => ({ x: Array.isArray(pt) ? pt[0] : (pt.time || pt.t || ""), y: Array.isArray(pt) ? pt[1] : (pt.pnl ?? pt.mtm ?? pt.value) })), { label: "Session MTM", smooth: true })}`).join("");
      return html;
    }
    if (detailTab === "notifications") {
      const rows = asArr(d.notifications || d.notification_log || d.alerts || snap.notifications || snap.alerts);
      return `<h3>Notification log</h3>${rows.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:620px"><thead><tr><th>Time</th><th>Event</th><th>Message</th></tr></thead><tbody>
        ${rows.map(a => `<tr><td>${esc(fmtIST(a.time_ist || a.time || a.timestamp || a.created_at))}</td><td>${esc(a.title || a.event || a.type || "Alert")}${a.level ? `<div class="sx-meta">${esc(a.level)}</div>` : ""}</td><td style="white-space:normal">${esc(a.message || "")}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="empty">No notifications recorded yet. Entry, exit and square-off alerts will appear here.</p>`}`;
    }
    if (detailTab === "backtests") {
      const reports = asArr(d.backtests).length ? asArr(d.backtests) : asArr(d.reports);
      const trades = asArr(d.history).length ? asArr(d.history) : asArr(d.trades);
      return `<h3>Backtests &amp; reports</h3>
        ${reports.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:720px">
          <thead><tr><th>Report</th><th>Generated</th><th class="num">Files</th></tr></thead>
          <tbody>${reports.map(r => backtestRow({ ...r, strategy_key: r.strategy_key || x.strategy_key }, false)).join("")}</tbody></table></div>
          <p class="fine">Downloads use your signed-in session and are never public links.</p>`
          : `<p class="empty">No backtest report is linked to this deployed strategy yet.</p>`}
        <h3>Historical trade results</h3>
        ${trades.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:760px"><thead><tr>
          <th>Date</th><th>Instrument</th><th>Entry → Exit</th><th>Result</th><th class="num">P&amp;L</th></tr></thead><tbody>
          ${trades.slice().reverse().map(r => `<tr><td>${esc(fmtDateIST(r.date || r.iso_date))}</td>
            <td>${esc(r.instrument || ((r.option_type || "") + (r.strike ? " " + r.strike : "")) || "—")}</td>
            <td>${esc(r.entry_price ?? "—")} → ${esc(r.exit_price ?? "—")}${r.exit_reason ? `<div class="sx-meta" style="white-space:normal">${esc(r.exit_reason)}</div>` : ""}</td>
            <td>${esc(r.status || r.result || "—")}</td>
            <td class="num ${pnlCls(r.pnl_inr ?? r.pnl)}">${inr(r.pnl_inr ?? r.pnl)}</td></tr>`).join("")}</tbody></table></div>`
          : `<p class="empty">No historical trade results are linked to this strategy yet.</p>`}
        <div class="sx-actions"><button class="sx-btn primary2" type="button" data-goto-reports>Reports &amp; Payments</button></div>`;
    }
    if (detailTab === "description") {
      const rows = [["Type", sectionLabel[x.section]],
        ["Execution", "Live Running"], ["Status", x.status || "Deployed"],
        ["Session date", x.session_date ? fmtDateIST(x.session_date) : "—"],
        ["Account capital (shared)", x.capital_inr != null ? inr(x.capital_inr) : "—"],
        ["Capital source", capitalSourceOf(x) || "Account capital"],
        ["Capital as of", capitalAsOfOf(x) ? fmtIST(capitalAsOfOf(x)) : "—"],
        ["Margin available", marginAvailOf(x) === null ? "Unavailable" : inr(marginAvailOf(x))],
        ["Margin used", marginUsedOf(x) === null ? "Unavailable — not returned by the account feed" : inr(marginUsedOf(x))],
        ["Peak margin today", peakMarginOf(x) === null ? "—" : inr(peakMarginOf(x))],
        ...(capitalErrorOf(x) ? [["Account feed", capitalErrorOf(x)]] : []),
        ["Position value", posValueOf(x) === null ? "—" : inr(posValueOf(x))],
        ["Deployed", x.deploy_date ? fmtDateIST(x.deploy_date) : "—"],
        ["Open / closed positions", `${num(x.open_positions) ?? asArr(d.positions).length} / ${num(x.closed_positions_count) ?? "—"}`],
        ["Sync status", syncStatusOf(x) || "—"],
        ["As of", asOfOf(x) ? fmtIST(asOfOf(x)) : "Sync pending"]];
      return `<h3>Description</h3><p style="color:var(--mut);line-height:1.7">${esc(x.description || d.description || "A Stratexa-managed deployed strategy. Strategy logic stays private; this page shows your positions, P&L, statistics and controls.")}</p>
        <div class="web-table-wrap"><table class="web-table" style="min-width:520px"><tbody>
        ${rows.map(r => `<tr><th style="width:38%">${esc(r[0])}</th><td>${esc(r[1])}</td></tr>`).join("")}</tbody></table></div>`;
    }
    if (detailTab === "notes") {
      const notes = d.notes || [];
      return `<h3>User notes</h3>
        ${notes.length ? notes.map(n => `<div class="web-note"><b>${esc(n.title || "Note")}</b>
          <p>${esc(n.body || n.text || "")}</p><small>${esc(n.created_at ? fmtIST(n.created_at) : "")}${n.source ? " · " + esc(n.source) : ""}</small>
          ${n.id ? `<div class="sx-actions"><button class="sx-btn danger" type="button" data-note-delete="${esc(n.id)}">Delete</button></div>` : ""}</div>`).join("")
          : `<p class="empty">No notes for this strategy yet.</p>`}
        <form class="web-note-form" id="noteForm">
          <input name="title" maxlength="120" placeholder="Note title" aria-label="Note title">
          <textarea name="body" rows="4" maxlength="4000" required placeholder="Write a note for this strategy…" aria-label="Note body"></textarea>
          <button class="primary" type="submit" style="margin-top:0">Save note</button>
          <div class="msg" id="noteMsg"></div></form>`;
    }
    if (detailTab === "settings") {
      const st = (d.settings && typeof d.settings === "object") ? d.settings : {};
      const cur = st.current || d.current_settings || snap.settings_current || x.settings || {};
      const schema = asArr(st.schema || d.settings_schema || x.settings_schema);
      const editable = st.editable != null ? !!st.editable : !!x.settings_enabled;
      const labelFor = k => { const f = schema.find(f => f.key === k); return (f && (f.label || f.key)) || k.replace(/_/g, " "); };
      const curHtml = cur && Object.keys(cur).length
        ? `<div class="web-table-wrap" style="margin:14px 0"><table class="web-table" style="min-width:480px"><tbody>
           ${Object.entries(cur).map(([k, v]) => `<tr><th style="width:45%">${esc(labelFor(k))}</th><td>${esc(typeof v === "boolean" ? (v ? "Enabled" : "Disabled") : v)}</td></tr>`).join("")}
           </tbody></table></div>`
        : `<p class="empty">No current settings values are synced for this strategy yet.</p>`;
      return `<h3>Settings</h3>
        <p style="color:var(--mut)">Status: ${esc(humanStatus(st.status || x.settings_status || "synced"))}${st.reason ? " · " + esc(st.reason) : ""}</p>
        ${curHtml}${editable
        ? `<p style="color:var(--mut);line-height:1.65">Editable settings are provided for this strategy. Saved values are validated, audited and written to your strategy config; an open position keeps its entry parameters.</p>
           <div class="sx-actions"><button class="sx-btn primary2" type="button" data-settings="${esc(x.strategy_key)}">Open settings</button></div>`
        : `<p class="empty">${esc(st.reason || NO_SETTINGS + ". Contact Stratexa support for configuration changes.")}</p>
           <div class="sx-actions"><button class="sx-btn is-disabled" type="button" aria-disabled="true" title="${NO_SETTINGS}" data-disabled-reason="${esc(st.reason || NO_SETTINGS)}">Open settings</button></div>`}`;
    }
    return "";
  }

  function statisticsHtml() {
    const d = detailData, x = d.strategy, s = d.statistics || {};
    if (s.locked) {
      const cm = s.current_month;
      return `<div class="web-locked"><h3>Full statistics are locked</h3>
        <p>Detailed risk and history — worst day/month, max drawdown, consecutive losses, equity and drawdown curves — unlock for ₹249 after sign-in and phone verification. Basic summary stays free.</p>
        ${cm ? `<p><b>Current month ${esc(cm.ym || "")}:</b> <span class="${pnlCls(cm.pnl)}">${signed(cm.pnl)}</span>${cm.days ? ` · ${esc(cm.days)} sessions` : ""}</p>` : ""}
        ${s.basic ? `<p>${s.basic.sessions ? esc(s.basic.sessions) + " sessions" : ""}${s.basic.period ? ` · ${esc(s.basic.period.from || "")} to ${esc(s.basic.period.to || "")}` : ""}</p>` : ""}
        <a class="sx-btn primary2" href="/portal.html${s.report_strategy_id ? "?strategy=" + encodeURIComponent(s.report_strategy_id) : ""}">Unlock full history · ₹249</a></div>`;
    }
    if (!s.available) {
      return `<h3>Statistics</h3><p class="empty">${esc(s.reason || "Statistics need a recorded daily P&L series synced for this strategy, or an unlocked full-history report. No metrics are estimated.")}</p>
        <div class="sx-actions"><a class="sx-btn primary2" href="/portal.html">Open Live Marketplace</a></div>`;
    }
    const m0 = s.metrics || {}, daily = asArr(s.daily || s.daily_pnl);
    const m = { ...m0,
      total_pnl: pickNum(m0, ["total_pnl", "total_pnl_inr", "gross_pnl"]),
      avg_day: pickNum(m0, ["avg_day", "avg_daily_pnl", "average_day"]),
      win_rate_pct: pickNum(m0, ["win_rate_pct", "win_rate", "winrate_pct"]),
      max_drawdown_inr: pickNum(m0, ["max_drawdown_inr", "max_drawdown", "drawdown_inr"]),
      max_drawdown_pct: pickNum(m0, ["max_drawdown_pct", "drawdown_pct"]),
      roc_pct: pickNum(m0, ["roc_pct", "return_on_capital_pct"]) };
    const kpis = [
      ["Total P&L", signed(m.total_pnl), pnlCls(m.total_pnl)], ["Avg / session", signed(m.avg_day), pnlCls(m.avg_day)],
      ["Win rate", plainPct(m.win_rate_pct), ""], ["Profit factor", m.profit_factor == null ? "—" : Number(m.profit_factor).toFixed(2), ""],
      ["Sharpe", m.sharpe == null ? "—" : Number(m.sharpe).toFixed(2), ""], ["Sortino", m.sortino == null ? "—" : Number(m.sortino).toFixed(2), ""],
      ["Max drawdown", m.max_drawdown_inr == null ? "—" : "−" + inr(Math.abs(m.max_drawdown_inr)), "neg"],
      ["Max DD %", plainPct(m.max_drawdown_pct), "neg"],
      ["Best day", m.best_day && typeof m.best_day === "object" ? `${fmtDateIST(m.best_day.date)} · ${signed(m.best_day.pnl)}` : signed(m.best_day), "pos"],
      ["Worst day", m.worst_day && typeof m.worst_day === "object" ? `${fmtDateIST(m.worst_day.date)} · ${signed(m.worst_day.pnl)}` : signed(m.worst_day), "neg"],
      ["Best month", m.best_month ? `${m.best_month.ym} · ${signed(m.best_month.pnl)}` : "—", "pos"],
      ["Worst month", m.worst_month ? `${m.worst_month.ym} · ${signed(m.worst_month.pnl)}` : "—", "neg"],
      ["Max consec. wins", m.max_consec_wins ?? "—", ""], ["Max consec. losses", m.max_consec_losses ?? "—", ""],
      ["ROC", pct(m.roc_pct), pnlCls(m.roc_pct)], ["Sessions / runs", `${s.sessions ?? daily.length} / ${s.runs ?? s.sessions ?? daily.length}`, ""]
    ];
    const dist = s.distribution || [], maxDist = Math.max(1, ...dist.map(r => r.count || 0));
    const monthly = s.monthly || [], weekday = s.weekday || [], flags = s.risk_flags || [];
    const cost = s.cost_lab || {};
    return `
      <div class="web-panel-head"><div><h3 style="margin:0">Statistics</h3>
        <p class="sub">${esc(s.basis || "Gross, before charges")} · ${esc(fmtDateIST((s.period || {}).from))} to ${esc(fmtDateIST((s.period || {}).to))} · ${esc(s.sessions ?? daily.length)} sessions</p></div>
        <div class="web-mini" style="min-width:150px" title="${esc(s.grade_formula || "")}"><small>Grade ⓘ</small><b>${esc(s.grade || "—")}</b><span>${esc(s.grade_formula || "")}</span></div></div>
      <div class="web-kpi-grid" style="margin-top:16px">
        ${kpis.map(k => `<div class="web-mini"><small>${esc(k[0])}</small><b class="${k[2]}">${esc(k[1])}</b></div>`).join("")}
      </div>
      <h3>Equity curve</h3>
      ${lineChart(daily.map(r => ({ x: r.date, y: r.cumulative })), { label: "Equity curve" })}
      <h3>Drawdown</h3>
      ${lineChart(daily.map(r => ({ x: r.date, y: r.drawdown })), { label: "Drawdown", color: "var(--bad)" })}
      <div class="web-two">
        <div><h3>Daily P&amp;L distribution</h3>
          ${dist.length ? `<div class="web-dist">${dist.map(r => `<div class="web-dist-row"><span>${esc(r.bucket)}</span>
            <div class="web-dist-track"><div class="web-dist-fill ${String(r.bucket).startsWith("−") || String(r.bucket).startsWith("-") ? "neg" : ""}" style="width:${100 * (r.count || 0) / maxDist}%"></div></div>
            <b>${esc(r.count)}</b></div>`).join("")}</div>` : `<p class="empty">Distribution unavailable.</p>`}</div>
        <div><h3>Rolling Sharpe (20 sessions)</h3>
          ${lineChart((s.rolling_sharpe || []).map(r => ({ x: r.date, y: r.value })), { label: "Rolling Sharpe", money: false, height: 220, empty: "Needs at least 20 recorded sessions." })}</div>
      </div>
      <h3>Calendar</h3>
      ${(s.calendar || daily).length ? `<div class="web-calendar">${(s.calendar || daily).slice(-62).map(r =>
        `<div class="web-cal ${pnlCls(r.pnl)}">${esc(fmtDateIST(r.date))}<b class="${pnlCls(r.pnl)}">${signed(r.pnl)}</b></div>`).join("")}</div>
        <p class="fine">Showing the latest ${Math.min(62, (s.calendar || daily).length)} recorded sessions.</p>` : `<p class="empty">Calendar unavailable.</p>`}
      <div class="web-two">
        <div><h3>Monthly P&amp;L</h3>
          ${monthly.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:420px"><thead><tr><th>Month</th><th class="num">Sessions</th><th class="num">Wins</th><th class="num">P&amp;L</th></tr></thead><tbody>
            ${monthly.map(r => `<tr><td>${esc(r.ym)}</td><td class="num">${esc(r.days ?? "—")}</td><td class="num">${esc(r.wins ?? "—")}</td><td class="num ${pnlCls(r.pnl)}">${signed(r.pnl)}</td></tr>`).join("")}</tbody></table></div>`
            : `<p class="empty">Monthly breakdown unavailable.</p>`}</div>
        <div><h3>Day of week</h3>
          ${weekday.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:420px"><thead><tr><th>Day</th><th class="num">Sessions</th><th class="num">Avg</th><th class="num">P&amp;L</th></tr></thead><tbody>
            ${weekday.map(r => `<tr><td>${esc(r.day)}</td><td class="num">${esc(r.days)}</td><td class="num ${pnlCls(r.avg)}">${signed(r.avg)}</td><td class="num ${pnlCls(r.pnl)}">${signed(r.pnl)}</td></tr>`).join("")}</tbody></table></div>`
            : `<p class="empty">Weekday breakdown unavailable.</p>`}</div>
      </div>
      <h3>Risk flags</h3>
      ${flags.length ? flags.map(f => `<div class="web-note"><p style="margin:0">${esc(f)}</p></div>`).join("") : `<p class="empty">No risk flags triggered on the recorded series.</p>`}
      <h3>Cost lab</h3>
      ${cost.available ? `<div class="web-kpi-grid">
          <div class="web-mini"><small>Gross P&amp;L</small><b>${signed(cost.gross_pnl)}</b></div>
          <div class="web-mini"><small>Recorded costs</small><b>${inr(cost.total_costs)}</b></div>
          <div class="web-mini"><small>Net estimate</small><b class="${pnlCls(cost.net_pnl)}">${signed(cost.net_pnl)}</b></div>
          <div class="web-mini"><small>Cost / session</small><b>${inr(cost.cost_per_session)}</b></div></div>
          <p class="fine">${esc(cost.note || "From recorded fill/cost fields only.")}</p>`
        : `<p class="empty">${esc(cost.reason || "Cost lab needs recorded fill prices and charges for this strategy. Gross figures above exclude brokerage, taxes and slippage.")}</p>`}
      <h3>Full statistics</h3>
      <div class="web-table-wrap"><table class="web-table" style="min-width:520px"><tbody>
        ${kpis.map(k => `<tr><th style="width:45%">${esc(k[0])}</th><td class="${k[2]}">${esc(k[1])}</td></tr>`).join("")}
        <tr><th>Basis</th><td>${esc(s.basis || "Gross, before charges")}</td></tr>
        <tr><th>Period</th><td>${esc((s.period || {}).from || "—")} to ${esc((s.period || {}).to || "—")}</td></tr>
      </tbody></table></div>
      <p class="fine">Past performance does not guarantee future results. Figures are ${esc((s.basis || "gross, before charges").toLowerCase())} unless stated otherwise.</p>`;
  }

  function bindDetailPanel() {
    const panel = $("detailPanel"); if (!panel) return;
    panel.querySelectorAll("[data-symbol]").forEach(b => b.onclick = () => openPositionDrawer(b.dataset.symbol));
    panel.querySelectorAll("[data-settings]").forEach(b => b.onclick = () => showSettings(b.dataset.settings));
    panel.querySelectorAll("[data-disabled-reason]").forEach(b => b.onclick = () => showDisabledNote(b.dataset.disabledReason));
    panel.querySelectorAll("[data-download]").forEach(b => b.onclick = () => doDownload(b.dataset.download, b));
    panel.querySelectorAll("[data-goto-reports]").forEach(b => b.onclick = () => showTab("reports"));
    panel.querySelectorAll("[data-note-delete]").forEach(b => b.onclick = async () => {
      if (!confirm("Delete this note?")) return;
      try {
        await window.StratexaCustomer.deleteStrategyNote(detailKey, b.dataset.noteDelete);
        detailData = await window.StratexaCustomer.strategyDetail(detailKey); renderDetail();
      } catch (err) { alert(err.message || "Could not delete note."); }
    });
    const form = $("noteForm");
    if (form) form.onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(form), msg = $("noteMsg");
      if (!window.StratexaCustomer.addStrategyNote) {
        msg.textContent = "Notes service is not available yet."; msg.className = "msg show err"; return;
      }
      try {
        await window.StratexaCustomer.addStrategyNote(detailKey, String(fd.get("title") || ""), String(fd.get("body") || ""));
        detailData = await window.StratexaCustomer.strategyDetail(detailKey); renderDetail();
      } catch (err) { msg.textContent = err.message || "Could not save note."; msg.className = "msg show err"; }
    };
  }

  /* ---------- position drawer ---------- */
  function openPositionDrawer(symbol) {
    const d = detailData, x = normStrategy(d.strategy || {}), snap = snapOf(x);
    const allPos = [...asArr(pick(d, ["positions", "open_positions", "open_legs"]) || snap.positions), ...asArr(pick(d, ["closed_positions", "closed_legs"]) || snap.closed_positions)]
      .filter(r => (r.instrument || r.symbol || r.tsym) === symbol);
    const orders = asArr(pick(d, ["orders", "order_book"]) || snap.orders).filter(o => (o.instrument || o.symbol || o.tsym) === symbol);
    const derived = orders.length ? orders : allPos.flatMap(r => {
      const out = [];
      if (r.entry_price != null) out.push({ time: r.entry_time || "", condition: "ENTRY", side: r.side, qty: r.qty, price: r.entry_price });
      if (r.exit_price != null) out.push({ time: r.exit_time || "", condition: "EXIT", side: /buy/i.test(r.side || "") ? "SELL" : "BUY", qty: r.qty, price: r.exit_price });
      return out;
    });
    let net = 0, boughtQty = 0, boughtAmt = 0, soldQty = 0, soldAmt = 0;
    const rows = derived.map(o => {
      const qty = Math.abs(num(o.qty) || 0), price = num(o.price) || 0, buy = /buy/i.test(o.side || "");
      net += buy ? qty : -qty;
      if (buy) { boughtQty += qty; boughtAmt += qty * price; } else { soldQty += qty; soldAmt += qty * price; }
      return { ...o, qty, price, amount: qty * price, netAfter: net };
    });
    if (!rows.length && allPos.length) {
      net = allPos.reduce((a, r) => a + (/sell/i.test(r.side || "") ? -1 : 1) * Math.abs(num(r.qty) || 0), 0);
    }
    const candles = (d.candles && d.candles[symbol]) || (snap.candles && snap.candles[symbol]) || [];
    const chart = candleChart(candles, rows);
    closeDrawer();
    const wrap = document.createElement("div");
    wrap.id = "positionDrawerWrap";
    wrap.innerHTML = `<div class="web-drawer-backdrop" data-close-drawer></div>
      <aside class="web-drawer" role="dialog" aria-modal="true" aria-label="${esc(symbol)} position">
        <div class="web-drawer-head"><div>
          <small>${esc(x.name)} · ${esc(sectionLabel[x.section] || "")}</small>
          <h2>${esc(symbol)}</h2><span style="color:var(--mut)">Live Running · ${esc(sectionLabel[x.section] || "Subscribed")}</span></div>
          <button class="web-close" type="button" data-close-drawer aria-label="Close">×</button></div>
        <div class="web-drawer-kpis">
          <div><small>Net position</small><b>${esc(net)}</b><span>${net === 0 ? "flat" : net > 0 ? "long" : "short"}</span></div>
          <div><small>Sold</small><b>${esc(soldQty)}</b><span>${soldQty ? "avg " + (soldAmt / soldQty).toFixed(2) : "—"}</span></div>
          <div><small>Bought</small><b>${esc(boughtQty)}</b><span>${boughtQty ? "avg " + (boughtAmt / boughtQty).toFixed(2) : "—"}</span></div>
          <div><small>Orders</small><b>${esc(rows.length)}</b><span>${rows.length ? esc(fmtTimeIST(rows[0].time || rows[0].timestamp)) + " – " + esc(fmtTimeIST(rows[rows.length - 1].time || rows[rows.length - 1].timestamp)) : "none recorded"}</span></div>
        </div>
        ${rows.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:640px"><thead><tr>
          <th>Time</th><th>Condition</th><th>Side</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Amount</th><th class="num">Net after</th></tr></thead><tbody>
          ${rows.map(o => `<tr><td>${esc(fmtIST(o.time || o.timestamp))}</td>
            <td><span class="web-tag">${esc(o.condition || o.event || "ORDER")}</span></td>
            <td class="${/buy/i.test(o.side || "") ? "pos" : "neg"}"><b>${esc(String(o.side || "—").toUpperCase())}</b></td>
            <td class="num">${esc(o.qty)}</td><td class="num">${esc(o.price)}</td>
            <td class="num">${inr(o.amount)}</td><td class="num">${o.netAfter > 0 ? "+" : ""}${esc(o.netAfter)}</td></tr>`).join("")}
          </tbody></table></div>` : `<p class="empty">No orders for this symbol are recorded yet.</p>`}
        <h3 style="font-family:Outfit,sans-serif;margin:24px 0 8px">Price chart</h3>
        ${chart || `<p class="empty">Candlestick chart unavailable — recorded market candles for this symbol are not synced yet. Orders above are shown exactly as recorded; no chart is estimated.</p>`}
        <p class="fine">Read-only on this deployment · All times IST (Asia/Kolkata)</p>
      </aside>`;
    document.body.appendChild(wrap);
    wrap.querySelectorAll("[data-close-drawer]").forEach(el => el.onclick = closeDrawer);
    document.addEventListener("keydown", drawerEsc);
  }
  function drawerEsc(e) { if (e.key === "Escape") closeDrawer(); }
  function closeDrawer() {
    const w = $("positionDrawerWrap"); if (w) w.remove();
    document.removeEventListener("keydown", drawerEsc);
  }

  /* ---------- settings & square-off ---------- */
  async function showSettings(key) {
    const modal = $("settingsModal");
    modal.innerHTML = "<p class='empty'>Loading settings…</p>"; modal.showModal();
    try {
      const d = await window.StratexaCustomer.strategySettings(key);
      const fields = (d.schema || []).map(f => {
        const v = d.settings[f.key] ?? "";
        const style = "width:100%;padding:13px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--tx)";
        if (f.type === "boolean") return `<label>${esc(f.label || f.key)}</label><select name="${esc(f.key)}" data-type="boolean" style="${style}"><option value="true" ${v === true ? "selected" : ""}>Enabled</option><option value="false" ${v !== true ? "selected" : ""}>Disabled</option></select>`;
        if (f.type === "select") return `<label>${esc(f.label || f.key)}</label><select name="${esc(f.key)}" style="${style}">${(f.options || []).map(o => `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
        return `<label>${esc(f.label || f.key)}${f.min !== undefined ? ` <span class="fine">(${f.min}–${f.max})</span>` : ""}</label>
          <input name="${esc(f.key)}" data-type="${esc(f.type || "text")}" type="${f.type === "number" ? "number" : f.type === "time" ? "time" : "text"}" value="${esc(v)}" ${f.min !== undefined ? `min="${f.min}" max="${f.max}" step="any"` : ""}>`;
      }).join("");
      modal.innerHTML = `<h2 style="font-family:Outfit,sans-serif;margin-top:0">Strategy settings</h2>
        <p class="fine">${esc(d.message || "")} Status: ${esc(humanStatus(d.settings_status || d.status || "synced"))}</p>
        <form id="settingsForm">${fields}<button class="primary" type="submit">Save settings</button>
        <button class="google" type="button" id="settingsCancel" style="margin-top:10px">Cancel</button>
        <div class="msg" id="settingsMsg"></div></form>`;
      $("settingsCancel").onclick = () => modal.close();
      $("settingsForm").onsubmit = async e => {
        e.preventDefault();
        if (!confirm("Save these settings? They will be validated, audited and synced to the bot by Stratexa — no instant live change.")) return;
        const out = {};
        new FormData(e.target).forEach((v, k) => {
          const el = e.target.elements[k];
          out[k] = el.dataset.type === "number" ? Number(v) : el.dataset.type === "boolean" ? v === "true" : v;
        });
        try {
          const r = await window.StratexaCustomer.updateStrategySettings(key, out);
          const m = $("settingsMsg"); m.textContent = r.message; m.className = "msg show ok";
          dashData = await window.StratexaCustomer.dashboard().catch(() => dashData); renderDashboard();
        } catch (err) {
          const m = $("settingsMsg"); m.textContent = err.message || "Could not save settings."; m.className = "msg show err";
        }
      };
    } catch (err) {
      modal.innerHTML = `<p class="empty">${esc(err.message || "Settings unavailable.")}</p>
        <button class="google" onclick="document.getElementById('settingsModal').close()">Close</button>`;
    }
  }
  async function squareOff(key, label) {
    if (!confirm(`Square off ${label}?`)) return;
    if (!confirm("Final confirmation: submit square-off request now?")) return;
    try {
      const r = await window.StratexaCustomer.squareOff(key);
      alert(r.message || "Square-off submitted.");
    } catch (err) {
      alert((err.message || "Square-off could not be submitted from here.") +
        "\nPlease retry, or contact Stratexa support on WhatsApp immediately if positions are open.");
    }
  }
  function bindButtons(root) {
    if (!root) return;
    root.querySelectorAll("[data-detail]").forEach(b => b.onclick = () => showDetail(b.dataset.detail));
    root.querySelectorAll("[data-settings]").forEach(b => b.onclick = () => showSettings(b.dataset.settings));
    root.querySelectorAll("[data-square]").forEach(b => b.onclick = () => squareOff(b.dataset.square, "this strategy"));
    root.querySelectorAll("[data-disabled-reason]").forEach(b => b.onclick = () => showDisabledNote(b.dataset.disabledReason));
    root.querySelectorAll("[data-download]").forEach(b => b.onclick = () => doDownload(b.dataset.download, b));
    root.querySelectorAll("[data-goto-reports]").forEach(b => b.onclick = () => showTab("reports"));
    root.querySelectorAll("[data-goto-create]").forEach(b => b.onclick = () => showTab("buy"));
    root.querySelectorAll("[data-goto-marketplace]").forEach(b => b.onclick = () => showTab("marketplace"));
    root.querySelectorAll("[data-subscribe]").forEach(b => b.onclick = () =>
      openOrderModal("marketplace", b.dataset.subscribe));
    root.querySelectorAll("[data-deploy-prebuilt]").forEach(b => b.onclick = () =>
      openOrderModal("prebuilt", b.dataset.deployPrebuilt));
  }

  /* ---------- panels, onboarding, tour ---------- */
  function showTab(tab) {
    closeDrawer();
    currentTab = tab;
    $("detailSection").classList.add("hidden");
    $("dashGrid").classList.remove("hidden");
    $("todayHead").classList.remove("hidden");
    const tabs = $("dashTabs"); if (tabs) tabs.classList.remove("hidden");
    document.querySelectorAll("[data-view]").forEach(x => {
      const on = x.dataset.view === tab;
      x.classList.toggle("active", on);
      x.setAttribute("aria-selected", on ? "true" : "false");
    });
    document.querySelectorAll("[data-dtab]").forEach(x => x.classList.toggle("active", x.dataset.dtab === tab));
    const viewTabs = ["deployed", "marketplace", "backtests"];
    /* Marketplace/Backtests are full-width focus views: no KPI row, no
       Summary rail. Create/Reports panels are already full width. */
    $("dashGrid").classList.toggle("sx-focus", tab === "marketplace" || tab === "backtests");
    if (viewTabs.includes(tab)) {
      dashView = tab;
      document.querySelectorAll("[data-dpanel]").forEach(p => p.classList.toggle("hidden", p.dataset.dpanel !== "deployed"));
      renderSections();
      if (tab === "marketplace") { loadMarketplace(); refreshOrders().then(updateOrdersStrips); }
    } else {
      document.querySelectorAll("[data-dpanel]").forEach(p => p.classList.toggle("hidden", p.dataset.dpanel !== tab));
      if (tab === "buy") { renderCreate(); loadPrebuilt(); refreshOrders().then(() => renderCreate()); }
      if (tab === "reports") refreshOrders().then(() => renderReportsProfile());
      if (tab === "desk") renderDesk();
    }
    applyHead();
    window.scrollTo({ top: 0 });
  }
  function renderList(el, items, empty) {
    if (!el) return;
    el.innerHTML = items && items.length
      ? items.map(x => `<div class="perk" style="margin-bottom:10px"><b>${esc(x.title)}</b><span>${esc(x.detail)}</span></div>`).join("")
      : `<span class="empty">${esc(empty)}</span>`;
  }
  function paymentAmount(x) {
    if (num(x.amount_paise) !== null) return x.amount_paise / 100;
    return pickNum(x, ["amount_inr", "amount", "total_inr"]);
  }
  function renderReportsProfile() {
    const d = dashData || {}, a = aggNorm();
    const payments = asArr(d.payments);
    const items = backtestItems();
    const fileCount = new Set(items.flatMap(x => asArr(x.files).map(f => f.file_id))).size;
    const unlocks = asArr(d.unlocks);
    const reportsBox = $("reportsFull");
    if (reportsBox) {
      reportsBox.innerHTML = `
        <div class="web-kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          <div class="web-kpi"><small>Backtest reports</small><b>${items.length}</b><span>${fileCount} downloadable files</span></div>
          <div class="web-kpi"><small>Payments tracked</small><b>${payments.length}</b><span>Verified by the Stratexa backend</span></div>
          <div class="web-kpi"><small>Deployed strategies</small><b>${a.strategy_count}</b><span>Live Running</span></div>
        </div>
        <div class="web-panel"><h2>Backtests &amp; reports</h2>
        ${items.length ? `<div class="web-table-wrap" style="margin-top:14px"><table class="web-table" style="min-width:720px">
          <thead><tr><th>Report</th><th>Generated</th><th class="num">Files</th></tr></thead><tbody>
          ${items.map(x => backtestRow(x, true)).join("")}
          </tbody></table></div>
          <p class="fine">Downloads use your signed-in session and are never public links. Identical report packs shared by two strategies are listed under each strategy.</p>`
          : `<p class="empty">No backtest reports are linked to your deployed strategies yet. Unlock marketplace history for ₹249 from the Live Marketplace.</p>
             <div class="sx-actions"><a class="sx-btn primary2" href="/portal.html">Browse Live Marketplace</a></div>`}
        ${unlocks.length ? `<h3 style="margin-top:26px">Unlocked marketplace history</h3>
          <div class="web-table-wrap"><table class="web-table" style="min-width:560px"><thead><tr><th>Strategy</th><th>Unlocked</th><th>Report pack</th></tr></thead>
          <tbody>${unlocks.map(x => { const sid = pick(x, ["strategy_id", "id"]); return `<tr><td>${esc(sid || pick(x, ["title", "name"]) || "Report")}</td><td>${esc(fmtIST(pick(x, ["created_at", "unlocked_at"])))}</td><td><div class="web-row-actions">${sid ? ["pdf:PDF summary", "csv:Day-wise CSV", "trades:Full Trades CSV"].map(k => { const [kind, label] = k.split(":"); return `<button class="sx-btn" type="button" data-download="${esc(window.StratexaCustomer.reportFileUrl(sid, kind))}">${label}</button>`; }).join(" ") : ""}</div></td></tr>`; }).join("")}</tbody></table></div>` : ""}
        <h3 style="margin-top:26px">Orders &amp; provisioning</h3>
        ${ordersTableHtml()}
        <h3 style="margin-top:26px">Custom strategy requests</h3>
        ${myRequestsHtml()}
        <h3 style="margin-top:26px">Payments</h3>
        ${payments.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:720px">
          <thead><tr><th>Item</th><th>Status</th><th class="num">Amount</th><th>Date</th><th class="num">Receipt</th></tr></thead><tbody>
          ${payments.map(x => `<tr><td><div class="web-strat-name">${esc({ unlock: "History unlock · ₹249",
            marketplace_subscription: "Marketplace subscription — first month",
            prebuilt_setup: "Pre-built setup — first month" }[x.purpose] ||
            pick(x, ["title", "description", "strategy_id", "purpose"]) || "Payment")}</div>
            ${x.strategy_id ? `<small>${esc(x.strategy_id)}</small>` : ""}</td>
            <td>${esc(x.status || "Recorded")}</td>
            <td class="num">${paymentAmount(x) === null ? "—" : inr(paymentAmount(x))}</td>
            <td>${esc(fmtIST(pick(x, ["created_at", "paid_at", "date"])))}</td>
            <td><div class="web-row-actions">${downloadBtn(x, "Download") || `<span class="sx-meta">On request</span>`}</div></td></tr>`).join("")}
          </tbody></table></div>`
          : `<p class="empty">No payments tracked yet. ₹249 history unlocks and subscription payments verified by the backend will appear here.</p>`}
        </div>`;
      bindButtons(reportsBox);
    }
    renderProfile(a);
  }

  function renderProfile(a) {
    const box = $("profileFull"); if (!box) return;
    a = a || aggNorm();
    const d = dashData || {}, prof = { ...(me || {}), ...(d.profile || {}) };
    const name = pick(prof, ["name", "full_name"]) || "Customer";
    const username = pick(prof, ["username"]) || "—";
    const email = pick(prof, ["email"]) || "";
    const emailPlaceholder = !!(prof.email_is_placeholder || prof.email_placeholder ||
      /placeholder|example\.|@customers\.stratexa\.in|@stratexa\.local|no-?reply/i.test(email));
    const phone = pick(prof, ["phone", "phone_number", "whatsapp"]) || "";
    const phoneStatus = prof.phone_verified === true || String(prof.phone_verification_status || "") === "verified"
      ? "Verified" : (String(prof.phone_verification_status || "") === "grandfathered"
        ? (phone ? "On file (existing customer)" : "Not added (existing customer)")
        : (phone ? "Verification pending" : "Not added"));
    const memberSince = pick(prof, ["member_since", "created_at", "joined_at", "registered_at"]);
    const plan = pick(prof, ["plan", "plan_name", "subscription_plan"]) ||
      (a.strategy_count ? "Deployed customer" : "Free account");
    const services = asArr(prof.services).map(v => typeof v === "string" ? v
      : `${v.name || v.strategy_key}${v.mode ? " (Live Running)" : ""}`);
    const initials = name.trim().split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase() || "S";
    const infoRow = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
    box.innerHTML = `
      <div class="web-panel">
        <div class="web-profile-head"><span class="web-avatar big" aria-hidden="true">${esc(initials)}</span>
          <div><h2>${esc(name)}</h2><p class="sub">@${esc(username)}${memberSince ? " · Member since " + esc(fmtDateIST(memberSince)) : ""}</p></div>
          <span class="web-tag subscribed">${esc(plan)}</span></div>
        <div class="web-two" style="margin-top:18px">
          <div><h3>Account</h3><div class="web-summary-rows">
            ${infoRow("Name", esc(name))}
            ${infoRow("Username", esc(username))}
            ${infoRow("Email", email ? esc(email) : "Not set")}
            ${infoRow("Phone (WhatsApp)", phone ? esc(phone) : "Not added")}
            ${infoRow("Phone status", esc(phoneStatus))}
            ${infoRow("Member since", memberSince ? esc(fmtDateIST(memberSince)) : "—")}
          </div>
          ${emailPlaceholder ? `<p class="web-warn">This looks like a placeholder email. Add your real email below so reports, receipts and password resets reach you.</p>` : ""}
          <form id="emailForm" class="web-note-form">
            <label for="profileEmail">${email ? "Update email" : "Add email"}</label>
            <input id="profileEmail" type="email" required placeholder="you@example.com" autocomplete="email">
            <button class="sx-btn primary2" type="submit">Save email</button>
            <div class="msg" id="emailMsg" role="status"></div>
          </form>
          ${phoneStatus !== "Verified" ? `<form id="phoneForm" class="web-note-form">
            <label for="profilePhone">Verify WhatsApp number</label>
            <input id="profilePhone" type="tel" required placeholder="+91 98765 43210" value="${esc(phone)}" autocomplete="tel">
            <button class="sx-btn" type="submit">Get verification code</button>
            <div class="msg" id="phoneFormMsg" role="status"></div>
            <div id="phoneFormCode"></div>
            <p class="fine">No OTP is sent to you — you send the code to Stratexa on WhatsApp from your number and the desk confirms it. Automated OTP is not enabled yet.</p>
          </form>` : `<p class="fine">Phone verified for purchases and account recovery.</p>`}
          </div>
          <div><h3>Strategies &amp; capital</h3><div class="web-summary-rows">
            ${infoRow("Strategies", `${a.strategy_count} (${a.bySection.subscribed} Subscribed · ${a.bySection.prebuilt} Pre-Built · ${a.bySection.own} Own Coded)`)}
            ${infoRow("Mode", "Live Running")}
            ${infoRow("Account capital (shared)", dashOr(a.capital, inr))}
            ${infoRow("Capital source", esc(a.capital_source || "Account capital") + (a.capital_as_of ? " · " + esc(fmtIST(a.capital_as_of)) : ""))}
            ${infoRow("Today P&amp;L", `<span class="${pnlCls(a.pnl)}">${dashOr(a.pnl, signed)}</span> <small>Live Running</small>`)}
            ${infoRow("Margin available / used", `${dashOr(a.margin_avail, inr)} / ${dashOr(a.margin_used, inr)}`)}
            ${infoRow("Plan / services", esc(plan) + (services.length ? "<br><small>" + esc(services.join(", ")) + "</small>" : "") + (prof.plan_note ? "<br><small>" + esc(prof.plan_note) + "</small>" : ""))}
          </div>
          <h3 style="margin-top:22px">Support</h3>
          <p class="empty" style="margin:0">Deployment, settings or square-off help — message Stratexa any time.</p>
          <div class="sx-actions">
            <a class="sx-btn primary2" href="https://wa.me/919150087233" target="_blank" rel="noopener">WhatsApp support</a>
            <a class="sx-btn" href="mailto:hello@stratexa.in">hello@stratexa.in</a>
            <button class="sx-btn" type="button" data-tour>Show me around</button>
            <button class="sx-btn" type="button" id="replayOnboarding">Replay welcome choices</button>
          </div></div>
        </div>
      </div>
      <div class="web-panel"><h2>Security</h2>
        <div class="web-two" style="margin-top:14px">
          <form id="passwordForm" class="web-note-form" style="margin-top:0">
            <label for="curPw">Current password</label>
            <input id="curPw" type="password" required autocomplete="current-password">
            <label for="newPw">New password (min. 8 characters)</label>
            <input id="newPw" type="password" required minlength="8" autocomplete="new-password">
            <button class="sx-btn primary2" type="submit">Change password</button>
            <div class="msg" id="pwMsg" role="status"></div>
            <p class="fine">Forgot your current password? Sign out and use “Forgot password?” on the sign-in screen to get a reset link by email.</p>
          </form>
          <div><h3 style="margin-top:0">Sessions</h3>
            <div id="sessionsBox"><p class="empty">Loading sessions…</p></div>
            <div class="sx-actions">
              <button class="sx-btn danger" type="button" id="logoutAllBtn">Sign out everywhere</button>
              <button class="sx-btn" type="button" id="profileSignOut">Sign out</button>
            </div>
            <p class="fine">Use a unique password. Contact hello@stratexa.in to rotate credentials or update strategy assignment.</p>
          </div>
        </div>
      </div>`;
    box.querySelectorAll("[data-tour]").forEach(b => b.onclick = openTour);
    const replay = $("replayOnboarding"); if (replay) replay.onclick = openOnboarding;
    const msg = (id, t, ok) => { const m = $(id); if (m) { m.textContent = t; m.className = "msg show " + (ok ? "ok" : "err"); } };
    $("emailForm").onsubmit = async e => {
      e.preventDefault();
      try {
        const r = await window.StratexaCustomer.updateEmail($("profileEmail").value.trim());
        msg("emailMsg", (r && r.message) || "Email saved. Check your inbox if a confirmation was sent.", true);
        dashData = await window.StratexaCustomer.dashboard().catch(() => dashData); renderReportsProfile();
      } catch (err) {
        msg("emailMsg", err.status === 404 || err.status === 501
          ? "Email update is not enabled on the backend yet — email hello@stratexa.in and the desk will update it."
          : (err.message || "Could not save email."));
      }
    };
    const phoneForm = $("phoneForm");
    if (phoneForm) phoneForm.onsubmit = async e => {
      e.preventDefault();
      try {
        const r = await window.StratexaCustomer.phoneStart($("profilePhone").value.trim());
        if (r.phone_verified) { msg("phoneFormMsg", "Phone verified.", true); await refreshPhoneStatus(); return; }
        $("phoneFormCode").innerHTML = `<div class="code" style="font-family:'JetBrains Mono',monospace;font-size:1.5rem;letter-spacing:.2em;text-align:center;padding:12px;border:1px dashed var(--line);border-radius:12px;margin:10px 0">${esc(r.code || "")}</div>
          <a class="sx-btn primary2" href="${esc(r.whatsapp_url || "#")}" target="_blank" rel="noopener">Send code via WhatsApp</a>`;
        msg("phoneFormMsg", (r.message || "Code ready.") + " Status: pending confirmation. This page updates automatically after desk confirmation.", true); startPhonePolling();
      } catch (err) { msg("phoneFormMsg", err.message || "Could not start phone verification."); }
    };
    $("passwordForm").onsubmit = async e => {
      e.preventDefault();
      try {
        const r = await window.StratexaCustomer.changePassword($("curPw").value, $("newPw").value);
        msg("pwMsg", (r && r.message) || "Password updated.", true); e.target.reset();
      } catch (err) {
        msg("pwMsg", err.status === 404 || err.status === 501
          ? "In-dashboard password change is not enabled yet — use “Forgot password?” on the sign-in screen for a reset link."
          : (err.message || "Could not change password."));
      }
    };
    const doSignOut = async () => { try { await window.StratexaCustomer.logout(); } catch {} location.reload(); };
    $("profileSignOut").onclick = doSignOut;
    $("logoutAllBtn").onclick = async () => {
      if (!confirm("Sign out on all devices?")) return;
      try { await window.StratexaCustomer.logoutAll(); location.reload(); }
      catch (err) {
        if (err.status === 404 || err.status === 501) {
          showDisabledNote("Sign-out-everywhere is not enabled yet — signing out this device only.");
          doSignOut();
        } else alert(err.message || "Could not sign out everywhere.");
      }
    };
    (async () => {
      const sb = $("sessionsBox"); if (!sb) return;
      try {
        const r = await window.StratexaCustomer.sessions();
        const rows = asArr(r.sessions || r);
        sb.innerHTML = rows.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:420px"><thead><tr><th>Device</th><th>Last active</th><th></th></tr></thead><tbody>
          ${rows.map(x => `<tr><td>${esc(x.device || x.user_agent || "Session")}${x.current ? " · this device" : ""}</td>
            <td>${esc(fmtIST(x.last_active_at || x.created_at))}</td><td>${x.current ? "" : ""}</td></tr>`).join("")}
          </tbody></table></div>` : `<p class="empty">Only this session is listed.</p>`;
      } catch {
        sb.innerHTML = `<p class="empty">Session list is not published by the backend yet. You are signed in on this device; sign out below when done on a shared computer.</p>`;
      }
    })();
  }
  function onboardingKey() { return "sxOnboarded:" + ((me && (me.email || me.username)) || "user"); }
  function maybeOnboarding() {
    try { if (localStorage.getItem(onboardingKey())) return; } catch { return; }
    if (me && me.phone_verification_required) return;
    openOnboarding();
  }
  function openOnboarding() {
    const modal = $("onboardingModal"); if (!modal || modal.open) return;
    modal.showModal();
  }
  function finishOnboarding(action) {
    try { localStorage.setItem(onboardingKey(), "1"); } catch {}
    const modal = $("onboardingModal"); if (modal && modal.open) modal.close();
    if (action === "custom") showTab("buy");
    else if (action === "backtests") showTab("backtests");
    else if (action === "explore") showTab("marketplace");
    else if (action === "tour") openTour();
    else showTab("deployed");
  }
  let tourStep = 0;
  const tourSteps = [
    ["Your deployed strategies", "The Deployed tab lists every strategy linked to your account — Subscribed, Pre-Built and Own Coded — with status, positions and today P&L. Account capital and realised/unrealised detail are in the summary and inside Manage."],
    ["Strategy detail", "Click Manage on any strategy for Positions, Statistics, Payoff, Intraday P&L, Notification Log, Backtests, Description, User Notes and Settings where provided."],
    ["Positions & charts", "Inside Positions, click a symbol to see its orders, net position and price chart where recorded market data is available."],
    ["Live P&L ticker", "The scrolling strip on top shows Stratexa strategy P&L — live during market hours, last session after close — on public pages and inside your dashboard."],
    ["Support", "Use Services in your account menu for pricing and onboarding, or the support button any time. Square Off always asks for double confirmation."]
  ];
  function openTour() {
    tourStep = 0; renderTour();
    const modal = $("tourModal"); if (modal && !modal.open) modal.showModal();
  }
  function renderTour() {
    const body = $("tourBody"); if (!body) return;
    const [title, text] = tourSteps[tourStep];
    body.innerHTML = `<small style="color:var(--mut);font-family:'JetBrains Mono',monospace">STEP ${tourStep + 1} OF ${tourSteps.length}</small>
      <h2 style="margin-top:8px">${esc(title)}</h2><p class="lead2">${esc(text)}</p>
      <div class="web-modal-actions">
        <button class="sx-btn" type="button" id="tourSkip">Skip tour</button>
        <span>${tourStep > 0 ? `<button class="sx-btn" type="button" id="tourPrev">Back</button>` : ""}
        <button class="sx-btn primary2" type="button" id="tourNext">${tourStep === tourSteps.length - 1 ? "Finish" : "Next"}</button></span>
      </div>`;
    $("tourSkip").onclick = () => $("tourModal").close();
    const prev = $("tourPrev"); if (prev) prev.onclick = () => { tourStep--; renderTour(); };
    $("tourNext").onclick = () => {
      if (tourStep === tourSteps.length - 1) { $("tourModal").close(); showTab("deployed"); }
      else { tourStep++; renderTour(); }
    };
  }

  function init() {
    window.addEventListener("sx:live-data", e => ingestLiveFeed(e.detail));
    if (window.__sxLivePayload) ingestLiveFeed(window.__sxLivePayload);
    document.querySelectorAll("[data-dtab]").forEach(b => b.onclick = () => showTab(b.dataset.dtab));
    document.querySelectorAll("[data-view]").forEach(b => b.onclick = () => showTab(b.dataset.view));
    document.querySelectorAll("[data-goto]").forEach(b => b.onclick = () => showTab(b.dataset.goto));
    const userBtn = $("userMenuBtn"), userMenu = $("userMenu");
    if (userBtn && userMenu) {
      const closeMenu = (focusBack) => {
        userMenu.classList.add("hidden"); userBtn.setAttribute("aria-expanded", "false");
        if (focusBack) userBtn.focus();
      };
      const openMenu = () => {
        userMenu.classList.remove("hidden"); userBtn.setAttribute("aria-expanded", "true");
        const first = userMenu.querySelector("[role=menuitem]"); if (first) first.focus();
      };
      userBtn.onclick = e => { e.stopPropagation(); userMenu.classList.contains("hidden") ? openMenu() : closeMenu(false); };
      userBtn.addEventListener("keydown", e => {
        if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") { e.preventDefault(); openMenu(); }
        if (e.key === "Escape") closeMenu(true);
      });
      userMenu.addEventListener("keydown", e => {
        const items = [...userMenu.querySelectorAll("[role=menuitem]")];
        const idx = items.indexOf(document.activeElement);
        if (e.key === "Escape") { e.preventDefault(); closeMenu(true); }
        if (e.key === "ArrowDown") { e.preventDefault(); (items[idx + 1] || items[0]).focus(); }
        if (e.key === "ArrowUp") { e.preventDefault(); (items[idx - 1] || items[items.length - 1]).focus(); }
        if (e.key === "Tab") closeMenu(false);
      });
      userMenu.addEventListener("click", () => closeMenu(false));
      document.addEventListener("click", e => {
        if (!userMenu.classList.contains("hidden") && !e.target.closest(".web-user-menu")) closeMenu(false);
      });
    }
    const themeBtn = $("appThemeBtn");
    if (themeBtn) themeBtn.onclick = () => {
      const t = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = t;
      try { localStorage.setItem("theme", t); } catch {}
    };
    const squareAll = $("squareAll");
    if (squareAll) squareAll.onclick = () => squareOff(null, "ALL deployed strategies");
    const logout = $("logoutBtn");
    if (logout) logout.onclick = async () => { try { await window.StratexaCustomer.logout(); } catch {} location.reload(); };
    const alertsBtn = $("alertsBtn");
    if (alertsBtn) alertsBtn.onclick = () => {
      try { localStorage.setItem("sxAlertsSeen", String(alertCount())); } catch {}
      updateAlertBadge();
      showTab("deployed");
      const card = $("alertsCard");
      if (card) setTimeout(() => {
        card.scrollIntoView({ behavior: "smooth", block: "center" });
        const panel = card.closest(".web-panel") || card;
        panel.classList.add("web-alerts-flash");
        setTimeout(() => panel.classList.remove("web-alerts-flash"), 1800);
      }, 60);
    };
    const reminder = $("reminderBanner");
    if (reminder) {
      try { if (localStorage.getItem("sxReminderDismissed")) reminder.classList.add("hidden"); } catch {}
      const close = $("reminderClose");
      if (close) close.onclick = () => {
        reminder.classList.add("hidden");
        try { localStorage.setItem("sxReminderDismissed", "1"); } catch {}
      };
    }
    document.querySelectorAll("[data-onboard]").forEach(b => b.onclick = () => finishOnboarding(b.dataset.onboard));
    document.querySelectorAll("[data-tour]").forEach(b => b.onclick = openTour);
    const replay = $("replayOnboarding");
    if (replay) replay.onclick = openOnboarding;
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  window.SXDashboard = { load, showTab, showDetail, openTour, openOnboarding, squareOff };
})();
