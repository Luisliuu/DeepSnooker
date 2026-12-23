// Real Waitress restarts on a single origin, with no external requests or persistent player data.
const {spawn}=require('node:child_process'),{once}=require('node:events');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
async function run(){
  const listener=net.createServer();
  listener.listen(0,'127.0.0.1');await once(listener,'listening');
  const port=listener.address().port,origin='http://127.0.0.1:'+port;
  await new Promise(resolve=>listener.close(resolve));
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ds-browser-save-'));
  const root=process.env.WEB_PACKAGE?path.resolve(process.env.WEB_PACKAGE):__dirname;
  const python=process.env.WEB_PACKAGE?path.join(root,'runtime/python.exe'):process.env.STUDIO_PYTHON||'python';
  const script=process.env.WEB_PACKAGE?'app/web_server.py':'web_server.py';
  let host,browser;
  async function stop(){
    if(!host||host.exitCode!==null||host.signalCode!==null)return;
    const closed=once(host,'exit');
    host.kill();await closed;
  }
  async function restart(){
    await stop();
    host=spawn(python,['-B','-X','utf8','-u',script,'--port',String(port),'--save-key',path.join(tmp,'resume.key')],
      {cwd:root,windowsHide:true,stdio:['ignore','ignore','inherit']});
    for(let n=0;n<120;n++){
      if(host.exitCode!==null)throw Error('Server ended');
      if((await fetch(origin+'/healthz',{headers:{Connection:'close'}}).catch(()=>null))?.ok)return;
      await new Promise(done=>setTimeout(done,100));
    }
    throw Error('Server startup timed out');
  }
  try{
    await restart();
    // Keep this restart test on the 2D fallback. Overhead preference alone
    // now loads a full WebGL scene, covered by test_browser.cjs.
    browser=await chromium.launch({channel:process.env.STUDIO_BROWSER||'chrome',headless:true,
      args:['--disable-webgl','--mute-audio']});
    const ctx=await browser.newContext({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
    const errors=[],posts=[];
    ctx.on('page',page=>{
      require('../tools/browser-diagnostics.cjs').watch(page);
      page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>{if(r.method()==='POST')posts.push(new URL(r.url()).pathname)});
    });
    let page=await ctx.newPage();
    const state=()=>page.evaluate(async()=> (await SnookerClient.request('state')).state);
    const ready=()=>page.waitForSelector('#power:enabled');
    const capture=async name=>{
      if(process.env.DS_SAVE_SCREENSHOTS)await page.screenshot({path:path.join(process.env.DS_SAVE_SCREENSHOTS,name+'.png')});
    };
    await page.goto(origin+'/match');
    await page.locator('[value=local]').check();
    await page.locator('#start').click();
    await page.waitForURL(origin+'/game');await ready();
    assert.ok(await page.locator('body:not(.webgl) #mode:disabled').count());
    await page.locator('#settings').click();
    assert.match(await page.locator('#saveStatus').innerText(),/已自动保存到本机/);
    await page.locator('#close').click();
    const snapshot=await page.evaluate(async()=>{
      const {state}=await SnookerClient.request('step',{version:2,action:{drive:.1,azimuth_deg:90}});
      const saved=SnookerClient.saved();
      if(!saved||saved.shots!==1||saved.token.includes(document.documentElement.dataset.web))
        throw Error('Invalid local checkpoint');
      return state;
    });
    assert(snapshot.pending);
    await page.waitForSelector('#resolve:visible');
    // Leave the player on the table. A restart invalidates the session and its nonce.
    await restart();
    await page.waitForSelector('#recover:visible');
    if((await page.locator('#recover').innerText())==='重新同步')await page.locator('#recover').click();
    await page.locator('#recover').filter({hasText:/^恢复本机存档$/}).waitFor();
    await capture('restore-at-table');
    await Promise.all([page.waitForEvent('load'),page.locator('#recover').click()]);
    await page.waitForSelector('#resolve:visible');
    assert.deepEqual(await state(),{...snapshot,version:4,can_undo:false,can_redo:false});
    assert.equal(posts.filter(x=>x==='/api/step').length,1);
    console.log('PASS active game recovered after a process restart with no duplicate shot');
    // Close the tab, discard session cookies and restart with just the browser checkpoint.
    await page.close();await ctx.clearCookies();
    await restart();
    page=await ctx.newPage();
    await page.goto(origin+'/game');
    await page.waitForURL(origin+'/practice?expired');
    await page.waitForSelector('#resume:visible');
    assert.match(await page.locator('#resume').innerText(),/恢复比赛/);
    await page.goto(origin+'/match');await page.waitForSelector('#resume:visible');
    await capture('restore-lobby');
    const enterCount=posts.filter(x=>x==='/api/enter').length;
    await page.locator('#start').click();await page.locator('#keep').click();
    assert.equal(posts.filter(x=>x==='/api/reset').length,1);
    await page.locator('#resume').click();await page.waitForURL(origin+'/game');
    await page.waitForSelector('#resolve:visible');
    assert.deepEqual(await state(),{...snapshot,version:5,can_undo:false,can_redo:false});
    assert.equal(posts.filter(x=>x==='/api/restore').length,2);
    assert(enterCount>0);
    const peer=await browser.newPage();
    require('../tools/browser-diagnostics.cjs').watch(peer);
    await peer.goto(origin+'/match');await peer.waitForSelector('#start:enabled');
    assert.equal(await peer.evaluate(()=>SnookerClient.saved()),null);
    assert(await peer.locator('#resume').isHidden());
    const noStorage=await peer.evaluate(async()=>{
      const {nonce}=await SnookerClient.request('enter',{});
      document.documentElement.dataset.web=nonce;
      Object.defineProperty(window,'localStorage',{get(){throw Error('storage unavailable')}});
      const {state}=await SnookerClient.request('reset',{version:1,preset:'solo',mode:'practice'});
      return [state.version, SnookerClient.saved(), document.body.innerText.includes('本机存档未更新')];
    });
    assert.deepEqual(noStorage,[2,null,true]);
    await peer.close();
    await page.close();
    await restart();
    page=await ctx.newPage();
    await page.goto(origin+'/flat');
    await page.waitForSelector('#localResume');
    const replies=[];
    page.on('response',r=>{if(r.url().includes('/api/'))replies.push([new URL(r.url()).pathname,r.status()])});
    try{
      // A reload and the initial state fetch can finish in either order on a slow runner.
      const [initial]=await Promise.all([
        page.waitForResponse(r=>r.url()===origin+'/api/state'),
        page.waitForEvent('load'),
        page.locator('#localResume').click()
      ]);
      assert.equal(initial.status(),200);
      const restored=(await initial.json()).state;
      assert.equal(restored.version,6);
      assert.equal(restored.shots,1);
      // Poll from Node as in test_browser.cjs. The page's CSP disallows string evaluation.
      const deadline=Date.now()+30000;
      for(;;){
        const view=await page.evaluate(()=>[state?.version,state?.shots,document.getElementById('count')?.textContent]);
        if(view[0]===6||Date.now()>=deadline){
          assert.deepEqual(view,[6,1,'1']);
          break;
        }
        await page.waitForTimeout(100);
      }
    }catch(e){
      await capture('restore-flat-failure');
      console.log(replies, errors, await page.evaluate(()=>[location.pathname,typeof state==='undefined'?null:state?.version,
        document.getElementById('hint')?.textContent,document.getElementById('problemDetail')?.textContent]));
      throw e;
    }
    assert.deepEqual(await state(),{...snapshot,version:6,can_undo:false,can_redo:false});
    const accepted=await page.evaluate(async()=>{
      const result=await SnookerClient.request('decision',{version:6,decision:'accept'});
      return [result.state.pending,SnookerClient.saved().version];
    });
    assert.deepEqual(accepted,[null,7]);
    assert.equal(posts.filter(x=>x==='/api/step').length,1);
    assert.deepEqual(errors,[]);
    console.log('PASS lobby, expired URL, replacement protection, independent browser and flat table');
  }finally{
    if(browser)await browser.close();
    await stop();
    const key=path.join(tmp,'resume.key');
    if(fs.existsSync(key))fs.unlinkSync(key);
    fs.rmdirSync(tmp);
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});
