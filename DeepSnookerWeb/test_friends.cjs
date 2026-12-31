// A friend match with two independent browsers, touch input and a real server.
const {spawn}=require('node:child_process'),net=require('node:net');
const path=require('node:path'),assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');

async function freePort(){
  const sock=net.createServer();
  await new Promise((ok,no)=>sock.once('error',no).listen(0,'127.0.0.1',ok));
  const port=sock.address().port;
  await new Promise(ok=>sock.close(ok));
  return port
}
// Playwright 1.54 injects eval in waitForFunction. Keep the site's production
// script policy intact by polling directly from the driver instead.
async function until(page,predicate,arg,{timeout=90000}={}){
  const deadline=Date.now()+timeout;
  do{
    if(await page.evaluate(predicate,arg))return;
    await new Promise(ok=>setTimeout(ok,80));
  }while(Date.now()<deadline);
  throw Error('Timed out waiting for '+predicate);
}
async function run(){
  const packaged=!!process.env.WEB_PACKAGE,root=packaged?path.resolve(process.env.WEB_PACKAGE):__dirname;
  const python=packaged?path.join(root,'runtime/python.exe'):process.env.STUDIO_PYTHON||'python';
  const script=packaged?'app/web_server.py':'web_server.py',port=await freePort();
  const url='http://127.0.0.1:'+port;
  const host=spawn(python,['-B','-X','utf8','-u',script,'--port',String(port),'--parallel','--jobs','2'],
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
    const open=async(hasTouch=false)=>{
      // SwiftShader runs on the runner's CPU. Only reduce its pixel count,
      // retaining the real CSS viewport, input events and all WebGL checks.
      const ctx=await browser.newContext({hasTouch,viewport:hasTouch?portrait:{width:1366,height:768},
        deviceScaleFactor:process.env.CI ? .625:1});
      const page=await ctx.newPage();
      require('../tools/browser-diagnostics.cjs').watch(page);
      page.setDefaultTimeout(90000);
      page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
      page.on('console',m=>{if(/Shader Error|GL_INVALID/.test(m.text()))errors.push(m.text().slice(0,460))});
      page.on('requestfailed',r=>{
        if(r.url().startsWith(url+'/api/'))console.log('Request failed',new URL(r.url()).pathname,r.failure()?.errorText);
      });
      page.on('response',r=>{
        if(r.status()>=400){
          const path=new URL(r.url()).pathname;
          console.error(r.status(),path);errors.push([r.status(),path]);
        }
      });
      page.on('request',r=>{if(r.url().includes('/api/director'))errors.push('Unnecessary camera polling')});
      return page
    };
    const portrait={width:390,height:844},landscape={width:844,height:390};
    const pc=await open(),phone=await open(true);
    // A full scene can consume most of a real turn on software WebGL.
    // Keep the timed checks independent of the 3D spectator rehearsal.
    const flat=p=>p.addInitScript(()=>{
      const get=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(kind,...args){
        return kind==='webgl2'?null:get.call(this,kind,...args);
      };
    });
    if(process.argv.includes('--clock')||process.argv.includes('--live')||
       (process.argv.includes('--lobby')&&!process.argv.includes('--spatial')))
      await Promise.all([pc,phone].map(flat));
    const shot=async(page,name)=>{
      const dir=process.env.FRIEND_SHOTS;
      if(dir){fs.mkdirSync(dir,{recursive:true});await page.screenshot({path:path.join(dir,name+'.png')})}
    };
    const seat=async page=>{
      await page.waitForURL(url+'/duel');
      await page.waitForSelector('body.spatial #turnStatus:visible');
      assert.equal(await page.locator('#aid').inputValue(),'simple');
      assert.ok(await page.locator('#aid').isDisabled());
      assert.ok(await page.locator('#pauseGame').isHidden());
    };
    const armed=page=>page.waitForSelector('#power:enabled');
    const strike=async(page,action)=>{
      const [response]=await Promise.all([
        page.waitForResponse(r=>r.url()===url+'/api/friend/step'&&r.request().method()==='POST'),
        action()
      ]);
      assert.equal(response.status(),200,'friend/step rejected, HTTP '+response.status());
      const result=await response.json();
      assert.ok(result.state&&Number.isInteger(result.state.shots),'Missing authoritative shot state');
      return result;
    };
    const call=(page,cmd)=>page.evaluate(cmd=>SnookerClient.request('friend/'+cmd),cmd);
    const byName=(page,name)=>page.getByRole('button',{name,exact:true});
    if(process.argv.includes('--lobby')){
      for(const p of [pc,phone]){
        await p.goto(url+'/match#friends');
        await p.waitForSelector('[data-path=private]');
        assert.ok(await p.isHidden('#createRoom')&&await p.isHidden('#openHall'));
        await p.click('[data-path=private]');
        assert.ok(await p.isVisible('#joinForm')&&await p.isHidden('#openHall'));
        assert.equal(await p.isChecked('#listRoom'),false);
      }
      await pc.click('#createRoom');
      await pc.waitForSelector('#roomNumber:not(:empty)');
      assert.equal((await call(phone,'lobby')).tables.length,0);
      await pc.click('#leaveRoom');
      await pc.click('[data-path=public]');
      await phone.tap('[data-path=public]');
      await phone.waitForSelector('#roomCount:not(:empty)');
      assert.ok(await pc.isChecked('#listRoom')&&await phone.isHidden('#joinForm'));
      assert.match(await pc.innerText('#visibilityNote'),/快捷短语和表情/);
      await pc.selectOption('#seconds','30');
      await pc.click('#createRoom');
      await pc.waitForSelector('#roomNumber:not(:empty)');
      const code=await pc.innerText('#roomNumber');
      await phone.tap('#reloadHall');
      await phone.waitForSelector('.openSeat');
      assert.equal(await phone.locator('.openSeat').count(),1);
      assert.ok(!(await phone.innerText('#openSeats')).includes(code));
      await shot(phone,'lobby-mobile');
      for(const viewport of [landscape,{width:320,height:655},portrait]){
        await phone.setViewportSize(viewport);
        assert.ok(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      await phone.tap('.openSeat');
      await phone.waitForSelector('#readyRoom:visible');
      assert.equal(await phone.innerText('#roomNumber'),code);
      assert.match(await phone.innerText('#roomRules'),/仅限快捷回应/);
      assert.equal((await call(phone,'lobby')).tables.length,0);
      await phone.tap('#readyRoom');await pc.click('#readyRoom');
      await Promise.all([pc,phone].map(p=>p.waitForURL(url+'/duel')));
      for(const p of [pc,phone]){
        if(process.argv.includes('--spatial'))await p.waitForSelector('body.spatial #turnStatus:visible');
        await p.waitForSelector('#quickReactions>button');
        await p.waitForSelector('#shotClock:visible');
        assert.deepEqual(await p.locator('#reactionTray button').allTextContents(),
                         ['你好','好球','谢谢','抱歉','打得精彩','👏','👍','🙂']);
        assert.equal(await p.locator('#quickReactions input,#quickReactions textarea').count(),0);
      }
      await pc.click('#quickReactions>button');
      await pc.locator('#reactionTray button').nth(1).click();
      assert.ok(await pc.isDisabled('#quickReactions>button'));
      const bubble='#quickReactions output:not([hidden])';
      await phone.waitForSelector(bubble);
      assert.match(await phone.innerText(bubble),/好球/);
      await phone.tap('#quickReactions>button');
      await shot(phone,'public-reply');
      await phone.locator('#reactionTray button').nth(6).tap();
      await until(pc,()=>document.querySelector('#quickReactions output').textContent.includes('👍'));
      await shot(pc,'public-reply-pc');
      await until(pc,()=>document.querySelector('#quickReactions output').hidden);
      assert.equal(await pc.locator('#quickReactions output').textContent(),'');
      assert.deepEqual(errors,[]);
      console.log('OK private, listed, touch join, seat removal, two players ready, two-way preset reactions');
      return
    }
    if(process.argv.includes('--clock')){
      for(const p of [pc,phone]){
        await p.goto(url+'/match#friends');
        await p.click('[data-path=private]');
        await p.waitForSelector('#createRoom:visible');
      }
      await pc.selectOption('#seconds','30');await pc.uncheck('#allowWatch');
      await pc.click('#createRoom');await pc.waitForSelector('#roomNumber:not(:empty)');
      assert.ok(await pc.locator('#watchInvite').isHidden());
      await phone.fill('#code',await pc.innerText('#roomNumber'));await phone.tap('#joinRoom');
      await phone.tap('#readyRoom');await pc.click('#readyRoom');
      await Promise.all([pc,phone].map(p=>p.waitForURL(url+'/duel')));
      const actor=(await call(pc,'state')).friend.me===0?pc:phone;
      const other=actor===pc?phone:pc;
      await armed(actor);
      assert.ok(await actor.locator('body:not(.webgl) #mode:disabled').count());
      await actor.waitForSelector('#shotClock.urgent',{timeout:41000});
      await shot(actor,'clock-final-ten');
      await other.waitForSelector('#resolve:visible',{timeout:16000});
      await other.click('#resolve');
      assert.match(await other.innerText('#ruling'),/击球超时/);
      await shot(other,'clock-decision');
      await byName(other,'自己打').click();await armed(other);
      for(const p of [pc,phone]){
        const s=(await call(p,'state')).state;
        assert.equal(s.shots,0);assert.equal(s.turn,1);assert.deepEqual(s.scores,[0,4]);
        assert.equal(s.pending,null);
      }
      assert.deepEqual(errors,[]);
      console.log('OK server clock, last 10 seconds, timeout penalty, changeover and closed spectator entrance');
      await Promise.all([pc,phone].map(p=>p.context().close()));
      // Test a real timed spectator room with three independent sessions.
      const seats=[await open(),await open(true),await open(true)];
      const [host,guest,viewer]=seats;
      await Promise.all(seats.map(flat));
      await host.goto(url+'/match#friends');
      await host.click('[data-path=private]');
      await host.selectOption('#seconds','90');
      await host.click('#createRoom');
      await host.waitForSelector('#watchNumber:not(:empty)');
      await viewer.goto(url+'/match#watch='+await host.innerText('#watchNumber'));
      await viewer.tap('#watchRoom');
      await viewer.waitForSelector('#readyRoom:disabled');
      await guest.goto(url+'/match#room='+await host.innerText('#roomNumber'));
      await guest.tap('#joinRoom');await guest.tap('#readyRoom');
      await until(host,()=>document.querySelector('#theirReady').textContent==='已准备');
      await host.click('#readyRoom');
      await Promise.all(seats.map(async p=>{
        await p.waitForURL(url+'/duel');
        await p.waitForSelector('#shotClock:visible');
        await until(p,()=>document.querySelector('#audience').textContent==='观战 1');
      }));
      // Wait for each tab's own periodic clock sync after the initial load.
      // A just-mounted clock may still show a pre-render snapshot.
      await Promise.all(seats.map(async p=>{
        const sync=await p.waitForResponse(r=>{
          const u=new URL(r.url());
          return u.pathname==='/api/friend/state'&&u.searchParams.get('peer')==='sync'&&r.status()===200;
        });
        assert.ok(Number.isFinite((await sync.json()).friend.remainingMs));
        await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>done())));
      }));
      const sample=async()=>{
        const readings=await Promise.all(seats.map(p=>p.evaluate(()=>({
          value:document.querySelector('#shotClock').textContent,at:Date.now()
        }))));
        const times=readings.map(({value})=>value.split(':').reduce((total,s)=>total*60+Number(s),0));
        assert.ok(times.every(t=>t>0&&t<=90));
        assert.ok(Math.max(...times)-Math.min(...times)<=1,JSON.stringify(readings));
        return times;
      };
      const start=await sample();
      // The server grants a four-second setup period before the first tick.
      await Promise.all(seats.map((p,i)=>until(p,initial=>{
        const [m,s]=document.querySelector('#shotClock').textContent.split(':').map(Number);
        return m*60+s<initial;
      },start[i],{timeout:12000})));
      const end=await sample();
      assert.ok(end.every((t,i)=>t<start[i]));
      assert.deepEqual(errors,[]);
      console.log('OK synchronized player and spectator clocks',start,end);
      return;
    }
    if(process.argv.includes('--live')){
      await require('./test_live.cjs')({until,pc,phone,viewer:await open(true),url,shot,armed,call,byName,portrait,landscape,strike});
      assert.deepEqual(errors,[]);
      return;
    }
    const fit=async page=>assert.ok(await page.evaluate(()=>{
      const r=document.querySelector('#friends').getBoundingClientRect();
      return r.x>=0&&r.right<=innerWidth+1&&document.documentElement.scrollWidth<=innerWidth;
    }));
    await pc.goto(url+'/match');
    await pc.locator('#friendMode').check();
    await pc.click('[data-path=private]');
    await pc.selectOption('#seconds','0');
    await pc.locator('#createRoom').click();
    await pc.waitForSelector('#roomNumber:not(:empty)');
    const code=await pc.innerText('#roomNumber');
    assert.match(code,/^[1-9]\d{5}$/);
    await shot(pc,'desktop-room');
    await pc.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:url});
    await pc.bringToFront();
    await pc.locator('#copyInvite').click();
    const link=await pc.evaluate(()=>navigator.clipboard.readText());
    assert.equal(link,url+'/match#room='+code);
    await phone.goto(link);await phone.waitForSelector('#code:visible');
    assert.equal(await phone.inputValue('#code'),code);
    assert.equal((await call(phone,'status')).friend,null);
    await fit(phone);await shot(phone,'mobile-invite');
    await phone.locator('#joinRoom').tap();
    await phone.waitForSelector('#readyRoom:visible');
    await phone.setViewportSize(landscape);await fit(phone);await shot(phone,'mobile-room-wide');
    await phone.setViewportSize(portrait);await fit(phone);
    await pc.locator('#readyRoom').click();
    await until(phone,()=>document.querySelector('#theirReady').textContent==='已准备');
    await shot(phone,'mobile-room');
    assert.equal((await call(pc,'status')).friend.phase,'waiting');
    console.log('OK link, separate seats, responsive lobby, ready gate');
    await phone.locator('#readyRoom').tap();
    await Promise.all([seat(pc),seat(phone)]);
    const first=(await call(pc,'state')).friend.me===0?pc:phone;
    const second=first===phone?pc:phone;
    await armed(first);
    assert.ok(await second.locator('#power').isDisabled());
    assert.equal(await second.innerText('#turnStatus'),'对手出杆');
    await shot(pc,'desktop-duel');await shot(phone,'mobile-duel');
    await first.locator('#manage').click();
    await first.locator('#ruling svg').click({position:{x:137,y:56}});
    await byName(first,'确认母球位置').click();
    await armed(first);
    const placed=(await call(first,'state')).state;
    assert.deepEqual((await call(second,'state')).state.balls.cue,placed.balls.cue);
    const steps=[],writes=[];
    for(const p of [pc,phone])p.on('request',r=>{
      if(r.url().endsWith('/api/friend/step'))writes.push(p===pc?'pc':'phone');
    });
    async function play(page,watcher){
      await armed(page);
      await watcher.evaluate(()=>{
        window.sawStroke=false;
        const observer=new MutationObserver(()=>{
          if(document.body.classList.contains('inStroke')){window.sawStroke=true;observer.disconnect()}
        });
        observer.observe(document.body,{attributes:true,attributeFilter:['class']});
      });
      await page.locator('#table').focus();
      if(page===phone){
        const rail=page.locator('#power'),track=await page.locator('#track').boundingBox();
        const box=await rail.boundingBox();
        for(const fraction of [.36,.03]){
          await rail.tap({position:{x:track.x+track.width/2-box.x,y:track.y+fraction*track.height-box.y}});
          await page.locator('#strike:enabled').waitFor();
        }
      }else{
        await page.keyboard.press('ArrowDown');
      }
      const fire=page.locator('#strike:enabled');
      await fire.waitFor();
      const result=await strike(page,()=>page===phone?fire.tap():fire.click());
      console.log('Shot',result.state.shots,'drive',result.action.drive,'duration',result.duration);
      steps.push(result);
      await until(watcher,()=>window.sawStroke);
      for(const p of [page,watcher]){
        await until(p,n=>Number(document.querySelector('#shots').textContent)===n,result.state.shots);
        const data=await call(p,'state');
        assert.deepEqual(data.state.balls,result.state.balls);
        assert.deepEqual(data.last.paths,result.paths);
        assert.equal(await p.innerText('#s1'),String(result.state.scores[1]));
      }
    }
    // The first shot should stop short of a red, whoever breaks.
    await play(first,second);
    assert.ok(steps[0].state.pending);
    assert.ok(await first.locator('#resolve').isHidden());
    await first.context().setOffline(true);
    await first.waitForSelector('#recover:visible');
    await second.locator('#resolve').click();
    assert.match(await second.innerText('#ruling'),/有直线可先碰应击球，判 Miss/);
    assert.equal(await second.locator('#ruling label',{hasText:/Miss/}).count(),0);
    assert.equal(await byName(second,'复位重解').count(),1);
    await byName(second,'自己打').click();await armed(second);
    await first.context().setOffline(false);
    await until(first,()=>document.querySelector('#recover').hidden&&
      document.querySelector('#turnStatus').textContent==='对手出杆');
    assert.deepEqual((await call(first,'state')).state,(await call(second,'state')).state);
    assert.equal(writes.length,1);
    console.log('OK D placement, shared replay, decision while offline and reconnection without retrying shot');
    await phone.setViewportSize(landscape);
    await second.reload();await seat(second);await armed(second);
    await shot(phone,'mobile-duel-wide');
    await play(second,first);
    assert.deepEqual(writes.sort(),['pc','phone']);
    console.log('OK same seat on reload, second device played');
    await first.locator('#manage').click();await byName(first,'认输').click();
    await byName(first,'确认认输').click();
    await byName(first,'再来一局').waitFor();
    await byName(second,'再来一局').waitFor();
    await byName(first,'再来一局').click();await byName(first,'等待对手同意').waitFor();
    await byName(second,'再来一局').click();
    for(const p of [first,second]){
      await until(p,()=>!document.querySelector('#panel').open&&document.querySelector('#shots').textContent==='0');
      const data=await call(p,'state');
      assert.equal(data.friend.frame,2);assert.deepEqual(data.state.scores,[0,0]);
    }
    await pc.locator('#manage').click();await byName(pc,'认输').click();
    await byName(pc,'确认认输').click();
    for(const p of [pc,phone]){
      await byName(p,'退出房间').click();
      await p.waitForURL(url+'/match#friends');
    }
    for(const p of [pc,phone])await p.click('[data-path=private]');
    await phone.locator('#createRoom').tap();
    await phone.waitForSelector('#roomNumber:not(:empty)');
    const number=await phone.innerText('#roomNumber');
    await pc.locator('#code').fill(number);await pc.locator('#code').press('Enter');
    await pc.waitForSelector('#readyRoom:visible');
    assert.equal(await pc.innerText('#roomNumber'),number);
    await phone.locator('#leaveRoom').tap();await pc.waitForSelector('#createRoom:visible');
    assert.deepEqual(errors,[]);
    console.log('OK concede, rematch, exit and manual code join');
  }finally{
    if(browser)await browser.close();
    // A force-quit Python process on Windows leaves its pool holding the CI pipes.
    if(host.exitCode===null&&host.signalCode===null){
      if(process.platform==='win32'){
        const {spawnSync}=require('node:child_process');
        const done=spawnSync('taskkill.exe',['/T','/F','/PID',String(host.pid)],{windowsHide:true});
        if(done.status!==0)host.kill();
      }else host.kill();
    }
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});
