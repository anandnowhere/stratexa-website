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
    if (!d) return { head: "Today / last session", kpi: "P&L · TODAY / LAST SESSION", asOf: "portal sync pending" };
    const today = istDateKey(d) === istDateKey();
    return today
      ? { head: `Today · ${fmtDateIST(d)}`, kpi: "P&L · TODAY", asOf: fmtIST(d) }
      : { head: `Last session · ${fmtDateIST(d)}`, kpi: `P&L · LAST SESSION · ${fmtDateIST(d).toUpperCase()}`, asOf: fmtIST(d) };
  }
  const sectionLabel = { subscribed: "Subscribed", prebuilt: "Pre-Built", own: "My Own Strategy" };

  let me = null, dashData = null, dashView = "deployed", stateFilter = "all";
  let detailData = null, detailKey = null, detailTab = "positions";

  function strategies() { return (dashData && dashData.strategies) || []; }
  function alertCount() {
    return strategies().reduce((a, x) => a + (((snapOf(x).alerts) || []).length), 0);
  }
  const NO_SETTINGS = "No editable settings for this strategy";
  const NO_PORTAL = "Portal not linked yet";
  function settingsBtn(x) {
    return x.settings_enabled
      ? `<button class="sx-btn" type="button" data-settings="${esc(x.strategy_key)}" title="Strategy settings">Settings</button>`
      : `<button class="sx-btn is-disabled" type="button" aria-disabled="true" title="${NO_SETTINGS}" data-disabled-reason="${NO_SETTINGS}">Settings</button>`;
  }
  function portalBtn(x, label) {
    label = label || "Portal";
    return x.portal_url
      ? `<a class="sx-btn" href="${esc(x.portal_url)}" target="_blank" rel="noopener" title="Open customer portal">${label}</a>`
      : `<button class="sx-btn is-disabled" type="button" aria-disabled="true" title="${NO_PORTAL}" data-disabled-reason="${NO_PORTAL}">${label}</button>`;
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
  function isArchived(x) { return /archiv|closed|inactive|stopped/i.test(x.status || "") || snapOf(x).archived === true; }
  function isShared(x) { const s = snapOf(x); return s.shared === true || /shared/i.test(x.status || ""); }
  function isDeployed(x) { return !isArchived(x); }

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
    $("dashUser").textContent = me.username || me.email || "Signed in";
    dashData = await window.StratexaCustomer.dashboard().catch(() => ({}));
    renderDashboard();
    renderReportsProfile();
    maybeOnboarding();
    return me;
  }

  function renderDashboard() {
    const d = dashData || {}, agg = d.aggregate || {}, list = strategies();
    const sess = sessionInfo(agg.as_of);
    $("todayHead").innerHTML = `<div class="web-pagehead"><div><h1>Dashboard</h1>
      <p>Your deployed strategies, account summary and reports.</p></div>
      <div class="web-session"><b>${esc(sess.head)}</b><br>${esc(agg.execution_mode || "—")} · as of ${esc(sess.asOf)} · snapshot until streaming sync is linked</div></div>`;
    $("kpiRow").innerHTML = `
      <div class="web-kpi"><small>Deployed capital</small><b>${agg.capital_inr ? inr(agg.capital_inr) : "—"}</b>
        <span>${agg.strategy_count ?? list.length} strategies · ${agg.live_count ?? 0} live · ${agg.paper_count ?? 0} paper</span></div>
      <div class="web-kpi"><small>${esc(sess.kpi)}</small>
        <b class="${pnlCls(agg.known_pnl_inr)}">${agg.known_pnl_inr == null ? "Portal P&amp;L" : signed(agg.known_pnl_inr)}</b>
        <span class="${pnlCls(agg.pnl_pct)}">${pct(agg.pnl_pct)}</span>
        <span> · position value ${agg.position_value_inr == null ? "—" : inr(agg.position_value_inr)} · before charges</span></div>
      <div class="web-kpi"><small>Open positions</small><b>${agg.open_positions ?? "—"}</b>
        <span>${esc(agg.execution_mode || "—")} execution · as of ${esc(sess.asOf)}</span></div>`;
    $("summaryCard").innerHTML = `<div class="web-summary-rows">
      <div><span>Strategies</span><b>${agg.strategy_count ?? list.length}</b></div>
      <div><span>Live / Paper</span><b>${agg.live_count ?? 0} / ${agg.paper_count ?? 0}</b></div>
      <div><span>Deployed / Archived / Shared</span><b>${list.filter(isDeployed).length} / ${list.filter(isArchived).length} / ${list.filter(isShared).length}</b></div>
      <div><span>Capital deployed</span><b>${agg.capital_inr ? inr(agg.capital_inr) : "—"}</b></div>
      <div><span>Position value</span><b>${agg.position_value_inr == null ? "—" : inr(agg.position_value_inr)}</b></div>
      <div><span>Known P&amp;L coverage</span><b>${agg.known_pnl_count ?? 0} of ${agg.strategy_count ?? list.length}</b></div>
      <div><span>As of</span><b>${esc(agg.as_of ? sess.asOf : "Portal sync pending")}</b></div></div>
      <p class="fine">P&amp;L is before charges and uses the last portal snapshot until streaming sync is linked. ${esc(agg.pnl_note || "")}</p>`;
    $("greeksCard").innerHTML = agg.greeks
      ? `<div class="sx-greeks">${["delta", "gamma", "theta", "vega"].map(k => `<div class="sx-greek"><small>${k}</small><b>${Number(agg.greeks[k] || 0).toFixed(2)}</b></div>`).join("")}</div>`
      : `<p class="empty" style="margin:0">${agg.open_positions ? "Greeks unavailable — portal sync does not publish option Greeks yet." : "No open option positions in the last snapshot."}</p>`;
    const alerts = list.flatMap(x => ((snapOf(x).alerts) || []).map(a => ({ ...a, strategy: x.name }))).slice(0, 6);
    $("alertsCard").innerHTML = alerts.length
      ? alerts.map(a => `<div class="web-alert"><b>${esc(a.strategy)}</b><span>${esc(fmtIST(a.time || a.timestamp || ""))} ${esc(a.message || a.event || "Alert")}</span></div>`).join("")
      : `<p class="empty">No alerts recorded in the central snapshot. Entry, exit and square-off alerts will appear here once portal event sync is linked.</p>`;
    updateAlertBadge();
    const maxAbs = Math.max(1, ...list.map(x => Math.abs(num(x.pnl_inr) || 0)));
    $("pnlBars").innerHTML = list.length ? list.map(x => {
      const v = num(x.pnl_inr) || 0, w = Math.min(50, 50 * Math.abs(v) / maxAbs);
      return `<div class="sx-bar-row"><span><b>${esc(x.name)}</b></span>
        <b class="${pnlCls(x.pnl_inr)}" style="text-align:right">${x.pnl_inr == null ? "Portal" : signed(x.pnl_inr)}</b>
        <div class="sx-bar-track"><div class="sx-bar-fill" style="${v >= 0 ? `left:50%;width:${w}%;background:var(--gr2)` : `right:50%;width:${w}%;background:var(--bad)`}"></div></div></div>`;
    }).join("") : `<p class="empty">No deployed strategies yet.</p>`;
    renderSections();
  }

  function stratRow(x) {
    const snap = snapOf(x), pnl = x.pnl_inr;
    const open = snap.open_positions ?? ((snap.positions || []).length);
    const pp = x.capital_inr && pnl != null ? 100 * pnl / x.capital_inr : null;
    const status = x.status || "Deployed";
    return `<tr>
      <td><div class="web-strat-name">${esc(x.name)}
        <small>${esc(x.mode === "LIVE" ? "Live" : "Paper")} · SID ${esc(snap.sid || x.strategy_key)}</small>
        <span class="web-tag ${esc(x.section || "subscribed")}">${esc(sectionLabel[x.section] || "Subscribed")}</span></div></td>
      <td><span class="web-status ${esc(String(status).toLowerCase())}">${esc(status)}</span>
        <div class="sx-meta" style="margin-top:4px">${esc(x.mode === "LIVE" ? "Live" : "Paper")}${isShared(x) ? " · Shared" : ""}</div></td>
      <td>${esc(x.broker || "Linked in portal")}<div class="sx-meta">SID ${esc(snap.sid || x.strategy_key)}</div></td>
      <td class="num">${x.capital_inr ? inr(x.capital_inr) : "—"}</td>
      <td class="num">${esc(open)}</td>
      <td class="num ${pnlCls(pnl)}"><b>${pnl == null ? "Portal P&amp;L" : signed(pnl)}</b><div class="sx-meta">${pct(pp)}</div></td>
      <td class="num">${esc(snap.run_counter ?? snap.counter ?? snap.cycle ?? "—")}</td>
      <td class="num">${esc(snap.multiplier || 1)}×</td>
      <td><div class="web-row-actions">
        <button class="sx-btn primary2" type="button" data-detail="${esc(x.strategy_key)}">Manage</button>
        ${settingsBtn(x)}
        ${portalBtn(x)}
        <button class="sx-btn danger" type="button" data-square="${esc(x.strategy_key)}">Square Off</button>
      </div></td></tr>`;
  }

  function filteredStrategies() {
    const q = (($("dashSearch") || {}).value || "").toLowerCase();
    const type = ($("dashType") || {}).value || "all";
    const mode = ($("dashFilter") || {}).value || "all";
    const sort = ($("dashSort") || {}).value || "default";
    let list = strategies().filter(x => {
      const snap = snapOf(x);
      const hay = `${x.name} ${x.broker || ""} ${snap.sid || ""} ${x.strategy_key} ${sectionLabel[x.section] || ""}`.toLowerCase();
      if (q && !hay.includes(q)) return false;
      if (type !== "all" && x.section !== type) return false;
      if (mode === "LIVE" && x.mode !== "LIVE") return false;
      if (mode === "PAPER" && x.mode === "LIVE") return false;
      if (stateFilter === "deployed" && !isDeployed(x)) return false;
      if (stateFilter === "archived" && !isArchived(x)) return false;
      if (stateFilter === "shared" && !isShared(x)) return false;
      if (dashView === "deployed" && stateFilter === "all" && isArchived(x)) return false;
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
    const title = dashView === "mine" ? "My strategies" : "Deployed strategies";
    box.innerHTML = `<div class="web-panel-head"><div><h2>${title}</h2>
      <p class="sub">Same account view for every user — only your assigned strategies are shown.</p></div></div>
      <div class="web-filters" role="tablist" aria-label="Deployment state">
        ${[["all", "All"], ["deployed", "Deployed"], ["archived", "Archived"], ["shared", "Shared"]].map(([v, l]) =>
          `<button type="button" data-state="${v}" class="${stateFilter === v ? "active" : ""}">${l}</button>`).join("")}
      </div>
      <div class="sx-tools">
        <input id="dashSearch" type="search" placeholder="Search strategies, broker, SID…" aria-label="Search deployed strategies" value="${esc(($("dashSearch") || {}).value || "")}">
        <select id="dashType" aria-label="Strategy type">
          <option value="all">All types</option><option value="subscribed">Subscribed</option>
          <option value="prebuilt">Pre-Built</option><option value="own">My Own Strategy</option></select>
        <select id="dashFilter" aria-label="Execution mode">
          <option value="all">All modes</option><option value="LIVE">Live</option><option value="PAPER">Paper</option></select>
        <select id="dashSort" aria-label="Sort strategies">
          <option value="default">Sort: default</option><option value="pnl">Sort: P&amp;L</option>
          <option value="capital">Sort: capital</option><option value="name">Sort: name</option></select>
      </div>
      ${list.length ? `<div class="web-table-wrap"><table class="web-table"><thead><tr>
        <th>Strategy</th><th>Status</th><th>Broker / SID</th><th class="num">Capital</th>
        <th class="num">Positions</th><th class="num">P&amp;L</th><th class="num">Run</th>
        <th class="num">Multiplier</th><th class="num">Manage</th></tr></thead>
        <tbody>${list.map(stratRow).join("")}</tbody></table></div>`
        : `<div class="web-empty">Nothing matches here yet. Explore the Marketplace, or ask Stratexa to link a deployed strategy to this account.</div>`}`;
    const typeEl = $("dashType"), modeEl = $("dashFilter"), sortEl = $("dashSort");
    if (typeEl) typeEl.value = renderSections._type || "all";
    if (modeEl) modeEl.value = renderSections._mode || "all";
    if (sortEl) sortEl.value = renderSections._sort || "default";
    const search = $("dashSearch");
    if (search) search.addEventListener("input", () => { const v = search.value, pos = search.selectionStart; renderSections(); const n = $("dashSearch"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } });
    if (typeEl) typeEl.onchange = () => { renderSections._type = typeEl.value; renderSections(); };
    if (modeEl) modeEl.onchange = () => { renderSections._mode = modeEl.value; renderSections(); };
    if (sortEl) sortEl.onchange = () => { renderSections._sort = sortEl.value; renderSections(); };
    box.querySelectorAll("[data-state]").forEach(b => b.onclick = () => { stateFilter = b.dataset.state; renderSections(); });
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
        <div class="web-card"><span class="web-tag own">My Own Strategy</span><h3>Automate my strategy</h3>
          <p>Bring your own rules. Book a consultation, get a fixed quote, paper-test, then deploy with full code ownership.</p>
          <div class="sx-actions"><a class="sx-btn primary2" href="/index.html#consultation">Book consultation</a></div></div>
      </div>
      <p class="fine">First month = subscription/setup + ₹999 one-time onboarding + ₹1,499 Pro Care (VPS, static IP &amp; maintenance included). Recurring = subscription + ₹1,499 Pro Care. Provisioning is desk-assisted today; your deployed strategy appears here once linked.</p>`;
  }

  function backtestsHtml() {
    const items = (dashData && (dashData.unlocks || dashData.reports)) || [];
    return `<div class="web-panel-head"><div><h2>Backtests &amp; unlocked reports</h2>
      <p class="sub">Full history tied to this account. Current-month results are free in the Live Marketplace.</p></div></div>
      ${items.length ? `<div class="web-table-wrap" style="margin-top:16px"><table class="web-table" style="min-width:620px">
        <thead><tr><th>Strategy</th><th>Status</th><th>Unlocked</th><th class="num">Action</th></tr></thead>
        <tbody>${items.map(x => `<tr><td><div class="web-strat-name">${esc(x.strategy_id)}</div></td>
          <td>History unlocked</td><td>${esc(fmtIST(x.created_at))}</td>
          <td><div class="web-row-actions"><a class="sx-btn primary2" href="/portal.html?strategy=${encodeURIComponent(x.strategy_id)}">Open report</a></div></td></tr>`).join("")}</tbody></table></div>`
        : `<div class="web-empty" style="margin-top:16px">No unlocked backtest reports yet. Unlock full history for ₹99 from the Live Marketplace after sign-in and phone verification.</div>`}`;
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
    const line = pts.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`).join(" ");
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
    const d = detailData, x = d.strategy, snap = snapOf(x), box = $("detailSection");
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
          <span>Capital ${x.capital_inr ? inr(x.capital_inr) : "—"}</span>
          <span>Broker ${esc(x.broker || "Linked in portal")}</span>
          <span class="${pnlCls(x.pnl_inr)}"><b>${x.pnl_inr == null ? "Portal P&amp;L" : signed(x.pnl_inr)}</b></span>
          <span class="web-detail-actions">
            ${settingsBtn(x)}
            ${portalBtn(x, "Open portal")}
            <button class="sx-btn" type="button" data-back>Back to list</button>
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
    const d = detailData, x = d.strategy, snap = snapOf(x);
    if (detailTab === "positions") {
      const open = d.positions || [], closed = d.closed_positions || [];
      const value = snap.position_value_inr;
      return `<div class="web-kpi-grid" style="margin-bottom:18px">
        <div class="web-mini"><small>Open positions</small><b>${esc(snap.open_positions ?? open.length)}</b><span>Live · what this strategy is holding</span></div>
        <div class="web-mini"><small>Position value</small><b>${value == null ? "—" : inr(value)}</b><span>Value of open legs, not profit</span></div>
        <div class="web-mini"><small>Session P&amp;L</small><b class="${pnlCls(x.pnl_inr)}">${x.pnl_inr == null ? "Portal P&amp;L" : signed(x.pnl_inr)}</b><span>${esc(x.pnl_label || "Before charges")}</span></div>
        <div class="web-mini"><small>Multiplier</small><b>${esc(snap.multiplier || 1)}×</b><span>Run ${esc(snap.run_counter ?? snap.counter ?? snap.cycle ?? "—")}</span></div></div>
        ${d.greeks ? `<h3>Greeks</h3><div class="sx-greeks" style="grid-template-columns:repeat(4,1fr);margin-bottom:8px">${["delta", "gamma", "theta", "vega"].map(k => `<div class="sx-greek"><small>${k}</small><b>${esc(d.greeks[k] ?? "—")}</b></div>`).join("")}</div>`
          : `<p class="empty">Greeks unavailable — portal sync does not publish option Greeks for this strategy yet.</p>`}
        <h3>Open positions</h3>${posTable(open, "No open positions in the last snapshot.")}
        <h3>Closed legs</h3>${posTable(closed, "No closed legs recorded in the central snapshot yet.")}
        <p class="fine">Click a symbol for its orders and price chart where recorded market data is available.</p>`;
    }
    if (detailTab === "statistics") return statisticsHtml();
    if (detailTab === "payoff") {
      const p = d.payoff || {};
      if (!p.available) return `<h3>Payoff</h3><p class="empty">${esc(p.reason || "Payoff is unavailable until open option legs with strike, type, quantity and entry price are synced from your portal.")}</p>`;
      return `<h3>Expiry payoff</h3><p class="sub" style="color:var(--mut)">Owner-only view from your open legs${p.spot ? ` · spot ${esc(p.spot)}` : ""}. Before charges.</p>
        ${lineChart((p.points || []).map(pt => ({ x: pt.underlying, y: pt.pnl })), { label: "Expiry payoff", empty: "No payoff points available." })}
        ${(p.legs || []).length ? `<h3>Legs</h3><div class="web-table-wrap"><table class="web-table" style="min-width:620px"><thead><tr><th>Symbol</th><th>Side</th><th class="num">Qty</th><th class="num">Strike</th><th>Type</th><th class="num">Entry</th></tr></thead><tbody>
          ${p.legs.map(l => `<tr><td>${esc(l.symbol || "—")}</td><td>${esc(l.side || "—")}</td><td class="num">${esc(l.qty ?? "—")}</td><td class="num">${esc(l.strike ?? "—")}</td><td>${esc(l.option_type || "—")}</td><td class="num">${esc(l.entry_price ?? "—")}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
    }
    if (detailTab === "intraday") {
      const intra = d.intraday || {};
      const series = intra.series || [];
      const sessions = intra.sessions || [];
      if (!series.length && !sessions.length) return `<h3>Intraday P&amp;L</h3><p class="empty">${esc(intra.reason || "No recorded intraday MTM series is synced for this strategy yet. Session P&L opens in your customer portal.")}</p>`;
      let html = `<h3>Intraday P&amp;L</h3><p style="color:var(--mut)">${esc(intra.source_label || "Recorded minute MTM (realised + unrealised)")}</p>`;
      if (series.length) html += lineChart(series.map(pt => ({ x: pt.time || pt.t || "", y: pt.pnl ?? pt.mtm ?? pt.value })), { label: "Intraday MTM" });
      if (sessions.length) html += sessions.map(s => `<h3>${esc(fmtDateIST(s.date || s.iso_date))} · <span class="${pnlCls(s.pnl)}">${signed(s.pnl)}</span></h3>
        <p style="color:var(--mut)">${esc(s.mtm_source || intra.source_label || "Reconstructed from historical market prices · minute MTM (realised + unrealised)")}</p>
        ${lineChart((s.mtm_series || []).map(pt => ({ x: Array.isArray(pt) ? pt[0] : (pt.time || pt.t || ""), y: Array.isArray(pt) ? pt[1] : (pt.pnl ?? pt.mtm ?? pt.value) })), { label: "Session MTM" })}`).join("");
      return html;
    }
    if (detailTab === "notifications") {
      const rows = d.notifications || d.alerts || [];
      return `<h3>Notification log</h3>${rows.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:620px"><thead><tr><th>Time</th><th>Event</th><th>Message</th></tr></thead><tbody>
        ${rows.map(a => `<tr><td>${esc(fmtIST(a.time || a.timestamp))}</td><td>${esc(a.event || a.type || "Alert")}</td><td style="white-space:normal">${esc(a.message || "")}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="empty">No notifications recorded in the central snapshot. Entry, exit and square-off alerts will appear here once portal event sync is linked.</p>`}`;
    }
    if (detailTab === "backtests") {
      const reports = d.backtests || d.reports || [];
      const trades = d.trades || d.history || [];
      return `<h3>Backtests &amp; reports</h3>
        ${reports.length ? reports.map(r => `<div class="web-note"><b>${esc(r.title || r.name || "Report")}</b><p>${esc(r.detail || r.status || "")}</p></div>`).join("")
          : `<p class="empty">No backtest report is linked to this deployed strategy in the central dashboard yet.</p>`}
        <h3>Historical trade results</h3>
        ${trades.length ? `<div class="web-table-wrap"><table class="web-table" style="min-width:520px"><thead><tr><th>Date</th><th>Result</th><th class="num">P&amp;L</th></tr></thead><tbody>
          ${trades.map(r => `<tr><td>${esc(fmtDateIST(r.date || r.iso_date))}</td><td>${esc(r.result || "—")}</td><td class="num ${pnlCls(r.pnl_inr ?? r.pnl)}">${inr(r.pnl_inr ?? r.pnl)}</td></tr>`).join("")}</tbody></table></div>`
          : `<p class="empty">Historical results open in your customer portal / unlocked report.</p>`}
        <div class="sx-actions">${portalBtn(x, "Open live portal / reports")}
        <a class="sx-btn" href="/portal.html">Live Marketplace reports</a></div>`;
    }
    if (detailTab === "description") {
      const rows = [["Strategy ID", snap.sid || x.strategy_key], ["Type", sectionLabel[x.section] || "Subscribed"],
        ["Execution", x.mode], ["Status", x.status || "Deployed"], ["Broker", x.broker || "Linked in portal"],
        ["Exchange", snap.exchange || "—"], ["Capital", x.capital_inr ? inr(x.capital_inr) : "—"],
        ["Deployed", snap.deployed_at ? fmtDateIST(snap.deployed_at) : "—"], ["Run counter", snap.run_counter ?? snap.counter ?? snap.cycle ?? "—"],
        ["Multiplier", (snap.multiplier || 1) + "×"], ["Open positions", snap.open_positions ?? (d.positions || []).length],
        ["Snapshot as of", (x.snapshot_at || snap.as_of) ? fmtIST(x.snapshot_at || snap.as_of) : "Portal sync pending"]];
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
      return `<h3>Settings</h3>${x.settings_enabled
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
      return `<h3>Statistics</h3><p class="empty">${esc(s.reason || "Statistics need a recorded daily P&L series synced from your portal, or an unlocked full-history report. No metrics are estimated.")}</p>
        <div class="sx-actions"><a class="sx-btn primary2" href="/portal.html">Open Live Marketplace</a>
        ${portalBtn(x, "Open customer portal")}</div>`;
    }
    const m = s.metrics || {}, daily = s.daily || [];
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
        : `<p class="empty">${esc(cost.reason || "Cost lab needs recorded fill prices and charges from your portal. Gross figures above exclude brokerage, taxes and slippage.")}</p>`}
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
    const d = detailData, x = d.strategy, snap = snapOf(x);
    const allPos = [...(d.positions || []), ...(d.closed_positions || [])]
      .filter(r => (r.instrument || r.symbol || r.tsym) === symbol);
    const orders = (d.orders || []).filter(o => (o.instrument || o.symbol || o.tsym) === symbol);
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
          <small>SID ${esc(snap.sid || x.strategy_key)} · ${esc(x.name)} · Run ${esc(snap.run_counter ?? snap.counter ?? snap.cycle ?? "—")} · ${esc(x.broker || "Linked broker")}</small>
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
          </tbody></table></div>` : `<p class="empty">No orders for this symbol are recorded in the central snapshot yet.</p>`}
        <h3 style="font-family:Outfit,sans-serif;margin:24px 0 8px">Price chart</h3>
        ${chart || `<p class="empty">Candlestick chart unavailable — recorded market candles for this symbol are not synced to the central dashboard yet. Orders above are shown exactly as recorded; no chart is estimated.</p>`}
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
      const urls = (err.data && err.data.portal_urls) || [];
      alert((err.message || "Open your customer portal to confirm square-off.") + (urls.length ? "\n" + urls.join("\n") : ""));
      if (urls[0]) window.open(urls[0], "_blank", "noopener");
    }
  }
  function bindButtons(root) {
    if (!root) return;
    root.querySelectorAll("[data-detail]").forEach(b => b.onclick = () => showDetail(b.dataset.detail));
    root.querySelectorAll("[data-settings]").forEach(b => b.onclick = () => showSettings(b.dataset.settings));
    root.querySelectorAll("[data-square]").forEach(b => b.onclick = () => squareOff(b.dataset.square, "this strategy"));
    root.querySelectorAll("[data-disabled-reason]").forEach(b => b.onclick = () => showDisabledNote(b.dataset.disabledReason));
  }

  /* ---------- panels, onboarding, tour ---------- */
  function showTab(tab) {
    closeDrawer();
    $("detailSection").classList.add("hidden");
    $("dashGrid").classList.remove("hidden");
    $("todayHead").classList.remove("hidden");
    const viewTabs = ["deployed", "mine", "marketplace", "backtests"];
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
  function renderReportsProfile() {
    const d = dashData || {};
    const profile = $("profile");
    if (profile) profile.innerHTML = d.profile
      ? `<div class="perk"><b>${esc(d.profile.name || "Customer")}</b><span>Username: ${esc(d.profile.username || "—")} · Email: ${esc(d.profile.email || "—")} · Phone: ${esc(d.profile.phone || "—")} (${esc(d.profile.phone_verification_status || "")})</span></div>` : "";
    renderList($("payments"), (d.payments || []).map(x => ({
      title: x.strategy_id || "Payment",
      detail: `${x.status} · ₹${(x.amount_paise / 100).toLocaleString("en-IN")} · ${x.created_at ? fmtIST(x.created_at) : ""}`
    })), "No payments tracked yet.");
    renderList($("unlocks"), (d.unlocks || d.reports || []).map(x => ({
      title: x.strategy_id, detail: "History unlocked · " + (x.created_at ? fmtIST(x.created_at) : "")
    })), "No unlocked reports yet. Unlock a strategy history for ₹99 from the Live Marketplace.");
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
    ["Your deployed strategies", "The Deployed tab lists every strategy linked to your account — Subscribed, Pre-Built and My Own Strategy — with capital, positions, P&L, run counter and multiplier."],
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
    const searchBtn = $("dashSearchBtn");
    if (searchBtn) searchBtn.onclick = () => {
      showTab("deployed");
      setTimeout(() => { const s = $("dashSearch"); if (s) s.focus(); }, 60);
    };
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
