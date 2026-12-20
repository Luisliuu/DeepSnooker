// Exercise the actual export dialog and the downloaded MP4 in a fresh Chrome profile.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const {spawn}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),readline=require('node:readline');
const assert=require('node:assert/strict');

async function run(){
  const root=path.resolve(__dirname,'..');
  const app=process.env.STUDIO_APP;
  const windows=app&&process.platform==='win32';
  const cwd=app?path.dirname(app):root;
  const command=windows?path.join(cwd,'runtime/python.exe'):app||process.env.STUDIO_PYTHON||'python';
  const args=windows?['-I','-B','-X','utf8','-u','app/host.py']:app?['--host']:['-B','-X','utf8','-u','-m','studio.host'];
  const host=spawn(command,args,{cwd,windowsHide:true,stdio:['pipe','pipe','inherit']});
  let browser;
  try{
    const port=await new Promise((resolve,reject)=>{
      host.once('exit',()=>reject(Error('Studio failed to start')));
      host.once('error',reject);
      readline.createInterface({input:host.stdout}).once('line',s=>resolve(Number(s)));
    });
    browser=await chromium.launch({channel:process.env.STUDIO_BROWSER||'chrome',headless:true,
      args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
    const page=await browser.newPage({viewport:{width:1366,height:860}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const query=f=>page.evaluate(f);
    const click=selector=>page.evaluate(s=>document.querySelector(s).click(),selector);
    async function ready(f,timeout=90000){
      const end=Date.now()+timeout;
      while(Date.now()<end&&!errors.length){
        if(await query(f))return;
        await page.waitForTimeout(150);
      }
      throw Error(String(f)+' '+errors.join(' '));
    }
    await page.goto('http://127.0.0.1:'+port+'/');
    await ready(()=>!!(window.RoomArt?.current?.preview&&document.getElementById('export').onclick));
    await query(()=>reset('cut','practice'));
    await ready(()=>state.preset==='cut'&&!blocked()&&!!limitNow());
    await query(()=>change(()=>Object.assign(shot,{drive:1.9,azimuth_deg:0,left_mm:0,up_mm:0,elevation_deg:0})));
    await ready(()=>!blocked()&&!!limitNow()&&preview?.action.drive===1.9);
    await click('[data-cam="cue"]');await click('#cameraSave');await click('[data-cam="top"]');
    await click('#shoot');await ready(()=>!!last);await click('#skip');
    await ready(()=>!playing&&!busy);
    const version=await query(()=>state.version);
    const events=await query(()=>last.events.map(e=>[e.kind,e.ms]));
    assert.deepEqual(events.map(e=>e[0]),['contact','pot']);
    console.log('Physics events (ms)',events);
    async function render(name,settings){
      await click('#export');
      await ready(()=>!!document.querySelector('#dialog[open] #filmAudio'));
      await page.evaluate(s=>{
        for(const [id,v] of Object.entries(s)){
          const el=$(id);
          if(typeof v==='boolean')el.checked=v;
          else{el.value=String(v);if(!el.value)throw Error(id+' option missing')}
          el.dispatchEvent(new Event('change'));
        }
      },{filmSize:1280,filmFps:24,...settings});
      if(process.env.STUDIO_EXPORT_DIR&&name==='cut'){
        await page.locator('#dialog').screenshot({path:path.join(process.env.STUDIO_EXPORT_DIR,'options.png')});
      }
      const download=page.waitForEvent('download',{timeout:600000});
      await click('#renderFilm');
      await ready(()=>!$('dialog').open||!$('renderFilm').disabled,600000);
      if(await query(()=>$('dialog').open))throw Error(await query(()=>$('outputStatus').textContent));
      const file=await download;
      const data=fs.readFileSync(await file.path());
      if(process.env.STUDIO_EXPORT_DIR)await file.saveAs(path.join(process.env.STUDIO_EXPORT_DIR,name+'.mp4'));
      const boxes=data.subarray(0,data.indexOf('mdat'));
      assert.ok(boxes.includes('vide'));
      assert.equal(boxes.includes('soun'),settings.filmAudio);
      assert.equal(await query(()=>state.version),version);
      assert.equal(await query(()=>RoomArt.options.camera),'top');
      assert.deepEqual(errors,[]);
      console.log('PASS',name,data.length,'bytes',boxes.includes('mp4a')?'AAC':boxes.includes('Opus')?'Opus':'silent');
    }
    await render('cut',{filmClip:'last',filmSize:1920,filmFps:30,filmSpeed:.5,filmLead:true,filmOut:1.25,filmMove:'cut',filmHold:true,filmAudio:true});
    await render('silent',{filmClip:'last',filmSpeed:1,filmLead:false,filmIn:.18,filmOut:.46,filmMove:'none',filmAudio:false});
    await render('trim',{filmClip:'last',filmSpeed:.25,filmLead:true,filmIn:.2,filmOut:.49,filmMove:'ab',filmAudio:true});
    await render('pair',{filmClip:'pair',filmSpeed:1,filmLead:false,filmSource:'bottom',filmAudio:true});
  }finally{
    if(browser)await browser.close();
    host.stdin.end();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});
