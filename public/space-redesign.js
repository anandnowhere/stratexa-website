/* Space redesign chrome + honest live summary. No auth/payment logic here. */
(function(){
 const path=location.pathname.replace(/\/$/,'')||'/';
 const theme=new URLSearchParams(location.search).get('theme')||localStorage.getItem('theme')||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');
 document.documentElement.dataset.theme=theme;
 document.querySelectorAll('img[data-logo]').forEach(img=>{const src=(window.SX_BROKER_LOGOS||{})[img.dataset.logo];if(src)img.src=src;});
 const navItems=[['Home','/'],['Strategies','/portal.html'],['Pricing','/pricing.html'],['Insights','/blogs.html'],['About','/about.html'],['FAQ','/faq.html'],['Customer Login','/login.html']];
 document.querySelectorAll('.nav-menu').forEach(menu=>{
   menu.innerHTML=navItems.map(([label,href])=>{
     const active=(href==='/'&&path==='/')||path===href||(label==='Strategies'&&path==='/strategies.html');
     return `<a href="${href}" class="nav-link${active?' active':''}">${label}</a>`;
   }).join('')+'<a href="/#consultation" class="nav-link sx-nav-cta">Book Free Consultation</a>';
 });
 // Theme toggle: legacy main.js/portal scripts ALSO bind this button, so a
 // click toggled twice and appeared broken. Replace node to strip legacy
 // listeners, then bind exactly once. Login #themeBtn gets same treatment.
 document.querySelectorAll('.theme-toggle-btn,#themeBtn').forEach(oldBtn=>{
   const btn=oldBtn.cloneNode(false); oldBtn.replaceWith(btn);
   if(btn.id==='themeBtn')btn.classList.add('theme-toggle-btn');
   const paint=()=>{btn.textContent=document.documentElement.dataset.theme==='light'?'☾':'☀';
     btn.setAttribute('aria-label','Toggle colour theme');
     btn.setAttribute('aria-pressed',document.documentElement.dataset.theme==='dark'?'true':'false');};
   paint();
   btn.addEventListener('click',()=>{
     const next=document.documentElement.dataset.theme==='light'?'dark':'light';
     document.documentElement.dataset.theme=next;localStorage.setItem('theme',next);paint();
   });
 });
 // Mobile menu: one handler for every page. Capture-phase + stopPropagation
 // so legacy main.js/portal bindings cannot double-toggle. Close on link,
 // Escape, outside tap, or resize to desktop; lock body scroll while open.
 (function(){
   const menu=document.getElementById('nav-menu');
   const btn=document.querySelector('.nav-toggle,.sx-nav-toggle');
   if(!menu||!btn)return;
   btn.setAttribute('aria-expanded','false');btn.setAttribute('aria-controls','nav-menu');
   const setOpen=open=>{menu.classList.toggle('active',open);
     document.body.classList.toggle('sx-menu-open',open);
     btn.setAttribute('aria-expanded',open?'true':'false');};
   document.addEventListener('click',e=>{
     if(e.target.closest('.nav-toggle,.sx-nav-toggle')){
       e.preventDefault();e.stopPropagation();
       setOpen(!menu.classList.contains('active'));return;}
     if(menu.classList.contains('active')&&!e.target.closest('.nav-menu'))setOpen(false);
   },true);
   menu.addEventListener('click',e=>{if(e.target.closest('a'))setOpen(false);});
   document.addEventListener('keydown',e=>{
     if(e.key==='Escape'&&menu.classList.contains('active')){setOpen(false);btn.focus();}});
   window.addEventListener('resize',()=>{if(innerWidth>1180&&menu.classList.contains('active'))setOpen(false);},{passive:true});
 })();
 // Smooth page transitions: prefetch internal pages on hover/focus/touch,
 // subtle fade-out fallback where cross-document View Transitions unsupported.
 (function(){
   const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
   const prefetched=new Set();
   const internal=a=>{try{const u=new URL(a.href,location.href);
     return u.origin===location.origin&&/\.html$|^\/$/.test(u.pathname)&&u.pathname!==location.pathname;}catch{return false}};
   const prefetch=a=>{if(!internal(a)||prefetched.has(a.href))return;prefetched.add(a.href);
     const l=document.createElement('link');l.rel='prefetch';l.href=a.href;l.as='document';document.head.appendChild(l);};
   document.addEventListener('mouseover',e=>{const a=e.target.closest('a[href]');if(a)prefetch(a)},{passive:true});
   document.addEventListener('focusin',e=>{const a=e.target.closest&&e.target.closest('a[href]');if(a)prefetch(a)});
   document.addEventListener('touchstart',e=>{const a=e.target.closest('a[href]');if(a)prefetch(a)},{passive:true});
   if(!reduced&&!('startViewTransition' in document)){
     document.addEventListener('click',e=>{
       if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
       const a=e.target.closest('a[href]');if(!a||a.target==='_blank'||a.hasAttribute('download')||!internal(a))return;
       e.preventDefault();document.documentElement.classList.add('sx-leaving');
       setTimeout(()=>{location.href=a.href},140);
     });
   }
   window.addEventListener('pageshow',()=>document.documentElement.classList.remove('sx-leaving'));
 })();
 // Strategies hub switch on both marketplace and pre-built pages.
 if(path==='/portal.html'||path==='/strategies.html'){
   const main=document.querySelector('main'); if(main){
     const wrap=document.createElement('div');wrap.className='sx-hub-switch';
     wrap.innerHTML=`
      <a class="sx-hub-card ${path==='/portal.html'?'active':''}" href="/portal.html"><span class="sx-kicker">Monthly license</span><h2>Live Marketplace</h2><p>Running strategies with live session PnL, open positions and LTPs during market hours.</p></a>
      <a class="sx-hub-card ${path==='/strategies.html'?'active':''}" href="/strategies.html"><span class="sx-kicker">One-time setup</span><h2>Pre-built &amp; Custom</h2><p>Deploy a proven template or bring your own strategy for automation.</p></a>`;
     const anchorEl=document.querySelector('.desk-top')||main;
     anchorEl.parentNode.insertBefore(wrap,anchorEl);
   }
 }
 // Insights filters: filter existing article cards by visible text.
 if(path==='/blogs.html'){
   const grid=document.querySelector('.articles-grid,.blog-grid,main section:nth-of-type(2) .container');
   if(grid){const bar=document.createElement('div');bar.className='sx-insight-filters';
     ['All','Execution','Backtesting','Risk','Brokers'].forEach((f,i)=>{const b=document.createElement('button');b.textContent=f;if(!i)b.className='active';
       b.onclick=()=>{bar.querySelectorAll('button').forEach(x=>x.classList.remove('active'));b.classList.add('active');
       document.querySelectorAll('.article-card').forEach(c=>c.style.display=(f==='All'||c.textContent.toLowerCase().includes(f.toLowerCase().slice(0,6)))?'':'none');};
       bar.appendChild(b);});grid.prepend(bar);}
 }
 // Legal tabs.
 if(['/terms.html','/privacy.html','/refund.html','/cookie.html'].includes(path)){
   const main=document.querySelector('main');if(main){const tabs=document.createElement('nav');tabs.className='sx-legal-tabs';
   tabs.innerHTML=[['Terms','/terms.html'],['Privacy','/privacy.html'],['Refunds','/refund.html'],['Cookies','/cookie.html']]
     .map(([l,h])=>`<a class="${path===h?'active':''}" href="${h}">${l}</a>`).join('');main.prepend(tabs);}
 }
   /* Conversion: pricing calculator + timeline + risk (published prices/data only) */
   function money(n){return '₹'+Number(n||0).toLocaleString('en-IN')}
   function timelineHTML(){return `<section class="sx-conv"><span class="sx-kicker">After you pay</span><h2>What happens next</h2>
     <ol class="sx-timeline">
      <li><strong>1 · Sign up + verify phone</strong><span>Create your account with Google, email or chosen username, then verify your WhatsApp number — mandatory for every account. No OTP is sent; you send the dashboard code to Stratexa on WhatsApp and the desk confirms it.</span></li>
      <li><strong>2 · Pay</strong><span>License/setup via Razorpay; payment is verified server-side.</span></li>
      <li><strong>3 · Broker API + IP whitelist</strong><span>Desk-assisted today: we confirm broker API access and static-IP whitelisting with you.</span></li>
      <li><strong>4 · VPS + dashboard link</strong><span>Your server slot is queued after payment verification and linked to your dashboard; provisioning is desk-assisted until full automation is enabled.</span></li>
      <li><strong>5 · First session</strong><span>Forward-test first if you prefer, then deploy with square-off control in your dashboard.</span></li>
     </ol>
     <div class="sx-risk"><strong>Risk, plainly:</strong> Past performance does not guarantee future returns. Live Running records use live-market tracking with simulated (paper) execution, combining gross backtest + forward tracking; published records are gross (0 brokerage, 0 slippage, 0 taxes) unless labelled otherwise; basic risk and overall returns are free, while worst day/month ₹ and exact history are in the ₹249 unlock. You keep square-off / kill-switch control. Stratexa provides software and automation tools, not investment advice, and is not a SEBI-registered investment advisor or research analyst.</div></section>`}
   if(location.pathname.endsWith('pricing.html')){
     const main=document.querySelector('main');
     if(main){const wrap=document.createElement('div');wrap.className='container';
       wrap.innerHTML=timelineHTML();main.appendChild(wrap);}
   }
  /* Entitlement state for unlock CTAs: never ask an entitled account to pay
     again, and never flash the ₹249 ask before the check resolves. Signed-out
     (401) resolves as unentitled. Refetched on focus/pageshow and whenever
     the portal reports a change, so account switches update in place. */
  const sxEnt={ready:false,ids:new Set(),loading:null};
  function sxLoadEntitlements(){
    if(sxEnt.loading)return sxEnt.loading;
    const ensure=window.StratexaCustomer?Promise.resolve():new Promise(res=>{
      const load=src=>new Promise(r=>{const el=document.createElement('script');el.src=src;el.onload=r;el.onerror=r;document.head.appendChild(el);});
      load('/config.js').then(()=>load('/customer-auth.js')).then(res);
    });
    sxEnt.loading=ensure.then(()=>window.StratexaCustomer?window.StratexaCustomer.entitlements():null)
      .then(data=>{
        const list=(data&&(data.unlocks||data.entitlements||data.strategies))||[];
        sxEnt.ids=new Set(list.map(x=>typeof x==='string'?x:(x.strategy_id||x.id)).filter(Boolean));
      })
      .catch(()=>{sxEnt.ids=new Set();})
      .then(()=>{sxEnt.ready=true;sxEnt.loading=null;
        if(window.__sxRenderRisk)window.__sxRenderRisk();});
    return sxEnt.loading;
  }
  window.addEventListener('sx:entitlements-changed',e=>{
    const ids=e&&e.detail&&e.detail.unlocked;
    if(Array.isArray(ids)){sxEnt.ids=new Set(ids);sxEnt.ready=true;
      if(window.__sxRenderRisk)window.__sxRenderRisk();}
    else sxLoadEntitlements();
  });
  window.addEventListener('focus',sxLoadEntitlements);
  window.addEventListener('pageshow',sxLoadEntitlements);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sxLoadEntitlements();});
  sxLoadEntitlements();
  function sxUnlockBanner(st){
    if(!st.has_csv)return '';
    if(!sxEnt.ready)
      return `<div class="sx-risk-unlock sx-risk-unlock--checking" aria-busy="true"><div><strong>Full history &amp; detailed risk</strong><p>Checking your account's unlock status…</p></div></div>`;
    if(sxEnt.ids.has(st.id))
      return `<div class="sx-risk-unlock sx-risk-unlock--done"><div><strong>✓ Full history unlocked</strong><p>${st.code} full monthly history, worst day/month ₹, max drawdown ₹ + recovery, consecutive losses, full equity/drawdown curves, day-wise blotter and full trade-by-trade CSV are unlocked for your account — no further payment needed.</p></div><span class="sx-risk-actions"><a class="sx-risk-cta" href="#history">View full history</a><a class="sx-risk-cta sx-risk-cta--ghost" href="#deploy">Subscribe to ${st.code}</a></span></div>`;
    return `<div class="sx-risk-unlock"><div><strong>🔓  ₹249 unlock adds the full picture</strong><p>Full monthly history, worst day/month ₹, max drawdown ₹ + recovery, consecutive losses, full equity/drawdown curves, day-wise blotter and full trade-by-trade CSV — entitled accounts only.</p></div><a class="sx-risk-cta" href="/portal.html?strategy=${encodeURIComponent(st.id)}&intent=unlock#history">Unlock full history · ₹249</a></div>`;
  }
   fetch('/portal_summary.json',{cache:'no-store'}).then(r=>r.json()).then(data=>{
     const list=data.strategies||[];
     const sel=document.getElementById('sxCalcLicense');
     if(sel){sel.innerHTML=list.map(x=>`<option value="${x.monthly_license}">${x.code} — ${money(x.monthly_license)}/month</option>`).join('');if(window.__sxCalcUpd)window.__sxCalcUpd();}
     const renderRisk=()=>{const rv=document.getElementById('sxRiskVals');if(!rv)return;
       const code=(document.getElementById('heroCode')||{}).textContent;const st=list.find(x=>x.code===code)||list[0];if(!st)return;
       const dd=Number(st.stats.max_dd_pct||0);const lvl=dd<=5?'Low':dd<=10?'Moderate':dd<=20?'Elevated':'High';
       const cur=(st.monthly_returns||[])[0];
       const row=(k,v,icon)=>`<div class="sx-risk-row"><span><i aria-hidden="true">${icon}</i>${k}</span><b>${v}</b></div>`;
       const meterPct=st.has_csv?Math.min(100,Math.max(0,dd/25*100)):0; // 0–25% scale, capped
       const lvlCls=lvl==='Low'?'low':lvl==='Moderate'?'mod':lvl==='Elevated'?'elev':'high';
       rv.innerHTML=`<div class="sx-risk-head">
         <div class="sx-risk-chips"><span class="sx-risk-chip">◆ ${st.code}</span><span class="sx-risk-chip sx-risk-chip--${lvlCls}">${lvl} risk</span><span class="sx-risk-chip">${st.has_csv?'Backtest-verified + live feed':'Paper / live tracking'}</span></div>
         <div class="sx-risk-meter" role="img" aria-label="Max drawdown ${dd.toFixed(1)} percent, ${lvl} risk"><div class="sx-risk-meter-top"><span>Max drawdown</span><strong>${st.has_csv?dd.toFixed(1)+'%':'—'}</strong></div><div class="sx-risk-meter-track"><i class="sx-risk-meter-fill sx-risk-meter-fill--${lvlCls}" style="width:${meterPct.toFixed(1)}%"></i><i class="sx-risk-meter-marker" style="left:${meterPct.toFixed(1)}%"></i></div><div class="sx-risk-meter-scale"><span style="width:20%">Low ≤5%</span><span style="width:20%">Moderate ≤10%</span><span style="width:40%">Elevated ≤20%</span><span style="width:20%">High &gt;20%</span></div></div>
       </div>
       <div class="sx-risk-grid">
         ${row('Current month',cur?money(cur.pnl)+' gross':'—','◷')}
         ${row('Capital required',(st.capital_label||'—')+' · '+(st.base_lots||1)+' base lot'+((st.base_lots||1)>1?'s':'')+'. Exchange margin as applicable in your broker account; keep buffer for MTM/peak margin.','₹')}
         ${row('Control','Square-off / kill-switch in your dashboard','⏻')}
         ${row('Costs','Gross basis · 0 brokerage / slippage / taxes in records','≡')}
       </div>
       ${sxUnlockBanner(st)}
       <p class="sx-risk-note">Past performance ≠ future returns. Software &amp; automation tools, not investment advice; not SEBI-registered.</p>`;};
    window.__sxRenderRisk=renderRisk;
     renderRisk();
     const hc=document.getElementById('heroCode');
     if(hc&&window.MutationObserver)new MutationObserver(renderRisk).observe(hc,{childList:true,characterData:true,subtree:true});
   }).catch(()=>{});
   if(location.pathname.endsWith('portal.html')){
     const bar=document.createElement('div');bar.className='sx-sticky-cta';
     bar.innerHTML='<a href="#deploy" class="sx-cta-primary">Subscribe</a><a href="#live">Watch live</a><a href="https://wa.me/919150087233" target="_blank" rel="noopener noreferrer">Talk to us</a>';
     document.body.appendChild(bar);
     const cfg=document.getElementById('deploy');
     if(cfg){const sec=document.createElement('section');sec.className='sx-risk-section';
       sec.innerHTML='<div class="sx-risk sx-risk-detail" id="sxRiskDetail"><h3 class="sx-risk-title">Before you subscribe</h3><div id="sxRiskVals">Loading risk summary…</div></div>';
       const lower=cfg.closest('section.lower')||cfg.parentElement;
       lower.insertAdjacentElement('afterend',sec);}
   }
 // Homepage: Space-fidelity LiveBar, hero and Strategy marketplace panel.
 if(path==='/'){
   const fmt=v=>{const n=Number(v||0);return (n>0?'+':n<0?'-':'')+'₹'+Math.abs(Math.round(n)).toLocaleString('en-IN');};
   const ist=()=>new Date(new Date().toLocaleString('en-US',{timeZone:'Asia/Kolkata'}));
   const clock=()=>ist().toLocaleTimeString('en-GB',{hour12:false})+' IST';
   const marketOpen=()=>{const d=ist(),m=d.getHours()*60+d.getMinutes();return d.getDay()>=1&&d.getDay()<=5&&m>=555&&m<930;};
   // Hero copy exactly as Space
   const title=document.querySelector('.hero-title');
   if(title)title.innerHTML='Transform your trading ideas into <span class="text-glow-green">automated systems</span>';
   const sub=document.querySelector('.hero-subtitle');
   if(sub)sub.textContent='Custom algorithmic trading solutions — from strategy development and backtesting to secure cloud deployment and 24/7 support. Indian Equities, F&O, Currency Derivatives and Crypto.';
   const quote=document.querySelector('.hero-quote');
   if(quote)quote.innerHTML='&ldquo;You define the strategy. We build the automation.&rdquo;';
   const actions=document.querySelector('.hero-actions');
   if(actions)actions.innerHTML='<a href="/portal.html" class="btn btn-primary btn-lg">Run a proven strategy <span aria-hidden="true">→</span></a><a href="/strategies.html" class="btn btn-secondary btn-lg">Automate my strategy</a><div class="sx-hero-funnel"><a href="/portal.html">Watch live free</a><span>→</span><a href="/portal.html">₹249 full history</a><span>→</span><a href="/login.html">Create account &amp; watchlist</a><span>→</span><a href="/portal.html">Subscribe</a></div><div class="sx-proof-strip"><span>19 strategies</span><span>Live positions feed</span><span>100% code ownership · pre-built/custom</span><span>Mutual NDA</span></div>';
   const heroContent=document.querySelector('.hero-content');
   if(heroContent&&!heroContent.querySelector('.sx-hero-stats')){
     const stats=document.createElement('div');stats.className='sx-hero-stats';
     stats.innerHTML='<div><span>DEPLOY IN</span><strong>48 hrs</strong><small>Pre-built library</small></div><div><span>EXECUTION</span><strong>Sub-150ms</strong><small>Direct API bindings</small></div><div><span>CODE OWNERSHIP</span><strong>100%</strong><small>Pre-built/custom · marketplace licensed</small></div>';
     heroContent.appendChild(stats);
   }
   const main=document.querySelector('main');
   let bar=null;
   if(main){bar=document.createElement('div');bar.className='sx-livebar';
     bar.innerHTML=`<div class="sx-livebar-inner">
       <div class="sx-livebar-row"><span class="sx-standby-dot"></span><strong class="sx-standby" id="sxStandby">STANDBY</strong><span class="sx-dim" id="sxSessionNote">Checking market session…</span><span class="sx-mono sx-clock" id="sxLiveClock">${clock()}</span>
       <span class="sx-livebar-total"><span id="sxSessionScope">Last session</span> top performer <strong class="sx-mono" id="sxTopMtm">—</strong></span></div>
       <div class="sx-livebar-row sx-livebar-sub"><span class="sx-top-performers" id="sxTopPerformers">Top last session: awaiting data</span><span class="sx-feed-note" id="sxFeedNote">Live positions feed connecting</span></div>
     </div>`;
     main.prepend(bar);
     setInterval(()=>{const c=document.getElementById('sxLiveClock');if(c)c.textContent=clock();
       const pc=document.getElementById('sxPanelClock');if(pc)pc.textContent=clock();},1000);
   }
   const panel=document.querySelector('.chart-card-wrapper,.chart-card');
   let featured=[];let codeById={};let stratById={};
   // Uniform subtitle: underlying + published strategy name (from portal_summary
   // metadata only; name already carries the underlying for most strategies).
   const undLabel=u=>({'NIFTY 50':'Nifty','BANKNIFTY':'BankNifty','SENSEX':'Sensex','BTCUSD':'BTC','NIFTY + SENSEX':'Nifty + Sensex'}[String(u||'').trim().toUpperCase()]||String(u||'').trim());
   const subtitle=st=>{const name=String(st.name||'').trim();const und=undLabel(st.underlying);
     if(!name)return und; if(!und)return name;
     const key=und.replace(/[^a-z]/gi,'').toLowerCase();
     return name.replace(/[^a-z]/gi,'').toLowerCase().includes(key)?name:und+' · '+name;};
   const fmtD=iso=>iso?new Date(String(iso).slice(0,10)+'T12:00:00+05:30').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}):'';
   function renderPanel(){
     if(!panel||!featured.length)return;
     const sess=window.__sxSession||{};const totals=sess.values||window.__sxLiveTotals||{};
     panel.classList.add('sx-market-panel');
     const rankedIds=Object.keys(totals).sort((a,b)=>Number(totals[b])-Number(totals[a]));
     const rows=rankedIds.filter(id=>totals[id]!==null&&totals[id]!==undefined).length?rankedIds.filter(id=>totals[id]!==null&&totals[id]!==undefined).slice(0,5).map(id=>stratById[id]||{id,code:codeById[id]||id,name:'',has_csv:true}).filter(Boolean):featured;
     panel.innerHTML=`<div class="sx-panel-head"><span class="sx-panel-dot"></span><h3>Strategy marketplace${rankedIds.length?(sess.mode==='live'?' · top today':' · top last session'):''}</h3><span class="sx-mono sx-panel-clock" id="sxPanelClock">${clock()}</span></div>`+
       rows.map(s=>{const has=totals[s.id]!==null&&totals[s.id]!==undefined;const v=has?Number(totals[s.id]):null;
         return `<a class="sx-market-row" href="/portal.html?strategy=${encodeURIComponent(s.id)}" title="${s.code} — ${subtitle(s)}"><span class="sx-row-main"><strong>${s.code}</strong><small>${subtitle(s)}</small></span><span class="sx-row-mtm ${v===null?'':v>=0?'sx-pos':'sx-neg'}">${v===null?(s.has_csv?(sess.mode==='live'?'Awaiting':'No trade'):'Paper'):(sess.mode==='live'&&sess.traded&&sess.traded[s.id]===false?'No trade':fmt(v)+(s.has_csv?'':' · Paper'))}</span></a>`}).join('')+
       `<a class="sx-panel-open" href="/portal.html">Open the Live Marketplace <span aria-hidden="true">→</span></a>
        <p class="sx-panel-foot">Live Running · simulated execution · gross basis (0 brokerage, 0 slippage, 0 taxes) · past performance ≠ future returns</p>`;
   }
   function renderLiveBar(){
     const sess=window.__sxSession||{};const totals=sess.values||window.__sxLiveTotals||{};
     const entries=Object.entries(totals).filter(([,v])=>v!==null&&v!==undefined);
     const open=sess.mode==='live';
     const standby=document.getElementById('sxStandby');if(standby)standby.textContent=open?'LIVE':'CLOSED';
     const note=document.getElementById('sxSessionNote');
     if(note)note.textContent=open?'Market open · closes 3:30 PM IST'
       :sess.mode==='final'?`Today final · ${fmtD(sess.date)} · next session 9:15 AM IST`
       :sess.date?`Last session · ${fmtD(sess.date)} · next session 9:15 AM IST`:'Market closed';
     const scope=document.getElementById('sxSessionScope');if(scope)scope.textContent=open?'Today':sess.mode==='final'?'Today final':'Last session';
     // Headline is the top performer, never an aggregate across strategies.
     const topEl2=document.getElementById('sxTopMtm');
     const top=sess.top||null;
     if(topEl2&&top){topEl2.textContent=top.code+' '+(top.value>0?'▲ ':top.value<0?'▼ ':'')+fmt(top.value);topEl2.className='sx-mono '+(top.value>=0?'sx-pos':'sx-neg');}
     const feed=document.getElementById('sxFeedNote');
     if(feed&&window.__sxLivePayload)feed.textContent=open?'Live positions feed connected':'Live positions feed connected · showing last completed session';
     const topEl=document.getElementById('sxTopPerformers');
     if(topEl){const ranked=entries.map(([id,v])=>[codeById[id]||id,Number(v)]).sort((a,b)=>b[1]-a[1]).slice(0,3);
       if(ranked.length)topEl.innerHTML=(open?'Top today: ':'Top last session: ')+entries.map(([id,v])=>[id,codeById[id]||id,Number(v)]).sort((a,b)=>b[2]-a[2]).slice(0,3).map(([id,c,v])=>`<strong title="${c} — ${stratById[id]?subtitle(stratById[id]):''}">${c}${stratById[id]&&!stratById[id].has_csv?' · Paper':''}</strong> <span class="${v>=0?'sx-pos':'sx-neg'}">${fmt(v)}</span>`).join(' · ');}
     renderPanel();
   }
   function renderFeatured(list){
     const grid=document.getElementById('sxFeaturedGrid');if(!grid)return;
     const order=['RANGER','APEX','PULSE'];
     const picks=order.map(c=>list.find(x=>x.code===c)).filter(Boolean);
     const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
     grid.innerHTML=picks.map(st=>{
       const stats=st.stats||{};
       let series=[];
       if(Array.isArray(st.equity_curve)&&st.equity_curve.length>1)series=st.equity_curve.map(pt=>Number(pt[1]));
       else{let cum=0;series=[0];[...(st.recent_sessions||[])].reverse().forEach(r=>{cum+=Number(r.pnl||0);series.push(cum)});}
       const min=Math.min(...series),max=Math.max(...series),span=(max-min)||1,W=320,H=72;
       const pts=series.map((v,i)=>[(i/(series.length-1))*W,H-6-((v-min)/span)*(H-14)]);
       // Catmull-Rom -> cubic Bezier so the sparkline reads smooth, not angular
       const line=pts.map((pt,i)=>{
         if(!i)return 'M'+pt[0].toFixed(1)+' '+pt[1].toFixed(1);
         const p0=pts[Math.max(0,i-2)],p1=pts[i-1],p2=pt,p3=pts[Math.min(pts.length-1,i+1)];
         const c1x=p1[0]+(p2[0]-p0[0])/6,c1y=p1[1]+(p2[1]-p0[1])/6;
         const c2x=p2[0]-(p3[0]-p1[0])/6,c2y=p2[1]-(p3[1]-p1[1])/6;
         return `C${c1x.toFixed(1)} ${c1y.toFixed(1)},${c2x.toFixed(1)} ${c2y.toFixed(1)},${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
       }).join(' ');
       const area=line+` L${W} ${H} L0 ${H} Z`;
       const roc=Number(stats.roc_pct||0),win=Math.round(Number(stats.win_rate_pct||0));const gross=stats.gross_pnl!=null?((Number(stats.gross_pnl)>=0?'+':'−')+'₹'+Math.abs(Number(stats.gross_pnl)).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}))+' gross PnL · ':'';
       const dd=Number(stats.max_dd_pct||0).toFixed(1);
       const lic='₹'+Number(st.monthly_license||0).toLocaleString('en-IN');
       return `<article class="sx-featured-card">
         <div class="sx-featured-chips"><span class="sx-fchip code">${esc(st.code)}</span><span class="sx-fchip featured">Featured</span><span class="sx-fchip">${esc(st.underlying||'')}</span></div>
         <h3>${esc(st.name)}</h3><p>${esc(st.tagline||'')}</p>
         <svg class="sx-featured-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(st.code)} equity sparkline from latest published sessions">
           <defs><linearGradient id="sxfg-${esc(st.id)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--sx-accent)" stop-opacity=".28"/><stop offset="100%" stop-color="var(--sx-accent)" stop-opacity="0"/></linearGradient></defs>
           <path d="${area}" fill="url(#sxfg-${esc(st.id)})"/><path d="${line}" fill="none" stroke="var(--sx-accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
         </svg>
         <div class="sx-featured-metrics">
           <div><span>ROC</span><strong class="sx-pos">${roc>=0?'+':''}${roc.toFixed(1)}%</strong></div>
           <div><span>Win</span><strong>${win}%</strong></div>
           <div><span>Max DD</span><strong class="sx-neg">${dd}%</strong></div>
           <div><span>License</span><strong>${lic}</strong><small>per month</small></div>
         </div>
         <div class="sx-method">Risk level ${Number(stats.max_dd_pct||0)<=5?'Low':Number(stats.max_dd_pct||0)<=10?'Moderate':Number(stats.max_dd_pct||0)<=20?'Elevated':'High'} · Current month ${esc(((st.monthly_returns||[])[0]||{}).ym||'')} ₹${Number(((st.monthly_returns||[])[0]||{}).pnl||0).toLocaleString('en-IN')} gross · ${esc(fmtD(stats.date_from))} – ${esc(fmtD(stats.date_to))} · ${esc(stats.sessions||'')} sessions · Capital required ${esc(st.capital_label||'')} · ${esc(st.base_lots||1)} base lot(s) · Exchange margin as applicable in your broker account; keep buffer for MTM/peak margin · ${gross}Backtest-verified + live feed · Gross basis (0 brokerage/slippage/taxes) · Past performance ≠ future returns</div>
         <div class="sx-card-ctas"><a class="sx-cta-primary" href="/portal.html?strategy=${encodeURIComponent(st.id)}#deploy">Subscribe</a><a href="/portal.html?strategy=${encodeURIComponent(st.id)}">Watch live</a><a href="https://wa.me/919150087233" target="_blank" rel="noopener noreferrer">Talk to us</a></div>
         </article>`;
     }).join('');
   }

   fetch('/portal_summary.json',{cache:'no-store'}).then(r=>r.json()).then(data=>{
     const list=(data.strategies||[]).filter(s=>s&&s.code);
     featured=list.slice(0,5);codeById={};stratById={};list.forEach(x=>{codeById[x.id]=x.code;stratById[x.id]=x;});
     window.__sxCodeById=codeById;
     const count=document.getElementById('sxStratCount');if(count)count.textContent=list.length;
     renderPanel();renderLiveBar();renderFeatured(list);
     const sel=document.getElementById('sxCalcLicense');
     if(sel){sel.innerHTML=list.map(x=>`<option value="${x.monthly_license}">${x.code} — ${money(x.monthly_license)}/month</option>`).join('');if(window.__sxCalcUpd)window.__sxCalcUpd();}
     const rv=document.getElementById('sxRiskVals');
     if(rv){const code=(document.getElementById('heroCode')||{}).textContent;const st=list.find(x=>x.code===code)||list[0];
       if(st)rv.textContent=`${st.code}: max drawdown ${Number(st.stats.max_dd_pct||0).toFixed(1)}%, capital required ${st.capital_label} · ${st.base_lots} base lot(s); exchange margin as applicable in your broker account, keep buffer for MTM/peak margin, ${fmtD(st.stats.date_from)} – ${fmtD(st.stats.date_to)} (${st.stats.sessions} sessions).`; }
   }).catch(()=>{});
   window.addEventListener('sx:live-data',renderLiveBar);
   setTimeout(()=>{const f=document.getElementById('sxFeedNote');
     if(f&&!window.__sxLivePayload)f.textContent='Live positions feed reconnecting';},12000);
   renderLiveBar();
 }
})();
/* Ten-fixes pass: estimator, pricing scenarios, brokers, consultation, LiveBar pill */
(function(){
 const money=n=>'₹'+Number(n||0).toLocaleString('en-IN');
 const esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 /* 8. Book Free Consultation -> form section, offset + focus */
 function goConsultation(prefill){
   const form=document.getElementById('consultation-form');
   if(!form){location.href='/#consultation';return;}
   if(prefill){const m=document.getElementById('form-message');if(m&&!m.value)m.value=prefill;}
   const card=form.closest('.consultation-form-card')||form;
   const y=card.getBoundingClientRect().top+window.scrollY-118;
   window.scrollTo({top:y,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
   history.replaceState(null,'','#consultation');
   setTimeout(()=>{const f=document.getElementById('form-name');if(f)f.focus({preventScroll:true});},650);
 }
 document.addEventListener('click',e=>{
   const a=e.target.closest('a[href]');if(!a)return;
   let u;try{u=new URL(a.href,location.href)}catch{return}
   if(u.hash==='#consultation'&&(u.pathname==='/'||u.pathname===location.pathname)){
     e.preventDefault();goConsultation(a.dataset.prefill||'');
   }
 });
 if(location.hash==='#consultation')setTimeout(()=>goConsultation(''),350);
 /* 9. Consultation / WhatsApp compact professional */
 (function(){
   const sec=document.getElementById('consultation');if(!sec)return;
   sec.classList.add('sx-consult');
   sec.querySelectorAll('.contact-item').forEach(item=>{
     if(/call us/i.test(item.textContent)){
       item.innerHTML='<i class="fa-brands fa-whatsapp"></i><div><h5>Connect via WhatsApp</h5><a href="https://wa.me/919150087233?text=Hi%20Stratexa%2C%20I%20would%20like%20to%20book%20a%20free%20strategy%20consultation." target="_blank" rel="noopener">+91 91500 87233 · Chat now</a></div>';
     }
   });
   const head=sec.querySelector('.whatsapp-booking-header');
   if(head)head.textContent='Connect via WhatsApp';
   const label=sec.querySelector('.qr-label-large');
   if(label)label.innerHTML='<span>Scan to chat on WhatsApp</span><span>Open your camera or WhatsApp to scan</span>';
 })();
 /* 1+2. Estimator rebuild: grouped full list, aligned panel, breakdown */
 const PREBUILT=['Supertrend Strategy — Trend-Following','9:20 AM Short Straddle / Strangle — Theta Decay','ADX Slope & Momentum Strategy','Server-Side Stop Loss & Target Engine','Opening Range Breakout (ORB 15/30 Min)','Call-Only Systematic Sell Strategy','Multi-EMA Trend Rider (9/21/50 EMA)'];
 const BYOS=[['Custom Simple — Single Indicator / Webhook',5000,'₹5,000'],['Custom Medium — Multi-Indicator / Trailing SL',8000,'₹8,000–₹10,000'],['Custom Advanced — Multi-Leg Options & Hedging',12000,'₹12,000–₹15,000+'],['Custom Institutional — Portfolio Router & Mirroring',15000,'₹15,000+']];
 document.querySelectorAll('.calculator-card').forEach(card=>{
   card.classList.add('sx-estimator');
   card.innerHTML=`
   <div class="calculator-inputs">
     <div class="calc-group"><label for="sxEstStrategy"><span>Strategy</span><i class="fa-solid fa-code"></i></label>
       <select id="sxEstStrategy" class="calc-select">
         <optgroup label="Live Marketplace — monthly license" id="sxEstMarket"><option value="">Loading marketplace strategies…</option></optgroup>
         <optgroup label="Pre-built templates — one-time setup">${PREBUILT.map(n=>`<option data-kind="prebuilt" data-setup="5000" data-license="0" value="${esc(n)}">${esc(n)} · ${money(5000)} setup</option>`).join('')}</optgroup>
         <optgroup label="Bring Your Own Strategy — custom">${BYOS.map(([n,v,l])=>`<option data-kind="byos" data-setup="${v}" data-license="0" value="${esc(n)}">${esc(n)} · ${l}</option>`).join('')}</optgroup>
       </select><p class="sx-est-hint" id="sxEstKind">Pre-built template · one-time setup · 100% code ownership</p></div>
     <div class="calc-group"><label for="sxEstMarketSel"><span>Target Market &amp; Horizon</span><i class="fa-solid fa-chart-line"></i></label>
       <select id="sxEstMarketSel" class="calc-select"><option>Indian Equities / F&amp;O — Intraday</option><option>Indian Equities / F&amp;O — Positional / Swing</option><option>24x7 Cryptocurrency</option><option>Currency Derivatives &amp; Multi-Asset</option></select></div>
     <div class="calc-group"><label for="sxEstBrokers"><span>Broker Accounts</span><i class="fa-solid fa-plug"></i></label>
       <select id="sxEstBrokers" class="calc-select"><option value="1">Single broker account</option><option value="2">2 broker accounts · +${money(2000)} one-time</option><option value="3">3+ broker accounts · +${money(4000)} one-time</option></select></div>
     <div class="calc-group"><label for="sxEstHosting"><span>Deployment &amp; Hosting</span><i class="fa-solid fa-server"></i></label>
       <select id="sxEstHosting" class="calc-select">
         <option value="managed" selected>Stratexa managed server · Recommended</option>
         <option value="assisted">Assisted setup on your PC / self-hosted</option>
         <option value="local">Run locally on your PC</option>
       </select><p class="sx-est-hint" id="sxEstHostingHint"></p></div>
   </div>
   <div class="calculator-results">
     <div class="result-box-hero sx-est-result">
       <div class="result-label">Estimated Total First-Month Investment</div>
       <div class="result-cost-val" id="sxEstFirst">—</div>
       <div class="sx-est-monthly">Then <strong id="sxEstMonthly">—</strong> / month</div>
       <ul class="sx-est-breakdown" id="sxEstBreakdown"></ul>
       <p class="sx-est-note" id="sxEstNote"></p>
     </div>
     <div class="calc-actions">
       <a href="#" id="sxEstWa" target="_blank" rel="noopener" class="btn btn-primary btn-block"><i class="fa-brands fa-whatsapp"></i> Send Spec via WhatsApp</a>
       <a href="/#consultation" id="sxEstConsult" class="btn btn-secondary btn-block"><i class="fa-solid fa-calendar-check"></i> Book Free Consultation for This Spec</a>
     </div>
   </div>`;
   const $=id=>card.querySelector('#'+id);
   function calc(){
     const opt=$('sxEstStrategy').selectedOptions[0];if(!opt)return;
     const kind=opt.dataset.kind||'prebuilt',setup=+opt.dataset.setup||0,license=+opt.dataset.license||0;
     const brokers=+$('sxEstBrokers').value||1,extraBroker=brokers>1?(brokers-1)*2000:0;
     const hosting=$('sxEstHosting').value;
     const onboarding=hosting==='local'?0:999;
     const care=hosting==='managed'?1499:0;
     const monthly=license+care;
     const first=setup+license+onboarding+care+extraBroker;
     $('sxEstFirst').textContent=money(first);
     $('sxEstMonthly').textContent=money(monthly);
     const lines=[];
     if(setup)lines.push([kind==='byos'?'Custom strategy setup (from)':'Pre-built setup',money(setup)+' one-time']);
     if(license)lines.push(['Marketplace license',money(license)+'/month']);
     if(onboarding)lines.push(['Onboarding',money(onboarding)+' one-time']);
     if(care)lines.push(['Pro Care — VPS, static IP & server maintenance included',money(care)+'/month']);
     if(extraBroker)lines.push(['Extra broker accounts',money(extraBroker)+' one-time']);
     if(!lines.length)lines.push(['Local run','₹0']);
     $('sxEstBreakdown').innerHTML=lines.map(([a,b])=>`<li><span>${a}</span><strong>${b}</strong></li>`).join('');
     $('sxEstKind').textContent=kind==='marketplace'?'Live Marketplace · monthly license · no code ownership (licensed strategy)':
       kind==='byos'?'Bring Your Own Strategy · custom build · 100% code ownership · final quote after consultation':
       'Pre-built template · one-time setup · 100% code ownership';
     $('sxEstHostingHint').textContent=hosting==='managed'?'Onboarding ₹999 one-time + Pro Care ₹1,499/mo — VPS, static IP & server maintenance included, no separate VPS/static IP charge':
       hosting==='assisted'?'Onboarding ₹999 one-time · no monthly Pro Care':'Free · you run the source code yourself';
     $('sxEstNote').textContent=(kind==='marketplace'?'First month = strategy subscription + ₹999 onboarding (one-time) + ₹1,499 Pro Care. Recurring = subscription + ₹1,499 Pro Care. ':'First month = one-time setup + ₹999 onboarding (charged once) + ₹1,499 Pro Care. Recurring = ₹1,499 Pro Care only. ')+'Published prices only; broker charges and taxes/GST (if applicable) excluded. '+(opt.dataset.capital?('Capital required '+opt.dataset.capital+' · '+opt.dataset.lots+' base lot(s), excluded from estimate. Exchange margin as applicable in your broker account; keep buffer for MTM/peak margin.'):kind==='marketplace'?'Capital required is published per strategy card, excluded from estimate. Exchange margin as applicable in your broker account; keep buffer for MTM/peak margin.':'Capital depends on your strategy. Exchange margin as applicable in your broker account; keep buffer for MTM/peak margin.');
     const spec=`Hi Stratexa, I estimated my deployment cost:\n• Strategy: ${opt.textContent.trim()}\n• Market: ${$('sxEstMarketSel').value}\n• Brokers: ${brokers}\n• Hosting: ${$('sxEstHosting').selectedOptions[0].textContent.trim()}\n• First month: ${money(first)} · Then ${money(monthly)}/month\nI'd like to discuss and get started!`;
     $('sxEstWa').href='https://wa.me/919150087233?text='+encodeURIComponent(spec);
     $('sxEstConsult').dataset.prefill=`[Spec Estimate] ${opt.value} | First month ${money(first)}, then ${money(monthly)}/month.`;
   }
   card.addEventListener('change',calc);
   // default to first pre-built (marketplace loads async)
   const pre=card.querySelector('optgroup[label^="Pre-built"] option');if(pre)pre.selected=true;
   calc();
   fetch('/portal_summary.json',{cache:'no-store'}).then(r=>r.json()).then(data=>{
     const list=data.strategies||[];const g=$('sxEstMarket');if(!g)return;
     g.innerHTML=list.map(s=>`<option data-kind="marketplace" data-setup="0" data-license="${s.monthly_license||0}" data-capital="${esc(s.capital_label||'')}" data-lots="${s.base_lots||1}" value="${esc(s.code)} — ${esc(s.name)}">${esc(s.code)} — ${esc(s.name)} · ${money(s.monthly_license)}/month</option>`).join('');
     calc();
   }).catch(()=>{const g=$('sxEstMarket');if(g)g.innerHTML='<option value="">Marketplace list unavailable — see Live Marketplace</option>';});
 });
 /* 4. Pricing scenarios */
 if(location.pathname.endsWith('pricing.html')){
   const main=document.querySelector('main');
   if(main&&!document.getElementById('sxScenarios')){
     const sec=document.createElement('section');sec.id='sxScenarios';sec.className='sx-scenarios';
     const card=(kicker,title,first,monthly,rows,cta,href)=>`<article class="sx-scenario-card"><span class="sx-kicker">${kicker}</span><h3>${title}</h3>
       <div class="sx-scenario-totals"><div><span>First month from</span><strong>${first}</strong></div><div><span>Then monthly</span><strong>${monthly}</strong></div></div>
       <ul>${rows.map(r=>`<li>${r}</li>`).join('')}</ul><a class="btn btn-secondary btn-block" href="${href}">${cta}</a></article>`;
     sec.innerHTML=`<div class="container"><span class="sx-kicker">Three ways to run a strategy</span><h2>Pick your scenario</h2>
     <p class="sx-scenario-sub">Published prices only. Broker charges, taxes/GST (if applicable) and trading capital are excluded everywhere; marketplace capital required is published per strategy (see strategy cards). Exchange margin as applicable in your broker account; keep buffer for MTM/peak margin.</p>
     <div class="sx-scenario-grid">
     ${card('Monthly license','Marketplace subscription','from ₹3,498','from ₹2,499/mo',
       ['Strategy subscription <b>₹1,000–₹2,500/mo</b> (per strategy)','Onboarding <b>₹999</b> one-time','Pro Care <b>₹1,499/mo</b> — VPS, static IP &amp; server maintenance included','<b>No separate VPS/static IP charge</b>','First month from ₹3,498 (₹1,000 + ₹999 + ₹1,499) · Recurring ₹2,499–₹3,999/mo (subscription + ₹1,499)','Licensed strategy — <b>no code ownership</b>','Included: live dashboard, square-off control, ₹249 history unlock credited per portal terms','Excluded: broker charges, capital, taxes/GST if applicable'],
       'Browse Live Marketplace →','/portal.html')}
     ${card('One-time setup','Pre-built template','₹7,498','₹1,499/mo',
       ['Template setup <b>₹5,000</b> flat, one-time','Onboarding <b>₹999</b> one-time','Pro Care <b>₹1,499/mo</b> — VPS, static IP &amp; server maintenance included (cancel anytime)','No monthly license · recurring is Pro Care only','<b>100% code ownership</b> · mutual NDA','Included: backtest validation, broker API setup, paper test','Excluded: broker charges, capital, taxes/GST if applicable'],
       'See Pre-built & Custom →','/strategies.html')}
     ${card('Bring your own','Custom strategy','from ₹7,498','₹1,499/mo',
       ['Custom build <b>from ₹5,000</b> (Simple) · Medium ₹8,000–₹10,000 · Advanced ₹12,000–₹15,000+','Onboarding <b>₹999</b> one-time','Pro Care <b>₹1,499/mo</b> — VPS, static IP &amp; server maintenance included (cancel anytime)','Extra broker accounts +₹2,000 each, one-time','<b>100% code ownership</b> · mutual NDA · zero profit share','Included: fixed-milestone quote before code, paper test, deployment','Excluded: broker charges, capital, taxes/GST if applicable'],
       'Book Free Consultation →','/#consultation')}
     </div></div>`;
     const hero=main.querySelector('.pricing-hero');
     if(hero&&hero.nextSibling)main.insertBefore(sec,hero.nextSibling);else main.prepend(sec);
   }
 }
 /* Brokers & platforms (popularity order, approx. NSE active clients) */
 const BROKERS=[['Groww','groww'],['Angel One','angel-one'],['Zerodha','zerodha'],['ICICI Direct','icici-direct'],['Upstox','upstox'],['Kotak Neo','kotak-neo'],['HDFC Sky','hdfc-sky'],['Dhan','dhan'],['SBI Securities','sbi-securities'],['Motilal Oswal','motilal-oswal'],['Sharekhan','sharekhan'],['IIFL Securities','iifl-securities'],['5paisa','5paisa'],['Paytm Money','paytm-money'],['Axis Direct','axis-direct'],['Geojit','geojit'],['Alice Blue','alice-blue'],['Shoonya by Finvasia','shoonya'],['SMC','smc'],['Anand Rathi','anand-rathi'],['Choice','choice'],['Zebu','zebu'],['Tradejini','tradejini'],['Firstock','firstock'],['Flattrade','flattrade'],['mStock','mstock'],['Rupeezy','rupeezy'],['Jainam','jainam']];
 if(location.pathname.endsWith('strategies.html')){
   const main=document.querySelector('main');
   if(main&&!document.getElementById('sxBrokers')){
     const sec=document.createElement('section');sec.id='sxBrokers';sec.className='sx-brokers';
     sec.innerHTML=`<div class="container"><span class="sx-kicker">Supported brokers &amp; platforms</span>
     <h2>Connect your existing broker account</h2>
     <p class="sx-scenario-sub">Listed roughly by popularity (NSE active clients). Connect via broker API where available; API access, static IP and charges depend on broker. Broker names are shown for compatibility only — no official partnership or endorsement is claimed.</p>
     <div class="sx-broker-grid">${BROKERS.map(([n,s],i)=>`<div class="sx-broker-chip"><span class="sx-broker-rank">${i+1}</span><span class="sx-broker-logo"><img src="${(window.SX_BROKER_LOGOS||{})[s]||''}" alt="${n} logo" width="28" height="28" loading="lazy"></span><strong>${n}</strong></div>`).join('')}</div>
     <p class="sx-est-note">Don’t see your broker? Ask on WhatsApp — if it offers an API or webhook, we can usually automate it.</p></div>`;
     const anchor=document.getElementById('roi-calculator')||document.getElementById('consultation');
     if(anchor)main.insertBefore(sec,anchor);else main.appendChild(sec);
   }
 }
 /* Floating UX: no STANDBY pill (ticker + LiveBar already show status/top performer).
    Mobile consultation/portal sticky bars hide near consultation form,
    footer, open menu or modal so they never overlap headings/content. */
 (function(){
   const bars=()=>document.querySelectorAll('.sticky-cta,.sx-sticky-cta');
   if(!bars().length)return;
   let nearForm=false,nearFooter=false;
   const sync=()=>{
     const menuOpen=document.body.classList.contains('sx-menu-open');
     const modalOpen=!!document.querySelector('dialog[open]');
     const hide=nearForm||nearFooter||menuOpen||modalOpen;
     bars().forEach(b=>b.classList.toggle('sx-floating-hidden',hide));
   };
   const io=new IntersectionObserver(es=>{es.forEach(e=>{
     if(e.target.id==='consultation')nearForm=e.isIntersecting;
     if(e.target.tagName==='FOOTER')nearFooter=e.isIntersecting;
   });sync();},{rootMargin:'0px 0px -10% 0px'});
   const form=document.getElementById('consultation');if(form)io.observe(form);
   document.querySelectorAll('footer').forEach(f=>io.observe(f));
   new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class']});
   new MutationObserver(sync).observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['open']});
   sync();
 })();
})();


/* Animated scroll (2026-12-29): progress bar, blueprint parallax,
   IntersectionObserver scroll-reveal with stagger, static count-up.
   Content is visible by default; this only enhances. Reduced motion = off.
   Live PnL/prices are never count-up animated. */
(function(){
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 if(reduced)return;
 const doc=document.documentElement;
 /* Progress bar + parallax, rAF-throttled, transform only */
 const bar=document.createElement('div');bar.id='sx-scroll-progress';bar.setAttribute('aria-hidden','true');
 document.body.appendChild(bar);
 let ticking=false;
 const onScroll=()=>{
   if(ticking)return;ticking=true;
   requestAnimationFrame(()=>{
     ticking=false;
     const max=doc.scrollHeight-innerHeight;
     const y=scrollY;
     bar.style.transform='scaleX('+(max>0?Math.min(1,Math.max(0,y/max)):0)+')';
     if(innerWidth>768&&y<1000)doc.style.setProperty('--sx-par',Math.min(48,y*.08).toFixed(1)+'px');
   });
 };
 addEventListener('scroll',onScroll,{passive:true});
 addEventListener('resize',onScroll,{passive:true});
 onScroll();
 /* Scroll reveal */
 const SEL=[
  '.section-header','.sx-featured-head','.service-card','.testimonial-card','.process-step-card',
  '.strategy-card','.sx-broker-chip','.sx-scenario-card','.sx-timeline li','.sx-risk',
  '.calculator-card','.consultation-form-card','.contact-item','.security-trust-item',
  '.pricing-step-card','.result-stat-card','.article-card','.featured-article-card',
  '.faq-item','.perk','.mcard','.mp-toolbar','.panel','.twrap','.heat-wrap',
  '.web-kpi','.web-panel','.web-reminder','.kpi-card','.panel-card','.metric-card-editorial',
  '.obs-card','.web-card','.section-card','.lead-magnet-card','.lock-card','.pricing-strip',
  '.sx-livebar','.sx-conv','.footer-content>*','.sx-estimator'
 ].join(',');
 const SKIP='header,#sx-global-ticker,dialog,.sx-cmp-tray,.sx-cmp-overlay,.sticky-cta,.sx-sticky-cta,.hero-content,.hero-visual,.intro-inner,.sx-hero-split,.sx-hub-switch,.sx-login-main .card';
 const io=new IntersectionObserver(es=>{
   es.forEach(e=>{
     if(!e.isIntersecting)return;
     io.unobserve(e.target);
     e.target.classList.add('sx-in');
     const el=e.target,delay=parseFloat(getComputedStyle(el).getPropertyValue('--sx-d'))||0;
     setTimeout(()=>{el.classList.remove('sx-reveal','sx-in','sx-from-left','sx-from-right','sx-zoom');
       el.style.removeProperty('--sx-d');},950+delay);
   });
 },{threshold:.1,rootMargin:'0px 0px -6% 0px'});
 const tag=(root)=>{
   const els=[];
   if(root.nodeType!==1)return;
   if(root.matches&&root.matches(SEL))els.push(root);
   if(root.querySelectorAll)root.querySelectorAll(SEL).forEach(el=>els.push(el));
   els.forEach(el=>{
     if(el.dataset.sxTagged||el.closest(SKIP))return;
     el.dataset.sxTagged='1';
     const parent=el.parentElement;
     /* Re-rendered batches (filter/search/tab switch) appear instantly:
        only the first batch in a container gets the entrance stagger. */
     if(parent&&parent.dataset.sxBatchDone)return;
     const sibs=parent?[...parent.children].filter(c=>c.matches(SEL)):[el];
     const idx=Math.max(0,sibs.indexOf(el));
     const step=el.classList.contains('sx-broker-chip')?40:70;
     el.style.setProperty('--sx-d',(idx%8)*step+'ms');
     if(el.classList.contains('sx-hero-panel')||el.classList.contains('calculator-card')||
        el.classList.contains('consultation-form-card'))el.classList.add('sx-zoom');
     el.classList.add('sx-reveal');
     const r=el.getBoundingClientRect();
     if(r.top<innerHeight*.88&&r.bottom>0){
       /* Already in view at tag time: show without a hidden flash.
          Async-rendered cards (marketplace grid) still stagger in. */
       if(el.classList.contains('mcard')||el.classList.contains('web-kpi')||el.classList.contains('web-panel')){
         requestAnimationFrame(()=>requestAnimationFrame(()=>io.observe(el)));
       }else{
         el.classList.remove('sx-reveal','sx-zoom');el.style.removeProperty('--sx-d');
       }
     }else io.observe(el);
   });
   /* Mark containers whose first batch is in, after a grace period so the
      initial async render still animates but later re-renders do not. */
   document.querySelectorAll('.mp-grid,.web-main,#detailView').forEach(c=>{
     if(!c.dataset.sxBatchTimer){c.dataset.sxBatchTimer='1';
       setTimeout(()=>{c.dataset.sxBatchDone='1';},6000);}
   });
 };
 tag(document.body);
 let moTimer=null;
 new MutationObserver(muts=>{
   const added=[];
   muts.forEach(m=>m.addedNodes.forEach(n=>{if(n.nodeType===1)added.push(n);}));
   if(!added.length)return;
   clearTimeout(moTimer);
   moTimer=setTimeout(()=>added.forEach(tag),120);
 }).observe(document.body,{childList:true,subtree:true});
 /* Safety: never leave in-view content hidden */
 setTimeout(()=>{
   document.querySelectorAll('.sx-reveal:not(.sx-in)').forEach(el=>{
     const r=el.getBoundingClientRect();
     if(r.top<innerHeight&&r.bottom>0)el.classList.add('sx-in');
   });
 },4000);
 /* Count-up: static published counts only (data-sx-count), never live PnL */
 const cio=new IntersectionObserver(es=>{
   es.forEach(e=>{
     if(!e.isIntersecting)return;
     cio.unobserve(e.target);
     const el=e.target,end=parseFloat(el.textContent.replace(/[^0-9.]/g,''))||parseFloat(el.dataset.sxCount),dec=+(el.dataset.sxDecimals||0);
     if(!isFinite(end))return;
     const pre=el.dataset.sxPrefix||'',suf=el.dataset.sxSuffix||'',t0=performance.now(),dur=900;
     const step=t=>{
       const p=Math.min(1,(t-t0)/dur),ease=1-Math.pow(1-p,3);
       el.textContent=pre+(end*ease).toLocaleString('en-IN',{minimumFractionDigits:dec,maximumFractionDigits:dec})+suf;
       if(p<1)requestAnimationFrame(step);
     };
     requestAnimationFrame(step);
   });
 },{threshold:.4});
 document.querySelectorAll('[data-sx-count]').forEach(el=>cio.observe(el));
})();
