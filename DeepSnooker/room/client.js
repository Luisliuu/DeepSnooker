'use strict';
// A write always carries the caller's observed version. Never retry it here.
const SnookerClient = (() => {
  // The Web host signs a complete position, never a preview, replay or partial animation.
  const key='ds.web.save.v1';
  let warned=false,observedId=null;
  function stored(){
    try{return JSON.parse(localStorage.getItem(key))}catch{return null}
  }
  function saved(){
    const s=stored();
    return s && typeof s.token==='string' && s.token.length>44 && s.token.length<=15800 &&
      typeof s.id==='string' && Number.isSafeInteger(s.version) && s.version>1 &&
      ['match','practice'].includes(s.mode) && Array.isArray(s.scores) && s.scores.length===2 &&
      s.scores.every(Number.isSafeInteger) && Number.isSafeInteger(s.shots) && Number.isFinite(s.at) ? s:null;
  }
  function warn(){
    if(warned||!document.body)return;
    warned=true;
    const bar=document.createElement('div');
    bar.setAttribute('role','status');
    bar.style.cssText='position:fixed;bottom:12%;left:50%;transform:translateX(-50%);z-index:1000;padding:10px 16px;background:#15211e;color:#ffdc9f;border-radius:6px;pointer-events:none;font-size:14px';
    bar.textContent='本机存档未更新。仍可继续游戏，请检查浏览器存储权限和空间。';
    document.body.append(bar);
    setTimeout(()=>bar.remove(),6500);
  }
  function remember(result,started){
    const {state,checkpoint}=result;
    delete result.checkpoint;
    if(!checkpoint){observedId=null;return warn()}
    const {id,token}=checkpoint;
    observedId=id;
    const {version,mode,cpu,scores,shots,preset,done}=state;
    try{
      const old=stored();
      // A late poll must not rewind another tab's shot or replace a newly restored table.
      if(old?.id===id){
        if(old.version>version || (old.version===version && old.token===token))return;
      }else if(old?.at>started)return;
      const entry={id,version,at:Date.now()};
      if(done)entry.done=true;
      else Object.assign(entry,{token,mode,cpu,scores,shots,preset});
      localStorage.setItem(key,JSON.stringify(entry));
      warned=false;
    }catch{warn()}
  }
  function savedAt(version){
    const s=saved();
    return s && s.id===observedId && s.version===version ? s.at:null;
  }
  async function restore(expected=saved(),emptySeat=false){
    if(!expected||saved()?.token!==expected.token)throw Error('本机存档已变化，请刷新后重试。');
    if(!emptySeat){
      const {nonce,table}=await request('enter',{});
      document.documentElement.dataset.web=nonce;
      // A different tab may already have restored the game. Never replace a live position.
      if(table.version>1)return false;
    }
    if(saved()?.token!==expected.token)throw Error('本机存档已变化，请刷新后重试。');
    await request('restore',{version:1,token:expected.token});
    return true;
  }
  async function request(path,data,signal,nonce=document.documentElement?.dataset?.web){
    const headers=nonce?{'X-DeepSnooker-Room':nonce}:{};
    const started=Date.now();
    const personal=nonce&&!path.startsWith('friend/');
    if(personal)headers['X-DeepSnooker-Save']='1';
    const options={headers,signal};
    if(data!==undefined){
      headers['Content-Type']='application/json';
      options.method='POST';
      options.body=JSON.stringify(data);
    }
    const r=await fetch('/api/'+path,options);
    if(r.status===204)return null;
    let result;
    try{result=await r.json()}
    catch(error){
      // fetch resolves on headers. Preserve an interrupted body read so the
      // caller can recover its initial GET even after receiving HTTP 200.
      if(r.ok&&(error.name==='AbortError'||error.name==='TypeError'))throw error;
      throw Object.assign(new Error('球房接口返回异常（HTTP '+r.status+'）'),{status:r.status})
    }
    if(!r.ok)throw Object.assign(new Error(result?.error||'球房请求失败'),{status:r.status});
    if(personal && result?.state && Object.hasOwn(result,'checkpoint'))remember(result,started);
    return result;
  }
  function positions(data,ms){
    let lo=0,hi=data.ticks.length-1;
    while(hi-lo>1){let m=(hi+lo)>>1;if(data.ticks[m]<=ms)lo=m;else hi=m}
    const f=Math.min(1,Math.max(0,(ms-data.ticks[lo])/(data.ticks[hi]-data.ticks[lo]||1)));
    let result={...data.start};
    for(const [k,a] of Object.entries(data.paths))result[k]=a[lo].map((v,j)=>v+(a[hi][j]-v)*f);
    for(const e of data.events)if((e.kind==='pot'||e.kind==='out')&&e.ms<=ms)delete result[e.ball];
    return result
  }
  return {request,positions,saved,savedAt,restore};
})();
