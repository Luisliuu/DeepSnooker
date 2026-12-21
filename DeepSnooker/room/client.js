'use strict';
// A write always carries the caller's observed version. Never retry it here.
const SnookerClient = (() => {
  async function request(path,data,signal){
    const nonce=document.documentElement?.dataset?.web;
    const headers=nonce?{'X-DeepSnooker-Room':nonce}:{};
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
  return {request,positions};
})();
