// Offline browser checks with a synthetic comment. Never connects to a live site.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]), monitor=path.resolve(__dirname,'../../monitor');
const now=Math.floor(Date.now()/1000);
const snapshot={updated:now,used:0,free:32,capacity:32,cached:0,inactive:180,absent:90,idle:3600,
 uptime:132,counts:{opened:0,expired:0,full:0,absent:0,idle:0,resumed:0,reused:0},tables:[],events:[]};
const origin='https://room.invalid', msg='低杆练习 <img src=x onerror="window.bad=true"> 🎱';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const [width,height] of [[390,844],[340,720],[1440,900],[844,390]]){
    const mobile=width<1000, act=mobile?'tap':'click';
    const p=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile});
    require('../../../tools/browser-diagnostics.cjs').watch(p);
    p.setDefaultTimeout(5000);
    const errors=[]; p.on('pageerror',e=>errors.push(e.message));
    let posts=0,reads=0;
    await p.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),key=url.pathname;
      if(url.origin!==origin) return route.abort();
      if(key==='/home/site.css')return route.fulfill({path:path.resolve(monitor,'../home/site.css')});
      if(key==='/')return route.fulfill({path:path.join(root,'index.html')});
      if(key==='/monitor')return route.fulfill({path:path.join(root,'monitor/index.html')});
      if(key==='/monitor/ui.js'||key==='/monitor/ui.css')return route.fulfill({path:path.join(monitor,path.basename(key))});
      if(key==='/monitor/data')return route.fulfill({json:snapshot});
      if(key==='/monitor/comments'){
        reads++;
        return route.fulfill({json:{comments:[{id:1,message:msg,kind:'idea',created:now}],next:null}});
      }
      if(key==='/notices/comments'){
        posts++;assert.equal(req.method(),'POST');assert.deepEqual(req.postDataJSON(),{kind:'idea',message:msg});
        if(posts===1)return route.abort();
        if(posts===2)return route.fulfill({status:429,json:{}});
        return route.fulfill({status:201,json:{ok:true}});
      }
      if(key.startsWith('/notices/'))return route.fulfill({path:path.join(root,key.substring(1))});
      return route.fulfill({status:204});
    });
    const visible=sel=>p.locator(sel).waitFor({state:'visible'});
    const click=sel=>p.locator(sel)[act]();
    const shot=name=>p.screenshot({path:path.join(root,'..',name+'-'+width+'.png'),fullPage:true});
    await p.goto(origin);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    const details=p.locator('#notice-list');
    assert.equal(await details.evaluate(x=>x.open),false);
    assert.ok(await p.locator('#view5').isHidden());
    assert.ok(await p.locator('#leave-comment').isVisible());
    await click('#updates-label');
    assert.ok(await p.locator('#view5').isVisible());
    assert.match(await p.locator('#updates').innerText(),/4 点[\s\S]*10 分钟/);
    await click('#updates-label');
    assert.ok(await p.locator('#updates .notice-list').isHidden());
    await click('#leave-comment');
    const message=p.locator('#feedback[open] #comment-message:enabled:not([readonly])');
    await message.waitFor({state:'visible'});
    assert.equal(Math.round((await p.locator('#feedback [data-dismiss]').first().boundingBox()).width),40);
    await message.fill(msg);
    assert.equal(await message.inputValue(),msg);
    await click('#send-comment');await visible('text=未能确认送达');
    assert.equal(await p.inputValue('#comment-message'),msg);
    await click('#send-comment');await visible('text=提交较频繁');
    await shot('feedback');
    await click('#send-comment');await visible('#comment-done');
    await click('#comment-done button');await click('#leave-comment');
    assert.equal(await p.inputValue('#comment-message'),'');
    assert.equal(posts,3);assert.equal(reads,0);
    await p.goto(origin+'/monitor');
    await visible('#open-inbox');await click('#open-inbox');
    await visible('#inbox-list article');
    assert.equal(await p.locator('#inbox-list p').innerText(),msg);
    assert.equal(await p.locator('#inbox-list img').count(),0);
    await shot('inbox');
    await click('#inbox [data-dismiss]');
    await p.waitForFunction(()=>!document.getElementById('inbox-list').childElementCount);
    await click('#histBtn');await click('#liveBtn');
    assert.deepEqual(errors,[]);await p.close();
    console.log('PASS',width,height,act,'offline, limit, submit, safe inbox, close, history, live');
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
