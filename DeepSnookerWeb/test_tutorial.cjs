'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const net=require('node:net'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
async function run(){
 const server=net.createServer();await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const port=server.address().port,base='http://127.0.0.1:'+port;
 await new Promise(ok=>server.close(ok));
 const proc=spawn(process.env.STUDIO_PYTHON||'python',['-B','-X','utf8','-u','web_server.py','--port',String(port)],
   {cwd:__dirname,windowsHide:true,stdio:['ignore','ignore','inherit']});
 let browser,page;
 const shot=async name=>{if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,name+'.png')})};
 try{
  for(let i=0;i<90;i++){
    if((await fetch(base+'/healthz').catch(()=>null))?.ok)break;
    await new Promise(ok=>setTimeout(ok,150));
  }
  browser=await chromium.launch({channel:process.env.STUDIO_BROWSER||'chrome',headless:true,
    args:process.env.FLAT?['--disable-webgl']:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  for(const mobile of process.env.PHONE?[true]:[false,true]){
   const tag=mobile?'phone':'pc',viewport=mobile?{width:390,height:844}:{width:1366,height:768};
   // Keep the same CSS viewport and input paths on software-rendered CI.
   page=await browser.newPage({hasTouch:mobile,viewport,reducedMotion:'reduce',
     deviceScaleFactor:process.env.CI ? .625:1});
   require('../tools/browser-diagnostics.cjs').watch(page);
   page.setDefaultTimeout(30000);
   const errors=[],steps=[],actions=[];
   page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
   page.on('request',r=>{
     if(r.url().endsWith('/api/step'))steps.push(r.postDataJSON());
     if(r.method()==='POST'&&/\/api\/(enter|reset|step|undo|decision)$/.test(r.url()))actions.push(r.url());
   });
   const el=s=>page.locator(s);
   const press=async s=>mobile?el(s).tap():el(s).click();
   // The /game URL changes before the renderer and the new table are ready.
   // Wait for the expected mode and an unlocked control before sending input.
   const enterTable=async(match=false)=>{
     await page.waitForURL(base+'/game');
     const mode=match?'.competing':':not(.competing)';
     const graphics=process.env.FLAT?':not(.webgl)':'.webgl';
     await el('body'+mode+graphics+' #help:enabled').waitFor({state:'attached',timeout:90000});
   };
   const view=async stage=>{
     await el('#coach[data-step="'+stage+'"]:visible').waitFor();
     const a=await el('#coach .lessonCard').boundingBox(),b=await el('#coach .spotlight').boundingBox();
     assert(a&&a.x>=0&&a.y>=0&&a.x+a.width<=viewport.width+1&&a.y+a.height<=viewport.height+1,stage);
     if(b)assert(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y,stage+' target obstructed');
   };
   const tapHere=async()=>{
     const b=await el('#coach .spotlight').boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
     if(mobile)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);
   };
   const snap=async()=>page.evaluate(async()=>{
     for(let i=0;;i++){
       try{return (await SnookerClient.request('state')).state}
       catch(e){if(e.status!==503||i>=8||!e.message.includes('正在计算'))throw e;await new Promise(r=>setTimeout(r,180))}
     }
   });
   // A read-only language proxy forwards /practice without the query string.
   // Keep the actual address bar unchanged to reproduce Hong Kong routing.
   const alias=base+'/practice?mode=tutorial';
   await page.route(alias,r=>r.continue({url:base+'/practice'}));
   await page.goto(alias);await el('#start:enabled').waitFor();
   assert.equal(await el('html').getAttribute('data-page'),'tutorial');
   assert.equal(await el('#lessons input').count(),4);
   assert(await el('#lessons').isVisible()&&await el('#practice').isHidden());
   await page.goto(base+'/practice');await el('#start:enabled').waitFor();
   assert(await el('#practice').isVisible()&&await el('#lessons').isHidden());
   assert.equal(actions.length,0);
   await page.goto(base);await shot(tag+'-home');await press('.learnLink');
   await el('#book [data-power="12"]').waitFor();
   await shot(tag+'-manual');
   for(const v of [12,20,28]){
    await press('[data-power="'+v+'"]');
    await page.waitForFunction(v=>document.querySelector('.example p').textContent.startsWith(v+'%'),v);
   }
   await el('#book input').fill('力度尺');assert((await el('.readingPage').innerText()).includes('力度尺'));
   await el('#book input').fill('<test>');await press('.readingPage button');
   assert.equal(actions.length,0);
   await page.goto(base);await press('.firstLesson');await el('#start:enabled').waitFor();
   assert(await el('[value=stroke]').isChecked());assert(await el('[value=full]').isChecked());
   await shot(tag+'-setup');assert.equal(actions.length,0);await press('#start');
   await enterTable();await el('#coach:visible').waitFor();
   if(await el('#coach[data-step=view]').count())await press('#mode');
   await view('adjust');await press('#right');await view('target');await shot(tag+'-target');await tapHere();
   await view('preset');await el('#power:enabled').waitFor();await shot(tag+'-preset');await tapHere();
   await view('clear');await el('#forecast[data-state=ready]').waitFor({state:'attached'});
   assert.equal(steps.length,0);await shot(tag+'-clear');await press('#cancel');
   await view('choose');await press('#forecast');await view('fire');
   assert.equal(await el('#powerLabel').innerText(),'20%');assert.equal(steps.length,0);
   // Reduced motion still shows the shot. Only the player skips to the final lie.
   await press('#strike');await press('body.inStroke #skip');
   await view('review');assert.equal(steps.length,1);
   assert.equal((await snap()).scores[0],1);await press('#replay');await el('#leave').waitFor();
   await press('#help');await press('#mapTable');await el('[data-part=seek]').waitFor();
   await press('#atlas [data-end]');await press('#leave');await view('undo');await press('#undo');
   await view('cancelPull');await el('#power:enabled').waitFor();
   const track=await el('#track').boundingBox(),x=track.x+track.width/2,y=track.y+2;
   const cdp=mobile?await page.context().newCDPSession(page):null;
   const drag=async cancel=>{
    if(mobile){
     const t=(type,dy)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:dy===null?[]:[{x,y:y+dy}]});
     await t('touchStart',0);await t('touchMove',track.height*.21);
     if(cancel)await t('touchMove',0);await t('touchEnd',null);
    }else{
     await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y+track.height*.21,{steps:4});
     if(cancel)await page.mouse.move(x,y,{steps:3});await page.mouse.up();
    }
   };
   await drag(true);await view('pull');assert.equal(steps.length,1);await shot(tag+'-pull');
   await drag(false);await press('body.inStroke #skip');
   await view('finish');assert.equal(steps.length,2);await press('#coach [data-next]');
   const before=await snap(),writes=actions.length;
   await press('#help');await el('#topics input').waitFor();await shot(tag+'-help');await press('#mapTable');
   await press('[data-part=power]');await shot(tag+'-inspect');
   await press('[data-part=reset]');await press('[data-part=arrange]');
   assert.equal(actions.length,writes);await press('#atlas [data-end]');
   assert.deepEqual(await snap(),before);
   if(mobile){
    await page.setViewportSize({width:844,height:390});
    await press('#settings');await el('#southpaw').check();await press('#settingsHelp');await press('#mapTable');
    await press('[data-part=grip]');await shot('left-landscape');
    const rect=await el('[data-part=grip]').boundingBox();
    assert(rect.x<100);
    await press('#atlas [data-end]');await page.setViewportSize(viewport);
   }
   await press('#help');await press('#teachTip');await view('tip');
   const b=await el('#disc').boundingBox();
   await page.mouse.click(b.x+b.width*.5,b.y+b.height*.68);
   await view('centre');await press('#centerTip');await view('openLift');await press('#lift');
   await view('raise');await shot(tag+'-lift');await press('#angle');await view('auto');await press('#neutral');
   await view('done');await press('#done');await view('graduate');await press('#coach [data-end]');
   assert.equal(steps.length,2);
   await page.goto(base+'/tutorial');await press('#start');await press('#keep');
   assert.deepEqual(await snap(),before);
   for(const mode of ['map','tip','view']){
    await page.goto(base+'/tutorial');
    await el('#lessons [value="'+mode+'"]').check();await press('#start');await press('#confirm');
    await enterTable();
    if(mode==='map'){
     await press('[data-part=grip]');await shot(tag+'-grip');await press('#atlas [data-end]');
    }else if(mode==='tip'){
     await view('tip');await press('#coach [data-end]');
    }else{
     await el('#coach:visible').waitFor();
     if(!process.env.FLAT){
      if(await el('#coach[data-step=rear]').count())await press('#mode');
      for(const cmd of ['orbit','cornerView','middleView','stickView','returnAim']){
       await view(cmd);await press('#'+cmd);
      }
      await view('seen');
      await shot(tag+'-around');
     }
     await press('#coach [data-end]');
    }
    assert.equal((await snap()).shots,0);
   }
   await page.goto(base+'/match');await el('[name=opponent][value=local]').check();
   await press('#start');await press('#confirm');await enterTable(true);
   await press('#help');assert(await el('#teachStroke').isHidden());await press('#mapTable');
   await press('[data-part=matchScore]');await shot(tag+'-score');await press('#atlas [data-end]');
   assert.equal(steps.length,2);
   assert.deepEqual(errors,[]);console.log('PASS',tag,'seatless handbook, preview, aim, preset, shot, replay, undo, cancel, pull, inspector, spin, keep game, 4 lessons, match');
   await page.close();
  }
 }catch(e){
  if(page&&!page.isClosed()){
   console.error(await page.evaluate(()=>[location.pathname,document.querySelector('#coach')?.dataset.step,document.querySelector('#coach p')?.innerText,document.querySelector('#message')?.textContent]));
   await shot('failure');
  }
  throw e;
 }finally{await browser?.close();proc.kill()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
