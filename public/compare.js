/* Stratexa strategy Compare (Live Marketplace + Pre-built & Custom).
   Public data only: /portal_summary.json (basic risk aggregates) plus the
   shared live feed event from live-ticker.js. Detailed risk (worst day/month
   ₹, max drawdown ₹, consecutive losses) is shown only when the signed-in
   account is ₹99-entitled for that strategy, fetched from the backend
   full-report endpoint; otherwise it stays locked with no values in the DOM. */
(function () {
  "use strict";
  var MAX = 4, MIN = 2, KEY = "sx-compare-v1";
  var path = location.pathname;
  var isPortal = /portal\.html$/.test(path) || path === "/portal";
  var isStrategies = /strategies\.html$/.test(path);
  var isDashboard = /login\.html$/.test(path);
  if (!isPortal && !isStrategies && !isDashboard) return;

  var items = {};        // id -> normalized item
  var order = [];        // all known ids, marketplace first then pre-built
  var live = {};         // id -> {total,status,traded}
  var liveSeen = false;
  var entitled = {};     // id -> true
  var riskDetail = {};   // id -> backend risk_detail (entitled only)
  var selected = loadSelection();

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function money(v, cur, dec) {
    var n = Number(v || 0), a = Math.abs(n).toLocaleString(cur === "USD" ? "en-US" : "en-IN",
      { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 });
    return (n < 0 ? "−" : "") + (cur === "USD" ? "$" : "₹") + a;
  }
  function signed(v, cur, dec) {
    var n = Number(v || 0);
    return (n > 0 ? "+" : "") + money(n, cur, dec);
  }
  function tone(v) { return v > 0 ? "sx-cmp-pos" : (v < 0 ? "sx-cmp-neg" : "sx-cmp-flat"); }
  function loadSelection() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(raw) ? raw.filter(function (x) { return typeof x === "string"; }).slice(0, MAX) : [];
    } catch (e) { return []; }
  }
  function saveSelection() {
    try { localStorage.setItem(KEY, JSON.stringify(selected)); } catch (e) { /* private mode */ }
  }
  function marketOpen() {
    var ist = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
    var day = ist.getDay(), mins = ist.getHours() * 60 + ist.getMinutes();
    return day !== 0 && day !== 6 && mins >= 555 && mins <= 930;
  }
  function fmtDate(iso) {
    var q = String(iso || "").split("-");
    var mn = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(q[1]) - 1];
    return mn && q[0] ? mn + " " + q[0] : (iso || "—");
  }
  function fmtMonth(ym) {
    var q = String(ym || "").split("-");
    var mn = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][Number(q[1]) - 1];
    return mn && q[0] ? mn + " " + q[0] : (ym || "");
  }

  /* ---------- data ---------- */
  function addMarketplace(data) {
    (data.strategies || []).forEach(function (s) {
      items[s.id] = { kind: "marketplace", s: s, id: s.id,
        label: s.code, name: s.name };
      order.push(s.id);
    });
    window.__sxCmpLastSession = data.last_session || null;
  }
  function addPrebuiltCatalog(list) {
    (list || []).forEach(function (item) {
      if (!item || !item.id || items[item.id]) return;
      order.push(item.id);
      items[item.id] = { kind: "prebuilt", id: item.id, label: item.name, name: item.name,
        style: item.badge || "Pre-built template", market: item.markets || "Indian markets",
        horizon: item.horizon || "", feature: item.params || "",
        deployHref: isDashboard ? "/login.html?tab=buy" : "/login.html?tab=buy" };
    });
  }
  function slug(t) { return "prebuilt-" + String(t).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  function scrapePrebuilt() {
    document.querySelectorAll(".strategy-card").forEach(function (card) {
      var h = card.querySelector("h3"); if (!h) return;
      var name = h.textContent.trim(), id = slug(name);
      var badge = card.querySelector(".strategy-type-badge");
      var pills = Array.prototype.map.call(card.querySelectorAll(".meta-pill"),
        function (p) { return p.textContent.trim(); });
      var deploy = card.querySelector(".deploy-btn");
      if (!items[id]) order.push(id);
      items[id] = { kind: "prebuilt", id: id, label: name, name: name,
        style: badge ? badge.textContent.trim() : "Pre-built template",
        market: pills[0] || "Indian markets", horizon: pills[1] || "",
        feature: pills[2] || "", deployHref: deploy ? deploy.href : "/strategies.html" };
      card.dataset.cmpId = id;
    });
  }

  /* Live totals mirror portal.html ingest: realised closed + open MTM. */
  window.addEventListener("sx:live-data", function (e) {
    var d = e.detail; if (!d) return;
    liveSeen = true;
    var todayIso = /^\d{4}-\d{2}-\d{2}$/.test(String(d.last_update || "").slice(0, 10))
      ? String(d.last_update).slice(0, 10) : new Date().toISOString().slice(0, 10);
    var map = { strat_1:"strategy_1", strat_2:"strategy_2", strat_3:"strategy_3", strat_4a:"strategy_4a",
      strat_4b:"strategy_4b", strat_5:"strategy_5", strat_6:"strategy_6", strat_7:"strategy_7",
      strat_7b:"strategy_8", strat_8:"strategy_9", strat_9:"strategy_10", strat_10:"strategy_11",
      strat_11:"strategy_12", strat_btc:"strategy_btc" };
    Object.keys(map).forEach(function (id) {
      var sd = d[map[id]]; if (!sd) return;
      var closed = (Array.isArray(sd.closed_positions) ? sd.closed_positions : [])
        .filter(function (p) { return String(p.exit_time || p.entry_time || "").slice(0, 10) === todayIso; });
      var real = closed.reduce(function (a, p) { return a + Number(p.pnl || 0); }, 0);
      live[id] = { total: real + Number(sd.pnl || 0), status: String(sd.status || ""),
        traded: closed.length > 0 || (Array.isArray(sd.positions) && sd.positions.length > 0) ||
          Math.abs(real + Number(sd.pnl || 0)) > 0 || sd.trade_taken === true };
    });
    var smap = { big_candle_itm1_h400:"strat_bc", opt_orb30_step2010:"strat_orb",
      short_4lot_r2_notp:"strat_4l", hw_buy_ce:"strat_hw", decay_momentum:"strat_dm" };
    if (Array.isArray(d.standalone_bots)) d.standalone_bots.forEach(function (bot) {
      var id = smap[bot.id]; if (!id) return;
      var closed = (bot.closed_positions || [])
        .filter(function (p) { return String(p.exit_time || p.entry_time || "").slice(0, 10) === todayIso; });
      var real = Number(bot.realized_today != null ? bot.realized_today
        : closed.reduce(function (a, p) { return a + Number(p.pnl || 0); }, 0));
      var total = real + Number(bot.unrealized || 0);
      live[id] = { total: total, status: String(bot.status || ""),
        traded: closed.length > 0 || (bot.open_legs || []).length > 0 || Math.abs(total) > 0 || bot.trade_taken === true };
    });
    if (dialog && dialog.open) renderTable();
  });

  function loadScript(src) {
    return new Promise(function (res) {
      var s = document.createElement("script"); s.src = src;
      s.onload = res; s.onerror = res; document.head.appendChild(s);
    });
  }
  function loadEntitlements() {
    var ready = window.StratexaCustomer ? Promise.resolve()
      : loadScript("/config.js").then(function () { return loadScript("/customer-auth.js"); });
    return ready.then(function () {
      if (!window.StratexaCustomer) return;
      return window.StratexaCustomer.entitlements().then(function (data) {
        entitled = {}; riskDetail = {}; /* account switch must not keep prior unlocks */
        var list = data.unlocks || data.entitlements || data.strategies || [];
        list.forEach(function (x) {
          var id = typeof x === "string" ? x : (x.strategy_id || x.id);
          if (id) entitled[id] = true;
        });
        return Promise.all(Object.keys(entitled).map(function (id) {
          return window.StratexaCustomer.fullReport(id).then(function (r) {
            if (r && r.risk_detail) riskDetail[id] = r.risk_detail;
          }).catch(function () { /* stays locked-looking detail */ });
        }));
      }).catch(function () { entitled = {}; riskDetail = {}; /* signed out: detailed risk stays locked */ });
    });
  }

  /* ---------- selection ---------- */
  function announce(msg) {
    var el = document.getElementById("sxCmpLive");
    if (el) el.textContent = msg;
  }
  function toggle(id, on) {
    if (on) {
      if (selected.indexOf(id) >= 0) return;
      if (selected.length >= MAX) {
        announce("Compare is full — up to " + MAX + " strategies. Remove one first.");
        syncToggles(); return;
      }
      selected.push(id);
    } else {
      selected = selected.filter(function (x) { return x !== id; });
    }
    saveSelection(); syncAll();
    announce(selected.length + " of " + MAX + " selected for compare" +
      (selected.length < MIN ? ". Select at least " + MIN + " to compare." : "."));
  }
  function clearAll() { selected = []; saveSelection(); syncAll(); announce("Compare selection cleared."); }

  /* ---------- card toggles ---------- */
  function toggleHtml(id) {
    var it = items[id], on = selected.indexOf(id) >= 0;
    var maxed = !on && selected.length >= MAX;
    return '<label class="sx-cmp-toggle' + (on ? " is-on" : "") + (maxed ? " is-max" : "") + '">' +
      '<input type="checkbox" data-cmp-toggle="' + esc(id) + '"' + (on ? " checked" : "") +
      (maxed ? " disabled" : "") + ' aria-label="Compare ' + esc(it ? it.label : id) +
      ' (select up to ' + MAX + ')"> Compare' +
      '<span class="sx-cmp-toggle-note">' + (on ? "Selected" : (maxed ? "Max " + MAX : "Up to " + MAX)) +
      "</span></label>";
  }
  function decoratePortalCards() {
    document.querySelectorAll("#mpGrid .mcard[data-open]").forEach(function (card) {
      var id = card.dataset.open;
      if (!items[id]) return;
      var cell = document.createElement("div");
      cell.className = "sx-cmp-cell" + (selected.indexOf(id) >= 0 ? " is-selected" : "");
      card.parentNode.insertBefore(cell, card);
      cell.appendChild(card);
      cell.insertAdjacentHTML("beforeend", toggleHtml(id));
    });
  }
  function decoratePrebuiltCards() {
    document.querySelectorAll(".strategy-card[data-cmp-id]").forEach(function (card) {
      var id = card.dataset.cmpId;
      card.classList.toggle("is-cmp-selected", selected.indexOf(id) >= 0);
      var old = card.querySelector(":scope > .sx-cmp-toggle");
      if (old) old.remove();
      card.insertAdjacentHTML("beforeend", toggleHtml(id));
    });
  }
  function syncToggles() {
    if (isPortal) {
      document.querySelectorAll(".sx-cmp-cell").forEach(function (cell) {
        var input = cell.querySelector("[data-cmp-toggle]"); if (!input) return;
        var id = input.dataset.cmpToggle, on = selected.indexOf(id) >= 0;
        var maxed = !on && selected.length >= MAX;
        cell.classList.toggle("is-selected", on);
        input.checked = on; input.disabled = maxed;
        var lab = input.closest(".sx-cmp-toggle");
        lab.classList.toggle("is-on", on); lab.classList.toggle("is-max", maxed);
        lab.querySelector(".sx-cmp-toggle-note").textContent =
          on ? "Selected" : (maxed ? "Max " + MAX : "Up to " + MAX);
      });
    } else if (isDashboard) {
      document.querySelectorAll("[data-cmp-toggle]").forEach(function (input) {
        var id = input.dataset.cmpToggle, on = selected.indexOf(id) >= 0;
        var maxed = !on && selected.length >= MAX;
        input.checked = on; input.disabled = maxed;
        var lab = input.closest(".sx-cmp-toggle");
        if (lab) {
          lab.classList.toggle("is-on", on); lab.classList.toggle("is-max", maxed);
          var note = lab.querySelector(".sx-cmp-toggle-note");
          if (note) note.textContent = on ? "Selected" : (maxed ? "Max " + MAX : "Up to " + MAX);
        }
        var card = input.closest("[data-cmp-card]");
        if (card) card.classList.toggle("is-cmp-selected", on);
      });
    } else decoratePrebuiltCards();
    var hint = document.getElementById("sxCmpHintCount");
    if (hint) hint.textContent = selected.length + " / " + MAX + " selected";
  }

  /* ---------- hint, tray, dialog ---------- */
  var tray, dialog;
  function buildChrome() {
    var hint = document.createElement("div");
    hint.className = "sx-cmp-hint";
    hint.innerHTML = "<strong>Compare strategies</strong><span>Tick <b>Compare</b> on up to " + MAX +
      " cards, then open the side-by-side table — price, capital, PnL, drawdown and win rate.</span>" +
      '<span class="sx-cmp-count" id="sxCmpHintCount" aria-live="polite"></span>';
    if (isPortal) {
      var grid = document.getElementById("mpGrid");
      if (grid) grid.parentNode.insertBefore(hint, grid);
    } else if (isDashboard) {
      /* dashboard toolbar carries the compare hint/count */
    } else {
      var sg = document.querySelector(".strategies-grid");
      if (sg) sg.parentNode.insertBefore(hint, sg);
    }

    tray = document.createElement("div");
    tray.className = "sx-cmp-tray"; tray.id = "sxCmpTray";
    tray.setAttribute("role", "region"); tray.setAttribute("aria-label", "Compare selection");
    document.body.appendChild(tray);

    dialog = document.createElement("dialog");
    dialog.className = "sx-cmp-dialog"; dialog.id = "sxCmpDialog";
    dialog.setAttribute("aria-labelledby", "sxCmpTitle");
    document.body.appendChild(dialog);
    dialog.addEventListener("click", function (e) { if (e.target === dialog) dialog.close(); });

    var liveEl = document.createElement("div");
    liveEl.id = "sxCmpLive"; liveEl.className = "sx-cmp-sr";
    liveEl.setAttribute("aria-live", "polite");
    document.body.appendChild(liveEl);

    document.addEventListener("change", function (e) {
      var t = e.target.closest("[data-cmp-toggle]");
      if (t) toggle(t.dataset.cmpToggle, t.checked);
    });
  }
  function syncTray() {
    var known = selected.filter(function (id) { return items[id]; });
    var show = known.length > 0;
    tray.classList.toggle("is-visible", show);
    document.body.classList.toggle("sx-cmp-tray-open", show);
    if (!show) { tray.innerHTML = ""; return; }
    tray.innerHTML =
      '<div class="sx-cmp-tray-title">Compare<small>' + known.length + " of " + MAX +
        (known.length < MIN ? " · select at least " + MIN : " selected") + "</small></div>" +
      '<div class="sx-cmp-chips">' + known.map(function (id) {
        return '<span class="sx-cmp-chip"><span>' + esc(items[id].label) + "</span>" +
          '<button type="button" data-cmp-remove="' + esc(id) + '" aria-label="Remove ' +
          esc(items[id].label) + ' from compare">×</button></span>';
      }).join("") + "</div>" +
      '<button type="button" class="sx-cmp-clear" data-cmp-clear>Clear</button>' +
      '<button type="button" class="sx-cmp-btn" data-cmp-open' + (known.length < MIN ? " disabled" : "") +
        ' aria-describedby="sxCmpTrayHint">Compare now</button>' +
      '<span id="sxCmpTrayHint" class="sx-cmp-sr">' +
        (known.length < MIN ? "Select at least " + MIN + " strategies to compare." : "Opens the side-by-side comparison.") +
      "</span>";
    tray.querySelector("[data-cmp-clear]").addEventListener("click", clearAll);
    tray.querySelector("[data-cmp-open]").addEventListener("click", openCompare);
    tray.querySelectorAll("[data-cmp-remove]").forEach(function (b) {
      b.addEventListener("click", function () { toggle(b.dataset.cmpRemove, false); });
    });
  }
  function syncAll() { syncToggles(); syncTray(); if (dialog && dialog.open) renderTable(); }

  /* ---------- compare table ---------- */
  function statusOf(it) {
    if (it.kind === "prebuilt") return "Pre-built template";
    var s = it.s;
    if (s.category === "crypto") return liveSeen && live[s.id] ? "Live · 24×7" : "Verified · 24×7";
    if (!s.has_csv) return "Paper · live tracking";
    return liveSeen && live[s.id] && marketOpen() ? "Live" : "Verified";
  }
  function todayCell(it) {
    if (it.kind === "prebuilt") return { html: '<span class="sx-cmp-flat">—</span><span class="sx-cmp-note">Template — no live record</span>' };
    var s = it.s, lv = live[s.id];
    var inFeed = liveSeen && lv && (marketOpen() || s.category === "crypto");
    if (inFeed) {
      var paper = !s.has_csv;
      if (!lv.traded) {
        var st = lv.status.toUpperCase();
        var lbl = st === "SCANNING" ? "Scanning · no trade yet"
          : st.indexOf("WAITING") >= 0 ? "Waiting entry · no trade yet"
          : st === "CLOSED_FOR_DAY" ? "Closed for day" : "No trade yet";
        return { html: '<span class="sx-cmp-val sx-cmp-flat">' + signed(0, s.currency, 2) + "</span>" +
          '<span class="sx-cmp-note">Today · ' + esc(lbl) + (paper ? " · paper" : "") + "</span>" };
      }
      return { html: '<span class="sx-cmp-val ' + tone(lv.total) + '">' + signed(lv.total, s.currency, 2) + "</span>" +
        '<span class="sx-cmp-note">Today · ' + (paper ? "paper MTM" : "live MTM") + "</span>" };
    }
    if (marketOpen() && s.category !== "crypto" && s.has_csv)
      return { html: '<span class="sx-cmp-flat">Awaiting feed</span><span class="sx-cmp-note">Today</span>' };
    var latest = (s.recent_sessions || [])[0];
    if (latest) return { html: '<span class="sx-cmp-val ' + tone(latest.pnl) + '">' + signed(latest.pnl, s.currency, 2) + "</span>" +
      '<span class="sx-cmp-note">Last session · ' + esc(latest.date || "") + "</span>" };
    var ls = window.__sxCmpLastSession;
    if (ls && ls.values && ls.values[s.id] != null)
      return { html: '<span class="sx-cmp-val ' + tone(ls.values[s.id]) + '">' + signed(ls.values[s.id], s.currency, 2) + "</span>" +
        '<span class="sx-cmp-note">Last session · ' + esc(fmtDate(ls.date)) + "</span>" };
    return { html: '<span class="sx-cmp-flat">' + (s.has_csv ? "No trade" : "Paper tracking") + "</span>" };
  }
  function riskLevel(dd) { return dd <= 5 ? "Low" : dd <= 10 ? "Moderate" : dd <= 20 ? "Elevated" : "High"; }
  function detailedCell(it) {
    if (it.kind === "prebuilt")
      return '<span class="sx-cmp-flat">—</span><span class="sx-cmp-note">Template — risk depends on your parameters</span>';
    var s = it.s;
    if (!s.has_csv) return '<span class="sx-cmp-flat">—</span><span class="sx-cmp-note">Paper incubation</span>';
    var rd = riskDetail[s.id];
    if (entitled[s.id] && rd) {
      var parts = [];
      if (rd.worst_day != null) parts.push("Worst day " + signed(rd.worst_day, s.currency));
      if (rd.worst_month && rd.worst_month.pnl != null)
        parts.push("Worst month " + signed(rd.worst_month.pnl, s.currency) + " (" + fmtMonth(rd.worst_month.ym) + ")");
      if (rd.max_dd != null) parts.push("Max DD " + money(-Math.abs(rd.max_dd), s.currency));
      if (rd.max_consec_losses != null) parts.push(rd.max_consec_losses + " consecutive losses");
      if (parts.length) return '<span class="sx-cmp-val" style="font-size:.84rem">' + esc(parts.join(" · ")) +
        '</span><span class="sx-cmp-note">Unlocked for your account</span>';
    }
    if (entitled[s.id])
      return '<span class="sx-cmp-locked">Unlocked</span><span class="sx-cmp-note">See View Metrics &amp; Trades for full detail</span>';
    return '<span class="sx-cmp-locked">🔒 Locked · ₹99 unlock</span>' +
      '<span class="sx-cmp-note">Worst day/month ₹, max drawdown ₹, consecutive losses. ' +
      '<a href="/portal.html?strategy=' + encodeURIComponent(s.id) + '&intent=unlock#history">Unlock ' +
      esc(s.code) + " · ₹99</a></span>";
  }
  function rowsFor(list) {
    function cell(fn) { return list.map(fn); }
    function dash(note) { return '<span class="sx-cmp-flat">—</span>' + (note ? '<span class="sx-cmp-note">' + note + "</span>" : ""); }
    return [
      { label: "Price", cells: cell(function (it) {
          return it.kind === "prebuilt"
            ? '<span class="sx-cmp-val">₹5,000</span><span class="sx-cmp-note">One-time setup · 100% code ownership</span>'
            : '<span class="sx-cmp-val">₹' + Number(it.s.monthly_license).toLocaleString("en-IN") + '/mo</span>' +
              '<span class="sx-cmp-note">Monthly license</span>';
        }) },
      { label: "Capital required", cells: cell(function (it) {
          return it.kind === "prebuilt"
            ? '<span class="sx-cmp-val">Flexible</span><span class="sx-cmp-note">Set by your lot size &amp; broker margin</span>'
            : '<span class="sx-cmp-val">' + esc(it.s.capital_label) + "</span>" +
              '<span class="sx-cmp-note">' + esc(it.s.base_lots) + " base lot" + (it.s.base_lots > 1 ? "s" : "") +
              " · keep MTM/peak-margin buffer</span>";
        }) },
      { label: "Today / last session PnL", cells: cell(function (it) { return todayCell(it).html; }) },
      { label: "Current month · gross", cells: cell(function (it) {
          if (it.kind === "prebuilt") return dash("Template — no live record");
          var cur = (it.s.monthly_returns || [])[0];
          if (!it.s.has_csv) return dash("Paper incubation");
          return cur ? '<span class="sx-cmp-val ' + tone(cur.pnl) + '">' + signed(cur.pnl, it.s.currency) + "</span>" +
            '<span class="sx-cmp-note">' + esc(fmtMonth(cur.ym)) + " · gross</span>" : dash("");
        }) },
      { label: "Full gross PnL", cells: cell(function (it) {
          if (it.kind === "prebuilt") return dash("Template — no live record");
          if (!it.s.has_csv || it.s.stats.gross_pnl == null) return dash("Paper incubation");
          return '<span class="sx-cmp-val ' + tone(it.s.stats.gross_pnl) + '">' +
            signed(it.s.stats.gross_pnl, it.s.currency, 2) + '</span><span class="sx-cmp-note">Gross basis</span>';
        }) },
      { label: "ROC", best: "max", num: function (it) {
          return it.kind === "marketplace" && it.s.has_csv ? Number(it.s.stats.roc_pct) : null; },
        cells: cell(function (it) {
          if (it.kind === "prebuilt") return dash("");
          if (!it.s.has_csv) return dash("Paper incubation");
          var r = Number(it.s.stats.roc_pct);
          return '<span class="sx-cmp-val ' + tone(r) + '">' + (r >= 0 ? "+" : "−") + Math.abs(r).toFixed(1) + "%</span>";
        }) },
      { label: "Sessions", cells: cell(function (it) {
          if (it.kind === "prebuilt") return dash("");
          return it.s.has_csv ? '<span class="sx-cmp-val">' + Number(it.s.stats.sessions).toLocaleString("en-IN") + "</span>"
            : dash("Paper incubation");
        }) },
      { label: "Period", cells: cell(function (it) {
          if (it.kind === "prebuilt") return dash("");
          return it.s.has_csv ? '<span class="sx-cmp-val" style="font-size:.84rem">' +
            esc(fmtDate(it.s.stats.date_from)) + " – " + esc(fmtDate(it.s.stats.date_to)) + "</span>"
            : dash("Forward paper testing");
        }) },
      { label: "Max drawdown · basic risk", best: "min", num: function (it) {
          return it.kind === "marketplace" && it.s.has_csv ? Number(it.s.stats.max_dd_pct) : null; },
        cells: cell(function (it) {
          if (it.kind === "prebuilt") return dash("Depends on your parameters");
          if (!it.s.has_csv) return dash("Paper incubation");
          var dd = Number(it.s.stats.max_dd_pct);
          return '<span class="sx-cmp-val">−' + dd.toFixed(1) + '%</span>' +
            '<span class="sx-cmp-note">' + riskLevel(dd) + " risk · basic summary, free</span>";
        }) },
      { label: "Detailed risk", cells: cell(detailedCell) },
      { label: "Win rate", best: "max", num: function (it) {
          return it.kind === "marketplace" && it.s.has_csv ? Number(it.s.stats.win_rate_pct) : null; },
        cells: cell(function (it) {
          if (it.kind === "prebuilt") return dash("");
          return it.s.has_csv ? '<span class="sx-cmp-val">' + Number(it.s.stats.win_rate_pct).toFixed(1) + "%</span>"
            : dash("Paper incubation");
        }) },
      { label: "Market / style", cells: cell(function (it) {
          if (it.kind === "prebuilt")
            return '<span class="sx-cmp-val" style="font-size:.84rem">' + esc(it.style) + "</span>" +
              '<span class="sx-cmp-note">' + esc(it.market) + (it.horizon ? " · " + esc(it.horizon) : "") + "</span>";
          var s = it.s;
          return '<span class="sx-cmp-val" style="font-size:.84rem">' +
            (s.category === "crypto" ? "Crypto" : "Indian") + " · " + (s.style === "buy" ? "Buying" : "Shorting") + "</span>" +
            '<span class="sx-cmp-note">' + esc(s.type) + " · " + esc(s.underlying) + " · " + esc(s.expiry_type) + "</span>";
        }) },
      { label: "Status", cells: cell(function (it) {
          return '<span class="sx-cmp-val" style="font-size:.84rem">' + esc(statusOf(it)) + "</span>";
        }) },
      { label: "Explore", cells: cell(function (it) {
          return it.kind === "prebuilt"
            ? '<a class="sx-cmp-cta" href="' + esc(it.deployHref) + '" target="_blank" rel="noopener noreferrer">Deploy this template →</a>'
            : '<a class="sx-cmp-cta" href="/portal.html?strategy=' + encodeURIComponent(it.id) + '">View Metrics &amp; Trades →</a>';
        }) }
    ];
  }
  function optionList(excludeId) {
    var mk = order.filter(function (id) { return items[id].kind === "marketplace" && selected.indexOf(id) < 0; });
    var pre = order.filter(function (id) { return items[id].kind === "prebuilt" && selected.indexOf(id) < 0; });
    function opts(ids) { return ids.map(function (id) {
      return '<option value="' + esc(id) + '">' + esc(items[id].label) +
        (items[id].kind === "marketplace" ? " — " + esc(items[id].name) : "") + "</option>"; }).join(""); }
    return (mk.length ? '<optgroup label="Live Marketplace">' + opts(mk) + "</optgroup>" : "") +
           (pre.length ? '<optgroup label="Pre-built &amp; Custom">' + opts(pre) + "</optgroup>" : "");
  }
  function renderTable() {
    var list = selected.filter(function (id) { return items[id]; }).map(function (id) { return items[id]; });
    if (!list.length) { if (dialog.open) dialog.close(); return; }
    var rows = rowsFor(list);
    var head = list.map(function (it) {
      return "<th scope=\"col\"><div class=\"sx-cmp-name\">" + esc(it.label) + "</div>" +
        '<div class="sx-cmp-sub">' + esc(it.kind === "marketplace" ? it.name : "Pre-built template") + "</div>" +
        '<div class="sx-cmp-col-actions">' +
        '<button type="button" class="sx-cmp-remove" data-cmp-col-remove="' + esc(it.id) +
          '" aria-label="Remove ' + esc(it.label) + ' from compare">Remove</button>' +
        '<label class="sx-cmp-sr" for="sxCmpReplace-' + esc(it.id) + '">Replace ' + esc(it.label) + " with</label>" +
        '<select class="sx-cmp-replace" id="sxCmpReplace-' + esc(it.id) + '" data-cmp-replace="' + esc(it.id) + '">' +
          '<option value="">Replace…</option>' + optionList(it.id) + "</select>" +
        "</div></th>";
    }).join("");
    var body = rows.map(function (row) {
      var bestIdx = -1;
      if (row.best && row.num) {
        var vals = list.map(row.num), present = vals.filter(function (v) { return v != null; });
        if (present.length >= 2 && Math.max.apply(null, present) !== Math.min.apply(null, present)) {
          var target = row.best === "max" ? Math.max.apply(null, present) : Math.min.apply(null, present);
          bestIdx = vals.indexOf(target);
        }
      }
      return '<tr><th scope="row">' + esc(row.label) + "</th>" + row.cells.map(function (c, i) {
        return '<td' + (i === bestIdx ? ' class="sx-cmp-best"' : "") + ">" + c +
          (i === bestIdx ? '<span class="sx-cmp-best-tag">Best</span>' : "") + "</td>";
      }).join("") + "</tr>";
    }).join("");
    dialog.innerHTML =
      '<div class="sx-cmp-head"><div><h2 id="sxCmpTitle">Compare strategies</h2>' +
      "<p>Side by side on published, gross-basis numbers. Basic risk is free; " +
      (list.length && list.every(function (it) { return it.kind === "prebuilt" || !it.s.has_csv || entitled[it.s.id]; })
        ? "detailed risk is unlocked for your account on the strategies below. "
        : "detailed risk stays in the ₹99 unlock unless already unlocked for your account. ") +
      "Select up to " + MAX + " strategies.</p></div>" +
      '<div class="sx-cmp-head-actions">' +
      (list.length < MAX
        ? '<label class="sx-cmp-sr" for="sxCmpAdd">Add a strategy to compare</label>' +
          '<select class="sx-cmp-add" id="sxCmpAdd"><option value="">Add strategy… (' + list.length + "/" + MAX + ")</option>" +
          optionList(null) + "</select>"
        : "") +
      '<button type="button" class="sx-cmp-close" data-cmp-close aria-label="Close compare">×</button>' +
      "</div></div>" +
      (list.length < MIN
        ? '<div class="sx-cmp-empty">Select at least ' + MIN + " strategies to compare — add one above or tick Compare on another card.</div>"
        : "") +
      '<div class="sx-cmp-scroll" tabindex="0" aria-label="Comparison table, scroll horizontally on small screens">' +
      '<table class="sx-cmp-table"><thead><tr><th scope="col"><span class="sx-cmp-sr">Metric</span></th>' +
      head + "</tr></thead><tbody>" + body + "</tbody></table></div>" +
      '<div class="sx-cmp-foot">Marketplace first month = strategy subscription + ₹999 onboarding (one-time) + ' +
      "₹1,499 Pro Care; recurring = subscription + ₹1,499 Pro Care (VPS, static IP &amp; server maintenance included). " +
      "Pre-built setup ₹5,000 one-time + ₹999 onboarding + ₹1,499/mo Pro Care. PnL is gross (0 brokerage, 0 slippage, " +
      "0 taxes) unless labelled otherwise. Past performance does not guarantee future returns. Stratexa provides " +
      "software and automation tools, not investment advice; not SEBI-registered.</div>";
    dialog.querySelector("[data-cmp-close]").addEventListener("click", function () { dialog.close(); });
    dialog.querySelectorAll("[data-cmp-col-remove]").forEach(function (b) {
      b.addEventListener("click", function () { toggle(b.dataset.cmpColRemove, false); });
    });
    dialog.querySelectorAll("[data-cmp-replace]").forEach(function (sel) {
      sel.addEventListener("change", function () {
        if (!sel.value) return;
        var idx = selected.indexOf(sel.dataset.cmpReplace);
        if (idx >= 0) selected[idx] = sel.value;
        saveSelection(); syncAll();
      });
    });
    var add = dialog.querySelector("#sxCmpAdd");
    if (add) add.addEventListener("change", function () { if (add.value) toggle(add.value, true); });
  }
  function openCompare() {
    renderTable();
    if (!dialog.open) dialog.showModal();
    var close = dialog.querySelector("[data-cmp-close]");
    if (close) close.focus();
  }

  /* ---------- boot ---------- */
  function boot() {
    buildChrome();
    if (isStrategies) scrapePrebuilt();
    var apiBase = (window.STRATEXA_CONFIG && window.STRATEXA_CONFIG.apiBase) ||
      "https://api.stratexa.in";
    fetch(apiBase + "/public/prebuilt-catalog", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) { if (data) addPrebuiltCatalog(data.prebuilt); syncAll(); })
      .catch(function () { /* public page scrape remains the fallback */ });
    fetch("/portal_summary.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (data) {
          var pre = order.slice();
          order = []; addMarketplace(data);
          pre.forEach(function (id) { if (order.indexOf(id) < 0) order.push(id); });
        }
        selected = selected.filter(function (id) { return items[id]; }).slice(0, MAX);
        saveSelection();
        if (isPortal) {
          decoratePortalCards();
          var grid = document.getElementById("mpGrid");
          if (grid) new MutationObserver(function () {
            if (grid.querySelector(".mcard[data-open]:not(.sx-cmp-cell .mcard)")) decoratePortalCards();
            syncToggles();
          }).observe(grid, { childList: true });
        }
        syncAll();
        return loadEntitlements();
      })
      .then(function () { if (dialog.open) renderTable(); })
      .catch(function () { syncAll(); });
  }
  window.addEventListener("sx:entitlements-changed", function () {
    loadEntitlements().then(function () { if (dialog && dialog.open) renderTable(); });
  });
  window.addEventListener("focus", function () {
    loadEntitlements().then(function () { if (dialog && dialog.open) renderTable(); });
  });
  window.SXCompare = { toggle: toggle, syncAll: syncAll, openCompare: openCompare,
    selected: function () { return selected.slice(); }, MAX: MAX };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
