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
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'ds-controls-'));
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
    const preview=process.argv.includes('--preview');
    const out=path.resolve(__dirname,'../controls-tests/spin');
    if(preview)fs.mkdirSync(out,{recursive:true});
    for(const [i,p] of pages.entries()){
      const mobile=i===1;
      const shots=[];
      p.on('request',r=>{if(r.url()===url+'/api/step')shots.push(r.postDataJSON())});
      const el=id=>p.locator('#'+id);
      const power=()=>el('powerLabel').textContent();
      const dial=()=>el('wheel').evaluate(n=>n.style.getPropertyValue('--dial'));
      const ready=()=>p.waitForSelector((flat?'':'body.spatial ')+'#power:enabled');
      const finish=async()=>{
        await p.waitForSelector('#skip:visible, #undo:enabled:visible',{timeout:20000}).catch(async e=>{
          console.error('shots',shots,await el('message').textContent());throw e;
        });
        if(await el('skip').isVisible())await el('skip').evaluate(b=>b.click());
        await p.waitForSelector('#undo:enabled:visible');
      };
      const snap=async name=>{
        if(!preview)return;
        await p.waitForTimeout(700);
        await p.screenshot({path:path.join(out,(mobile?'phone':'desktop')+'-'+name+'.png')});
      };
      await p.goto(url+'/practice');
      await el('start').click();await p.waitForURL(url+'/game');await ready();
      await p.waitForTimeout(500);
      const rail=await el('track').boundingBox();
      assert.ok(rail.height>(mobile?325:200));
      await snap('aim');
      if(mobile){
        await p.touchscreen.tap(rail.x+rail.width/2,rail.y+rail.height*.36);
        assert.equal(await power(),'36%');
        await snap('power');
        for(const [width,height] of [[320,568],[667,375],[844,390],[390,844]]){
          await p.setViewportSize({width,height});
          const r=await el('track').boundingBox();
          const v=await el('powerLabel').boundingBox();
          assert.ok(r.height>=height*(height>width ? .34:.46));
          assert.ok(v.x>=0&&v.x+v.width<r.x&&Math.abs(v.y+v.height/2-r.y-r.height*.36)<3);
        }
        await el('settings').click();await el('southpaw').check();await el('close').click();
        assert.ok((await el('powerLabel').boundingBox()).x>(await el('track').boundingBox()).x);
        await el('settings').click();await el('southpaw').uncheck();await el('close').click();
        await el('cancel').tap();await ready();
        const cdp=await p.context().newCDPSession(p);
        const touch=(type,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:y==null?[]:[{x:rail.x+rail.width/2,y}]});
        await touch('touchStart',rail.y);await touch('touchMove',rail.y+rail.height*.3);
        assert.equal(shots.length,0);
        await touch('touchEnd');
      }else{
        if(!flat){
          const initial=await dial();
          await p.mouse.move(465,360);
          await p.keyboard.down('w');
          await p.mouse.move(540,295);
          assert.equal(await p.getAttribute('body','data-mouse-action'),'eye');
          await p.keyboard.up('w');
          assert.equal(await dial(),initial);
        }
        const aim=await dial();
        await p.mouse.move(480,355);await p.mouse.down();
        await p.mouse.move(481,405);await p.mouse.move(560,412);await p.mouse.up();
        assert.notEqual(await dial(),aim);
        await ready();
        const fixed=await dial();
        await p.mouse.move(500,320);await p.keyboard.down('s');
        await p.mouse.move(580,400);await p.keyboard.up('s');
        assert.equal(await dial(),fixed);
        const saved=await power();
        assert.ok(parseInt(saved)>25,saved);
        const spin=()=>el('spin').textContent();
        await p.keyboard.press('e');
        assert.equal(await p.evaluate(()=>document.activeElement.id),'face');
        await p.keyboard.press('ArrowLeft');assert.match(await spin(),/左/);
        await p.keyboard.press('Enter');
        await p.keyboard.press('5');await ready();
        await p.mouse.move(580,400);await p.keyboard.down('e');
        await p.mouse.move(516,446);
        await snap('spin');
        await p.keyboard.up('e');
        assert.match(await spin(),/左.*低/);
        const first=await spin();
        await p.keyboard.down('e');await p.mouse.move(675,315);
        await p.keyboard.press('Escape');await p.keyboard.up('e');
        assert.equal(await spin(),first);
        await p.keyboard.press('4');const mild=await spin();
        await p.keyboard.press('Shift+4');
        const mm=s=>Number(s.match(/[0-9.]+/)[0]);
        assert.ok(mm(await spin())>mm(mild));
        await p.keyboard.press('5');
        if(flat){
          await el('pivotToggle').click();await el('pivotBridge').click();await el('pivotDone').click();
          await p.keyboard.press('4');assert.match(await spin(),/左/);assert.notEqual(await dial(),fixed);
          const adjusted=await dial();
          await p.keyboard.down('e');await p.mouse.move(730,260);
          await p.keyboard.press('Escape');await p.keyboard.up('e');
          assert.equal(await dial(),adjusted);
          await p.keyboard.press('5');
          await el('pivotToggle').click();await el('pivotParallel').click();await el('pivotDone').click();
        }
        await p.keyboard.press('9');assert.match(await spin(),/右.*高/);
        await p.keyboard.press('5');assert.match(await spin(),/中杆/);
        await p.keyboard.down('e');await p.keyboard.press('7');await p.keyboard.up('e');
        assert.match(await spin(),/左.*高/);
        assert.equal(await power(),saved);
        assert.ok(Math.abs(parseFloat(await dial())-parseFloat(fixed))<1e-6);
        await ready();await snap('power');
        await p.keyboard.down('s');await p.mouse.move(515,350);
        await p.keyboard.press('Escape');await p.keyboard.up('s');
        assert.equal(await power(),saved);
        assert.equal(shots.length,0);
        await p.keyboard.press('Space');
        await finish();assert.equal(shots.length,1);
        assert.ok(shots[0].action.left_mm>0&&shots[0].action.up_mm>0);
        const precise=shots.pop().action.drive;
        assert.ok(precise>0);
        await el('undo').click();await p.waitForSelector('#undo',{state:'hidden'});await ready();
        await p.mouse.move(500,320);await p.keyboard.down('s');
        await p.mouse.move(580,400);await p.keyboard.up('s');
        assert.equal(await power(),saved);
        await el('settings').click();await el('slideStroke').check();
        await el('slideSpeed').selectOption('1500');
        await snap('settings');
        await el('close').click();
        await ready();
        await p.mouse.move(500,300);
        await p.keyboard.down('s');await p.mouse.move(500,410);await p.keyboard.up('s');
        assert.equal(await power(),saved);
        assert.equal(shots.length,0);
        await p.mouse.move(500,300);await p.keyboard.down('s');
        assert.equal(await p.getAttribute('body','data-mouse-action'),'slide');
        await p.evaluate(()=>{
          const t=performance.now();
          for(const [dt,y] of [[10,380],[100,380],[140,340],[190,290],[200,260]]){
            const event=new PointerEvent('pointermove',{pointerType:'mouse',pointerId:1,isPrimary:true,clientX:525,clientY:y,bubbles:true});
            Object.defineProperty(event,'timeStamp',{value:t+dt});
            document.querySelector('#table').dispatchEvent(event);
          }
        });
        await p.keyboard.up('s');
      }
      await finish();
      assert.equal(shots.length,1);
      assert.ok(shots[0].action.drive>0);
      console.log(mobile?'touch':'mouse','drive',shots[0].action.drive);
      await p.close();
    }
    assert.deepEqual(errors,[]);
  }finally{
    await browser?.close();
    if(server.exitCode===null&&server.signalCode===null)await new Promise(resolve=>{
      server.once('exit',resolve);server.kill();
    });
    if(path.dirname(root)===path.resolve(os.tmpdir())&&path.basename(root).startsWith('ds-controls-'))
      fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
  }
}
test().catch(e=>{console.error(e);process.exitCode=1});
