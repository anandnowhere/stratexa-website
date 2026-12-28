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
 document.querySelectorAll('.theme-toggle-btn').forEach(btn=>{btn.textContent=document.documentElement.dataset.theme==='light'?'☾':'☀';btn.setAttribute('aria-label','Toggle colour theme');btn.addEventListener('click',()=>{
   const next=document.documentElement.dataset.theme==='light'?'dark':'light';
   document.documentElement.dataset.theme=next;localStorage.setItem('theme',next);btn.textContent=next==='light'?'☾':'☀';
 });});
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
 // Homepage live bar + featured panel from published summary/feed only.
 if(path==='/'){
   const main=document.querySelector('main');
   if(main){const bar=document.createElement('div');bar.className='sx-livebar';
     bar.innerHTML='<div class="sx-livebar-inner"><span class="sx-live-dot"></span><strong>Live Marketplace</strong><span class="sx-dim" id="sxLiveSummary">Checking published strategy feed…</span><a href="/portal.html">View live strategies →</a></div>';
     main.prepend(bar);}
   const panel=document.querySelector('.chart-card-wrapper,.chart-card');
   fetch('/portal_summary.json',{cache:'no-store'}).then(r=>r.json()).then(data=>{
     const list=(data.strategies||data||[]).filter(s=>s&&s.code).slice(0,4);
     const el=document.getElementById('sxLiveSummary');
     if(el)el.textContent=list.length?`${list.length} featured strategies published · current-month P&L public · earlier months unlock for ₹99`:'Published marketplace data is temporarily unavailable.';
     if(panel&&list.length){panel.classList.add('sx-market-panel');
       panel.innerHTML='<span class="sx-kicker">Live Marketplace</span><h3 style="margin:8px 0 4px">Featured strategies</h3><p style="font-size:.92rem">Published session data. Intraday MTM, positions and LTPs stream inside each strategy during market hours.</p>'+
       list.map(s=>{const m=(s.monthly_returns||[]).slice(-1)[0];const pnl=m?Number(m.pnl):null;
         return `<div class="sx-market-row"><span><strong>${s.code}</strong><br><span style="color:var(--sx-dim)">${s.name||s.title||''}</span></span><span class="${pnl>=0?'sx-pos':'sx-neg'}">${pnl===null?'Awaiting':'₹'+Math.round(pnl).toLocaleString('en-IN')}</span></div>`}).join('')+
       '<a class="btn btn-primary btn-block" style="margin-top:16px" href="/portal.html">Open Live Marketplace</a>';}
   }).catch(()=>{const el=document.getElementById('sxLiveSummary');if(el)el.textContent='Live feed check unavailable right now — open Strategies for the latest published session.';});
 }
})();
