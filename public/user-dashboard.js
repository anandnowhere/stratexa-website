/* Stratexa adapted user dashboard.
   Same clean web layout for every customer; only their assigned data differs.
   All figures come from the authenticated backend snapshot/report APIs.
   Missing data renders an honest unavailable/locked state — never invented. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = v => (v === null || v === undefined || v === "" || !isFinite(Number(v)) ? null : Number(v));
  const inr = v => { const n = num(v); return n === null ? "—" : (n < 0 ? "−₹" : "₹") + Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 2 }); };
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
  const capitalOf = x => pickNum(x, ["capital_inr", "capital", "deployed_capital_inr", "capital_deployed_inr"]) ?? pickNum(snapOf(x), ["capital_inr", "capital"]);
  const pnlOf = x => pickNum(x, ["pnl_inr", "today_pnl_inr", "session_pnl_inr", "pnl"]) ?? pickNum(snapOf(x), ["pnl_inr", "today_pnl_inr", "session_pnl_inr", "pnl"]);
  const realisedOf = x => pickNum(x, ["realised_pnl_inr", "realized_pnl_inr", "realised_inr", "realized_inr"]) ?? pickNum(snapOf(x), ["realised_pnl_inr", "realized_pnl_inr", "realised_inr", "realized_inr"]);
  const unrealisedOf = x => pickNum(x, ["unrealised_pnl_inr", "unrealized_pnl_inr", "unrealised_inr", "unrealized_inr", "mtm_inr"]) ?? pickNum(snapOf(x), ["unrealised_pnl_inr", "unrealized_pnl_inr", "unrealised_inr", "unrealized_inr", "mtm_inr"]);
  const marginAvailOf = x => pickNum(x, ["margin_available_inr", "available_margin_inr", "margin_available", "available_margin", "funds_available_inr"]) ?? pickNum(snapOf(x), ["margin_available_inr", "available_margin_inr", "margin_available", "available_margin"]);
  const marginUsedOf = x => pickNum(x, ["margin_used_inr", "used_margin_inr", "margin_used", "used_margin", "margin_blocked_inr"]) ?? pickNum(snapOf(x), ["margin_used_inr", "used_margin_inr", "margin_used", "used_margin"]);
  const posValueOf = x => pickNum(x, ["position_value_inr", "positions_value_inr"]) ?? pickNum(snapOf(x), ["position_value_inr", "positions_value_inr"]);
  const capitalSourceOf = x => pick(x, ["capital_source", "capital_basis"]) || pick(snapOf(x), ["capital_source", "capital_basis"]);
  const capitalAsOfOf = x => pick(x, ["capital_as_of", "capital_updated_at"]) || pick(snapOf(x), ["capital_as_of", "capital_updated_at"]);
  const syncStatusOf = x => pick(x, ["sync_status", "sync_state", "data_status"]) || pick(snapOf(x), ["sync_status", "sync_state", "data_status"]);
  const asOfOf = x => pick(x, ["as_of", "synced_at", "last_sync_at", "snapshot_at", "updated_at"]) || pick(snapOf(x), ["as_of", "synced_at", "last_sync_at", "snapshot_at", "updated_at"]);
  function normStrategy(x) {
    if (!x || x._norm) return x;
    return { ...x, _norm: true,
      strategy_key: pick(x, ["strategy_key", "key", "id", "sid"]) || pick(snapOf(x), ["sid"]) || "",
      name: pick(x, ["name", "title", "strategy_name"]) || "Strategy",
      section: sectionOf(x), mode: modeOf(x),
      status: pick(x, ["status", "state"]) || "Deployed",
      capital_inr: capitalOf(x), pnl_inr: pnlOf(x),
      settings_enabled: !!(x.settings_enabled ?? x.settings_available ?? snapOf(x).settings_enabled),
      description: pick(x, ["description", "summary"]) || pick(snapOf(x), ["description"]) };
  }
  function downloadBtn(item, label) {
    const url = pick(item, ["download_url", "file_url", "report_url", "invoice_url", "receipt_url", "url"]);
    const sid = pick(item, ["strategy_id", "report_strategy_id"]);
    const kind = pick(item, ["kind", "file_kind", "format"]) || "report";
    if (url) return `<button class="sx-btn" type="button" data-download="${esc(url)}">${esc(label || "Download")}</button>`;
    if (sid && window.StratexaCustomer && window.StratexaCustomer.reportFileUrl)
      return `<button class="sx-btn" type="button" data-download="${esc(window.StratexaCustomer.reportFileUrl(sid, kind))}">${esc(label || "Download report")}</button>`;
    return "";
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

  let me = null, dashData = null, dashView = "deployed";
  const sectionOn = { subscribed: true, prebuilt: true, own: true };
  let detailData = null, detailKey = null, detailTab = "positions";

  function strategies() { return asArr(dashData && dashData.strategies).map(normStrategy); }
  function alertCount() {
    return strategies().reduce((a, x) => a + (((snapOf(x).alerts) || []).length), 0);
  }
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
    const prof0 = (dashData && dashData.profile) || {};
    const displayName = me.name || prof0.name || me.username || me.email || "Signed in";
    $("dashUser").textContent = displayName;
    const av = $("dashAvatar");
    if (av) av.textContent = displayName.trim().split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase() || "S";
    renderDashboard();
    renderReportsProfile();
    maybeOnboarding();
    return me;
  }

  function aggNorm() {
    const d = dashData || {}, agg = d.aggregate || {}, list = strategies();
    const sum = (fn, filt) => { const v = list.filter(filt || (() => true)).map(fn).filter(v => v !== null && v !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
    const closedRows = list.flatMap(x => asArr(snapOf(x).closed_positions).concat(asArr(x.closed_positions)));
    const closedPnl = closedRows.map(r => num(r.pnl_inr ?? r.pnl)).filter(v => v !== null);
    return {
      raw: agg, list,
      strategy_count: pickNum(agg, ["strategy_count", "total_strategies"]) ?? list.length,
      live_count: pickNum(agg, ["live_count"]) ?? list.filter(x => x.mode === "LIVE").length,
      paper_count: pickNum(agg, ["paper_count"]) ?? list.filter(x => x.mode !== "LIVE").length,
      bySection: Object.fromEntries(sectionOrder.map(k => [k, list.filter(x => x.section === k).length])),
      capital: pickNum(agg, ["capital_inr", "capital", "deployed_capital_inr", "total_capital_inr", "capital_deployed"]) ?? sum(x => x.capital_inr),
      capital_source: pick(agg, ["capital_source", "capital_basis"]),
      capital_as_of: pick(agg, ["capital_as_of", "capital_updated_at"]),
      margin_avail: pickNum(agg, ["margin_available_inr", "available_margin_inr", "margin_available", "available_margin", "funds_available_inr"]) ?? sum(x => marginAvailOf(x)),
      margin_used: pickNum(agg, ["margin_used_inr", "used_margin_inr", "margin_used", "used_margin", "margin_blocked_inr"]) ?? sum(x => marginUsedOf(x)),
      position_value: pickNum(agg, ["position_value_inr", "positions_value_inr"]) ?? sum(x => posValueOf(x)),
      open_positions: pickNum(agg, ["open_positions", "open_count"]) ?? sum(x => num(snapOf(x).open_positions) ?? asArr(snapOf(x).positions).length),
      closed_positions: pickNum(agg, ["closed_positions", "closed_count"]) ?? (closedRows.length || null),
      pnl: pickNum(agg, ["known_pnl_inr", "today_pnl_inr", "pnl_inr", "session_pnl_inr", "pnl"]) ?? sum(x => x.pnl_inr),
      pnl_pct: pickNum(agg, ["pnl_pct", "today_pnl_pct"]),
      live_pnl: pickNum(agg, ["live_pnl_inr", "today_live_pnl_inr", "live_today_pnl_inr"]) ?? sum(x => x.pnl_inr, x => x.mode === "LIVE"),
      paper_pnl: pickNum(agg, ["paper_pnl_inr", "today_paper_pnl_inr", "paper_today_pnl_inr"]) ?? sum(x => x.pnl_inr, x => x.mode !== "LIVE"),
      realised: pickNum(agg, ["realised_pnl_inr", "realized_pnl_inr", "realised_inr", "realized_inr"]) ?? sum(x => realisedOf(x)),
      unrealised: pickNum(agg, ["unrealised_pnl_inr", "unrealized_pnl_inr", "unrealised_inr", "unrealized_inr", "mtm_inr"]) ?? sum(x => unrealisedOf(x)),
      wins: pickNum(agg, ["win_count", "wins", "winning_trades", "win_trades"]) ?? (closedPnl.length ? closedPnl.filter(v => v > 0).length : null),
      losses: pickNum(agg, ["loss_count", "losses", "losing_trades", "loss_trades"]) ?? (closedPnl.length ? closedPnl.filter(v => v < 0).length : null),
      as_of: pick(agg, ["as_of", "synced_at", "last_sync_at", "snapshot_at", "updated_at"]),
      sync_status: pick(agg, ["sync_status", "sync_state", "data_status"]),
      execution_mode: pick(agg, ["execution_mode", "mode"]),
      greeks: agg.greeks || null, pnl_note: agg.pnl_note || ""
    };
  }
  const dashOr = (v, fmt) => v === null || v === undefined ? "—" : fmt(v);

  function renderDashboard() {
    const a = aggNorm(), list = a.list;
    const sess = sessionInfo(a.as_of);
    if (a.pnl_pct === null && a.pnl !== null && a.capital) a.pnl_pct = 100 * a.pnl / a.capital;
    const syncTxt = a.sync_status ? String(a.sync_status) : (a.as_of ? "Synced" : "Sync pending");
    $("todayHead").innerHTML = `<div class="web-pagehead"><div><h1>Dashboard</h1>
      <p>Your deployed strategies, account summary and reports.</p></div>
      <div class="web-session"><b>${esc(sess.head)}</b><br>${a.execution_mode ? esc(a.execution_mode) + " · " : ""}as of ${esc(sess.asOf)} · ${esc(syncTxt)}</div></div>`;
    $("kpiRow").innerHTML = `
      <div class="web-kpi"><small>Deployed capital</small><b>${dashOr(a.capital, inr)}</b>
        <span>${a.strategy_count} strategies · ${a.live_count} live · ${a.paper_count} paper</span>
        <span class="web-kpi-sub">${esc(a.capital_source || "Source: strategy assignments")}${a.capital_as_of ? " · " + esc(fmtIST(a.capital_as_of)) : ""}</span></div>
      <div class="web-kpi"><small>${esc(sess.kpi)}</small>
        <b class="${pnlCls(a.pnl)}">${a.pnl === null ? "Sync pending" : signed(a.pnl)}</b>
        <span class="${pnlCls(a.pnl_pct)}">${pct(a.pnl_pct)}</span><span> · before charges</span>
        <span class="web-kpi-sub">Live <b class="${pnlCls(a.live_pnl)}">${dashOr(a.live_pnl, signed)}</b> · Paper <b class="${pnlCls(a.paper_pnl)}">${dashOr(a.paper_pnl, signed)}</b></span></div>
      <div class="web-kpi"><small>Margin</small>
        <b>${a.margin_avail === null && a.margin_used === null ? "—" : dashOr(a.margin_avail, inr)}</b>
        <span>${a.margin_avail === null && a.margin_used === null ? "Margin not published by sync yet" : "available"}</span>
        <span class="web-kpi-sub">Used ${dashOr(a.margin_used, inr)} · position value ${dashOr(a.position_value, inr)}</span></div>
      <div class="web-kpi"><small>Positions</small><b>${dashOr(a.open_positions, v => v)} open</b>
        <span>${dashOr(a.closed_positions, v => v)} closed this session</span>
        <span class="web-kpi-sub">As of ${esc(sess.asOf)} · ${esc(syncTxt)}</span></div>`;
    const row = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`;
    $("summaryCard").innerHTML = `<div class="web-summary-rows">
      ${row("Strategies", a.strategy_count)}
      ${row("Subscribed / Pre-Built / Own Coded", `${a.bySection.subscribed} / ${a.bySection.prebuilt} / ${a.bySection.own}`)}
      ${row("Live / Paper", `${a.live_count} / ${a.paper_count}`)}
      ${row("Capital deployed", dashOr(a.capital, inr))}
      ${row("Capital source", esc(a.capital_source || "Strategy assignments") + (a.capital_as_of ? `<br><small>${esc(fmtIST(a.capital_as_of))}</small>` : ""))}
      ${row("Margin available", a.margin_avail === null ? "Not published yet" : inr(a.margin_avail))}
      ${row("Margin used", a.margin_used === null ? "Not published yet" : inr(a.margin_used))}
      ${row("Position value", dashOr(a.position_value, inr))}
      ${row("Open / Closed positions", `${dashOr(a.open_positions, v => v)} / ${dashOr(a.closed_positions, v => v)}`)}
      ${row("Today P&amp;L — Live", `<span class="${pnlCls(a.live_pnl)}">${dashOr(a.live_pnl, signed)}</span>`)}
      ${row("Today P&amp;L — Paper", `<span class="${pnlCls(a.paper_pnl)}">${dashOr(a.paper_pnl, signed)}</span>`)}
      ${row("Realised", `<span class="${pnlCls(a.realised)}">${a.realised === null ? "Not published yet" : signed(a.realised)}</span>`)}
      ${row("Unrealised (MTM)", `<span class="${pnlCls(a.unrealised)}">${a.unrealised === null ? "Not published yet" : signed(a.unrealised)}</span>`)}
      ${row("Wins / Losses (closed)", a.wins === null && a.losses === null ? "Not published yet" : `${dashOr(a.wins, v => v)} / ${dashOr(a.losses, v => v)}`)}
      ${row("Sync status", esc(syncTxt))}
      ${row("As of", esc(a.as_of ? sess.asOf : "Sync pending"))}
      </div>
      <p class="fine">P&amp;L is before charges. Figures update from the latest strategy sync; anything marked “not published yet” is not estimated. ${esc(a.pnl_note)}</p>`;
    $("greeksCard").innerHTML = a.greeks
      ? `<div class="sx-greeks">${["delta", "gamma", "theta", "vega"].map(k => `<div class="sx-greek"><small>${k}</small><b>${Number(a.greeks[k] || 0).toFixed(2)}</b></div>`).join("")}</div>`
      : `<p class="empty" style="margin:0">${a.open_positions ? "Greeks unavailable — sync does not publish option Greeks yet." : "No open option positions in the latest sync."}</p>`;
    const alerts = list.flatMap(x => asArr(snapOf(x).alerts).concat(asArr(x.alerts)).map(al => ({ ...al, strategy: x.name }))).slice(0, 6);
    $("alertsCard").innerHTML = alerts.length
      ? alerts.map(al => `<div class="web-alert"><b>${esc(al.strategy)}</b><span>${esc(fmtIST(al.time || al.timestamp || ""))} ${esc(al.message || al.event || "Alert")}</span></div>`).join("")
      : `<p class="empty">No alerts recorded yet. Entry, exit and square-off alerts will appear here once event sync is linked.</p>`;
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
    const snap = snapOf(x), pnl = x.pnl_inr;
    const open = num(snap.open_positions) ?? asArr(snap.positions).length;
    const closed = num(snap.closed_positions) ?? (asArr(snap.closed_positions).length || null);
    const pp = x.capital_inr && pnl != null ? 100 * pnl / x.capital_inr : null;
    const status = x.status || "Deployed";
    const capSrc = capitalSourceOf(x), capAsOf = capitalAsOfOf(x);
    return `<tr>
      <td><div class="web-strat-name">${esc(x.name)}
        <small>${esc(x.mode === "LIVE" ? "Live" : "Paper")} · SID ${esc(snap.sid || x.strategy_key)}</small>
        <span class="web-tag ${esc(x.section)}">${esc(sectionLabel[x.section])}</span></div></td>
      <td><span class="web-status ${esc(String(status).toLowerCase())}">${esc(status)}</span>
        <div class="sx-meta" style="margin-top:4px">${esc(x.mode === "LIVE" ? "Live" : "Paper")}${syncStatusOf(x) ? " · " + esc(syncStatusOf(x)) : ""}</div></td>
      <td class="num">${x.capital_inr ? inr(x.capital_inr) : "—"}
        <div class="sx-meta">${esc(capSrc || "Assigned capital")}${capAsOf ? " · " + esc(fmtDateIST(capAsOf)) : ""}</div></td>
      <td class="num">${esc(open)}${closed !== null ? `<div class="sx-meta">${esc(closed)} closed</div>` : ""}</td>
      <td class="num ${pnlCls(pnl)}"><b>${pnl == null ? "Sync pending" : signed(pnl)}</b><div class="sx-meta">${pct(pp)}</div></td>
      <td class="num">${esc(snap.run_counter ?? snap.counter ?? snap.cycle ?? "—")}</td>
      <td class="num">${esc(snap.multiplier || 1)}×</td>
      <td><div class="web-row-actions">
        <button class="sx-btn primary2" type="button" data-detail="${esc(x.strategy_key)}">Manage</button>
        ${settingsBtn(x)}
        <button class="sx-btn danger" type="button" data-square="${esc(x.strategy_key)}">Square Off</button>
      </div></td></tr>`;
  }

  function filteredStrategies() {
    const q = (($("dashSearch") || {}).value || "").toLowerCase();
    const mode = ($("dashFilter") || {}).value || "all";
    const sort = ($("dashSort") || {}).value || "default";
    let list = strategies().filter(x => {
      const snap = snapOf(x);
      const hay = `${x.name} ${snap.sid || ""} ${x.strategy_key} ${sectionLabel[x.section]}`.toLowerCase();
      if (q && !hay.includes(q)) return false;
      if (mode === "LIVE" && x.mode !== "LIVE") return false;
      if (mode === "PAPER" && x.mode === "LIVE") return false;
      return true;
    });
    if (sort === "pnl") list.sort((a, b) => (num(b.pnl_inr) ?? -Infinity) - (num(a.pnl_inr) ?? -Infinity));
    if (sort === "capital") list.sort((a, b) => (num(b.capital_inr) || 0) - (num(a.capital_inr) || 0));
    if (sort === "name") list.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return list;
  }

  function renderSections() {
    const box = $("sections"); if (!box) return;
    if (dashView === "marketplace") { box.innerHTML = marketplaceHtml(); bindButtons(box); return; }
    if (dashView === "backtests") { box.innerHTML = backtestsHtml(); bindButtons(box); return; }
    const list = filteredStrategies();
    const groups = sectionOrder.filter(k => sectionOn[k]).map(k => {
      const rows = list.filter(x => x.section === k);
      const cap = rows.reduce((t, x) => t + (num(x.capital_inr) || 0), 0);
      const pnlVals = rows.map(x => num(x.pnl_inr)).filter(v => v !== null);
      const pnl = pnlVals.length ? pnlVals.reduce((t, v) => t + v, 0) : null;
      return `<div class="web-group">
        <div class="web-group-head"><h3>${esc(sectionLabel[k])}</h3>
          <span>${rows.length} ${rows.length === 1 ? "strategy" : "strategies"}${cap ? " · capital " + inr(cap) : ""}${pnl !== null ? ` · P&amp;L <b class="${pnlCls(pnl)}">${signed(pnl)}</b>` : ""}</span></div>
        ${rows.length ? `<div class="web-table-wrap"><table class="web-table"><thead><tr>
          <th>Strategy</th><th>Status</th><th class="num">Capital</th>
          <th class="num">Positions</th><th class="num">P&amp;L</th><th class="num">Run</th>
          <th class="num">Multiplier</th><th class="num">Actions</th></tr></thead>
          <tbody>${rows.map(stratRow).join("")}</tbody></table></div>`
          : `<div class="web-empty">No ${esc(sectionLabel[k])} strategies on this account yet.</div>`}
      </div>`;
    }).join("");
    box.innerHTML = `<div class="web-panel-head"><div><h2>Deployed strategies</h2>
      <p class="sub">Same account view for every user — only your assigned strategies are shown, grouped by type.</p></div></div>
      <div class="web-filters" role="group" aria-label="Strategy type">
        ${sectionOrder.map(k => `<button type="button" data-section-toggle="${k}" aria-pressed="${sectionOn[k]}" class="${sectionOn[k] ? "active" : ""}">${esc(sectionLabel[k])}</button>`).join("")}
      </div>
      <div class="sx-tools">
        <input id="dashSearch" type="search" placeholder="Search strategies or SID…" aria-label="Search deployed strategies" value="${esc(($("dashSearch") || {}).value || "")}">
        <select id="dashFilter" aria-label="Execution mode">
          <option value="all">All modes</option><option value="LIVE">Live</option><option value="PAPER">Paper</option></select>
        <select id="dashSort" aria-label="Sort strategies">
          <option value="default">Sort: default</option><option value="pnl">Sort: P&amp;L</option>
          <option value="capital">Sort: capital</option><option value="name">Sort: name</option></select>
      </div>
      ${groups || `<div class="web-empty">All strategy types are hidden — turn on Subscribed, Pre-Built or Own Coded above.</div>`}`;
    const modeEl = $("dashFilter"), sortEl = $("dashSort");
    if (modeEl) modeEl.value = renderSections._mode || "all";
    if (sortEl) sortEl.value = renderSections._sort || "default";
    const search = $("dashSearch");
    if (search) search.addEventListener("input", () => { const v = search.value, pos = search.selectionStart; renderSections(); const n = $("dashSearch"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } });
    if (modeEl) modeEl.onchange = () => { renderSections._mode = modeEl.value; renderSections(); };
    if (sortEl) sortEl.onchange = () => { renderSections._sort = sortEl.value; renderSections(); };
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
    const items = [...asArr(d.backtests), ...asArr(d.reports), ...asArr(d.unlocks)];
    const seen = new Set();
    return items.filter(x => {
      const k = String(pick(x, ["strategy_id", "id", "title", "name"]) || "") + "|" + String(pick(x, ["kind", "format"]) || "");
      if (seen.has(k)) return false; seen.add(k); return true;
    });
  }
  function backtestsHtml() {
    const items = backtestItems();
    return `<div class="web-panel-head"><div><h2>Backtests &amp; unlocked reports</h2>
      <p class="sub">Full history tied to this account. Current-month results are free in the Live Marketplace.</p></div></div>
      ${items.length ? `<div class="web-table-wrap" style="margin-top:16px"><table class="web-table" style="min-width:720px">
        <thead><tr><th>Strategy / Report</th><th>Status</th><th>Unlocked / Updated</th><th class="num">Action</th></tr></thead>
        <tbody>${items.map(x => `<tr><td><div class="web-strat-name">${esc(pick(x, ["title", "name", "strategy_name", "strategy_id"]) || "Report")}</div>
          ${x.detail || x.description ? `<div class="sx-meta">${esc(x.detail || x.description)}</div>` : ""}</td>
          <td>${esc(x.status || "History unlocked")}</td><td>${esc(fmtIST(pick(x, ["created_at", "unlocked_at", "updated_at"])))}</td>
          <td><div class="web-row-actions">
            ${downloadBtn(x, "Download")}
            ${x.strategy_id ? `<a class="sx-btn primary2" href="/portal.html?strategy=${encodeURIComponent(x.strategy_id)}">Open report</a>` : ""}
          </div></td></tr>`).join("")}</tbody></table></div>
        <p class="fine">Downloads are fetched with your signed-in session — links are never public.</p>`
        : `<div class="web-empty" style="margin-top:16px">No unlocked backtest reports yet. Unlock full history for ₹99 from the Live Marketplace after sign-in and phone verification.</div>
           <div class="sx-actions"><a class="sx-btn primary2" href="/portal.html">Browse Live Marketplace</a></div>`}`;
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
    box.classList.remove("hidden"); $("dashGrid").classList.add("hidden"); $("todayHead").classList.add("hidden");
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
    const counter = snap.run_counter ?? snap.counter ?? snap.cycle;
    box.innerHTML = `
      <div class="web-breadcrumb"><button type="button" data-back>Dashboard</button> ›
        <button type="button" data-back>Deployed</button> › ${esc(x.name)}</div>
      <div class="web-detail-head">
        <h1>${esc(x.name)}${counter != null ? ` <span>· counter ${esc(counter)}</span>` : ""}</h1>
        <div class="web-detail-meta">
          <span class="web-status ${esc(String(x.status || "Deployed").toLowerCase())}">${esc(x.status || "Deployed")}</span>
          <span>SID ${esc(snap.sid || x.strategy_key)}</span>
          <span>${esc(x.mode === "LIVE" ? "Live" : "Paper")}</span>
          <span>${esc(sectionLabel[x.section] || "Subscribed")}</span>
          ${snap.deployed_at ? `<span>Deployed ${esc(fmtDateIST(snap.deployed_at))}</span>` : ""}
          <span>Capital ${x.capital_inr ? inr(x.capital_inr) : "—"}${capitalSourceOf(x) ? " · " + esc(capitalSourceOf(x)) : ""}${capitalAsOfOf(x) ? " · " + esc(fmtIST(capitalAsOfOf(x))) : ""}</span>
          <span class="${pnlCls(x.pnl_inr)}"><b>${x.pnl_inr == null ? "Sync pending" : signed(x.pnl_inr)}</b></span>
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
    return `<div class="web-table-wrap"><table class="web-table" style="min-width:760px"><thead><tr>
      <th>Symbol</th><th>Side</th><th class="num">Qty</th><th class="num">Entry</th>
      <th class="num">Exit / LTP</th><th class="num">P&amp;L</th></tr></thead><tbody>
      ${rows.map(r => { const sym = r.instrument || r.symbol || r.tsym || "—"; return `<tr>
        <td><button type="button" class="symbol-link" data-symbol="${esc(sym)}">${esc(sym)}</button></td>
        <td>${esc(r.side || r.order_type || "—")}</td><td class="num">${esc(r.qty ?? r.quantity ?? "—")}</td>
        <td class="num">${esc(r.entry_price ?? r.average_price ?? "—")}</td>
        <td class="num">${esc(r.exit_price ?? r.ltp ?? r.current_ltp ?? r.current_price ?? "—")}</td>
        <td class="num ${pnlCls(r.pnl_inr ?? r.pnl)}">${inr(r.pnl_inr ?? r.pnl)}</td></tr>`; }).join("")}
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
        <div class="web-mini"><small>Open positions</small><b>${esc(snap.open_positions ?? open.length)}</b><span>Live · what this strategy is holding</span></div>
        <div class="web-mini"><small>Position value</small><b>${value == null ? "—" : inr(value)}</b><span>Value of open legs, not profit</span></div>
        <div class="web-mini"><small>Session P&amp;L</small><b class="${pnlCls(x.pnl_inr)}">${x.pnl_inr == null ? "Sync pending" : signed(x.pnl_inr)}</b><span>${esc(x.pnl_label || "Before charges")}</span></div>
        <div class="web-mini"><small>Multiplier</small><b>${esc(snap.multiplier || 1)}×</b><span>Run ${esc(snap.run_counter ?? snap.counter ?? snap.cycle ?? "—")}</span></div></div>
        ${d.greeks ? `<h3>Greeks</h3><div class="sx-greeks" style="grid-template-columns:repeat(4,1fr);margin-bottom:8px">${["delta", "gamma", "theta", "vega"].map(k => `<div class="sx-greek"><small>${k}</small><b>${esc(d.greeks[k] ?? "—")}</b></div>`).join("")}</div>`
          : `<p class="empty">Greeks unavailable — sync does not publish option Greeks for this strategy yet.</p>`}
        <div class="web-kpi-grid" style="margin-bottom:18px">
          <div class="web-mini"><small>Realised</small><b class="${pnlCls(realisedOf(x))}">${realisedOf(x) === null ? "—" : signed(realisedOf(x))}</b><span>${realisedOf(x) === null ? "Not published by sync yet" : "Closed legs, before charges"}</span></div>
          <div class="web-mini"><small>Unrealised (MTM)</small><b class="${pnlCls(unrealisedOf(x))}">${unrealisedOf(x) === null ? "—" : signed(unrealisedOf(x))}</b><span>${unrealisedOf(x) === null ? "Not published by sync yet" : "Open legs at latest LTP"}</span></div>
          <div class="web-mini"><small>Margin available</small><b>${marginAvailOf(x) === null ? "—" : inr(marginAvailOf(x))}</b><span>${marginAvailOf(x) === null ? "Not published by sync yet" : "For this strategy account"}</span></div>
          <div class="web-mini"><small>Margin used</small><b>${marginUsedOf(x) === null ? "—" : inr(marginUsedOf(x))}</b><span>${marginUsedOf(x) === null ? "Not published by sync yet" : "Blocked by open positions"}</span></div>
        </div>
        <h3>Open positions</h3>${posTable(open, "No open positions in the latest sync.")}
        <h3>Closed positions</h3>${posTable(closed, "No closed positions recorded for this session yet.")}
        <h3>Orders</h3>${orders.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:820px"><thead><tr>
          <th>Time</th><th>Symbol</th><th>Side</th><th class="num">Qty</th><th class="num">Price</th><th>Status</th><th>Condition</th></tr></thead><tbody>
          ${orders.map(o => `<tr><td>${esc(fmtIST(o.time || o.timestamp || o.created_at))}</td>
            <td>${esc(o.instrument || o.symbol || o.tsym || "—")}</td>
            <td class="${/buy/i.test(o.side || o.order_type || "") ? "pos" : "neg"}"><b>${esc(String(o.side || o.order_type || "—").toUpperCase())}</b></td>
            <td class="num">${esc(o.qty ?? o.quantity ?? "—")}</td>
            <td class="num">${esc(o.price ?? o.average_price ?? o.fill_price ?? "—")}</td>
            <td>${esc(o.status || o.order_status || "Recorded")}</td>
            <td>${esc(o.condition || o.event || o.tag || "—")}</td></tr>`).join("")}
          </tbody></table></div>` : `<p class="empty">No orders recorded for this session yet. Orders appear here once order sync is linked — nothing is estimated.</p>`}
        <p class="fine">Click a symbol for its orders and price chart where recorded market data is available. All times IST.</p>`;
    }
    if (detailTab === "statistics") return statisticsHtml();
    if (detailTab === "payoff") {
      const p = d.payoff || {};
      if (!p.available) return `<h3>Payoff</h3><p class="empty">${esc(p.reason || "Payoff is unavailable until open option legs with strike, type, quantity and entry price are synced for this strategy.")}</p>`;
      return `<h3>Expiry payoff</h3><p class="sub" style="color:var(--mut)">Owner-only view from your open legs${p.spot ? ` · spot ${esc(p.spot)}` : ""}. Before charges.</p>
        ${lineChart((p.points || []).map(pt => ({ x: pt.underlying, y: pt.pnl })), { label: "Expiry payoff", empty: "No payoff points available." })}
        ${(p.legs || []).length ? `<h3>Legs</h3><div class="web-table-wrap"><table class="web-table" style="min-width:620px"><thead><tr><th>Symbol</th><th>Side</th><th class="num">Qty</th><th class="num">Strike</th><th>Type</th><th class="num">Entry</th></tr></thead><tbody>
          ${p.legs.map(l => `<tr><td>${esc(l.symbol || "—")}</td><td>${esc(l.side || "—")}</td><td class="num">${esc(l.qty ?? "—")}</td><td class="num">${esc(l.strike ?? "—")}</td><td>${esc(l.option_type || "—")}</td><td class="num">${esc(l.entry_price ?? "—")}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
    }
    if (detailTab === "intraday") {
      const intra = d.intraday || {};
      const series = asArr(intra.series || intra.mtm_series || intra.pnl_series || intra.points || d.intraday_series || snap.intraday_series);
      const sessions = asArr(intra.sessions);
      if (!series.length && !sessions.length) return `<h3>Intraday P&amp;L</h3><p class="empty">${esc(intra.reason || "No recorded intraday MTM series is synced for this strategy yet. The curve is drawn only from recorded minute MTM — it is never estimated.")}</p>`;
      let html = `<h3>Intraday P&amp;L</h3><p style="color:var(--mut)">${esc(intra.source_label || "Recorded minute MTM (realised + unrealised)")}</p>`;
      if (series.length) html += lineChart(series.map(pt => Array.isArray(pt) ? { x: pt[0], y: pt[1] } : { x: pt.time || pt.t || pt.timestamp || "", y: pt.pnl ?? pt.mtm ?? pt.value ?? pt.pnl_inr }), { label: "Intraday MTM", smooth: true });
      if (sessions.length) html += sessions.map(s => `<h3>${esc(fmtDateIST(s.date || s.iso_date))} · <span class="${pnlCls(s.pnl)}">${signed(s.pnl)}</span></h3>
        <p style="color:var(--mut)">${esc(s.mtm_source || intra.source_label || "Reconstructed from historical market prices · minute MTM (realised + unrealised)")}</p>
        ${lineChart((s.mtm_series || []).map(pt => ({ x: Array.isArray(pt) ? pt[0] : (pt.time || pt.t || ""), y: Array.isArray(pt) ? pt[1] : (pt.pnl ?? pt.mtm ?? pt.value) })), { label: "Session MTM", smooth: true })}`).join("");
      return html;
    }
    if (detailTab === "notifications") {
      const rows = asArr(d.notifications || d.notification_log || d.alerts || snap.alerts || snap.notifications);
      return `<h3>Notification log</h3>${rows.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:620px"><thead><tr><th>Time</th><th>Event</th><th>Message</th></tr></thead><tbody>
        ${rows.map(a => `<tr><td>${esc(fmtIST(a.time || a.timestamp))}</td><td>${esc(a.event || a.type || "Alert")}</td><td style="white-space:normal">${esc(a.message || "")}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="empty">No notifications recorded yet. Entry, exit and square-off alerts will appear here once event sync is linked.</p>`}`;
    }
    if (detailTab === "backtests") {
      const reports = asArr(d.backtests || d.reports || d.unlocked_reports);
      const trades = asArr(d.trades || d.history || d.historical_trades);
      return `<h3>Backtests &amp; reports</h3>
        ${reports.length ? reports.map(r => `<div class="web-note"><b>${esc(pick(r, ["title", "name", "strategy_name", "strategy_id"]) || "Report")}</b>
          <p>${esc(r.detail || r.description || r.status || "")}${r.created_at || r.unlocked_at ? " · " + esc(fmtIST(r.created_at || r.unlocked_at)) : ""}</p>
          <div class="sx-actions">${downloadBtn(r, "Download report")}
          ${r.strategy_id ? `<a class="sx-btn" href="/portal.html?strategy=${encodeURIComponent(r.strategy_id)}">Open report</a>` : ""}</div></div>`).join("")
          : `<p class="empty">No backtest report is linked to this deployed strategy in the central dashboard yet.</p>`}
        <h3>Historical trade results</h3>
        ${trades.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:520px"><thead><tr><th>Date</th><th>Result</th><th class="num">P&amp;L</th></tr></thead><tbody>
          ${trades.map(r => `<tr><td>${esc(fmtDateIST(r.date || r.iso_date))}</td><td>${esc(r.result || "—")}</td><td class="num ${pnlCls(r.pnl_inr ?? r.pnl)}">${inr(r.pnl_inr ?? r.pnl)}</td></tr>`).join("")}</tbody></table></div>`
          : `<p class="empty">No historical trade results are linked to this strategy yet — unlock full history from the Live Marketplace or contact support.</p>`}
        <div class="sx-actions"><a class="sx-btn primary2" href="/portal.html">Live Marketplace reports</a>
        <button class="sx-btn" type="button" data-goto-reports>Reports &amp; Payments</button></div>`;
    }
    if (detailTab === "description") {
      const rows = [["Strategy ID", snap.sid || x.strategy_key], ["Type", sectionLabel[x.section]],
        ["Execution", x.mode === "LIVE" ? "Live" : "Paper"], ["Status", x.status || "Deployed"],
        ["Exchange", snap.exchange || pick(x, ["exchange"]) || "—"],
        ["Capital", x.capital_inr ? inr(x.capital_inr) : "—"],
        ["Capital source", capitalSourceOf(x) || "Assigned capital"],
        ["Capital as of", capitalAsOfOf(x) ? fmtIST(capitalAsOfOf(x)) : "—"],
        ["Margin available", marginAvailOf(x) === null ? "Not published yet" : inr(marginAvailOf(x))],
        ["Margin used", marginUsedOf(x) === null ? "Not published yet" : inr(marginUsedOf(x))],
        ["Position value", posValueOf(x) === null ? "—" : inr(posValueOf(x))],
        ["Deployed", (snap.deployed_at || x.deployed_at) ? fmtDateIST(snap.deployed_at || x.deployed_at) : "—"],
        ["Run counter", snap.run_counter ?? snap.counter ?? snap.cycle ?? "—"],
        ["Multiplier", (snap.multiplier || 1) + "×"],
        ["Open positions", snap.open_positions ?? asArr(d.positions).length],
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
      const cur = d.settings || d.current_settings || snap.settings || null;
      const schema = asArr(d.schema || d.settings_schema);
      const labelFor = k => { const f = schema.find(f => f.key === k); return (f && (f.label || f.key)) || k.replace(/_/g, " "); };
      const curHtml = cur && Object.keys(cur).length
        ? `<div class="web-table-wrap" style="margin:14px 0"><table class="web-table" style="min-width:480px"><tbody>
           ${Object.entries(cur).map(([k, v]) => `<tr><th style="width:45%">${esc(labelFor(k))}</th><td>${esc(typeof v === "boolean" ? (v ? "Enabled" : "Disabled") : v)}</td></tr>`).join("")}
           </tbody></table></div>`
        : (x.settings_enabled ? `<p class="empty">Current values load in the settings editor.</p>` : "");
      return `<h3>Settings</h3>${curHtml}${x.settings_enabled
        ? `<p style="color:var(--mut);line-height:1.65">Editable settings are provided for this strategy. Saved values are validated, audited and synced to the bot by Stratexa — no instant live change.</p>
           <div class="sx-actions"><button class="sx-btn primary2" type="button" data-settings="${esc(x.strategy_key)}">Open settings</button></div>`
        : `<p class="empty">${NO_SETTINGS}. Contact Stratexa support for configuration changes.</p>
           <div class="sx-actions"><button class="sx-btn is-disabled" type="button" aria-disabled="true" title="${NO_SETTINGS}" data-disabled-reason="${NO_SETTINGS}">Open settings</button></div>`}`;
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
          <small>SID ${esc(snap.sid || x.strategy_key)} · ${esc(x.name)} · Run ${esc(snap.run_counter ?? snap.counter ?? snap.cycle ?? "—")}</small>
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
        <p class="fine">${esc(d.message || "")} Status: ${esc(d.settings_status || "synced")}</p>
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
    $("detailSection").classList.add("hidden");
    $("dashGrid").classList.remove("hidden");
    $("todayHead").classList.remove("hidden");
    const viewTabs = ["deployed", "marketplace", "backtests"];
    if (viewTabs.includes(tab)) {
      dashView = tab;
      document.querySelectorAll("[data-dpanel]").forEach(p => p.classList.toggle("hidden", p.dataset.dpanel !== "deployed"));
      document.querySelectorAll("[data-view]").forEach(x => x.classList.toggle("active", x.dataset.view === tab));
      document.querySelectorAll("[data-dtab]").forEach(x => x.classList.toggle("active", x.dataset.dtab === "deployed"));
      renderSections();
    } else {
      document.querySelectorAll("[data-dtab]").forEach(x => x.classList.toggle("active", x.dataset.dtab === tab));
      document.querySelectorAll("[data-dpanel]").forEach(p => p.classList.toggle("hidden", p.dataset.dpanel !== tab));
    }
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
    const reportsBox = $("reportsFull");
    if (reportsBox) {
      reportsBox.innerHTML = `
        <div class="web-kpis" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          <div class="web-kpi"><small>Payments tracked</small><b>${payments.length}</b><span>Verified by the Stratexa backend</span></div>
          <div class="web-kpi"><small>Unlocked reports</small><b>${items.length}</b><span>Full history on this account</span></div>
          <div class="web-kpi"><small>Deployed strategies</small><b>${a.strategy_count}</b><span>${a.live_count} live · ${a.paper_count} paper</span></div>
        </div>
        <div class="web-panel"><h2>Payments</h2>
        ${payments.length ? `<div class="web-table-wrap" style="margin-top:14px"><table class="web-table" style="min-width:720px">
          <thead><tr><th>Item</th><th>Status</th><th class="num">Amount</th><th>Date</th><th class="num">Receipt</th></tr></thead><tbody>
          ${payments.map(x => `<tr><td><div class="web-strat-name">${esc(pick(x, ["title", "description", "strategy_id", "purpose"]) || "Payment")}</div></td>
            <td>${esc(x.status || "Recorded")}</td>
            <td class="num">${paymentAmount(x) === null ? "—" : inr(paymentAmount(x))}</td>
            <td>${esc(fmtIST(pick(x, ["created_at", "paid_at", "date"])))}</td>
            <td><div class="web-row-actions">${downloadBtn(x, "Download") || `<span class="sx-meta">On request</span>`}</div></td></tr>`).join("")}
          </tbody></table></div>`
          : `<p class="empty" style="margin-top:12px">No payments tracked yet. ₹99 history unlocks and subscription payments verified by the backend will appear here.</p>`}
        <h3 style="margin-top:26px">Unlocked reports &amp; backtests</h3>
        ${items.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:720px">
          <thead><tr><th>Strategy / Report</th><th>Status</th><th>Unlocked / Updated</th><th class="num">Action</th></tr></thead><tbody>
          ${items.map(x => `<tr><td><div class="web-strat-name">${esc(pick(x, ["title", "name", "strategy_name", "strategy_id"]) || "Report")}</div></td>
            <td>${esc(x.status || "History unlocked")}</td>
            <td>${esc(fmtIST(pick(x, ["created_at", "unlocked_at", "updated_at"])))}</td>
            <td><div class="web-row-actions">${downloadBtn(x, "Download")}
            ${x.strategy_id ? `<a class="sx-btn primary2" href="/portal.html?strategy=${encodeURIComponent(x.strategy_id)}">Open report</a>` : ""}</div></td></tr>`).join("")}
          </tbody></table></div>
          <p class="fine">Downloads use your signed-in session and are never public links.</p>`
          : `<p class="empty">No unlocked reports yet. Unlock a strategy history for ₹99 from the Live Marketplace.</p>
             <div class="sx-actions"><a class="sx-btn primary2" href="/portal.html">Browse Live Marketplace</a></div>`}
        </div>`;
      bindButtons(reportsBox);
    }
    renderProfile(a);
  }

  function renderProfile(a) {
    const box = $("profileFull"); if (!box) return;
    a = a || aggNorm();
    const d = dashData || {}, prof = { ...(d.profile || {}), ...(me || {}) };
    const name = pick(prof, ["name", "full_name"]) || "Customer";
    const username = pick(prof, ["username"]) || "—";
    const email = pick(prof, ["email"]) || "";
    const emailPlaceholder = !!(prof.email_is_placeholder || prof.email_placeholder ||
      /placeholder|example\.|@stratexa\.local|no-?reply/i.test(email));
    const phone = pick(prof, ["phone", "phone_number", "whatsapp"]) || "";
    const phoneStatus = prof.phone_verified === true || /verified/i.test(String(prof.phone_verification_status || ""))
      ? "Verified" : (phone ? "Verification pending" : "Not added");
    const memberSince = pick(prof, ["member_since", "created_at", "joined_at", "registered_at"]);
    const plan = pick(prof, ["plan", "plan_name", "subscription_plan"]) ||
      (a.strategy_count ? "Deployed customer" : "Free account");
    const services = asArr(prof.services);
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
            ${infoRow("Capital deployed", dashOr(a.capital, inr))}
            ${infoRow("Capital source", esc(a.capital_source || "Strategy assignments") + (a.capital_as_of ? " · " + esc(fmtIST(a.capital_as_of)) : ""))}
            ${infoRow("Today P&amp;L", `<span class="${pnlCls(a.pnl)}">${dashOr(a.pnl, signed)}</span> <small>Live ${dashOr(a.live_pnl, signed)} · Paper ${dashOr(a.paper_pnl, signed)}</small>`)}
            ${infoRow("Margin available / used", `${dashOr(a.margin_avail, inr)} / ${dashOr(a.margin_used, inr)}`)}
            ${infoRow("Plan / services", esc(plan) + (services.length ? "<br><small>" + esc(services.join(", ")) + "</small>" : "<br><small>Pro Care ₹1,499/mo incl. VPS, static IP &amp; maintenance where subscribed</small>"))}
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
    ["Your deployed strategies", "The Deployed tab lists every strategy linked to your account — Subscribed, Pre-Built and Own Coded — with capital, positions, P&L, run counter and multiplier."],
    ["Strategy detail", "Click Manage on any strategy for Positions, Statistics, Payoff, Intraday P&L, Notification Log, Backtests, Description, User Notes and Settings where provided."],
    ["Positions & charts", "Inside Positions, click a symbol to see its orders, net position and price chart where recorded market data is available."],
    ["Live P&L ticker", "The scrolling strip on top shows Stratexa strategy P&L — live during market hours, last session after close — on public pages and inside your dashboard."],
    ["Support", "Use Services for pricing and onboarding, or the support button any time. Square Off always asks for double confirmation."]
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
