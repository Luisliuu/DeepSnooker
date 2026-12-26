// Failure-only diagnostics for the synthetic CI browsers. Never persist raw
// URLs, DOM text, headers, bodies, cookies, room IDs, screenshots or traces.
const fs=require('node:fs'),path=require('node:path');
const active=process.env.DS_BROWSER_LOG==='1'&&process.env.RUNNER_TEMP;
const routes=/^\/(?:api\/(?:friend\/)?(?:status|state|aim|step|decision|activity|restore|preview|clearance|again|concede|leave|watch|join|ready|enter|reset|undo|redo|create|cpu|session|table)|notices\/comments|monitor\/(?:comments|data))$/;
const busyReasons=new Map([
  ['本桌请求队列已满，请稍后重试。','table-queue-full'],
  ['本桌正在处理其他请求，请稍后重试。','table-busy'],
  ['计算队列已满，请稍后重试。','worker-queue-full'],
  ['服务器正在计算其他球桌，请稍后重试。','workers-busy'],
  ['计算进程已重置，请同步后重试。','worker-reset']
]);
const recent=[],errors=[],start=performance.now();
let count=0;
function add(buffer,event,limit){
  buffer.push(event);
  if(buffer.length>limit)buffer.shift();
}
function watch(page){
  if(!active)return;
  const id=++count,times=new WeakMap();
  const elapsed=()=>Math.round(performance.now()-start);
  const mark=kind=>add(recent,{id,ms:elapsed(),kind},80);
  mark('open');
  page.on('close',()=>mark('close'));
  page.on('domcontentloaded',()=>mark('dom-ready'));
  page.on('pageerror',()=>mark('page-error'));
  page.on('crash',()=>mark('crash'));
  page.on('request',req=>times.set(req,elapsed()));
  function record(req,status){
    const url=new URL(req.url());
    if(!routes.test(url.pathname))return;
    const ms=elapsed();
    const entry={id,ms,route:url.pathname,status,elapsed:ms-(times.get(req)??ms)};
    if(url.searchParams.has('since'))entry.poll=true;
    if(url.pathname.startsWith('/api/friend/')){
      let version;
      try{
        version=entry.poll?Number(url.searchParams.get('since')):req.postDataJSON()?.version;
      }catch{/* A malformed payload must not break the reporter. */}
      if(Number.isSafeInteger(version)&&version>=0)entry.version=version;
    }
    if(status===0||status>=400)add(errors,entry,20);
    add(recent,entry,80);
    return entry;
  }
  page.on('requestfailed',req=>record(req,0));
  page.on('response',response=>{
    const entry=record(response.request(),response.status());
    if(entry?.status===503){
      response.json().then(body=>{entry.reason=busyReasons.get(body?.error)||'other'}).catch(()=>{});
    }
  });
}
if(active)process.once('exit',code=>{
  if(code===0)return;
  try{
    const dir=path.join(process.env.RUNNER_TEMP,'ds-browser-log');
    fs.mkdirSync(dir,{recursive:true});
    const file=path.basename(process.argv[1],'.cjs').replace(/[^a-zA-Z0-9_-]/g,'_');
    fs.writeFileSync(path.join(dir,file+'-'+process.pid+'.json'),
      JSON.stringify({code,pages:count,errors,recent},null,2));
  }catch{console.warn('Could not save browser diagnostics')}
});
module.exports={watch};
