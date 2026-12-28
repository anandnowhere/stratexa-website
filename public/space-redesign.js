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
 // Strategies hub switch on both marketplace and pre-built pages.
 if(path==='/portal.html'||path==='/strategies.html'){
   const main=document.querySelector('main'); if(main){
     const wrap=document.createElement('div');wrap.className='sx-hub-switch';
     wrap.innerHTML=`
      <a class="sx-hub-card ${path==='/portal.html'?'active':''}" href="/portal.html"><span class="sx-kicker">Monthly license</span><h2>Live Marketplace</h2><p>Running strategies with live session PnL, open positions and LTPs during market hours.</p></a>
      <a class="sx-hub-card ${path==='/strategies.html'?'active':''}" href="/strategies.html"><span class="sx-kicker">One-time setup</span><h2>Pre-built &amp; Custom</h2><p>Deploy a proven template or bring your own strategy for automation.</p></a>`;
     main.parentNode.insertBefore(wrap,main);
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
   if(actions)actions.innerHTML='<a href="#consultation" class="btn btn-primary btn-lg">Book Free Consultation <span aria-hidden="true">→</span></a><a href="/portal.html" class="btn btn-secondary btn-lg"><span class="sx-chart-ico" aria-hidden="true">⌁</span> Live Marketplace</a>';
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
       <div class="sx-livebar-row sx-livebar-sub"><span class="sx-feed-note" id="sxFeedNote">Live positions feed connecting · dashboard.stratexa.in · streaming today's MTM, open legs &amp; LTPs</span><span class="sx-dim" id="sxPublished"></span>
       <span class="sx-livebar-btns"><button type="button" class="sx-pill-btn" id="sxProgressionBtn">Show intraday progression</button><button type="button" class="sx-pill-btn" id="sxRefreshBtn">↻ Refresh now</button></span></div>
       <div class="sx-progression" id="sxProgression" hidden></div>
     </div>`;
     main.prepend(bar);
     setInterval(()=>{const c=document.getElementById('sxLiveClock');if(c)c.textContent=clock();
       const pc=document.getElementById('sxPanelClock');if(pc)pc.textContent=clock();},1000);
     document.getElementById('sxRefreshBtn').onclick=()=>location.reload();
     document.getElementById('sxProgressionBtn').onclick=function(){const el=document.getElementById('sxProgression');el.hidden=!el.hidden;this.textContent=el.hidden?'Show intraday progression':'Hide intraday progression';};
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
     if(note)note.textContent=open?'Market open · streaming live session':`Market closed · next session ${ist().getDay()===5?'Monday':'tomorrow'} 9:15 AM IST`;
     const total=document.getElementById('sxTotalMtm');
     if(total&&vals.length){const sum=vals.reduce((a,b)=>a+b,0);total.textContent=fmt(sum);total.className='sx-mono '+(sum>=0?'sx-pos':'sx-neg');}
     const feed=document.getElementById('sxFeedNote');
     if(feed&&window.__sxLivePayload)feed.textContent=`Live positions feed connected · dashboard.stratexa.in · streaming today's MTM, open legs & LTPs · checked just now`;
     const pub=document.getElementById('sxPublished');
     if(pub&&window.__sxLivePayload&&window.__sxLivePayload.last_update)pub.textContent='Feed updated '+String(window.__sxLivePayload.last_update).slice(11,19)+' IST';
     const prog=document.getElementById('sxProgression');
     if(prog&&vals.length)prog.textContent='Current aggregate MTM '+fmt(vals.reduce((a,b)=>a+b,0))+' across '+vals.length+' reporting strategies. Open a strategy for its intraday progression, open legs and LTPs.';
     renderPanel();
   }
   fetch('/portal_summary.json',{cache:'no-store'}).then(r=>r.json()).then(data=>{
     const list=(data.strategies||[]).filter(s=>s&&s.code);
     featured=list.slice(0,5);
     const count=document.getElementById('sxStratCount');if(count)count.textContent=list.length;
     renderPanel();renderLiveBar();
   }).catch(()=>{});
   window.addEventListener('sx:live-data',renderLiveBar);
   renderLiveBar();
 }
})();
