/*!
 * STRATEXA Global Live P&L Auto-Scrolling Ticker Bar
 * Mounts cleanly on top of every public page on www.stratexa.in.
 * Zero timestamps · Strict white-label · Click any item → /portal.html?strategy=<id>
 */
(function () {
  "use strict";
  if (document.getElementById("sx-global-ticker")) return;

  const TICKER_H = 32;
  const SUMMARY_URL = "/portal_summary.json";
  const LIVE_ENDPOINTS = [
    "https://dashboard.stratexa.in/api/status",
    "https://anand.stratexa.in/api/status",
  ];
  const CORE_MAP = {
    strat_1: "strategy_1", strat_2: "strategy_2", strat_3: "strategy_3",
    strat_4a: "strategy_4a", strat_4b: "strategy_4b", strat_5: "strategy_5",
    strat_6: "strategy_6", strat_7: "strategy_7", strat_7b: "strategy_8",
    strat_8: "strategy_9", strat_9: "strategy_10", strat_10: "strategy_11",
    strat_11: "strategy_12", strat_btc: "strategy_btc",
  };
  const STANDALONE_MAP = {
    big_candle_itm1_h400: "strat_bc",
    opt_orb30_step2010: "strat_orb",
    short_4lot_r2_notp: "strat_4l",
    hw_buy_ce: "strat_hw",
    decay_momentum: "strat_dm",
  };

  const css = `
    html.sx-has-ticker { scroll-padding-top: 118px; }
    html.sx-has-ticker body { padding-top: ${TICKER_H}px; }
    html.sx-has-ticker .navbar { top: ${TICKER_H}px !important; }
    @media (max-width: 768px) {
      html.sx-has-ticker .nav-menu { top: ${80 + TICKER_H}px !important; }
    }
    #sx-global-ticker {
      position: fixed;
      top: 0; left: 0; right: 0;
      height: ${TICKER_H}px;
      z-index: 1050;
      display: flex;
      align-items: center;
      background: rgba(8, 12, 23, 0.96);
      border-bottom: 1px solid rgba(148, 163, 184, 0.14);
      backdrop-filter: blur(10px);
      font: 500 11px/1 "JetBrains Mono", ui-monospace, SFMono-Regular, monospace;
      font-variant-numeric: tabular-nums;
      overflow: hidden;
      color: #94a3b8;
    }
    :root[data-theme="light"] #sx-global-ticker {
      background: rgba(255, 255, 255, 0.96);
      border-bottom: 1px solid rgba(15, 23, 42, 0.11);
      color: #475569;
    }
    #sx-global-ticker .sx-t-cap {
      flex-shrink: 0;
      height: 100%;
      padding: 0 12px;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: rgba(16, 185, 129, 0.10);
      border-right: 1px solid rgba(148, 163, 184, 0.14);
      color: #34d399;
      font-size: 9.5px;
      font-weight: 700;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      white-space: nowrap;
      text-decoration: none;
    }
    :root[data-theme="light"] #sx-global-ticker .sx-t-cap {
      background: rgba(16, 185, 129, 0.12);
      border-right-color: rgba(15, 23, 42, 0.10);
      color: #059669;
    }
    #sx-global-ticker .sx-t-dot {
      width: 6px; height: 6px; border-radius: 50%; background: #10b981;
      animation: sxTickerPulse 2s infinite;
    }
    @keyframes sxTickerPulse {
      0%, 100% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.55); }
      60% { box-shadow: 0 0 0 5px rgba(16, 185, 129, 0); }
    }
    #sx-global-ticker .sx-t-vp {
      flex: 1; overflow: hidden; height: 100%; display: flex; align-items: center;
    }
    #sx-global-ticker .sx-t-track {
      display: flex; align-items: center; white-space: nowrap; will-change: transform;
      animation: sxTickerScroll 64s linear infinite;
    }
    #sx-global-ticker:hover .sx-t-track { animation-play-state: paused; }
    @keyframes sxTickerScroll {
      from { transform: translateX(0); }
      to { transform: translateX(-50%); }
    }
    #sx-global-ticker a.sx-t-item {
      display: inline-flex; align-items: center; gap: 7px;
      height: ${TICKER_H}px; padding: 0 16px;
      border-right: 1px solid rgba(148, 163, 184, 0.12);
      color: inherit; text-decoration: none;
      transition: background 140ms ease, color 140ms ease;
    }
    :root[data-theme="light"] #sx-global-ticker a.sx-t-item {
      border-right-color: rgba(15, 23, 42, 0.08);
    }
    #sx-global-ticker a.sx-t-item:hover {
      background: rgba(16, 185, 129, 0.10); color: #f1f5f9;
    }
    :root[data-theme="light"] #sx-global-ticker a.sx-t-item:hover { color: #0f172a; }
    #sx-global-ticker .sx-t-code { color: #f1f5f9; font-weight: 700; }
    :root[data-theme="light"] #sx-global-ticker .sx-t-code { color: #0f172a; }
    #sx-global-ticker .sx-t-up { color: #34d399; font-weight: 600; }
    :root[data-theme="light"] #sx-global-ticker .sx-t-up { color: #059669; }
    #sx-global-ticker .sx-t-dn { color: #fb7185; font-weight: 600; }
    :root[data-theme="light"] #sx-global-ticker .sx-t-dn { color: #e11d48; }
    #sx-global-ticker .sx-t-tag {
      font-size: 8.5px; letter-spacing: 0.06em; opacity: 0.65; text-transform: uppercase;
    }
    #sx-global-ticker .sx-t-tot {
      flex-shrink: 0; height: 100%; padding: 0 12px;
      display: inline-flex; align-items: center; gap: 6px;
      border-left: 1px solid rgba(148, 163, 184, 0.14);
      font-size: 10.5px; white-space: nowrap;
      background: rgba(15, 22, 38, 0.72);
    }
    :root[data-theme="light"] #sx-global-ticker .sx-t-tot {
      background: rgba(248, 246, 240, 0.92);
      border-left-color: rgba(15, 23, 42, 0.10);
    }
    @media (max-width: 640px) {
      #sx-global-ticker .sx-t-tot { display: none; }
      #sx-global-ticker .sx-t-cap { padding: 0 9px; font-size: 8.5px; }
    }
    @media (prefers-reduced-motion: reduce) {
      #sx-global-ticker .sx-t-track { animation: none; overflow-x: auto; }
    }
  `;

  function fmtSigned(v, cur) {
    const n = Number(v || 0);
    const sg = n > 0 ? "+" : (n < 0 ? "−" : "");
    const a = Math.abs(n);
    if (cur === "USD") return `${sg}$${a.toFixed(2)}`;
    return `${sg}₹${a.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
  }

  let strategies = [];
  let liveTotals = {}; // id -> number (today pnl)
  let liveActive = false;

  function renderTrack() {
    const track = document.getElementById("sx-t-track");
    if (!track || !strategies.length) return;
    const isPortal = /\/portal\.html$/i.test(window.location.pathname);

    const buildItem = (s) => {
      const hasLive = liveActive && Object.prototype.hasOwnProperty.call(liveTotals, s.id);
      const valNum = hasLive ? liveTotals[s.id] : (s.stats ? s.stats.roc_pct : 0);
      const valStr = hasLive
        ? fmtSigned(valNum, s.currency)
        : (s.has_csv ? `${valNum >= 0 ? "+" : ""}${valNum.toFixed(1)}% 3Y` : "PAPER");
      const cls = valNum > 0 ? "sx-t-up" : (valNum < 0 ? "sx-t-dn" : "");
      const arrow = valNum > 0 ? "▲" : (valNum < 0 ? "▼" : "•");
      const tag = s.category === "crypto" ? "CRYPTO" : (s.has_csv ? "INDIA" : "PAPER");
      const href = `/portal.html?strategy=${encodeURIComponent(s.id)}`;
      return `<a class="sx-t-item" href="${href}" data-sx-strat="${s.id}" ${isPortal ? 'data-sx-local="1"' : ""}>` +
             `<span class="sx-t-code">${s.code}</span>` +
             `<span class="${cls}">${arrow} ${valStr}</span>` +
             `<span class="sx-t-tag">${tag}</span></a>`;
    };

    const html = strategies.map(buildItem).join("");
    track.innerHTML = html + html;

    const totEl = document.getElementById("sx-t-tot");
    if (totEl) {
      if (liveActive) {
        const sumInr = strategies
          .filter(s => s.currency !== "USD" && Object.prototype.hasOwnProperty.call(liveTotals, s.id))
          .reduce((a, s) => a + Number(liveTotals[s.id] || 0), 0);
        totEl.innerHTML = `LIVE: <span class="${sumInr >= 0 ? "sx-t-up" : "sx-t-dn"}">${fmtSigned(sumInr, "INR")}</span>`;
      } else {
        totEl.innerHTML = `<span style="opacity:.75;">${strategies.length} ENGINES</span>`;
      }
    }
  }

  function updateValuesInPlace() {
    if (!document.querySelector("#sx-t-track a.sx-t-item")) { renderTrack(); return; }
    document.querySelectorAll("#sx-t-track a.sx-t-item").forEach(a => {
      const id = a.getAttribute("data-sx-strat");
      const s = strategies.find(x => x.id === id);
      if (!s) return;
      const hasLive = liveActive && Object.prototype.hasOwnProperty.call(liveTotals, id);
      if (!hasLive) return;
      const v = Number(liveTotals[id] || 0);
      const span = a.children[1];
      if (!span) return;
      span.className = v > 0 ? "sx-t-up" : (v < 0 ? "sx-t-dn" : "");
      span.textContent = `${v > 0 ? "▲" : (v < 0 ? "▼" : "•")} ${fmtSigned(v, s.currency)}`;
    });
    const totEl = document.getElementById("sx-t-tot");
    if (totEl && liveActive) {
      const sumInr = strategies
        .filter(s => s.currency !== "USD" && Object.prototype.hasOwnProperty.call(liveTotals, s.id))
        .reduce((a, s) => a + Number(liveTotals[s.id] || 0), 0);
      totEl.innerHTML = `LIVE: <span class="${sumInr >= 0 ? "sx-t-up" : "sx-t-dn"}">${fmtSigned(sumInr, "INR")}</span>`;
    }
  }

  async function pollLive() {
    let payload = null;
    for (const ep of LIVE_ENDPOINTS) {
      try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 2200);
        const r = await fetch(ep, { signal: ctrl.signal, cache: "no-store", mode: "cors" });
        clearTimeout(tid);
        if (r.ok) { payload = await r.json(); break; }
      } catch {}
    }
    if (!payload) return;
    liveActive = true;
    const todayIso = /^\d{4}-\d{2}-\d{2}$/.test(String(payload.last_update || "").slice(0, 10))
      ? String(payload.last_update).slice(0, 10)
      : new Date().toISOString().slice(0, 10);

    const next = {};
    Object.entries(CORE_MAP).forEach(([id, key]) => {
      const sd = payload[key];
      if (!sd) return;
      const real = (Array.isArray(sd.closed_positions) ? sd.closed_positions : [])
        .filter(p => String(p.exit_time || p.entry_time || "").slice(0, 10) === todayIso)
        .reduce((a, p) => a + Number(p.pnl || 0), 0);
      next[id] = real + Number(sd.pnl || 0);
    });
    if (Array.isArray(payload.standalone_bots)) {
      payload.standalone_bots.forEach(bot => {
        const id = STANDALONE_MAP[bot.id];
        if (!id) return;
        const real = Number(bot.realized_today != null ? bot.realized_today : 0);
        next[id] = real + Number(bot.unrealized || 0);
      });
    }
    liveTotals = next;
    updateValuesInPlace();
    window.dispatchEvent(new CustomEvent("sx:live-data", { detail: payload }));
  }

  function mount() {
    const style = document.createElement("style");
    style.id = "sx-global-ticker-style";
    style.textContent = css;
    document.head.appendChild(style);
    document.documentElement.classList.add("sx-has-ticker");

    const bar = document.createElement("div");
    bar.id = "sx-global-ticker";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "STRATEXA Live Strategy P&L Ticker");
    bar.innerHTML =
      `<a class="sx-t-cap" href="/portal.html"><span class="sx-t-dot"></span>Live P&amp;L</a>` +
      `<div class="sx-t-vp"><div class="sx-t-track" id="sx-t-track"></div></div>` +
      `<div class="sx-t-tot" id="sx-t-tot">LOADING…</div>`;
    document.body.prepend(bar);

    bar.addEventListener("click", (e) => {
      const a = e.target.closest("a.sx-t-item[data-sx-local='1']");
      if (!a) return;
      const id = a.getAttribute("data-sx-strat");
      if (id && typeof window.sxOpenStrategy === "function") {
        e.preventDefault();
        window.sxOpenStrategy(id);
      }
    });

    fetch(SUMMARY_URL, { cache: "no-store" })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (data && Array.isArray(data.strategies)) {
          strategies = data.strategies;
          renderTrack();
          pollLive();
          setInterval(pollLive, 5000);
        }
      })
      .catch(() => {});
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  } else {
    mount();
  }
})();
