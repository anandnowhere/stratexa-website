/* Space redesign chrome + honest live summary. No auth/payment logic here. */
(function(){
 const path=location.pathname.replace(/\/$/,'')||'/';
 const theme=new URLSearchParams(location.search).get('theme')||localStorage.getItem('theme')||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');
 document.documentElement.dataset.theme=theme;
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
 // Dashboard tabs + honest Buy/Custom section (existing API wiring unchanged).
 const dash=document.getElementById('dashView');
 if(dash&&!dash.querySelector('.sx-dash-tabs')){
   const tabs=document.createElement('nav');tabs.className='sx-dash-tabs';
   tabs.innerHTML='<a href="#buyStrategies">Buy Strategies</a><a href="#strategies">My Strategies</a><a href="#reportsSection">Reports &amp; Payments</a><a href="#profileSection">Profile &amp; Security</a>';
   dash.prepend(tabs);
   const buy=document.createElement('section');buy.id='buyStrategies';
   buy.innerHTML='<h2>Buy Strategies</h2><p class="empty">Choose a predefined strategy in the Live Marketplace, or request a custom strategy consultation. Provisioning is confirmed by the Stratexa desk after payment verification — this page does not fake VPS, static-IP or broker execution.</p><p><a href="/portal.html">Open Live Marketplace →</a> · <a href="https://wa.me/919150087233" target="_blank" rel="noopener">WhatsApp consultation →</a></p>';
   dash.insertBefore(buy,dash.children[2]||null);
 }
   /* Conversion: pricing calculator + timeline + risk (published prices/data only) */
   function money(n){return '₹'+Number(n||0).toLocaleString('en-IN')}
   function timelineHTML(){return `<section class="sx-conv"><span class="sx-kicker">After you pay</span><h2>What happens next</h2>
     <ol class="sx-timeline">
      <li><strong>1 · Sign up</strong><span>Create your account with Google, email or chosen username.</span></li>
      <li><strong>2 · Pay</strong><span>License/setup via Razorpay; payment is verified server-side.</span></li>
      <li><strong>3 · Broker API + IP whitelist</strong><span>Desk-assisted today: we confirm broker API access and static-IP whitelisting with you.</span></li>
      <li><strong>4 · VPS + dashboard link</strong><span>Your server slot is queued after payment verification and linked to your dashboard; provisioning is desk-assisted until full automation is enabled.</span></li>
      <li><strong>5 · First session</strong><span>Paper/watch first if you prefer, then live with square-off control in your dashboard.</span></li>
     </ol>
     <div class="sx-risk"><strong>Risk, plainly:</strong> Past performance does not guarantee future returns. Published records are gross (0 brokerage, 0 slippage, 0 taxes) unless labelled otherwise; max drawdown and worst day are shown on each strategy. You keep square-off / kill-switch control. Stratexa provides software and automation tools, not investment advice, and is not a SEBI-registered investment advisor or research analyst.</div></section>`}
   if(location.pathname.endsWith('pricing.html')){
     const main=document.querySelector('main');
     if(main){const wrap=document.createElement('div');wrap.className='container';
       wrap.innerHTML=`<section class="sx-conv" id="sxCalc"><span class="sx-kicker">Total cost</span><h2>Estimate your first month</h2>
       <p>Published prices only. Broker charges, taxes/GST (if applicable) and trading capital are excluded — capital &amp; margin are confirmed before subscription.</p>
       <div class="sx-calc-grid">
        <label>Marketplace strategy license<select id="sxCalcLicense"><option value="2500">Loading strategies…</option></select></label>
        <label class="sx-check"><input type="checkbox" id="sxCalcSetup" checked> Strategy setup (pre-built/custom from ${money(5000)}, one-time)</label>
        <label class="sx-check"><input type="checkbox" id="sxCalcOnboard" checked> Onboarding (${money(999)}, one-time)</label>
        <label class="sx-check"><input type="checkbox" id="sxCalcVps" checked> VPS + static-IP first slot (${money(1500)}/month)</label>
        <label class="sx-check"><input type="checkbox" id="sxCalcCare" checked> Pro Care (${money(1499)}/month)</label>
       </div>
       <div class="sx-calc-totals"><div><span>First month estimate</span><strong id="sxCalcFirst">—</strong></div><div><span>Then monthly</span><strong id="sxCalcMonthly">—</strong></div></div>
       <p class="sx-conv-note">Estimate only, using the published prices above. Custom complexity, extra strategies (+${money(500)} slot) and paper mode (${money(1000)}) can change the total and are confirmed before payment.</p></section>`+timelineHTML();
       main.appendChild(wrap);
       const upd=()=>{const lic=+document.getElementById('sxCalcLicense').value||0;
         const monthly=lic+(document.getElementById('sxCalcVps').checked?1500:0)+(document.getElementById('sxCalcCare').checked?1499:0);
         const first=monthly+(document.getElementById('sxCalcSetup').checked?5000:0)+(document.getElementById('sxCalcOnboard').checked?999:0);
         document.getElementById('sxCalcFirst').textContent=money(first);
         document.getElementById('sxCalcMonthly').textContent=money(monthly)+'/month';};
       wrap.addEventListener('change',upd);wrap.dataset.upd='1';window.__sxCalcUpd=upd;upd();}
   }
   fetch('/portal_summary.json',{cache:'no-store'}).then(r=>r.json()).then(data=>{
     const list=data.strategies||[];
     const sel=document.getElementById('sxCalcLicense');
     if(sel){sel.innerHTML=list.map(x=>`<option value="${x.monthly_license}">${x.code} — ${money(x.monthly_license)}/month</option>`).join('');if(window.__sxCalcUpd)window.__sxCalcUpd();}
     const rv=document.getElementById('sxRiskVals');
     if(rv){const code=(document.getElementById('heroCode')||{}).textContent;const st=list.find(x=>x.code===code)||list[0];
       if(st){const dd=Number(st.stats.max_dd_pct||0);const lvl=dd<=5?'Low':dd<=12?'Moderate':dd<=25?'Elevated':'High';
         const cur=(st.monthly_returns||[])[0];
         rv.innerHTML=`<b>Free basic risk:</b> ${st.code} risk level ${lvl} (by max drawdown), max drawdown ${dd.toFixed(1)}%, current month ${cur?money(cur.pnl):'—'} gross, ${st.has_csv?'backtest-verified + live feed':'paper/live tracking'}, gross basis (0 brokerage/slippage/taxes). Square-off / kill-switch control stays in your dashboard. Past performance ≠ future returns.<br><b>₹99 unlock adds:</b> full monthly history, worst day/month ₹, max drawdown ₹ + recovery time, longest consecutive losing days/trades, equity/drawdown curves and day-wise blotter — served only to entitled accounts.`;}}
   }).catch(()=>{});
   if(location.pathname.endsWith('portal.html')){
     const bar=document.createElement('div');bar.className='sx-sticky-cta';
     bar.innerHTML='<a href="#deploy" class="sx-cta-primary">Subscribe</a><a href="#live">Watch live</a><a href="https://wa.me/919150087233" target="_blank" rel="noopener noreferrer">Talk to us</a>';
     document.body.appendChild(bar);
     const cfg=document.getElementById('deploy');
     if(cfg){const box=document.createElement('div');box.className='sx-risk sx-risk-detail';box.id='sxRiskDetail';
       box.innerHTML='<strong>Before you subscribe:</strong> <span id="sxRiskVals">Loading drawdown / worst day…</span> Capital &amp; margin confirmed before subscription. Past performance does not guarantee future returns; records are gross unless labelled otherwise. Square-off control stays in your dashboard. Software, not investment advice; not SEBI-registered.';
       cfg.appendChild(box);}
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
   if(actions)actions.innerHTML='<a href="/portal.html" class="btn btn-primary btn-lg">Run a proven strategy <span aria-hidden="true">→</span></a><a href="/strategies.html" class="btn btn-secondary btn-lg">Automate my strategy</a><div class="sx-hero-funnel"><a href="/portal.html">Watch live free</a><span>→</span><a href="/portal.html">₹99 full history</a><span>→</span><a href="/login.html">Create account &amp; watchlist</a><span>→</span><a href="/portal.html">Subscribe</a></div><div class="sx-proof-strip"><span>19 strategies</span><span>Live positions feed</span><span>100% code ownership</span><span>Mutual NDA</span></div>';
   const heroContent=document.querySelector('.hero-content');
   if(heroContent&&!heroContent.querySelector('.sx-hero-stats')){
     const stats=document.createElement('div');stats.className='sx-hero-stats';
     stats.innerHTML='<div><span>DEPLOY IN</span><strong>48 hrs</strong><small>Pre-built library</small></div><div><span>EXECUTION</span><strong>Sub-150ms</strong><small>Direct API bindings</small></div><div><span>CODE OWNERSHIP</span><strong>100%</strong><small>No vendor lock-in</small></div>';
     heroContent.appendChild(stats);
   }
   const main=document.querySelector('main');
   let bar=null;
   if(main){bar=document.createElement('div');bar.className='sx-livebar';
     bar.innerHTML=`<div class="sx-livebar-inner">
       <div class="sx-livebar-row"><span class="sx-standby-dot"></span><strong class="sx-standby" id="sxStandby">STANDBY</strong><span class="sx-dim" id="sxSessionNote">Checking market session…</span><span class="sx-mono sx-clock" id="sxLiveClock">${clock()}</span>
       <span class="sx-livebar-total">Today · <span id="sxStratCount">19</span> strategies <strong class="sx-mono" id="sxTotalMtm">—</strong></span></div>
       <div class="sx-livebar-row sx-livebar-sub"><span class="sx-feed-note" id="sxFeedNote">Live positions feed connecting</span></div>
     </div>`;
     main.prepend(bar);
     setInterval(()=>{const c=document.getElementById('sxLiveClock');if(c)c.textContent=clock();
       const pc=document.getElementById('sxPanelClock');if(pc)pc.textContent=clock();},1000);
   }
   const panel=document.querySelector('.chart-card-wrapper,.chart-card');
   let featured=[];
   function renderPanel(){
     if(!panel||!featured.length)return;
     const totals=window.__sxLiveTotals||{};
     panel.classList.add('sx-market-panel');
     panel.innerHTML=`<div class="sx-panel-head"><span class="sx-panel-dot"></span><h3>Strategy marketplace</h3><span class="sx-mono sx-panel-clock" id="sxPanelClock">${clock()}</span></div>`+
       featured.map(s=>{const has=Object.prototype.hasOwnProperty.call(totals,s.id);const v=has?Number(totals[s.id]):null;
         return `<a class="sx-market-row" href="/portal.html?strategy=${encodeURIComponent(s.id)}"><span class="sx-row-main"><strong>${s.code}</strong><small>${s.name||''}</small></span><span class="sx-row-mtm ${v===null?'':v>=0?'sx-pos':'sx-neg'}">${v===null?(s.has_csv?'Awaiting':'Paper'):fmt(v)}</span></a>`}).join('')+
       `<a class="sx-panel-open" href="/portal.html">Open the Live Marketplace <span aria-hidden="true">→</span></a>
        <p class="sx-panel-foot">Gross basis (0 brokerage, 0 slippage, 0 taxes) · past performance ≠ future returns</p>`;
   }
   function renderLiveBar(){
     const totals=window.__sxLiveTotals||{};const vals=Object.values(totals).map(Number);
     const open=marketOpen();
     const standby=document.getElementById('sxStandby');if(standby)standby.textContent=open?'LIVE':'STANDBY';
     const note=document.getElementById('sxSessionNote');
     if(note)note.textContent=open?'Market open · closes 3:30 PM IST':`Market closed · next session ${ist().getDay()===5?'Monday':'tomorrow'} 9:15 AM IST`;
     const total=document.getElementById('sxTotalMtm');
     if(total&&vals.length){const sum=vals.reduce((a,b)=>a+b,0);total.textContent=fmt(sum);total.className='sx-mono '+(sum>=0?'sx-pos':'sx-neg');}
     const feed=document.getElementById('sxFeedNote');
     if(feed&&window.__sxLivePayload)feed.textContent='Live positions feed connected';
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
       const roc=Math.round(Number(stats.roc_pct||0)),win=Math.round(Number(stats.win_rate_pct||0));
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
           <div><span>ROC</span><strong class="sx-pos">+${roc}%</strong></div>
           <div><span>Win</span><strong>${win}%</strong></div>
           <div><span>Max DD</span><strong class="sx-neg">${dd}%</strong></div>
           <div><span>License</span><strong>${lic}</strong><small>per month</small></div>
         </div>
         <div class="sx-method">Risk level ${Number(stats.max_dd_pct||0)<=5?'Low':Number(stats.max_dd_pct||0)<=12?'Moderate':Number(stats.max_dd_pct||0)<=25?'Elevated':'High'} · Current month ${esc(((st.monthly_returns||[])[0]||{}).ym||'')} ₹${Number(((st.monthly_returns||[])[0]||{}).pnl||0).toLocaleString('en-IN')} gross · ${esc(stats.date_from||'')} – ${esc(stats.date_to||'')} · ${esc(stats.sessions||'')} sessions · Capital base ${esc(st.capital_label||'')} · ${esc(st.base_lots||1)} lot · Backtest-verified + live feed · Gross (0 brokerage/slippage/taxes) · Past performance ≠ future returns</div>
         <div class="sx-card-ctas"><a class="sx-cta-primary" href="/portal.html?strategy=${encodeURIComponent(st.id)}#deploy">Subscribe</a><a href="/portal.html?strategy=${encodeURIComponent(st.id)}">Watch live</a><a href="https://wa.me/919150087233" target="_blank" rel="noopener noreferrer">Talk to us</a></div>
         </article>`;
     }).join('');
   }

   fetch('/portal_summary.json',{cache:'no-store'}).then(r=>r.json()).then(data=>{
     const list=(data.strategies||[]).filter(s=>s&&s.code);
     featured=list.slice(0,5);
     const count=document.getElementById('sxStratCount');if(count)count.textContent=list.length;
     renderPanel();renderLiveBar();renderFeatured(list);
     const sel=document.getElementById('sxCalcLicense');
     if(sel){sel.innerHTML=list.map(x=>`<option value="${x.monthly_license}">${x.code} — ${money(x.monthly_license)}/month</option>`).join('');if(window.__sxCalcUpd)window.__sxCalcUpd();}
     const rv=document.getElementById('sxRiskVals');
     if(rv){const code=(document.getElementById('heroCode')||{}).textContent;const st=list.find(x=>x.code===code)||list[0];
       if(st)rv.textContent=`${st.code}: max drawdown ${Number(st.stats.max_dd_pct||0).toFixed(1)}%, capital base ${st.capital_label} · ${st.base_lots} lot, ${st.stats.date_from} – ${st.stats.date_to} (${st.stats.sessions} sessions).`; }
   }).catch(()=>{});
   window.addEventListener('sx:live-data',renderLiveBar);
   setTimeout(()=>{const f=document.getElementById('sxFeedNote');
     if(f&&!window.__sxLivePayload)f.textContent='Live positions feed reconnecting';},12000);
   renderLiveBar();
 }
})();
