// Exercise the installed Studio launcher handoff, or a packaged WebView payload.
'use strict';
const {chromium,request}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const {spawn}=require('node:child_process');
const path=require('node:path'),assert=require('node:assert/strict');
const readline=require('node:readline');
async function check(){
  const app=process.env.STUDIO_APP, win=process.platform==='win32';
  const cwd=app?path.dirname(app):path.resolve(__dirname,'../out/DeepSnooker/resources');
  const host=win ? spawn(path.join(cwd,'runtime/python.exe'),['-I','-B','-X','utf8','-u',app?'app/host.py':'app/offline.py'],
    {cwd,windowsHide:true,stdio:['pipe','pipe','inherit']}) : spawn(app,['--host'],{stdio:['pipe','pipe','inherit']});
  let browser;
  try {
    const [addr,token]=await new Promise((resolve,reject)=>{
      host.once('error',reject);host.once('exit',()=>reject(Error('Host stopped')));
      readline.createInterface({input:host.stdout}).once('line',s=>resolve(s.trim().split(' ')));
    });
    // Let Chromium handle local module preloads and caching normally. Intercepting
    // every request in Playwright pauses each of the parallel scene imports.
    // Use Chrome's implicit loopback exception. Playwright 1.54's proxy option
    // forces even localhost through the proxy, breaking the private handoff.
    browser=await chromium.launch({channel:process.env.STUDIO_BROWSER||'chrome',headless:true,
      args:['--proxy-server=http://127.0.0.1:1','--use-angle=swiftshader',
        '--enable-unsafe-swiftshader','--disable-background-networking']});
    const p=await browser.newPage({viewport:{width:1060,height:670},reducedMotion:'reduce',deviceScaleFactor:process.env.CI ? .625 : 1});
    require('../../tools/browser-diagnostics.cjs').watch(p);
    p.setDefaultTimeout(90000);
    const errors=[],pending=new Set(),failed=[];
    const type=r=>new URL(r.url()).pathname.match(/[\w-]+\.(?:js|css|glb)$/)?.[0]||r.resourceType();
    p.on('pageerror',e=>errors.push(e.name));
    p.on('request',r=>{
      if(new URL(r.url()).hostname!=='127.0.0.1')errors.push('external');
      pending.add(r);
    });
    p.on('requestfinished',r=>pending.delete(r));
    p.on('requestfailed',r=>{pending.delete(r);failed.push(type(r))});
    p.on('response',r=>{if(r.status()>=400)errors.push([r.status(),type(r.request())])});
    const launcher='http://127.0.0.1:'+addr;
    if(!app)await p.context().addCookies([{name:'DSOffline',value:token,url:addr+'/',httpOnly:true,sameSite:'Strict'}]);
    const anon=await request.newContext();
    const state=async()=> (await anon.get(launcher+'/api/state')).json();
    const prior=app?await state():null;
    await p.goto(app?launcher+'/offline':addr);
    const url=new URL(p.url()).origin;
    const el=s=>p.locator(s);
    assert.equal((await anon.get(url+'/en')).status(),403);

    await el('#language').click();await p.waitForURL(url+'/en');
    await el('.learnLink').click();await el('#book .readingPage h3').waitFor();
    assert.equal(await el('#book .bookList button').count(),13);
    await p.goto(url+'/en/tutorial');await el('#start:enabled').waitFor();
    assert.equal(await el('#lessons input').count(),4);
    assert.equal(await el('#start').innerText(),'Start lesson');
    await el('#language').click();await p.waitForURL(url+'/tutorial');
    await el('#start:enabled').waitFor();
    assert.equal(await el('#start').innerText(),'开始跟练');
    await el('#language').click();await p.waitForURL(url+'/en/tutorial');
    await el('#start:enabled').waitFor();
    await el('#start').click();
    // The game consumes #lesson=... after the table loads. Both URL states are valid.
    await p.waitForURL(u=>u.origin===url&&u.pathname==='/en/game');
    try {
      await el('body.webgl #coach:visible, #recover:visible, #glError:visible').first().waitFor({timeout:180000});
      assert.ok(await el('body.webgl #coach').isVisible(),'The 3D lesson did not start');
    } catch(e) {
      console.error({errors,failed,pending:[...pending].map(type),stage:await p.evaluate(()=>({
        webgl:document.body.classList.contains('webgl'),lesson:!!location.hash,
        retry:!document.querySelector('#recover')?.hidden,fallback:!document.querySelector('#glError')?.hidden
      })).catch(()=>null)});
      throw e;
    }
    assert.doesNotMatch(await el('#coach').innerText(),/[一-鿿]/);
    await el('#coach [data-end]').first().click();
    await el('#arrange:enabled').click();await el('#arranger').waitFor();
    assert.equal(await el('#apply').innerText(),'Apply layout');
    await el('#discard').click();
    if(app)assert.deepEqual(await state(),prior);
    await anon.dispose();
    assert.deepEqual(errors,[]);
    console.log('PASS private offline handoff, 13 guide chapters, 4 courses, language switches, WebGL, editor and isolation');
  } finally {host.stdin.end();await browser?.close()}
}
check().catch(err=>{console.error(err);process.exitCode=1});
