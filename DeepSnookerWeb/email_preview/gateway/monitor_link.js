(() => {
  // New monitor bundles share one poll between live presence and analytics.
  if(typeof playerAnalytics!=='undefined'){playerAnalytics.enable();return}
  const nav=document.getElementById('views');
  if (!nav) return;
  const button=document.createElement('button');
  button.textContent='用户管理';
  button.onclick=()=>location.assign('/monitor/players');
  nav.append(button);
  const panel=document.createElement('section');
  panel.hidden=true;
  nav.after(panel);
  let working=false;
  async function show(){
    if(nav.hidden||document.hidden){panel.hidden=true;panel.replaceChildren();return}
    if(working)return;
    working=true;
    try{
      const r=await fetch('/monitor/players/data',{cache:'no-store'});
      if(!r.ok)throw Error();
      const list=(await r.json()).users.flatMap(u=>u.live.map(t=>
        t.desk+' · '+({ai:'人机',local:'双人',practice:'练习',friend:'约战',watch:'观战'}[t.mode])+
        '　#'+u.id+' '+u.name+'　'+u.email+(t.shots==null?'':'　'+t.shots+' 杆')));
      if(nav.hidden)return;
      const title=document.createElement('h2');
      title.textContent='活跃球友 · '+list.length;
      const link=document.createElement('a');link.href='/monitor/players';link.textContent='查看账号和游玩时长 →';
      panel.replaceChildren(title,...list.sort().map(s=>{const p=document.createElement('p');p.textContent=s;return p}),link);
      panel.hidden=false;
    }catch{panel.hidden=true;panel.replaceChildren()}
    finally{working=false}
  }
  new MutationObserver(show).observe(nav,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('visibilitychange',show);
  setInterval(show,15000);
  show();
})();
