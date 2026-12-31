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
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'ds-meters-'));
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
    const out=path.resolve(__dirname,'../controls-tests/meters');
    fs.mkdirSync(out,{recursive:true});
    const names=['scale','glow','cells','shaft','bow','classic','quiet'];
    for(const [i,p] of pages.entries()){
      const mobile=i===1,device=mobile?'touch':'desktop';
      const el=id=>p.locator('#'+id);
      const ready=()=>p.waitForSelector((flat?'':'body.spatial ')+'#power:enabled');
      const snap=async(name,clip)=>{
        if(!flat)await p.screenshot({path:path.join(out,device+'-'+name+'.png'),clip});
      };
      let shots=0;
      p.on('request',r=>{if(r.url().endsWith('/api/step'))shots++});
      await p.goto(url+'/practice');await el('start').click();await p.waitForURL(url+'/game');
      await ready();await p.waitForTimeout(750);
      const rail=await el('track').boundingBox();
      const x=rail.x+rail.width/2,y=rail.y+rail.height*.56;
      if(mobile)await p.touchscreen.tap(x,y);
      else {await p.mouse.click(x,y);await p.mouse.move(300,420)}
      await el('strike').waitFor();
      const capture=()=>p.evaluate(()=>['powerLabel','wheel','spin'].map(id=>{
        const el=document.getElementById(id);
        return id==='wheel'?el.style.getPropertyValue('--dial'):el.textContent;
      }));
      const first=await capture();
      assert.equal(first[0],'56%');
      for(const [index,name] of names.entries()){
        if(index){
          if(mobile){
            await el('settings').tap();
            await p.locator('#meterChoices [data-meter='+name+']').tap();
            await el('close').tap();
          }else await p.keyboard.press('q');
        }
        assert.equal(await el('power').getAttribute('data-meter'),name);
        assert.deepEqual(await capture(),first);
        assert.deepEqual(await el('track').boundingBox(),rail);
        const label=await el('powerLabel').boundingBox();
        if(name==='classic')assert.ok(label.y<rail.y);
        else assert.ok(Math.abs(label.y+label.height/2-y)<2);
        assert.equal(await p.evaluate(()=>localStorage.getItem('ds.play.powerStyle')||'scale'),name);
        await p.waitForTimeout(170);
        await snap(name);
        if(!mobile)await snap(name+'-strip',{x:1088,y:141,width:192,height:478});
      }
      await el('settings').click();
      assert.equal(await p.locator('#meterChoices [aria-pressed=true]').getAttribute('data-meter'),'quiet');
      await p.locator('#meterChoices').scrollIntoViewIfNeeded();await snap('settings');
      await el('southpaw').check();await el('close').click();
      for(const name of [...names].reverse()){
        assert.equal(await el('power').getAttribute('data-meter'),name);
        if(name!=='classic')assert.ok((await el('powerLabel').boundingBox()).x>(await el('track').boundingBox()).x);
        assert.deepEqual(await capture(),first);
        await p.keyboard.press('Shift+q');
      }
      assert.equal(shots,0);
      await p.reload();await ready();
      assert.equal(await el('power').getAttribute('data-meter'),'quiet');
      assert.equal(await p.locator('#meterChoices [aria-pressed=true]').count(),1);
      for(const name of [...names].reverse()){
        await ready();
        assert.equal(await el('power').getAttribute('data-meter'),name);
        const g=await el('grip').boundingBox();
        const tx=g.x+g.width/2,ty=g.y+g.height/2;
        await p.mouse.move(tx,ty);await p.mouse.down();
        await p.mouse.move(tx,ty+rail.height*.33);
        assert.ok(parseInt(await el('powerLabel').textContent())>10);
        await p.mouse.move(tx,ty);await p.mouse.up();
        assert.equal(await el('powerLabel').textContent(),'');
        await p.keyboard.press('Shift+q');
      }
      assert.equal(shots,0);
      console.log('PASS',device,'all 7 styles, geometry, preset, left hand, persistence, drag & cancel');
      await p.close();
    }
    assert.deepEqual(errors,[]);
  }finally{
    await browser?.close();
    if(server.exitCode===null&&server.signalCode===null)await new Promise(resolve=>{
      server.once('exit',resolve);server.kill();
    });
    if(path.dirname(root)===path.resolve(os.tmpdir())&&path.basename(root).startsWith('ds-meters-'))
      fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
  }
}
test().catch(e=>{console.error(e);process.exitCode=1});
