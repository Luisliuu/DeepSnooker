// Real Chrome, local gateway and temporary state only. No production endpoints.
const {chromium} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {setTimeout: delay} = require('node:timers/promises');

async function test() {
  const listener = net.createServer();
  listener.listen(0,'127.0.0.1');
  await once(listener,'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const origin = 'http://127.0.0.1:'+port;
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'ds-rollout-'));
  const source = path.resolve(process.argv[2] || path.dirname(__dirname));
  const app = fs.existsSync(path.join(source,'web_server.py')) ? source : __dirname;
  function run(...args) {
    return spawn(process.env.TEST_PYTHON || 'python',
      ['-IB','-X','utf8','-u',path.join(app,'rollout.py'),'--root',root,...args],
      {windowsHide:true,stdio:'inherit'});
  }
  async function command(...args) {
    const [code] = await once(run(...args),'exit');
    assert.equal(code,0,args[0]);
  }
  let gateway,browser;
  async function start() {
    gateway = run('serve');
    for(let i=0;i<200;i++) {
      assert.equal(gateway.exitCode,null,'gateway startup');
      if((await fetch(origin+'/healthz').catch(()=>null))?.ok) return;
      await delay(200);
    }
    throw Error('Gateway not ready');
  }
  async function stop() {
    if(!gateway || gateway.exitCode!==null || gateway.signalCode!==null) return;
    const end = once(gateway,'exit');
    gateway.kill();
    await end;
  }
  try {
    await command('stage','blue','--source',source);
    await command('init','blue','--port',String(port));
    await start();
    browser = await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
    const page = await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
    const errors = [];
    let shots=0;
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(r.url()===origin+'/api/step') shots++;});
    await page.goto(origin+'/match');
    await page.waitForSelector('#start:enabled');
    await page.evaluate(()=>localStorage.setItem('ds.play.three','0'));
    await page.locator('[value=local]').check();
    await page.locator('#start').click();
    await page.waitForURL(origin+'/game');
    await page.waitForSelector('#power:enabled');
    const before = await page.evaluate(async()=>{
      const {state}=await SnookerClient.request('step',{version:2,action:{drive:.1,azimuth_deg:90}});
      if (SnookerClient.saved()?.version!==3 || !state.pending) throw Error('No checkpoint');
      return state;
    });
    async function observe(expected) {
      const [state,build] = await page.evaluate(async()=>{
        const reply = await fetch('/api/session');
        return [(await SnookerClient.request('state')).state,reply.headers.get('X-DeepSnooker-Build')];
      });
      assert.equal(build,'blue');
      assert.deepEqual(state,expected);
    }
    let done=false,reads=0;
    const switching = command('publish','green','--source',source).finally(()=>{done=true;});
    while (!done) {
      await observe(before);
      reads++;
      await delay(220);
    }
    await switching;
    assert(reads>0);
    const next = await browser.newPage();
    assert.equal((await next.goto(origin+'/match')).headers()['x-deepsnooker-build'],'green');
    await observe(before);
    await stop();
    await start();
    await observe({...before,can_undo:false,can_redo:false});
    await command('rollback');
    assert.equal((await next.reload()).headers()['x-deepsnooker-build'],'blue');
    await observe({...before,can_undo:false,can_redo:false});
    assert.deepEqual(errors,[]);
    assert.equal(shots,1);
    console.log('PASS Chrome, '+reads+' reads during publish, same layout and ruling after restart, 1 shot, no replay');
  } finally {
    await browser?.close();
    await stop();
    await fs.promises.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});
  }
}
test().catch(e=>{console.error(e);process.exitCode=1;});
