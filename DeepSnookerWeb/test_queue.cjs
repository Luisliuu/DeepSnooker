// Real HTTP server, two independent browser cookie jars. All traffic stays on loopback.
const {spawn}=require('node:child_process'),net=require('node:net');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function test(){
  const socket=net.createServer();
  await new Promise(r=>socket.listen(0,'127.0.0.1',r));
  const port=socket.address().port,url='http://127.0.0.1:'+port;
  await new Promise(r=>socket.close(r));
  // Keep synthetic match counts and table snapshots out of local user data.
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'ds-queue-test-'));
  const start=`import os,pathlib,web_server as w
w.ROOT=pathlib.Path(os.environ['DS_TEST_ROOT'])
watch=w.TableWatch
w.TableWatch=lambda pool,port:watch(pool,port,directory=w.ROOT/'runs',interval=.4)
w.main()`;
  const server=spawn(process.env.STUDIO_PYTHON||'python',['-B','-u','-c',start,'--port',String(port),'--jobs','1'],
    {cwd:__dirname,env:{...process.env,DS_TEST_ROOT:root},stdio:['ignore','ignore','inherit'],windowsHide:true});
  const pages=[],errors=[];
  let browser;
  try{
    for(let i=0;i<80;++i){
      if((await fetch(url+'/healthz').catch(()=>null))?.ok)break;
      assert.equal(server.exitCode,null);await sleep(100);
    }
    browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
    for(const mobile of [false,true]){
      const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1366,height:768},hasTouch:mobile,isMobile:mobile,deviceScaleFactor:process.argv.includes('--3d')?.55:1});
      pages.push(page);
      page.setDefaultTimeout(process.argv.includes("--3d")?45000:14000);
      page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
      page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname)});
      if(!process.argv.includes('--3d'))await page.addInitScript(()=>{
        const old=HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext=function(k,...a){return k==='webgl2'?null:old.call(this,k,...a)};
      });
      if(!mobile&&process.argv.includes('--from-lobby')){
        await page.goto(url+'/match#friends');
        await page.click('#queueToggle');
        await page.click('#queueAction');
        await page.click('#queueLinks a[href="/practice"]');
        await page.waitForURL(url+'/practice');
        await page.waitForSelector('#queueToggle[data-active=true]');
      }else await page.goto(url+(mobile?'/match':'/practice'));
      await page.click('#start:enabled');
      await page.waitForURL(url+'/game');
      await page.waitForSelector('#queueToggle');
      if(process.argv.includes('--3d'))await page.waitForSelector('body.spatial');
    }
    const [a,b]=pages;
    const dashboard=await browser.newPage({viewport:{width:390,height:844}});
    const file=path.join(root,'Monitor.html');
    fs.copyFileSync(path.join(__dirname,'Monitor.html'),file);
    dashboard.on('pageerror',err=>errors.push(err.message));
    await dashboard.goto(pathToFileURL(file).href+'#'+port);
    async function metrics(queued,pairs){
      await dashboard.waitForFunction(([q,n])=>{
        refresh();
        return document.getElementById('qPeople').textContent===q+' 人'&&
               document.getElementById('qSuccess').textContent===n+' 次';
      },[queued,pairs],{timeout:12000,polling:350});
      assert.ok(await dashboard.isVisible('#queueSummary'));
      assert.ok(await dashboard.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    if(process.argv.includes('--capture')){
      await a.screenshot({path:'../desktop.png'});
      await b.screenshot({path:'../phone.png'});
    }
    const save=p=>p.evaluate(()=>SnookerClient.saved());
    const inspect=p=>p.evaluate(async()=> (await SnookerClient.request('state')).state);
    const prior=await Promise.all(pages.map(inspect));
    assert.equal(prior[0].mode,'practice');assert.equal(prior[1].cpu,1);
    console.log('OK desktop practice + touch AI controls');
    if(!process.argv.includes('--from-lobby')){
      await a.click('#queueToggle');await a.click('#queueAction');
    }
    await a.waitForSelector('#queueToggle[data-active=true]');
    await metrics(1,0);
    assert.equal(await dashboard.innerText('#qTime'),'—');
    await a.waitForSelector('#power:enabled');
    await a.keyboard.press('Shift+ArrowDown');
    await a.keyboard.press('Shift+ArrowDown');
    await a.click('#strike');
    await a.waitForSelector('#undo:enabled');
    prior[0]=await inspect(a);
    assert.equal(prior[0].shots,1);
    console.log('OK shot while queued, checkpoint saved');
    await b.tap('#queueToggle');await b.locator('#queueState').filter({hasText:'1 人'}).waitFor();
    if(process.argv.includes('--capture'))await b.screenshot({path:'../drawer.png'});
    await b.setViewportSize({width:844,height:390});
    await b.tap('#queueAction');
    await metrics(2,0);
    assert.match(await dashboard.innerText('#qConfirm'),/2 人/);
    await Promise.all(pages.map(p=>p.waitForURL(url+'/duel',{timeout:50000})));
    const seats=await Promise.all(pages.map(p=>p.evaluate(async()=> (await SnookerClient.request('friend/status')).friend)));
    assert.equal(seats[0].code,seats[1].code);assert.notEqual(seats[0].me,seats[1].me);
    await metrics(0,1);
    assert.ok(parseFloat(await dashboard.innerText('#qTime'))>=5);
    console.log('OK queue monitor 1 → 2 → 0, one opening, mean',await dashboard.innerText('#qTime'));
    console.log('OK live queue count, auto pairing, distinct seats');
    // Lose access to the old personal seat while retaining the friend cookie.
    await a.context().clearCookies({name:'DeepSnookerWeb'+port});
    assert.equal(await a.evaluate(()=>SnookerClient.request('session')),null);
    await a.click('#manage');
    await a.getByText('认输',{exact:true}).click();
    await a.getByText('确认认输',{exact:true}).click();
    for(const p of pages){
      await p.waitForSelector('#resumeBeforeDuel');
      assert.ok((await save(p))?.token);
      if(p===b)await p.tap('#resumeBeforeDuel');else await p.click('#resumeBeforeDuel');
      await p.waitForURL(url+'/game');
      await p.waitForSelector('#queueToggle');
      const restored=await inspect(p);
      for(const k of ['mode','cpu','scores','shots','balls','turn','preset'])
        assert.deepEqual(restored[k],prior[pages.indexOf(p)][k],k);
    }
    await b.tap('#queueToggle');await b.tap('#queueAction');
    await b.waitForSelector('#queueToggle[data-active=true]');
    await b.tap('#queueToggle');await b.tap('#queueAction');
    await b.waitForSelector('#queueToggle[data-active=false]');
    await b.tap('#queueClose');
    await a.goto(url+'/match#friends');
    await a.click('[data-path=public]');
    await a.click('#createRoom');
    await a.waitForSelector('#roomNumber:not(:empty)');
    await b.tap('#queueToggle');
    await b.tap('.qRoom button');
    await b.waitForURL(url+'/match#friends');
    await b.waitForSelector('#readyRoom:visible');
    assert.equal(await a.innerText('#roomNumber'),await b.innerText('#roomNumber'));
    await metrics(0,1);
    console.log('OK touch cancellation and join a public table from AI');
    assert.deepEqual(errors,[]);
    console.log('OK match finish -> resume practice and AI, positions and scores verified');
  }catch(e){
    for(const p of pages)console.error(p.url(),await p.evaluate(()=>document.body.innerText.slice(-340)).catch(()=>null));
    console.error(errors);throw e;
  }finally{
    await browser?.close();
    if(server.exitCode===null&&server.signalCode===null)await new Promise(resolve=>{
      server.once('exit',resolve);server.kill();
    });
    fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
  }
}
test().catch(e=>{console.error(e);process.exitCode=1});
