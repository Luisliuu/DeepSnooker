// No input content, positions or client timestamps are uploaded.
(() => {
  'use strict';
  const root = document.documentElement, {owner, friend} = root.dataset;
  const en = location.pathname.startsWith('/en/');
  if (!owner) return;
  if (/^\/(?:en\/)?(?:practice|match)$/.test(location.pathname)) {
    const nav = document.querySelector('header nav');
    if (nav && !document.getElementById('ds-login')) {
      const link = document.createElement('a');
      link.textContent = en ? 'Saves' : '云存档';
      link.href = en ? '/account?lang=en' : '/account';
      link.style.cssText = 'order:99;white-space:nowrap;color:var(--gold,#e7cd9f)';
      nav.append(link);
    }
  }
  let last = performance.now(), sent = 0, inFlight = false, next, stopped = false;
  let warning;
  function warn(message) {
    if (!warning) {
      warning = document.createElement('div');
      warning.setAttribute('role','status');
      warning.style.cssText = 'position:fixed;bottom:10%;left:50%;transform:translateX(-50%);z-index:2000;padding:9px 15px;background:#15211e;color:#ffdc9f;border-radius:6px;pointer-events:none;font:14px system-ui';
      document.body.append(warning);
    }
    warning.textContent = message;
    setTimeout(()=>{warning?.remove();warning=null},5500);
  }
  async function sync(nonce,reset=false) {
    if (!nonce || stopped) return;
    if (inFlight) {next=[nonce,reset||!!next?.[1]];return}
    inFlight=true;
    const active=!document.hidden && (friend==='watch' || performance.now()-last<60000);
    try {
      const response=await fetch('/account/sync',{method:'POST',keepalive:true,cache:'no-store',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({scope:owner,nonce,friend:!!friend,active,reset})});
      if ([401,403,409,410].includes(response.status)) {
        stopped=true;
        warn(en?'Table or account changed. Reload to sync.':'账号或球桌已变化，刷新后可重新同步。');
        return;
      }
      if (!response.ok) throw Error();
      const data=await response.json();
      if (data.saved) sent=data.version;
      root.dataset.desk=data.desk;
      if (data.saved) root.dataset.synced=String(sent);
      warning?.remove();warning=null;
    } catch {
      if (!warning && !friend) warn(en?'Cloud save delayed. Retrying…':'云存档同步延迟，稍后自动重试。');
    } finally {
      inFlight=false;
      if (next) {const args=next;next=null;sync(...args)}
    }
  }
  window.dsUpdate=(path,state,nonce)=>{
    if (!friend && state.version>sent && state.version>1) sync(nonce,path==='reset');
  };
  if (!root.dataset.web) return;
  for(const event of ['keydown','wheel','pointerdown','touchstart']) {
    window.addEventListener(event,e=>{
      if(!e.isTrusted||e.repeat)return;
      const idle=performance.now()-last>=60000;
      last=performance.now();
      if(idle)sync(root.dataset.web);
    },{capture:true,passive:true});
  }
  setInterval(()=>{if(!document.hidden)sync(root.dataset.web)},15000);
  addEventListener('pageshow',()=>sync(root.dataset.web));
  document.addEventListener('visibilitychange',()=>sync(root.dataset.web));
})();
