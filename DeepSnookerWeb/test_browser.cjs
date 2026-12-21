// Exercise an actual Waitress listener, two cookie jars, the renderer and the AI.
const {spawn}=require('node:child_process'),net=require('node:net');
const path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');

async function freePort(){
  const sock=net.createServer();
  await new Promise((ok,no)=>sock.once('error',no).listen(0,'127.0.0.1',ok));
  const port=sock.address().port;
  await new Promise(ok=>sock.close(ok));
  return port
}
async function run(){
  const packaged=!!process.env.WEB_PACKAGE,root=packaged?path.resolve(process.env.WEB_PACKAGE):__dirname;
  const python=packaged?path.join(root,'runtime/python.exe'):process.env.STUDIO_PYTHON||'python';
  const script=packaged?'app/web_server.py':'web_server.py',port=await freePort();
  const url='http://127.0.0.1:'+port;
  const host=spawn(python,['-B','-X','utf8','-u',script,'--port',String(port)],
    {cwd:root,windowsHide:true,stdio:['ignore','inherit','inherit']});
  let browser;
  const errors=[];
  try{
    for(let n=0;n<100;n++){
      if(host.exitCode!==null)throw Error('Host stopped');
      const health=await fetch(url+'/healthz').catch(()=>null);
      if(health?.ok)break;
      await new Promise(ok=>setTimeout(ok,130))
    }
    assert.ok((await fetch(url+'/healthz')).ok);
    browser=await chromium.launch({channel:process.env.STUDIO_BROWSER||'chrome',headless:true,
      args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
    const open=async()=>{
      const ctx=await browser.newContext({viewport:{width:1366,height:768}});
      const page=await ctx.newPage();
      page.on('pageerror',e=>errors.push(e.message));
      page.on('response',r=>{if(r.status()>=400)errors.push([r.status(),r.url()])});
      page.on('request',r=>{if(r.url().includes('/api/director'))errors.push('Unnecessary camera polling')});
      return page
    };
    const a=await open(),b=await open();
    async function ready(page,fn){
      const until=Date.now()+90000;
      while(Date.now()<until&&!errors.length){
        if(await page.evaluate(fn))return;
        await page.waitForTimeout(200)
      }
      throw Error(JSON.stringify([String(fn),errors,await page.evaluate(()=>document.getElementById('problemDetail')?.textContent)]))
    }
    const connected=()=>typeof state!=='undefined'&&!!state&&!!limitNow()&&document.getElementById('status').textContent==='在线球房';
    const click=(page,id)=>page.evaluate(id=>document.getElementById(id).click(),id);
    await Promise.all([a.goto(url+'/studio'),b.goto(url+'/flat')]);
    await ready(a,connected);await ready(b,connected);
    assert.ok(await a.evaluate(()=>RoomArt.canvas.width>400&&document.getElementById('api').hidden));
    assert.notEqual((await a.context().cookies())[0].value,(await b.context().cookies())[0].value);
    assert.equal(await a.evaluate(()=>document.cookie),'');
    console.log('OK two independent sessions, 3D and 2D');
    const monitor=await open();
    await monitor.goto(pathToFileURL(path.join(root,'Monitor.html')).href+'#'+port);
    await ready(monitor,()=>document.getElementById('used').textContent==='2');
    assert.equal(await monitor.locator('#map span').count(),32);
    assert.equal(await monitor.locator('#free').textContent(),'30');
    assert.ok(await monitor.locator('#notice').isHidden());
    const input=b.waitForResponse(r=>r.url()===url+'/api/activity',{timeout:5000});
    await b.keyboard.press('Shift');
    assert.equal((await input).status(),204);
    await monitor.setViewportSize({width:390,height:800});
    assert.ok(await monitor.evaluate(()=>document.body.scrollWidth<=innerWidth));
    console.log('OK local-only dashboard totals, narrow layout and real keyboard activity');
    await a.selectOption('#preset','draw');
    await ready(a,()=>state.preset==='draw'&&!blocked()&&!!limitNow()&&!!preview);
    await click(a,'shoot');
    await ready(a,()=>!!playing||!!last);
    await a.evaluate(()=>{if(playing)finish()});
    await ready(a,()=>!blocked()&&state.shots===1);
    const game=await a.evaluate(()=>JSON.stringify(state.balls));
    const snapshot=await b.evaluate(()=>api('state'));
    assert.equal(snapshot.state.shots,0);assert.equal(snapshot.state.preset,'practice');
    await a.goto(url+'/flat');await ready(a,connected);
    assert.equal(await a.evaluate(()=>JSON.stringify(state.balls)),game);
    assert.ok(await a.evaluate(()=>document.getElementById('api').textContent.includes('3D')));
    await click(a,'undo');await ready(a,()=>state.shots===0&&state.can_redo);
    await click(a,'redo');await ready(a,()=>state.shots===1&&state.can_undo);
    console.log('OK real stroke, same-browser handoff, undo and redo');
    const result=await b.evaluate(async()=>{
      const game=await api('reset',{preset:'rack',mode:'match',cpu:0,level:'club'});
      return await api('cpu',{version:game.state.version})
    });
    assert.ok(result.plan.strategy&&result.state.shots===1);
    await ready(monitor,()=>document.getElementById('tables').textContent.includes('人机'));
    assert.equal(await monitor.locator('#tables tr').count(),2);
    await monitor.close();
    assert.equal(await a.evaluate(async()=>JSON.stringify((await api('state')).state.balls)),game);
    await a.reload();await ready(a,connected);
    assert.equal(await a.evaluate(()=>JSON.stringify(state.balls)),game);
    assert.deepEqual(errors,[]);
    console.log('OK AI shot on another table and cookie continuity on reload');
    await a.context().clearCookies();
    await a.evaluate(()=>poll());
    assert.ok(errors.length>=1&&errors.every(([status])=>status===410));
    errors.length=0;
    assert.ok(await a.evaluate(()=>roomExpired&&!document.getElementById('retry').hidden));
    await a.reload();await ready(a,connected);
    assert.equal(await a.evaluate(()=>state.shots),0);
    assert.deepEqual(errors,[]);
    console.log('OK expired session requires a reload and creates a fresh room');
    await a.close();await b.close();
    const player=await open(),requests=[];
    player.on('request',req=>requests.push(new URL(req.url()).pathname));
    await player.goto(url+'/');
    await player.locator('img.arena').evaluate(img=>img.decode());
    assert.ok(requests.some(p=>p.endsWith('/home/arena-1920.webp')));
    assert.ok(!requests.some(p=>p.endsWith('arena.jpg')));
    await player.goto(url+'/practice');
    // Simulate one dropped read during the first 3D load. Only the GET should repeat.
    await player.route('**/api/state',route=>route.abort('timedout'),{times:1});
    await player.locator('#start').click();
    const playable=()=>!!document.querySelector('body.spatial #power:enabled');
    await ready(player,playable);
    assert.equal(requests.filter(p=>p==='/api/state').length,2);
    for(const path of ['/api/enter','/api/reset'])assert.equal(requests.filter(p=>p===path).length,1);
    assert.ok(!requests.includes('/api/table'));
    assert.equal(requests.filter(p=>p.endsWith('/vendor/three.js')).length,1);
    assert.ok(requests.some(p=>p.startsWith('/static/')&&p.endsWith('/play/spatial.js')));
    await player.keyboard.press('ArrowDown');
    await player.keyboard.press('Enter');
    await ready(player,()=>document.querySelector('#shots')?.textContent==='1'&&
      !!document.querySelector('#power:enabled'));
    assert.equal(requests.filter(p=>p==='/api/step').length,1);
    await player.reload();
    await ready(player,playable);
    assert.equal(await player.locator('#shots').innerText(),'1');
    await player.locator('#mode').click();
    await ready(player,()=>!document.body.classList.contains('spatial')&&!document.querySelector('#power').disabled);
    requests.length=0;
    await player.reload();
    await ready(player,()=>!!document.querySelector('#power:enabled'));
    assert.ok(!requests.some(p=>p.endsWith('/vendor/three.js')));
    assert.deepEqual(errors,[]);
    console.log('OK versioned practice assets, 3D shot, restored state and 2D preference')
  }finally{
    if(browser)await browser.close();
    host.kill()
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});
