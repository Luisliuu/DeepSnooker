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
    const open=async(hasTouch=false)=>{
      // SwiftShader runs on the runner's CPU. Only reduce its pixel count,
      // retaining the real CSS viewport, input events and all WebGL checks.
      const ctx=await browser.newContext({hasTouch,viewport:{width:1366,height:768},
        deviceScaleFactor:process.env.CI&&hasTouch ? .625:1});
      const page=await ctx.newPage();
      require('../tools/browser-diagnostics.cjs').watch(page);
      page.setDefaultTimeout(90000);
      page.on('pageerror',e=>errors.push(e.message));
      page.on('console',m=>{if(/Shader Error|GL_INVALID/.test(m.text()))errors.push(m.text().slice(0,460))});
      page.on('requestfailed',r=>{
        if(r.url().startsWith(url+'/api/'))console.log('Request failed',new URL(r.url()).pathname,r.failure()?.errorText);
      });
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
      const details=await page.evaluate(()=>({
        path:location.pathname,body:document.body.className,hidden:document.hidden,
        status:['problemDetail','message','glError','recover','mode','power','shots'].map(id=>{
          const n=document.getElementById(id);
          return n&&[id,n.textContent.slice(0,180),n.hidden,n.disabled];
        }).filter(Boolean)
      }));
      throw Error(JSON.stringify([String(fn),errors,details]))
    }
    // The first clearance precedes the debounced preview. Finish both table
    // reads before testing the next write, including after an undo or redo.
    const connected=()=>typeof state!=='undefined'&&!!state&&!!limitNow()&&!railPending&&!!preview&&
      document.getElementById('status').textContent==='在线球房';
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
    await ready(a,()=>!blocked()&&state.shots===1&&!!preview&&!railPending);
    const game=await a.evaluate(()=>JSON.stringify(state.balls));
    const snapshot=await b.evaluate(()=>api('state'));
    assert.equal(snapshot.state.shots,0);assert.equal(snapshot.state.preset,'practice');
    await a.goto(url+'/flat');await ready(a,connected);
    assert.equal(await a.evaluate(()=>JSON.stringify(state.balls)),game);
    assert.ok(await a.evaluate(()=>document.getElementById('api').textContent.includes('3D')));
    await click(a,'undo');await ready(a,()=>state.shots===0&&state.can_redo&&!!preview&&!railPending);
    await click(a,'redo');await ready(a,()=>state.shots===1&&state.can_undo&&!!preview&&!railPending);
    console.log('OK real stroke, same-browser handoff, undo and redo');
    // Let the 2D page issue its own automatic opening shot. A second, manual
    // CPU request used to race its polling timer and result in a spurious 409.
    await b.bringToFront();
    await ready(b,()=>!document.hidden&&!busy&&!playing&&online);
    const [opening]=await Promise.all([
      b.waitForResponse(r=>r.url()===url+'/api/cpu'&&r.request().method()==='POST'),
      b.evaluate(()=>execute('reset',{preset:'rack',mode:'match',cpu:0,level:'club'}))
    ]);
    assert.equal(opening.status(),200);
    const result=await opening.json();
    assert.ok(result.plan.strategy&&result.state.shots===1);
    await ready(monitor,()=>document.getElementById('tables').textContent.includes('人机'));
    assert.equal(await monitor.locator('#tables tr').count(),2);
    await monitor.context().close();
    assert.equal(await a.evaluate(async()=>JSON.stringify((await api('state')).state.balls)),game);
    await a.reload();await ready(a,connected);
    assert.equal(await a.evaluate(()=>JSON.stringify(state.balls)),game);
    assert.deepEqual(errors,[]);
    console.log('OK AI shot on another table and cookie continuity on reload');
    // poll() can return immediately in a background tab or while the timer's
    // previous read is still in flight. Observe the rejected request and the
    // UI transition separately, including expiry discovered by a preview.
    await a.bringToFront();
    await ready(a,()=>!document.hidden&&!polling&&!busy&&!playing);
    const expired=a.waitForResponse(r=>r.url().startsWith(url+'/api/')&&r.status()===410);
    await a.context().clearCookies();
    await a.evaluate(()=>poll());
    await expired;
    await a.waitForFunction(()=>roomExpired&&!document.getElementById('retry').hidden);
    assert.ok(errors.length>=1&&errors.every(e=>Array.isArray(e)&&e[0]===410&&e[1].startsWith(url+'/api/')),
      JSON.stringify(errors));
    errors.length=0;
    await a.reload();await ready(a,connected);
    assert.equal(await a.evaluate(()=>state.shots),0);
    assert.deepEqual(errors,[]);
    console.log('OK expired session requires a reload and creates a fresh room');
    await a.context().close();await b.context().close();
    const player=await open(true),requests=[];
    // Exercise the compatibility route (including the exact server preview
    // and its table lock) on a browser that cannot load WebAssembly.
    await player.route('**/play/lite.wasm',route=>route.abort('failed'));
    player.on('request',req=>{
      // Preserve the distinction between the initial GET and an ordinary
      // state?since= poll, which may already have run on slower GPUs.
      const {pathname,search}=new URL(req.url());
      requests.push(pathname==='/api/state'?pathname+search:pathname);
    });
    await player.goto(url+'/');
    await player.locator('img.arena').evaluate(img=>img.decode());
    assert.ok(requests.some(p=>p.endsWith('/home/arena-1920.webp')));
    assert.ok(!requests.some(p=>p.endsWith('arena.jpg')));
    await player.goto(url+'/practice');
    await player.locator('#diagram').waitFor();
    assert.equal(await player.locator('#drills input').count(),6);
    await player.locator('[name=drill][value=lineup]').check();
    assert.match(await player.locator('#preview figcaption').textContent(),/十五红蛇彩.*15 红/);
    await player.locator('[name=drill][value=practice]').check();
    // Simulate one dropped read during the first 3D load. Only the GET should repeat.
    await player.route('**/api/state',route=>route.abort('timedout'),{times:1});
    assert.equal(await player.locator('[name=guide]:checked').inputValue(),'simple');
    await player.locator('#start').click();await player.waitForURL(url+'/game');
    const playable=()=>!!document.querySelector('body.spatial #power:enabled');
    await ready(player,playable);
    await player.unroute('**/api/state');
    assert.equal(requests.filter(p=>p==='/api/state').length,2,JSON.stringify(requests.filter(p=>p.startsWith('/api/state'))));
    for(const path of ['/api/enter','/api/reset'])assert.equal(requests.filter(p=>p===path).length,1);
    assert.ok(!requests.includes('/api/table'));
    assert.equal(requests.filter(p=>p.endsWith('/vendor/three.js')).length,1);
    assert.ok(requests.some(p=>p.startsWith('/static/')&&p.endsWith('/play/spatial.js')));
    const arrange=player.getByRole('button',{name:'手动摆球'});
    assert.equal(await arrange.innerText(),'手动摆球');
    await arrange.click();
    await player.locator('#empty').click();await player.locator('#discard').click();
    await ready(player,playable);
    assert.equal(requests.filter(p=>p==='/api/reset').length,1);
    // Issue #5: from the baulk end, red1 in free practice is on the right.
    // Tap its expected screen location, independently of the game's projection,
    // then check the real angle sent to the engine, including fine adjustment.
    await player.locator('#mode').click();
    const overhead=()=>!!document.querySelector('body.webgl:not(.spatial) #power:enabled');
    await ready(player,overhead);
    const aimAfter=async change=>{
      const [reply]=await Promise.all([
        player.waitForResponse(r=>r.url()===url+'/api/clearance'&&r.request().method()==='POST'),
        change()
      ]);
      assert.equal(reply.status(),200);
      await reply.finished();
      // Headers can arrive while the previous camera glide is still running.
      await ready(player,overhead);
      return reply.request().postDataJSON().action.azimuth_deg;
    };
    const table=player.locator('#table');
    for(const [width,height] of [[390,844],[1366,768]]){
      await player.setViewportSize({width,height});
      // A resize cancels gestures. Wait for a stable, composited frame, then
      // let Playwright hit-test each tap relative to the live canvas.
      await table.screenshot();
      const box=await table.boundingBox(),portrait=box.height>box.width;
      assert.equal(portrait,height>width);
      const margin=Math.max(6,.025*Math.min(box.width,box.height));
      const scale=Math.min((box.width-2*margin)/(portrait?2.038:3.829),(box.height-2*margin)/(portrait?3.829:2.038));
      for(const [x,y] of [[.889,1.7845],[1.17,1.795]]){ // blue, then restore red1
        const px=box.width/2+scale*(portrait?x-.889:y-1.7845);
        const py=box.height/2+scale*(portrait?1.7845-y:x-.889);
        console.log('Overhead tap',width,height,x,y);
        const angle=await aimAfter(()=>table.tap({position:{x:px,y:py}}));
        assert.ok(Math.abs(angle-Math.atan2(y-1.09,x-.615)*180/Math.PI)<1e-6);
      }
      const right=await aimAfter(()=>player.keyboard.press('ArrowRight'));
      const left=await aimAfter(()=>player.locator('#left').tap());
      assert.ok(Math.abs(left-right-.05)<1e-6);
    }
    await player.locator('#mode').click();
    await ready(player,playable);
    assert.ok(!requests.includes('/api/step'));
    console.log('OK overhead handedness, pick and fine aim across landscape and portrait');
    const depth=player.locator('#cueDepth'),adjust=player.locator('#depthEnabled');
    const followCue=player.locator('#followCue'),quickFollow=player.locator('#pivotFollowCue');
    await player.locator('#settings').click();
    assert.ok(!await followCue.isChecked());
    await followCue.check();
    assert.ok(await quickFollow.isChecked());
    assert.ok(await adjust.isChecked());
    const look=()=>player.evaluate(()=>['baize','cueTone','cueWear'].map(id=>document.getElementById(id).value));
    assert.deepEqual(await look(),['classic','ivory','new']);
    const cueSelect=player.locator('#cueModel');
    assert.equal(await cueSelect.locator('option').count(),8);
    assert.equal(await player.locator('#baize option').count(),8);
    await ready(player,()=>document.getElementById('cueDetail')?.dataset.view==='butt');
    await player.locator('.openCue').click();
    await ready(player,()=>document.querySelector('#fullCue')?.dataset.zoom==='3');
    const scan=player.locator('#cueShowroom .scanArea');
    await scan.press('Home');
    await ready(player,()=>document.querySelector('#fullCue').dataset.station==='0');
    await scan.press('End');
    await ready(player,()=>document.querySelector('#fullCue').dataset.station==='1450');
    await player.keyboard.press('Escape');
    assert.ok(await player.locator('#panel').isVisible());
    await player.locator('#matchCue').click();
    assert.equal(await cueSelect.inputValue(),'burl');
    await player.locator('#inspectCue').click();
    const note=player.locator('#cueNote');
    await ready(player,()=>document.getElementById('cueNote').textContent.includes('树瘤'));
    assert.ok(await player.evaluate(()=>{
      const rect=id=>document.getElementById(id).getBoundingClientRect();
      const detail=rect('cueDetail'),panel=rect('panel');
      return detail.top>=rect('inspectCue').bottom-1&&detail.bottom<=rect('cueNote').top&&
        detail.left>=panel.left&&detail.right<=panel.right&&panel.bottom>=detail.bottom-1
    }),'cue preview must stay in flow between the settings and the part selectors');
    await cueSelect.selectOption('macassar');
    await ready(player,()=>document.getElementById('cueNote').textContent.includes('银色'));
    await player.locator('#cuePreview [data-part="face"]').click();
    await ready(player,()=>{
      const c=document.getElementById('cueDetail');
      const [r,g,b]=c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data;
      return b>r+20&&g>r
    });
    const cueParts=()=>player.evaluate(()=>['cueModel','cueShaft','cueButt','cueJoint'].map(id=>document.getElementById(id).value));
    await player.selectOption('#cueShaft','fine');
    await player.selectOption('#cueButt','rose');
    await ready(player,()=>document.querySelector('#cueDetail').dataset.view==='butt');
    await player.selectOption('#cueJoint','false');
    assert.deepEqual(await cueParts(),['','fine','rose','false']);
    assert.ok(await player.locator('#matchCue').isEnabled());
    assert.equal(await player.locator('[data-part="joint"]').getAttribute('aria-pressed'),'true');
    await cueSelect.selectOption('macassar');
    assert.deepEqual(await cueParts(),['macassar','smoked','macassar','true']);
    await cueSelect.selectOption('olive');
    await player.selectOption('#cueShaft','fine');
    await player.selectOption('#cueButt','ebony');
    await player.selectOption('#cueJoint','false');
    await player.locator('#inspectCue').click();
    assert.ok(await note.isHidden());
    const resin=()=>player.evaluate(()=>document.body.style.getPropertyValue('--cue-resin'));
    const ivory=await resin();
    await player.locator('#cueTone').selectOption('cream');
    const cream=await resin();
    assert.notEqual(cream,ivory);
    await player.locator('#cueWear').selectOption('used');
    assert.notEqual(await resin(),cream);
    await player.locator('#baize').selectOption('tournament');
    await ready(player,()=>document.querySelector('#panel[open] #cueDetail[data-view=cloth]')?.dataset.cloth==='tournament');
    await player.locator('#cuePreview [data-part=whole]').click();
    await ready(player,()=>document.querySelector('#cueDetail').dataset.view==='whole');
    assert.equal(await player.locator('#dots').isChecked(),false);
    await depth.press('End');
    assert.equal(await depth.inputValue(),'40');
    await depth.press('Home');
    assert.equal(await depth.inputValue(),'-50');
    await adjust.uncheck();
    assert.ok(await depth.isDisabled()&&await player.locator('#depthReset').isDisabled());
    await player.locator('#close').click();
    await player.locator('#table').dispatchEvent('wheel',{shiftKey:true,deltaY:-100});
    assert.equal(await depth.inputValue(),'-50');
    await player.locator('#settings').click();
    await adjust.check();
    await player.locator('#depthReset').click();
    assert.equal(await depth.inputValue(),'0');
    await player.locator('#close').click();
    await ready(player,playable);
    await player.locator('#pivotToggle').tap();
    assert.ok(await quickFollow.isVisible());
    const shotRequestCount=()=>requests.filter(p=>['/api/clearance','/api/preview','/api/step'].includes(p)).length;
    const calls=shotRequestCount();
    await quickFollow.uncheck();
    assert.ok(!await followCue.isChecked()&&await player.locator('#follow').isChecked());
    await quickFollow.check();
    await player.locator('#pivotDone').tap();
    await ready(player,playable);
    assert.equal(shotRequestCount(),calls,'a camera change issued a new shot request');
    assert.ok(!requests.some(p=>p.endsWith('.mp3')));
    await player.locator('#music').click();
    await player.locator('#music-toggle').click();
    await ready(player,()=>document.getElementById('music').dataset.playing==='true'&&
      Array.from(document.body.children).some(el=>el.shadowRoot?.querySelector('#music-seek:enabled')));
    assert.equal(requests.filter(p=>p.endsWith('.mp3')).length,1);
    await player.locator('#music-toggle').click();
    await player.keyboard.press('Escape');
    assert.equal(await player.locator('#music').getAttribute('data-playing'),'false');
    await player.keyboard.press('ArrowDown');
    await player.keyboard.press('Enter');
    await ready(player,()=>document.querySelector('#shots')?.textContent==='1'&&
      !!document.querySelector('#power:enabled'));
    assert.equal(requests.filter(p=>p==='/api/step').length,1);
    console.log('OK 3D practice shot, cue distance and music. Reloading the same game');
    await player.reload();
    await ready(player,playable);
    assert.deepEqual(await look(),['tournament','cream','used']);
    assert.deepEqual(await cueParts(),['','fine','ebony','false']);
    assert.ok(await followCue.isChecked()&&await quickFollow.isChecked());
    assert.equal(await player.locator('#shots').innerText(),'1');
    await player.locator('#mode').click();
    await ready(player,()=>!document.body.classList.contains('spatial')&&!document.querySelector('#power').disabled);
    requests.length=0;
    // Drop the body *after* a successful response on this one reload. The
    // earlier route.abort covers a failure before any headers are received.
    await player.evaluate(()=>sessionStorage.setItem('test.interruptBody','1'));
    await player.addInitScript(()=>{
      if(location.pathname!=='/game'||!sessionStorage.getItem('test.interruptBody'))return;
      sessionStorage.removeItem('test.interruptBody');
      const fetch=window.fetch.bind(window);
      window.fetch=async(...args)=>{
        const response=await fetch(...args);
        if(args[0]==='/api/state'&&response.ok){
          window.fetch=fetch;
          await response.body.cancel();
          return new Response(new ReadableStream({start(controller){
            controller.error(new DOMException('body interrupted','AbortError'));
          }}),{status:200});
        }
        return response;
      };
    });
    await player.reload();
    await ready(player,()=>!!document.querySelector('#power:enabled'));
    assert.equal(requests.filter(p=>p==='/api/state').length,2);
    assert.equal(await player.locator('#shots').innerText(),'1');
    assert.ok(!requests.some(p=>['/api/step','/api/enter','/api/reset'].includes(p)));
    assert.equal(requests.filter(p=>p.endsWith('/vendor/three.js')).length,1);
    assert.ok(await player.locator('body.webgl:not(.spatial)').count(),'reload restores the overhead 3D camera');
    assert.deepEqual(await look(),['tournament','cream','used']);
    assert.deepEqual(errors,[]);
    console.log('OK versioned practice assets, 3D shot, restored state and overhead preference');

    const el=id=>player.locator('#'+id);
    const armed=()=>!!document.querySelector('#power:enabled');
    const previewed=()=>!!document.querySelector('#forecast[data-state="ready"]:not([hidden])');
    const layoutCheck=async()=>{
      const problems=await player.evaluate(()=>{
        const rect=id=>document.getElementById(id).getBoundingClientRect();
        const field=rect('table');
        const ids=['mode','orbit','settings','fullscreen','help','matchScore','drillScore','message','curve',
          'grip','face','lift','centerTip','pivotToggle','aid','cancel','strike','fine','replay','arrange','chooseDrill','forecast','reset','undo','manage','pauseGame','powerLabel'];
        const overlaps=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&
          Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2;
        const errors=[];
        if(document.body.classList.contains('spatial')&&(field.width!==innerWidth||field.height!==innerHeight)){
          errors.push('camera does not fill viewport');
        }
        for(const [i,id] of ids.entries()){
          const b=rect(id);
          if(!b.width||!b.height)continue;
          if(b.x<-.5||b.y<-.5||b.right>innerWidth+.5||b.bottom>innerHeight+.5)errors.push(id+' clipped');
          for(const other of ids.slice(0,i))if(overlaps(b,rect(other)))errors.push(id+' over '+other);
        }
        return errors;
      });
      assert.deepEqual(problems,[],JSON.stringify([player.viewportSize(),problems]));
    };
    const practiceSteps=requests.filter(p=>p==='/api/step').length;
    await el('fullscreen').click();
    await ready(player,()=>!!document.fullscreenElement);
    await el('fullscreen').click();
    await ready(player,()=>!document.fullscreenElement);
    await el('aid').selectOption('full');await ready(player,previewed);
    assert.equal(await el('shots').textContent(),'1');
    const disc=await el('disc').boundingBox();
    await player.touchscreen.tap(disc.x+.30*disc.width,disc.y+.72*disc.height);
    await ready(player,armed);
    assert.match(await el('spin').innerText(),/左.*低/);
    assert.ok(!await el('posePanel').isVisible());
    const set=async()=>{
      const b=await el('track').boundingBox();
      await player.touchscreen.tap(b.x+b.width/2,b.y+.36*b.height);
      await el('strike').waitFor({state:'visible'});
    };
    await set();
    assert.equal(await el('powerLabel').innerText(),'36%');
    await el('curve').tap();
    assert.equal(await el('powerLabel').innerText(),'36%');
    assert.equal(await el('curve').innerText(),'轻推');
    // Changing the curve, inspecting settings, fine tuning or cancelling
    // a drag should not commit the shot or discard its prepared drive.
    await el('settings').click();
    // Wait for the reopened equipment preview to finish its real GPU readback
    // before leaving settings. A newly created blank canvas must not pass.
    await ready(player,()=>{
      const detail=document.querySelector('#panel[open] #cueDetail[data-view]');
      const strip=document.getElementById('cueProfile');
      if(!detail||!strip)return false;
      const pixels=strip.getContext('2d').getImageData(0,strip.height/2,strip.width,1).data;
      return pixels.some((v,i)=>i%4===3&&v>0);
    });
    await el('close').click();await ready(player,armed);
    assert.equal(await el('powerLabel').innerText(),'36%');
    await el('power').hover();await player.mouse.wheel(0,100);
    await ready(player,()=>document.getElementById('powerLabel').textContent==='37%');
    await player.keyboard.press('ArrowUp');
    assert.equal(await el('powerLabel').innerText(),'36%');
    const planned=await el('grip').boundingBox();
    const gx=planned.x+planned.width/2,gy=planned.y+planned.height/2;
    await player.mouse.move(gx,gy);await player.mouse.down();
    await player.mouse.move(gx,gy+40);await player.mouse.move(gx-90,gy+42);await player.mouse.up();
    assert.equal(await el('powerLabel').innerText(),'36%');
    await el('replay').click();await el('leave').click();await ready(player,armed);
    assert.equal(await el('powerLabel').innerText(),'36%');
    await ready(player,previewed);
    await layoutCheck();
    for(const [width,height] of [[390,844],[667,375],[844,390],[320,568]]){
      await player.setViewportSize({width,height});
      await layoutCheck();
      assert.equal(await arrange.innerText(),'手动摆球');
      assert.equal(await el('undo').innerText(),'撤回');
      assert.equal(await el('reset').innerText(),'重开');
      const rail=await el('track').boundingBox();
      assert.ok(rail.height>=height*(height>width ? .34:.46),JSON.stringify({width,height,rail}));
    }
    assert.equal(await el('powerLabel').innerText(),'36%');
    await el('cancel').tap();
    await el('settings').click();await el('southpaw').check();await el('close').click();
    await layoutCheck();
    assert.ok((await el('face').boundingBox()).x>(await el('grip').boundingBox()).x);
    await el('settings').click();await el('southpaw').uncheck();await el('close').click();
    await el('centerTip').tap();
    await ready(player,armed);
    assert.match(await el('spin').innerText(),/中杆/);
    await el('curve').click();
    await el('aid').selectOption('off');
    await player.waitForTimeout(350);
    const count=requests.filter(p=>p==='/api/preview').length;
    await el('left').tap();await ready(player,armed);
    assert.ok(!await el('loupe').isVisible());
    await player.waitForTimeout(350);
    assert.equal(requests.filter(p=>p==='/api/preview').length,count);
    assert.equal(await el('shots').textContent(),'1');
    await player.setViewportSize({width:390,height:844});
    // Verify the actual API azimuth, including a change of pivot with side on.
    const afterPose=async edit=>{
      const [response]=await Promise.all([
        player.waitForResponse(r=>r.url()===url+'/api/clearance'&&r.request().method()==='POST'),edit()
      ]);
      assert.equal(response.status(),200);
      // The open pivot editor deliberately locks the power rail. Validate
      // each server decision here, then wait for arming after pivotDone.
      assert.equal((await response.json()).allowed,true);
      assert.ok(await el('pivotPanel').isVisible());
      assert.ok(await el('power').isDisabled());
      return response.request().postDataJSON().action;
    };
    await el('pivotToggle').tap();
    assert.ok(await quickFollow.isHidden(),'the overhead table has no moving camera');
    const centre=await afterPose(()=>el('pivotBridge').tap());
    const rear=await afterPose(()=>el('handSlide').fill('6'));
    assert.equal(rear.left_mm,6);
    assert.match(await el('handMotion').innerText(),/后手右移/);
    const front=await afterPose(()=>el('pivotGrip').tap());
    assert.match(await el('handMotion').innerText(),/手架左移/);
    assert.equal(front.left_mm,6);
    for(const [action,d] of [[rear,220],[front,1200]]){
      const shift=(action.azimuth_deg-centre.azimuth_deg+540)%360-180;
      assert.ok(Math.abs(shift-Math.asin(6/d)*180/Math.PI)<1e-8);
    }
    const round=await afterPose(()=>el('roundTip').check());
    assert.equal(round.tip_crown_mm,9.6);
    assert.equal(round.azimuth_deg,front.azimuth_deg);
    assert.match(await el('impactPoint').innerText(),/左4\.26/);
    assert.ok(await el('hitRing').isVisible());
    await el('pivotDone').tap();await ready(player,armed);
    await el('aid').selectOption('full');
    const simulated=player.waitForResponse(r=>r.url().endsWith('/api/preview')&&r.request().postDataJSON().action.drive>2.5);
    await set();await ready(player,previewed);
    const trial=await (await simulated).json();
    const actual=player.waitForResponse(r=>r.url().endsWith('/api/step'));
    await el('strike').tap();
    const shot=await (await actual).json();
    assert.equal(shot.action.azimuth_deg,front.azimuth_deg);
    assert.equal(shot.action.left_mm,6);
    assert.ok(Math.abs(shot.strike.contact_left_mm-6*26.19375/35.79375)<1e-8);
    assert.equal(shot.strike.endmass_fraction,.04);
    assert.deepEqual(shot.paths,trial.paths);
    await el('skip').click();
    await ready(player,()=>document.getElementById('shots').textContent==='2');
    await ready(player,armed);await ready(player,previewed);
    // Full guides queue a preview after clearance. It holds the table lock,
    // so wait for that preview too before the next independent pose edit.
    await el('pivotToggle').tap();
    await afterPose(()=>el('pivotParallel').tap());
    await ready(player,previewed);
    await afterPose(()=>el('roundTip').uncheck());
    await ready(player,previewed);
    await el('pivotDone').tap();
    await ready(player,armed);
    await el('replay').click();await el('leave').click();
    await ready(player,armed);
    // Leaving replay arms the cue before the full guide finishes simulating.
    // A concurrent lobby read intentionally rejects a busy table with 503.
    await ready(player,previewed);
    assert.equal(requests.filter(p=>p==='/api/step').length,practiceSteps+1);
    assert.equal(await el('shots').textContent(),'2');
    console.log('OK fullscreen, touch, power switch, layout, guide modes, exact preview and replay');
    await player.unroute('**/play/lite.wasm');
    const predictionReads=()=>requests.filter(p=>p==='/api/preview'||p==='/api/clearance').length;
    const priorReads=predictionReads();

    // The editor must also be reachable on an untouched fixed layout.
    await player.goto(url+'/practice');
    await player.locator('[name=drill][value=lineup]').check();
    await player.locator('[name=guide][value=simple]').check();
    await el('start').click();await el('confirm').click();await player.waitForURL(url+'/game');
    await ready(player,armed);
    await arrange.tap();await el('arranger').waitFor();
    await el('empty').tap();await el('discard').tap();await ready(player,armed);
    assert.equal(await el('tableTitle').innerText(),'十五红蛇彩');
    await player.setViewportSize({width:1366,height:768});await layoutCheck();
    await arrange.click();await el('empty').click();await el('apply').click();
    await ready(player,()=>document.querySelector('#tableTitle').textContent==='自由练习');
    await ready(player,armed);
    assert.equal(await el('shots').textContent(),'0');
    console.log('OK fixed drill editing, cancel on mobile and apply on desktop');

    await player.evaluate(()=>localStorage.setItem('ds.play.outside','1'));
    const [summary]=await Promise.all([
      player.waitForResponse(r=>r.url()===url+'/api/session'),
      player.goto(url+'/match')
    ]);
    assert.equal(summary.status(),200);
    assert.equal((await summary.json()).shots,0);
    await player.locator('[value=local]').check();
    await player.locator('[name=guide][value=off]').check();
    await el('start').click();await el('confirm').click();await player.waitForURL(url+'/game');await ready(player,armed);
    assert.equal(await el('aid').inputValue(),'off');
    assert.equal(await player.locator('#layout,#layoutChoice').count(),0);
    assert.equal(await player.locator('.turn #p0').innerText(),'选手 A');
    for(const id of ['arrange','undo','reset'])assert.ok(await el(id).isHidden());
    assert.match(await el('remaining').innerText(),/147/);
    await layoutCheck();
    await player.setViewportSize({width:844,height:390});await layoutCheck();
    await el('mode').click();await ready(player,playable);await layoutCheck();
    await el('aid').selectOption('full');await ready(player,previewed);
    assert.equal(predictionReads(),priorReads,'the game should now use the local predictor');
    await player.setViewportSize({width:1366,height:768});await layoutCheck();
    assert.ok(await el('routeMap').isHidden());
    await el('settings').click();await el('overview').check();await el('close').click();
    assert.ok(await el('routeMap').isVisible());
    await el('aid').selectOption('simple');
    const priorSteps=requests.filter(p=>p==='/api/step').length;
    await set();
    const dial=()=>el('wheel').evaluate(n=>n.style.getPropertyValue('--dial'));
    const aim=await dial(),field=await el('table').boundingBox();
    const mx=field.x+field.width/2,my=field.y+field.height/2;
    await player.mouse.move(mx+40,my-40);await player.mouse.down();
    await ready(player,()=>document.body.classList.contains('sighting'));
    await player.mouse.up();
    assert.equal(await dial(),aim);
    assert.ok(await el('power').isVisible());
    await player.mouse.move(mx,my);await player.keyboard.down('w');
    await player.mouse.move(mx+2,my-23);await player.mouse.move(mx+65,my-29);await player.keyboard.up('w');
    assert.equal(await dial(),aim);
    await el('orbit').click();
    await el('stickView').click();
    await ready(player,()=>document.querySelector('#message').textContent.includes('后把'));
    await el('stickView').click();
    await ready(player,()=>document.querySelector('#message').textContent.includes('整杆'));
    await el('returnAim').click();await ready(player,armed);
    assert.equal(await dial(),aim);
    assert.equal(await el('powerLabel').innerText(),'36%');
    await player.keyboard.press('Escape');
    assert.ok(await el('strike').isHidden());
    assert.equal(requests.filter(p=>p==='/api/step').length,priorSteps);
    const handle=await el('grip').boundingBox(),x=handle.x+handle.width/2,y=handle.y+handle.height/2;
    const step=player.waitForResponse(r=>r.url().endsWith('/api/step'));
    await player.mouse.move(x,y);await player.mouse.down();
    await player.mouse.move(x,y+17);await player.mouse.up();
    const played=await (await step).json();
    await el('skip').click();
    await ready(player,()=>!!document.querySelector('#resolve:not([hidden])'));
    assert.equal(await el('s1').textContent(),String(played.state.scores[1]));
    assert.equal(await player.locator('.turn #p1').innerText(),'选手 B');
    assert.deepEqual(errors,[]);
    console.log('OK local match, real pull, turn and foul scoreboard, desktop and mobile layouts')
  }finally{
    if(browser)await browser.close();
    host.kill()
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});
