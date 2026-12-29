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
  function sessionInfo(asOf) {
    const d = parseTs(asOf);
    if (!d) return { head: "Today / last session", kpi: "P&L · TODAY / LAST SESSION", asOf: "sync pending" };
    const today = istDateKey(d) === istDateKey();
    return today
      ? { head: `Today · ${fmtDateIST(d)}`, kpi: "P&L · TODAY", asOf: fmtIST(d) }
      : { head: `Last session · ${fmtDateIST(d)}`, kpi: `P&L · LAST SESSION · ${fmtDateIST(d).toUpperCase()}`, asOf: fmtIST(d) };
  }
  const sectionLabel = { subscribed: "Subscribed", prebuilt: "Pre-Built", own: "Own Coded" };
  const sectionOrder = ["subscribed", "prebuilt", "own"];

  let me = null, dashData = null, dashView = "deployed", currentTab = "deployed";
  const TAB_HEADS = {
    deployed: ["Dashboard", "Your deployed strategies, account summary and reports."],
    marketplace: ["Dashboard", "Your deployed strategies, account summary and reports."],
    backtests: ["Dashboard", "Your deployed strategies, account summary and reports."],
    buy: ["Create / Custom", "Automate your own strategy, or start from a proven Stratexa template."],
    reports: ["Reports & Payments", "Payments and unlocked history tied to this account."],
    services: ["Services", "Onboarding, Pro Care and support — one clear price, no surprises."],
    profile: ["Profile & Security", "Your account, phone verification and dashboard tour."]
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

  async function load() {
    me = await window.StratexaCustomer.me();
    $("authView").classList.add("hidden");
    const mainHeader = $("main-header"); if (mainHeader) mainHeader.classList.add("hidden");
    $("dashView").classList.remove("hidden");
    document.body.classList.add("sx-app");
    if (window.__sxMaybeResume && window.__sxMaybeResume(me)) return me;
    const needsPhone = !!me.phone_verification_required;
    $("phoneVerify").classList.toggle("hidden", !needsPhone);
    $("dashGrid").classList.toggle("hidden", needsPhone);
    if (needsPhone && me.phone) $("verifyPhone").value = me.phone;
    dashData = await window.StratexaCustomer.dashboard().catch(() => ({}));
    await enrichDashData();
    const prof0 = (dashData && dashData.profile) || {};
    const displayName = me.name || prof0.name || me.username || me.email || "Signed in";
    $("dashUser").textContent = displayName;
    const av = $("dashAvatar");
    if (av) av.textContent = displayName.trim().split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase() || "S";
    renderDashboard();
    renderReportsProfile();
    maybeOnboarding();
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
      const modal = document.querySelector("dialog[open]");
      if (modal) return;
      try {
        const fresh = await window.StratexaCustomer.dashboard();
        const keepReports = dashData && dashData.reportEntries;
        dashData = fresh;
        if (keepReports) dashData.reportEntries = keepReports;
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
    const line=pts.map((v,i)=>`${i?"L":"M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
    const area=`${line} L${X(pts.length-1).toFixed(1)},${Y(0).toFixed(1)} L${X(0).toFixed(1)},${Y(0).toFixed(1)} Z`;
    const tone=pts[pts.length-1]>=0?"pos":"neg";
    return `<svg class="web-spark ${tone} ${cls||""}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Intraday P&L trend, ${pts.length} recorded points"><path class="spark-area" d="${area}"/><path class="spark-line" d="${line}"/><circle cx="${X(pts.length-1).toFixed(1)}" cy="${Y(pts[pts.length-1]).toFixed(1)}" r="2.4"/></svg>`;
  }
  const kpiIcon = kind => `<span class="web-kpi-icon ${kind}" aria-hidden="true">${{
    capital:'<svg viewBox="0 0 24 24"><path d="M4 7h16v10H4z"/><path d="M4 10h16M8 15h3"/></svg>',
    pnl:'<svg viewBox="0 0 24 24"><path d="M4 17l5-6 4 3 7-8"/><path d="M15 6h5v5"/></svg>',
    margin:'<svg viewBox="0 0 24 24"><path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>',
    positions:'<svg viewBox="0 0 24 24"><path d="M5 20V10M12 20V4M19 20v-7"/></svg>'}[kind]||""}</span>`;

  function renderDashboard() {
    const a = aggNorm(), list = a.list;
    const sess = sessionInfo(a.as_of);
    if (a.pnl_pct === null && a.pnl !== null && a.capital) a.pnl_pct = 100 * a.pnl / a.capital;
    const syncTxt = a.sync_status ? String(a.sync_status) : (a.as_of ? "Synced" : "Sync pending");
    const head = TAB_HEADS[currentTab] || TAB_HEADS.deployed;
    $("todayHead").innerHTML = `<div class="web-pagehead"><div><h1>${esc(head[0])}</h1>
      <p>${esc(head[1])}</p></div>
      <div class="web-session"><b>${esc(sess.head)}</b><br>${a.execution_mode ? esc(a.execution_mode) + " · " : ""}as of ${esc(sess.asOf)} · ${esc(syncTxt)}</div></div>`;
    $("kpiRow").innerHTML = `
      <div class="web-kpi accent-capital"><div class="web-kpi-top"><small>Account capital</small>${kpiIcon("capital")}</div><b>${dashOr(a.capital, inr)}</b>
        <span class="web-kpi-sub">${esc(a.capital_source || "Shared across live strategies")}</span></div>
      <div class="web-kpi accent-pnl"><div class="web-kpi-top"><small>${esc(sess.kpi)}</small>${kpiIcon("pnl")}</div>
        <div class="web-kpi-pnl"><b class="${pnlCls(a.pnl)}">${a.pnl === null ? "Sync pending" : signed(a.pnl)}</b>${sparkline(a.spark,"kpi-spark")}</div>
        <span class="web-kpi-sub"><span class="${pnlCls(a.pnl_pct)}">${pct(a.pnl_pct)}</span> · Live <b class="${pnlCls(a.live_pnl)}">${dashOr(a.live_pnl, signed)}</b> · Paper <b class="${pnlCls(a.paper_pnl)}">${dashOr(a.paper_pnl, signed)}</b></span></div>
      <div class="web-kpi accent-margin"><div class="web-kpi-top"><small>Margin available</small>${kpiIcon("margin")}</div>
        <b>${dashOr(a.margin_avail, inr)}</b>
        <span class="web-kpi-sub">${a.margin_avail === null ? "Live margin unavailable" : a.peak_margin !== null ? "Peak today " + inr(a.peak_margin) : "Available to deploy"}</span></div>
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
    const mode = x.mode === "LIVE" ? "Live" : "Paper";
    const real = realisedOf(x), unreal = unrealisedOf(x);
    const spark = x.intraday_spark || snapOf(x).intraday_spark || snapOf(x).mtm_series || snapOf(x).intraday_series;
    return `<tr class="web-strat-row mode-${mode.toLowerCase()}">
      <td data-label="Strategy"><div class="web-strat-name">${esc(x.name)}
        <small><span class="web-mode ${mode.toLowerCase()}">${esc(mode)}</span>${x.deploy_date ? " · since " + esc(fmtDateIST(x.deploy_date)) : ""}</small></div></td>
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
    if (dashView === "marketplace") { box.innerHTML = marketplaceHtml(); bindButtons(box); return; }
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

  function marketplaceHtml() {
    return `<div class="web-panel-head"><div><h2>Marketplace</h2>
      <p class="sub">Subscribe to a proven strategy, deploy a pre-built template, or automate your own rules.</p></div></div>
      <div class="web-cards" style="margin-top:16px">
        <div class="web-card"><span class="web-tag subscribed">Subscribed</span><h3>Live Marketplace</h3>
          <p>Monthly-license strategies with live P&amp;L, current-month results free and full history unlock for ₹99.</p>
          <div class="sx-actions"><a class="sx-btn primary2" href="/portal.html">Browse marketplace</a></div></div>
        <div class="web-card"><span class="web-tag prebuilt">Pre-Built</span><h3>Pre-built templates</h3>
          <p>One-time setup templates, deployed on your broker with Pro Care VPS, static IP and maintenance included.</p>
          <div class="sx-actions"><a class="sx-btn primary2" href="/strategies.html">View pre-built</a></div></div>
        <div class="web-card"><span class="web-tag own">Own Coded</span><h3>Automate my strategy</h3>
          <p>Bring your own rules. Book a consultation, get a fixed quote, paper-test, then deploy with full code ownership.</p>
          <div class="sx-actions"><a class="sx-btn primary2" href="/index.html#consultation">Book consultation</a></div></div>
      </div>
      <p class="fine">First month = subscription/setup + ₹999 one-time onboarding + ₹1,499 Pro Care (VPS, static IP &amp; maintenance included). Recurring = subscription + ₹1,499 Pro Care. Provisioning is desk-assisted today; your deployed strategy appears here once linked.</p>`;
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
    return `<div class="web-panel-head"><div><h2>Backtests &amp; reports</h2>
      <p class="sub">Backtest reports for your deployed strategies, plus any full-history unlocks on this account. Downloads use your signed-in session.</p></div></div>
      ${items.length ? `<div class="web-table-wrap" style="margin-top:16px"><table class="web-table" style="min-width:720px">
        <thead><tr><th>Report</th><th>Generated</th><th class="num">Files</th></tr></thead>
        <tbody>${items.map(x => backtestRow(x, true)).join("")}</tbody></table></div>`
        : `<div class="web-empty" style="margin-top:16px">No backtest reports are linked to your deployed strategies yet. Unlock full marketplace history for ₹99 from the Live Marketplace after sign-in and phone verification.</div>
           <div class="sx-actions"><a class="sx-btn primary2" href="/portal.html">Browse Live Marketplace</a></div>`}
      ${unlocks.length ? `<h3 style="margin-top:26px">Unlocked marketplace history</h3>
        <div class="web-table-wrap"><table class="web-table" style="min-width:560px"><thead><tr><th>Strategy</th><th>Unlocked</th></tr></thead>
        <tbody>${unlocks.map(x => `<tr><td>${esc(pick(x, ["strategy_id", "title", "name"]) || "Report")}</td>
          <td>${esc(fmtIST(pick(x, ["created_at", "unlocked_at"])))}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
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
          <span>${esc(x.mode === "LIVE" ? "Live" : "Paper")}</span>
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
        ["Execution", x.mode === "LIVE" ? "Live" : "Paper"], ["Status", x.status || "Deployed"],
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
        <p>Detailed risk and history — worst day/month, max drawdown, consecutive losses, equity and drawdown curves — unlock for ₹99 after sign-in and phone verification. Basic summary stays free.</p>
        ${cm ? `<p><b>Current month ${esc(cm.ym || "")}:</b> <span class="${pnlCls(cm.pnl)}">${signed(cm.pnl)}</span>${cm.days ? ` · ${esc(cm.days)} sessions` : ""}</p>` : ""}
        ${s.basic ? `<p>${s.basic.sessions ? esc(s.basic.sessions) + " sessions" : ""}${s.basic.period ? ` · ${esc(s.basic.period.from || "")} to ${esc(s.basic.period.to || "")}` : ""}</p>` : ""}
        <a class="sx-btn primary2" href="/portal.html${s.report_strategy_id ? "?strategy=" + encodeURIComponent(s.report_strategy_id) : ""}">Unlock full history · ₹99</a></div>`;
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
          <h2>${esc(symbol)}</h2><span style="color:var(--mut)">${esc(x.mode === "LIVE" ? "Live" : "Paper")} · ${esc(sectionLabel[x.section] || "Subscribed")}</span></div>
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
    if (viewTabs.includes(tab)) {
      dashView = tab;
      document.querySelectorAll("[data-dpanel]").forEach(p => p.classList.toggle("hidden", p.dataset.dpanel !== "deployed"));
      renderSections();
    } else {
      document.querySelectorAll("[data-dpanel]").forEach(p => p.classList.toggle("hidden", p.dataset.dpanel !== tab));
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
          <div class="web-kpi"><small>Deployed strategies</small><b>${a.strategy_count}</b><span>${a.live_count} live · ${a.paper_count} paper</span></div>
        </div>
        <div class="web-panel"><h2>Backtests &amp; reports</h2>
        ${items.length ? `<div class="web-table-wrap" style="margin-top:14px"><table class="web-table" style="min-width:720px">
          <thead><tr><th>Report</th><th>Generated</th><th class="num">Files</th></tr></thead><tbody>
          ${items.map(x => backtestRow(x, true)).join("")}
          </tbody></table></div>
          <p class="fine">Downloads use your signed-in session and are never public links. Identical report packs shared by two strategies are listed under each strategy.</p>`
          : `<p class="empty">No backtest reports are linked to your deployed strategies yet. Unlock marketplace history for ₹99 from the Live Marketplace.</p>
             <div class="sx-actions"><a class="sx-btn primary2" href="/portal.html">Browse Live Marketplace</a></div>`}
        ${unlocks.length ? `<h3 style="margin-top:26px">Unlocked marketplace history</h3>
          <div class="web-table-wrap"><table class="web-table" style="min-width:560px"><thead><tr><th>Strategy</th><th>Unlocked</th></tr></thead>
          <tbody>${unlocks.map(x => `<tr><td>${esc(pick(x, ["strategy_id", "title", "name"]) || "Report")}</td>
            <td>${esc(fmtIST(pick(x, ["created_at", "unlocked_at"])))}</td></tr>`).join("")}</tbody></table></div>` : ""}
        <h3 style="margin-top:26px">Payments</h3>
        ${payments.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:720px">
          <thead><tr><th>Item</th><th>Status</th><th class="num">Amount</th><th>Date</th><th class="num">Receipt</th></tr></thead><tbody>
          ${payments.map(x => `<tr><td><div class="web-strat-name">${esc(pick(x, ["title", "description", "strategy_id", "purpose"]) || "Payment")}</div></td>
            <td>${esc(x.status || "Recorded")}</td>
            <td class="num">${paymentAmount(x) === null ? "—" : inr(paymentAmount(x))}</td>
            <td>${esc(fmtIST(pick(x, ["created_at", "paid_at", "date"])))}</td>
            <td><div class="web-row-actions">${downloadBtn(x, "Download") || `<span class="sx-meta">On request</span>`}</div></td></tr>`).join("")}
          </tbody></table></div>`
          : `<p class="empty">No payments tracked yet. ₹99 history unlocks and subscription payments verified by the backend will appear here.</p>`}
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
      : `${v.name || v.strategy_key}${v.mode ? " (" + (v.mode === "LIVE" ? "Live" : "Paper") + ")" : ""}`);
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
            ${infoRow("Live / Paper", `${a.live_count} / ${a.paper_count}`)}
            ${infoRow("Account capital (shared)", dashOr(a.capital, inr))}
            ${infoRow("Capital source", esc(a.capital_source || "Account capital") + (a.capital_as_of ? " · " + esc(fmtIST(a.capital_as_of)) : ""))}
            ${infoRow("Today P&amp;L", `<span class="${pnlCls(a.pnl)}">${dashOr(a.pnl, signed)}</span> <small>Live ${dashOr(a.live_pnl, signed)} · Paper ${dashOr(a.paper_pnl, signed)}</small>`)}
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
        if (r.phone_verified) { msg("phoneFormMsg", "Phone verified.", true); return; }
        $("phoneFormCode").innerHTML = `<div class="code" style="font-family:'JetBrains Mono',monospace;font-size:1.5rem;letter-spacing:.2em;text-align:center;padding:12px;border:1px dashed var(--line);border-radius:12px;margin:10px 0">${esc(r.code || "")}</div>
          <a class="sx-btn primary2" href="${esc(r.whatsapp_url || "#")}" target="_blank" rel="noopener">Send code via WhatsApp</a>`;
        msg("phoneFormMsg", (r.message || "Code ready.") + " Status: pending confirmation.", true);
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
