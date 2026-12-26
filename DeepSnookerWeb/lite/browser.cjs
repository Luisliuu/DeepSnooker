// Chrome + real loopback server. Time the read paths without UI debounce,
// rendering or simulated network delays. Also exercise the real game controls.
const {spawn}=require('node:child_process');
const {createServer}=require('node:net');
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');

async function run(){
  const socket=createServer();
  await new Promise((ok,fail)=>socket.once('error',fail).listen(0,'127.0.0.1',ok));
  const {port}=socket.address();
  await new Promise(ok=>socket.close(ok));
  const origin='http://127.0.0.1:'+port;
  const server=spawn(process.env.STUDIO_PYTHON||'python',
    ['-B','-X','utf8','-u','web_server.py','--port',String(port),'--parallel','--jobs','2'],
    {cwd:path.resolve(__dirname,'..'),windowsHide:true,stdio:['ignore','ignore','inherit']});
  let browser;
  try{
    for(let i=0;i<100;i++){
      if(server.exitCode!==null)throw Error('Local server exited');
      if((await fetch(origin+'/healthz').catch(()=>null))?.ok)break;
      await new Promise(ok=>setTimeout(ok,150));
    }
    browser=await chromium.launch({channel:process.env.STUDIO_BROWSER||'chrome',headless:true,
      args:['--disable-webgl']});
    const page=await browser.newPage({hasTouch:true,viewport:{width:390,height:844}});
    const requests=[],failures=[];
    page.on('pageerror',e=>failures.push(e.message));
    page.on('request',r=>requests.push(new URL(r.url()).pathname));
    page.on('console',m=>{if(/Content Security Policy/.test(m.text()))failures.push(m.text())});
    await page.goto(origin+'/practice');
    await page.check('[name=drill][value=practice]');
    await page.check('[name=guide][value=full]');
    await page.click('#start');
    await page.waitForURL(origin+'/game');
    const ready=()=>page.waitForSelector('#forecast[data-state="ready"]:not([hidden])',{timeout:20000});
    await ready();
    await page.waitForSelector('#power:enabled');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await ready();
    assert.ok(requests.some(p=>p.endsWith('/play/lite.wasm')),JSON.stringify(failures));
    assert.deepEqual(requests.filter(p=>/^\/api\/(clearance|preview|step)$/.test(p)),[],JSON.stringify(failures));
    const times=await page.evaluate(async()=>{
      const script=document.querySelector('script[src$="/play/play.js"]').src;
      const {aimingEngine}=await import(new URL('./prediction.js',script));
      const local=aimingEngine(()=>{throw Error('Unexpected fallback')});
      const table=JSON.parse(document.querySelector('meta[name=table]').content);
      const {state}=await SnookerClient.request('state');
      const now=()=>performance.now();
      const stats={};
      const shot=i=>({version:state.version,action:{azimuth_deg:47+i*.13,drive:.96+i*.01,
        left_mm:2,up_mm:-3,elevation_deg:2}});
      for(const kind of ['clearance','preview']){
        for(const which of ['local','http']){
          const list=[];
          for(let i=-2;i<24;i++){
            const body=shot(i);
            const t=now();
            const r=which==='local'?await local.request(kind,body,state,table):
              await SnookerClient.request(kind,body);
            const elapsed=now()-t;
            if(which==='http')await new Promise(ok=>setTimeout(ok,50));
            if(kind==='clearance'?!r.allowed:!r.paths?.cue)throw Error('Invalid read');
            if(i>=0)list.push(elapsed);
          }
          list.sort((a,b)=>a-b);
          stats[kind+'_'+which]=[list[11],list[22]].map(x=>Number(x.toFixed(3)));
        }
      }
      if((await SnookerClient.request('state')).state.version!==state.version)throw Error('Read changed room');
      return stats;
    });
    requests.length=0;
    await page.tap('#forecast');
    const actual=page.waitForResponse(r=>r.url()===origin+'/api/step');
    await page.tap('#strike');
    const reply=await actual;
    const shot=await reply.json();
    assert.equal(shot.state.shots,1);
    assert.deepEqual(Object.keys(reply.request().postDataJSON()).sort(),['action','version']);
    assert.deepEqual(requests.filter(p=>/^\/api\/(clearance|preview|step)$/.test(p)),['/api/step']);
    assert.deepEqual(failures,[]);
    console.log('Touch preview and authoritative step OK. Warm P50/P95 ms',times);

    // The previous server path can reuse a matching noiseless preview.
    // Measure that trade-off separately on a fresh, isolated practice table.
    await page.close();
    const control=await browser.newPage();
    await control.goto(origin+'/practice');
    const write=await control.evaluate(async()=>{
      const {nonce}=await SnookerClient.request('enter',{});
      const request=(name,body)=>SnookerClient.request(name,body,undefined,nonce);
      let {state}=await request('state');
      const elapsed={cached:[],uncached:[]};
      for(let i=0;i<24;i++){
        const action={azimuth_deg:47+i*.13,drive:.96+i*.01,left_mm:2,up_mm:-3,elevation_deg:2};
        let reference;
        for(const mode of i%2?['cached','uncached']:['uncached','cached']){
          const body={version:state.version,action};
          if(mode==='cached')await request('preview',body);
          const start=performance.now();
          const result=await request('step',body);
          elapsed[mode].push(performance.now()-start);
          const paths=JSON.stringify(result.paths);
          if(reference&&reference!==paths)throw Error('Final trajectory changed');
          reference=paths;
          state=(await request('undo',{version:result.state.version})).state;
        }
        // Five writes/reads per pair. Respect the standard table limiter.
        await new Promise(ok=>setTimeout(ok,250));
      }
      for(const [name,list] of Object.entries(elapsed)){
        list.sort((a,b)=>a-b);
        elapsed[name]=[list[11],list[22]].map(x=>Number(x.toFixed(3)));
      }
      return elapsed;
    });
    console.log('Identical authoritative paths. Step P50/P95 ms',write);
  }finally{
    await browser?.close();
    server.kill();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1});
