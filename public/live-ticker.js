/*!
 * STRATEXA Global Live P&L Auto-Scrolling Ticker Bar
 * Mounts cleanly on top of every public page on www.stratexa.in.
 * Zero timestamps · Strict white-label · Click any item → /portal.html?strategy=<id>
 */
(function () {
  "use strict";
  if (document.getElementById("sx-global-ticker")) return;

  const TICKER_H = 40;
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
      font: 500 12.5px/1 "JetBrains Mono", ui-monospace, SFMono-Regular, monospace;
      font-variant-numeric: tabular-nums;
      overflow: hidden;
      color: #94a3b8;
    }
    :root[data-theme="light"] #sx-global-ticker {
      background: #ffffff;
      border-bottom: 1px solid rgba(15, 23, 42, 0.11);
      color: #475569;
    }
    #sx-global-ticker .sx-t-cap {
      flex-shrink: 0;
      height: 100%;
      padding: 0 16px;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: transparent;
      border-right: 1px solid rgba(148, 163, 184, 0.14);
      color: inherit;
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      white-space: nowrap;
      text-decoration: none;
    }
    :root[data-theme="light"] #sx-global-ticker .sx-t-cap {
      background: transparent;
      border-right-color: rgba(15, 23, 42, 0.10);
      color: #334155;
    }
    #sx-global-ticker .sx-t-dot {
      width: 8px; height: 8px; border-radius: 50%; background: #64748b;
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
      display: inline-flex; align-items: center; gap: 9px;
      height: ${TICKER_H}px; padding: 0 22px;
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
    #sx-global-ticker .sx-t-code { color: #34d399; font-weight: 700; letter-spacing:.02em; }
    :root[data-theme="light"] #sx-global-ticker .sx-t-code { color: #059669; }
    #sx-global-ticker .sx-t-up { color: #34d399; font-weight: 600; }
    :root[data-theme="light"] #sx-global-ticker .sx-t-up { color: #059669; }
    #sx-global-ticker .sx-t-dn { color: #fb7185; font-weight: 600; }
    :root[data-theme="light"] #sx-global-ticker .sx-t-dn { color: #e11d48; }
    #sx-global-ticker .sx-t-tag {
      width:7px;height:7px;border-radius:50%;background:#6ee7b7;flex-shrink:0;
    }
    #sx-global-ticker .sx-t-cap .sx-t-mtm{font-weight:700}
    #sx-global-ticker .sx-t-pause{flex-shrink:0;width:44px;height:100%;border:0;border-left:1px solid rgba(148,163,184,.16);background:transparent;color:inherit;cursor:pointer;font:600 12px "JetBrains Mono",monospace}
    #sx-global-ticker.sx-paused .sx-t-track{animation-play-state:paused}
    #sx-global-ticker .sx-t-track{animation-duration:90s}
    #sx-global-ticker .sx-t-tot {
      flex-shrink: 0; height: 100%; padding: 0 12px;
      display: inline-flex; align-items: center; gap: 6px;
      border-left: 1px solid rgba(148, 163, 184, 0.14);
      font-size: 12px; white-space: nowrap;
      background: transparent;
    }
    :root[data-theme="light"] #sx-global-ticker .sx-t-tot {
      background: transparent;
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
  let liveTotals = {}; // id -> number (today pnl, market hours / today final)
  let liveTraded = {}; // id -> bool (positions/closed legs today)
  let liveActive = false;
  let summaryLast = null; // server-persisted last completed session
  // NSE trading holidays (update yearly). Even if a holiday is missed here,
  // pre-market/after-close/weekend use last-session data, never ₹0 today.
  const HOLIDAYS = new Set(["2025-12-25","2026-01-26","2026-03-03","2026-03-26","2026-03-31","2026-04-03","2026-04-14","2026-05-01","2026-05-28","2026-06-26","2026-09-14","2026-10-02","2026-10-20","2026-11-09","2026-11-24","2026-12-25"]);
  function istDate(){const d=istNow();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
  function fmtDate(iso){if(!iso)return "";const d=new Date(iso+"T12:00:00");return d.toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"});}
  function sessionState(){
    const d=istNow(),mins=d.getHours()*60+d.getMinutes(),today=istDate();
    const tradingDay=d.getDay()>=1&&d.getDay()<=5&&!HOLIDAYS.has(today);
    const tradedToday=Object.values(liveTraded).some(Boolean);
    if(tradingDay&&mins>=555&&mins<930)return{mode:"live",date:today,label:"LIVE · TODAY"};
    if(tradingDay&&mins>=930&&(tradedToday||(summaryLast&&summaryLast.date===today)))
      return{mode:"final",date:today,label:"CLOSED · TODAY FINAL · "+fmtDate(today)};
    // pre-market, weekend, holiday, or after close with no today trades:
    // last completed session from server-persisted summary / persisted feed final
    let last=summaryLast;
    try{const saved=JSON.parse(localStorage.getItem("sxLastSession")||"null");
      if(saved&&saved.date&&(!last||saved.date>last.date))last=saved;}catch{}
    if(last)return{mode:"last",date:last.date,label:"CLOSED · LAST SESSION · "+fmtDate(last.date),last};
    return{mode:"closed",date:today,label:"CLOSED"};
  }
  function displayValues(){
    const st=sessionState();
    if(st.mode==="live"||st.mode==="final")return{st,values:liveTotals,traded:liveTraded};
    if(st.last)return{st,values:st.last.values||{},traded:Object.fromEntries(Object.entries(st.last.values||{}).map(([k,v])=>[k,v!==null&&v!==undefined]))};
    return{st,values:{},traded:{}};
  }

  function istNow(){return new Date(new Date().toLocaleString("en-US",{timeZone:"Asia/Kolkata"}));}
  function marketOpen(){const d=istNow(),day=d.getDay(),mins=d.getHours()*60+d.getMinutes();return day>=1&&day<=5&&mins>=555&&mins<930;}
  // Headline = top performer only (Ganapathy: aggregate MTM adds no customer
  // value). Every strategy still scrolls below with its own PnL, losers included.
  // Paper strategies compete on equal footing and are labelled Paper when top.
  function topPerformer(values,traded){
    let best=null;
    strategies.forEach(s=>{
      if(s.currency==="USD")return; // INR strategies only; ORION shows in track in $
      const v=values[s.id];
      if(v===null||v===undefined||traded[s.id]===false)return;
      const n=Number(v);
      if(!best||n>best.value)best={id:s.id,code:s.code,value:n,paper:!s.has_csv};
    });
    return best;
  }
  function renderCap(){
    const cap=document.getElementById("sx-t-cap"); if(!cap)return;
    const {st,values,traded}=displayValues(), top=topPerformer(values,traded);
    const mobile=window.innerWidth<640;
    const dateShort=fmtDate(st.date).replace(/ \d{4}$/,"");
    const base=mobile?(st.mode==="live"?"LIVE":st.mode==="final"?"TODAY FINAL":"LAST SESSION "+dateShort.toUpperCase())
      :(st.mode==="live"?"LIVE · TODAY":st.mode==="final"?"CLOSED · TODAY FINAL · "+fmtDate(st.date):st.mode==="last"?"LAST SESSION · "+fmtDate(st.date):"CLOSED · LAST SESSION");
    const arrow=top?(top.value>0?"▲":top.value<0?"▼":"•"):"";
    cap.innerHTML=`<span class="sx-t-dot" style="background:${st.mode==="live"?"#10b981":"#64748b"}"></span><span>${base}</span>`+(top?`<span>· TOP ${top.code}${top.paper?" · Paper":""}</span><span class="sx-t-mtm ${top.value>=0?"sx-t-up":"sx-t-dn"}">${arrow} ${fmtSigned(top.value,"INR")}</span>`:"");
    cap.title=top?`Top performer ${st.mode==="live"?"today":"last session"}: ${top.code}${top.paper?" (Paper)":""} ${fmtSigned(top.value,"INR")} · all strategies scroll below`:"";
    window.__sxSession={mode:st.mode,date:st.date,label:st.label,top,values,traded};
    const totEl=document.getElementById("sx-t-tot");
    if(totEl){const d=istNow();totEl.textContent=d.toLocaleTimeString("en-GB",{hour12:false})+" IST";}
  }
  function renderTrack() {
    const track = document.getElementById("sx-t-track");
    if (!track || !strategies.length) return;
    const isPortal = /\/portal\.html$/i.test(window.location.pathname);

    const {st,values,traded} = displayValues();
    const buildItem = (s) => {
      const hasVal = values[s.id]!==null && values[s.id]!==undefined;
      const valNum = hasVal ? Number(values[s.id]) : 0;
      const valStr = hasVal ? (traded[s.id]===false ? "No trade" : fmtSigned(valNum, s.currency)+(s.has_csv?"":" · Paper"))
        : (st.mode==="live" ? "Awaiting" : "No trade");
      const cls = hasVal&&traded[s.id]!==false ? (valNum > 0 ? "sx-t-up" : (valNum < 0 ? "sx-t-dn" : "")) : "";
      const arrow = hasVal&&traded[s.id]!==false ? (valNum > 0 ? "▲" : (valNum < 0 ? "▼" : "•")) : "";
      const tag = "";
      const href = `/portal.html?strategy=${encodeURIComponent(s.id)}`;
      const undLabel={"NIFTY 50":"Nifty","BANKNIFTY":"BankNifty","SENSEX":"Sensex","BTCUSD":"BTC","NIFTY + SENSEX":"Nifty + Sensex"}[String(s.underlying||"").trim().toUpperCase()]||String(s.underlying||"").trim();
      const nm=String(s.name||"").trim();
      const sub=!nm?undLabel:!undLabel?nm:(nm.replace(/[^a-z]/gi,"").toLowerCase().includes(undLabel.replace(/[^a-z]/gi,"").toLowerCase())?nm:undLabel+" · "+nm);
      return `<a class="sx-t-item" href="${href}" data-sx-strat="${s.id}" title="${s.code} — ${sub}" aria-label="${s.code}, ${sub}" ${isPortal ? 'data-sx-local="1"' : ""}>` +
             `<span class="sx-t-code">${s.code}</span>` +
             `<span class="${cls}">${arrow} ${valStr}</span>` +
             `<span class="sx-t-tag" aria-hidden="true"></span></a>`;
    };

    const html = strategies.map(buildItem).join("");
    track.innerHTML = html + html;

    renderCap();
  }

  function updateValuesInPlace(){renderTrack();}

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
      const closedToday=(Array.isArray(sd.closed_positions)?sd.closed_positions:[]).some(p=>String(p.exit_time||p.entry_time||"").slice(0,10)===todayIso);
      liveTraded[id]=closedToday||(Array.isArray(sd.positions)&&sd.positions.length>0)||Math.abs(Number(sd.pnl||0))>0;
    });
    if (Array.isArray(payload.standalone_bots)) {
      payload.standalone_bots.forEach(bot => {
        const id = STANDALONE_MAP[bot.id];
        if (!id) return;
        const real = Number(bot.realized_today != null ? bot.realized_today : 0);
        next[id] = real + Number(bot.unrealized || 0);
        liveTraded[id]=Math.abs(real)>0||Math.abs(Number(bot.unrealized||0))>0||(Array.isArray(bot.open_legs)&&bot.open_legs.length>0)||(Array.isArray(bot.closed_positions)&&bot.closed_positions.some(p=>String(p.exit_time||p.entry_time||"").slice(0,10)===todayIso));
      });
    }
    liveTotals = next;
    // Persist today's final so midnight feed reset never erases it.
    const st0=sessionState();
    if((st0.mode==="live"||st0.mode==="final")&&Object.values(liveTraded).some(Boolean)){
      try{localStorage.setItem("sxLastSession",JSON.stringify({date:istDate(),values:next,traded:liveTraded}));}catch{}
    }
    updateValuesInPlace();
    window.__sxLiveTotals=liveTotals; window.__sxLivePayload=payload; window.dispatchEvent(new CustomEvent("sx:live-data", { detail: payload }));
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
      `<a class="sx-t-cap" id="sx-t-cap" href="/portal.html"><span class="sx-t-dot"></span>LAST SESSION</a>` +
      `<div class="sx-t-vp"><div class="sx-t-track" id="sx-t-track"></div></div>` +
      `<div class="sx-t-tot" id="sx-t-tot">--:--:-- IST</div>` +
      `<button class="sx-t-pause" id="sx-t-pause" aria-label="Pause ticker" title="Pause ticker" aria-hidden="false">▮▮</button>`;
    document.body.prepend(bar);
    renderCap(); setInterval(renderCap,1000);
    document.getElementById("sx-t-pause").addEventListener("click",function(){const paused=bar.classList.toggle("sx-paused");this.textContent=paused?"▶":"▮▮";this.setAttribute("aria-label",paused?"Resume ticker":"Pause ticker");});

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
          summaryLast = data.last_session || null;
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
