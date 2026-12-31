// Local smoke test with real physics and separate desktop & touch browser profiles.
const {spawn}=require('node:child_process'),net=require('node:net');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function test(){
  const socket=net.createServer();
  await new Promise(r=>socket.listen(0,'127.0.0.1',r));
  const port=socket.address().port,url='http://127.0.0.1:'+port;
  await new Promise(r=>socket.close(r));
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'ds-replay-'));
  const start=`import os,pathlib,web_server as w
w.ROOT=pathlib.Path(os.environ['DS_TEST_ROOT'])
watch=w.TableWatch
w.TableWatch=lambda pool,port:watch(pool,port,directory=w.ROOT/'runs')
w.main()`;
  const server=spawn(process.env.STUDIO_PYTHON||'python',['-B','-u','-c',start,'--port',String(port),'--jobs','1','--save-key',path.join(root,'save.key')],
    {cwd:__dirname,env:{...process.env,DS_TEST_ROOT:root},stdio:['ignore','ignore','inherit'],windowsHide:true});
  const errors=[],pages=[],flat=process.argv.includes('--flat');
  let browser;
  try{
    for(let i=0;i<80;i++){
      if((await fetch(url+'/healthz').catch(()=>null))?.ok)break;
      assert.equal(server.exitCode,null);await sleep(100);
    }
    browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
    for(const mobile of [false,true]){
      const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:768},
        hasTouch:mobile,isMobile:mobile,deviceScaleFactor:1});
      pages.push(page);
      page.setDefaultTimeout(flat?9000:45000);
      page.on('pageerror',e=>{console.error(e.stack);errors.push(e.message)});
      page.on('console',m=>{if(!flat&&m.type()==='warning'&&m.text().includes('3D'))console.error(m.text())});
      if(flat)await page.addInitScript(()=>{
        const old=HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext=function(k,...a){return k==='webgl2'?null:old.call(this,k,...a)};
      });
    }
    const [a,b]=pages;
    await a.goto(url+'/match');
    const original=await a.evaluate(async full=>{
      const api=SnookerClient.request;
      const {nonce,table}=await api('enter',{});
      document.documentElement.dataset.web=nonce;
      let v=table.version;
      const send=async (cmd,extra={})=>{
        const r=await api(cmd,{version:v,...extra});v=r.state.version;return r;
      };
      await send('reset',{mode:'match',preset:'rack'});
      if(full){
        let second;
        for(let i=0;i<3;i++){
          const shot=await send('step',{action:{drive:.24,azimuth_deg:83}});
          if(i===1)second=shot.start;
          if(i<2)await send('decision',{decision:'replace'});
        }
        return second;
      }
      await send('reset',{mode:'match',balls:{cue:[.415,1.445],red1:[.99,1.585],blue:[.889,1.7845],
        yellow:[1.1854,.737],green:[.5926,.737],brown:[.889,.737],pink:[.889,2.67675],black:[.889,3.245]}});
      let second,count=0,r;
      // Fixed actions sampled from the local planner. Exercise the real shot path.
      for(const [drive,azimuth_deg,elevation_deg] of [
        [.969,13.7452,4.4],[1.203,102.18996,1.5],[1.453,265.42174,7.9],
        [1.079,27.92275,6.2],[.86,89.52711586441416,3.1],[1.223,80.48287,2.8],
        [.86,260.0175011007241,2.7],[1.238,120.36516,2.5],[1.108,38.59803,14.7],
        [.86,114.07318101885036,1.5]]){
        r=await send('step',{action:{drive,azimuth_deg,elevation_deg}});
        if(++count===2)second=r.start;
      }
      if(!r.state.done||!second)throw Error('fixture did not finish');
      console.log('simulated frame',count,r.state.scores);
      return second;
    },flat);
    await a.goto(url+'/');
    await a.click('a[href="/replays"]');
    await a.waitForSelector('.entry');
    assert.equal(await a.locator('.entry').count(),1);
    if(process.env.DS_REPLAY_PROOF)await a.screenshot({path:path.join(process.env.DS_REPLAY_PROOF,'library.png')});
    await a.click('#profile summary');
    await a.waitForSelector('#career .cr-blank');
    assert.equal(await a.locator('#career .cr-warning').count(),0);
    await a.click('#profile summary');
    await a.click('.entry');
    await a.waitForSelector('#transport:visible');
    if(!flat)await a.waitForSelector('body.spatial');
    if(flat){
      await a.waitForFunction(()=>document.getElementById('caption').textContent.includes('B 胜'),null,{timeout:24000});
      assert.equal(await a.innerText('#scoreLine'),'0 : 12');
      assert.equal(await a.inputValue('#chapter'),'2');
      console.log('OK completed 3-shot frame with two replacements and adjudicated winner');
      await a.selectOption('#chapter','1');
    }else await a.waitForFunction(()=>document.getElementById('chapter').value==='1');
    await a.waitForSelector('#retryLie:enabled');
    await a.click('#continuous');
    if(!flat){
      await a.selectOption('#cameraPreset','free');
      await a.mouse.move(600,340);await a.mouse.down();await a.mouse.move(760,410,{steps:6});await a.mouse.up();
      await a.mouse.wheel(0,120);
      await a.click('#pinView');
      await a.waitForSelector('#cameraPreset [data-bookmarks]',{state:'attached'});
      await a.selectOption('#cameraPreset','wide');
    }
    await a.click('#prevShot');
    await a.waitForFunction(()=>document.getElementById('chapter').value==='0');
    await a.selectOption('#chapter','1');
    await a.waitForSelector('#shareFrame:enabled');
    await a.selectOption('#speed','.5');
    await a.locator('#seek').evaluate(e=>{e.value='150';e.dispatchEvent(new Event('input'))});
    await sleep(600);
    const shot=async(page,name)=>{
      const dir=process.env.DS_REPLAY_PROOF;
      if(dir)await page.screenshot({path:path.join(dir,name+'.png')});
    };
    await shot(a,'desktop');
    await a.click('#shareFrame');await a.click('#makeLink');
    const link=await a.locator('#shareUrl:visible').inputValue();
    assert(link.startsWith(url+'/replays#link=')&&link.endsWith('&shot=2'));
    await b.goto(link);
    await b.waitForSelector('#transport:visible');
    if(!flat)await b.waitForSelector('body.spatial');
    assert.equal(await b.inputValue('#chapter'),'1');
    assert(await b.isHidden('#shareFrame'));
    assert.equal(await b.evaluate(()=>SnookerClient.request('session')),null);
    await b.tap('#continuous');
    await sleep(500);await shot(b,'touch');
    await b.tap('#retryLie');
    await b.waitForURL(url+'/game');
    const s=await b.evaluate(async()=>(await SnookerClient.request('state')).state);
    assert.equal(s.mode,'practice');assert.equal(s.shots,0);
    assert.deepEqual(s.balls,original);
    const state=await b.evaluate(async()=>{
      const s=(await SnookerClient.request('state')).state;
      return (await SnookerClient.request('step',{version:s.version,action:{drive:.4,azimuth_deg:20}})).state;
    });
    assert.equal(state.shots,1);
    const personal=await a.evaluate(()=>SnookerClient.request('session'));
    assert.equal(personal.done,true);
    assert.equal(personal.shots,flat?3:10);
    await a.click('#revokeLink');await a.waitForSelector('#makeLink:visible');
    await b.goto(link);await b.waitForSelector('#catalog:text("分享已失效")');
    assert.deepEqual(errors,[]);
    console.log('OK',flat?'2D':'3D','chapters, seek, cameras, share, no seat, practice',Object.keys(original).length,'balls, revoke');
  }catch(e){
    for(const p of pages)console.error(await p.evaluate(()=>document.body.innerText.slice(-340)).catch(()=>null));
    throw e;
  }finally{
    await browser?.close();
    if(server.exitCode===null&&server.signalCode===null)await new Promise(resolve=>{
      server.once('exit',resolve);server.kill();
    });
    if(path.dirname(root)===path.resolve(os.tmpdir())&&path.basename(root).startsWith('ds-replay-'))
      fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
  }
}
test().catch(e=>{console.error(e);process.exitCode=1});
