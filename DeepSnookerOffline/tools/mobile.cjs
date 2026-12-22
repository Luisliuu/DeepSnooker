/* Local touch integration test on the Windows runtime with the shared game payload. */
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const {spawn}=require('node:child_process');
const path=require('node:path'),fs=require('node:fs'),url=require('node:url'),assert=require('node:assert/strict');
process.chdir(path.join(__dirname,'..'));
const base=path.resolve('out/DeepSnooker/resources');
const proc=spawn(path.join(base,'runtime/python.exe'),['-I','-B','-u','-X','utf8','app/offline.py'],{cwd:base,windowsHide:true,env:{...process.env,LOCALAPPDATA:path.resolve('out/test-profile')}});
const errors=[],external=[],actions=[];
proc?.stderr.on('data',b=>process.stderr.write(b));
async function run(){
  const [origin,cookie]=await new Promise((resolve,reject)=>{
    proc.stdout.once('data',b=>resolve(b.toString().trim().split(' ')));
    proc.once('exit',()=>reject(Error('Game ended early')));
  });
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--mute-audio','--disable-background-networking']});
  try{
    {
    let p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true,deviceScaleFactor:1});
    await p.context().addCookies([{name:'DSOffline',value:cookie,url:origin+'/',httpOnly:true,sameSite:'Strict'}]);
    await p.route('**/*',r=>{
      if(!r.request().url().startsWith(origin+'/')){external.push(new URL(r.request().url()).host);return r.abort()}
      return r.continue();
    });
    p.setDefaultTimeout(40000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('response',r=>{let a=new URL(r.url()).pathname;if(r.status()>=400)errors.push([a,r.status()]);if(r.request().method()==='POST')actions.push(a)});
    await p.goto(origin+'/');
    await p.screenshot({path:'out/phone-home.png'});
    await p.locator('#home a[href="/practice"]').tap();
    await p.locator('#start').tap();
    await p.waitForSelector('body.spatial #power:enabled');
    await p.waitForTimeout(750);
    await p.screenshot({path:'out/phone-table.png'});
    const rect=await p.locator('#power').boundingBox();
    await p.touchscreen.tap(rect.x+rect.width/2,rect.y+rect.height*.45);
    const shot=p.waitForResponse(r=>r.url()===origin+'/api/step',{timeout:35000});
    await p.locator('#strike').tap();
    assert((await shot).ok());await p.waitForSelector('#replay:enabled');
    await p.locator('#replay').tap(); await p.waitForSelector('#leave:visible');
    await p.locator('#leave').tap();
    await p.locator('#settings').tap();
    assert.match(await p.locator('#saveStatus').innerText(),/已自动保存到本机/);
    await p.locator('#musicSettings').tap();await p.locator('#music-toggle').tap();
    await p.waitForSelector('#music[data-playing="true"]',{state:'attached'});
    await p.goto(origin+'/match');assert.equal(await p.locator('#friendMode').count(),0);
    await p.locator('#level').selectOption('club');await p.locator('#opener').selectOption('0');
    await p.locator('#start').tap();
    const ai=p.waitForResponse(r=>r.url()===origin+'/api/cpu',{timeout:65000});
    await p.locator('#confirm').tap();
    let a=await ai; assert(a.ok()); assert((await a.json()).state.shots>=1);
    await p.waitForTimeout(500);
    await p.goto(origin+'/studio');await p.waitForSelector('canvas',{state:'visible'});
    await p.waitForTimeout(900);
    assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
    await p.close();
    }
    fs.writeFileSync('out/mobile.json',JSON.stringify({display:'844x390',touchShot:true,replay:true,music:true,ai:true,studio:true,external,errors,actions},null,2));
    console.log('Passed touch, 3D, shot, replay, music, AI, studio and offline privacy');
  }catch(e){console.error('Errors:',errors,'network:',external,'actions:',actions.slice(-16));throw e;}
  finally{await browser.close()}
}
run().catch(e=>{console.error(String(e.stack||e).slice(0,900));process.exitCode=1}).finally(()=>proc?.stdin.end());
