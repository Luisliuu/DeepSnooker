// Development-only. Each run owns a temporary server and a fresh browser context.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),path=require('node:path'),fs=require('node:fs');
const readline=require('node:readline');
const root=path.resolve(__dirname,'..');
const core=process.env.DEEPSNOOKER_ROOT||path.resolve(root,'../DeepSnooker');
const cached=path.join(core,'.cache','studio-pw','package');
const {chromium}=require(process.env.PLAYWRIGHT_CORE||(fs.existsSync(cached)?cached:'playwright-core'));

// In the actual browser, measure the deformed hand, nails and clothing
// rather than just the lengths of the joints. Everything here is in mm.
async function checkBridgeMesh(){
  const T=await import('/vendor/three.js');
  const {loadHand,openBridge}=await import('/hand.js');
  const {solveBridge,shaftRadius}=await import('/rig.js');
  const table=await (await fetch('/api/table')).json();
  const scene=new T.Scene(),bridge=openBridge(scene,table,await loadHand());
  const solids=scene.children[0].children.filter(x=>x.isMesh&&!x.material.isMeshBasicMaterial);
  const cue=[.889,1.5245];
  const presets=[
    [{cue},90,0,[2,5,22,48,72,85]],
    [{cue:[.04,1.34]},0,-5,[29.9,48,72,85]],
    [{cue,blue:[.889,1.4085]},90,-4,[18.3,22,48,72,85]]
  ];
  let cases=0,worst=0;
  for(const [balls,azimuth_deg,up_mm,angles] of presets)for(const elevation_deg of angles){
    const shot={azimuth_deg,elevation_deg,up_mm,left_mm:0};
    const {q,C,S,h,nearby,ground}=solveBridge(balls,shot,table.pockets);
    bridge.place(true,balls,shot,true);
    const sample=(x,y,z)=>{
      const t=q-x*C+(y-h)*S;
      if(t>0)worst=Math.min(worst,Math.hypot(z,(y-h)*C+x*S)-shaftRadius(t));
      worst=Math.min(worst,y-ground(x,z));
      for(const [u,v,w] of nearby)worst=Math.min(worst,Math.hypot(x-u,y-v,z-w)-26.19375)
    };
    for(const {geometry} of solids){
      const a=geometry.attributes.position.array,index=geometry.index.array;
      for(let i=0;i<a.length;i+=3)sample(a[i],a[i+1],a[i+2]);
      for(let i=0;i<index.length;i++){
        const u=3*index[i],v=3*index[i+(i%3===2?-2:1)];
        sample((a[u]+a[v])/2,(a[u+1]+a[v+1])/2,(a[u+2]+a[v+2])/2);
        if(i%3===0){
          const w=3*index[i+2];
          sample((a[u]+a[v]+a[w])/3,(a[u+1]+a[v+1]+a[w+1])/3,(a[u+2]+a[v+2]+a[w+2])/3)
        }
      }
    }
    cases++
  }
  return {worst,cases,parts:solids.length}
}

// Measure the rendered PCM, including the actual bank, filters and room.
// Both ratios are independent of gain. A volume-only change must fail.
async function tableAudioCheck(){
  const {playImpact,voice,rollSampler,loopVoice,moveLoop}=await import('/play/sound.js');
  const hz=48000,ctx=new OfflineAudioContext(2,hz*6,hz);
  const bank=await ctx.decodeAudioData(await (await fetch('/play/table.wav')).arrayBuffer());
  const master=ctx.createGain(),project=()=>({attenuation:1,pan:0});
  master.gain.value=.8;master.connect(ctx.destination);
  const speeds=[.31,1.55,3.85];
  speeds.forEach((speed,i)=>playImpact(ctx,master,voice(ctx,bank,master),'club',
    {kind:'rail',speed},i*.5,3,project()));
  const clip={duration:2400,ticks:[0,2400],paths:{cue:[[0,0,0],[5.76,0,0]]},events:[]};
  rollSampler(clip)(0,project).forEach((info,k)=>{
    if(!info.gain)return;
    const node=voice(ctx,bank,master);
    node.gain.gain.value=0;
    loopVoice(node,k,1.5);moveLoop(node,info,1.5,.018);
  });
  const examples=[{kind:'pot',pocket:'RM',speed:.60},{kind:'pot',pocket:'RM',speed:3.34,jaw:true},
    {kind:'pot',pocket:'RM',speed:3.34},{kind:'contact',speed:1.55}];
  examples.forEach((hit,i)=>playImpact(ctx,master,voice(ctx,bank,master),'club',hit,4+i*.5,3,project()));
  const pcm=(await ctx.startRendering()).getChannelData(0);
  function analyse(start,length){
    let energy=0,edge=0,tail=0;
    const a=pcm.subarray(start*hz,(start+length)*hz);
    for(const [i,x] of a.entries()){
      energy+=x*x;
      if(i)edge+=(x-a[i-1])**2;
      if(i>=.05*hz)tail+=x*x;
    }
    return {rms:Math.sqrt(energy/a.length),edge:edge/energy,tail:tail/energy};
  }
  return [...speeds.map((_,i)=>analyse(.5*i,.2)),analyse(1.8,2),...examples.map((_,i)=>analyse(4+.5*i,.2))];
}

// Run on the installed build as well. Decode the real browser's output so
// silence, codec delay or a reset at the eight-second block boundary fails CI.
async function exportAudioCheck(){
  const {audioFormat,filmClock,soundtrack}=await import('/soundtrack.js');
  const format=await audioFormat();
  if(!format)throw Error('No supported audio encoder');
  const hit=last.events.find(e=>e.kind==='contact'&&!e.support).ms;
  const pocket=last.events.find(e=>e.kind==='pot'),pot=pocket.ms;
  const clock=filmClock({start:0,stop:pot+200,hit,fps:30,speed:.25,lead:620,hold:true});
  const track=await soundtrack(last,clock,RoomArt.options.venue,format);
  for(let i=0;i<clock.count;i++)track.capture(i,()=>({pan:clock.frame(i).afterHit ? .65 : -.65,attenuation:1}));
  const left=new Float32Array(clock.length),right=new Float32Array(clock.length);
  let pos=0,failure,encoded=0;
  const decoder=new AudioDecoder({output:f=>{
    for(const [i,out] of [left,right].entries()){
      const data=new Float32Array(f.numberOfFrames);
      f.copyTo(data,{planeIndex:i,format:'f32-planar'});
      if(pos<out.length)out.set(data.subarray(0,out.length-pos),pos);
    }
    pos+=f.numberOfFrames;f.close();
  },error:e=>failure=e});
  try{
    await track.encode({addAudioChunkRaw(data,type,timestamp,duration,meta){
      if(timestamp!==encoded)throw Error('Discontinuous sound track');
      encoded+=duration;
      if(!timestamp)decoder.configure(meta?.decoderConfig||format.config);
      decoder.decode(new EncodedAudioChunk({data,type,timestamp,duration}));
    }},()=>{},()=>false);
    await decoder.flush();if(failure)throw failure;
  }finally{if(decoder.state!=='closed')decoder.close()}
  function peak(ms,channel){
    const from=Math.round(ms*48);
    let t=-1,max=0;
    for(let i=from-480;i<from+2400;i++){
      if(Math.abs(channel[i])>max){max=Math.abs(channel[i]);t=i}
    }
    if(max<.01||Math.abs(t-from)>48*30)throw Error('Missing or late sound at '+ms+' ms, peak '+max+' at '+t/48);
    return max;
  }
  const jaw=last.events.some(e=>e.kind==='rail'&&e.ball===pocket.ball&&e.surface!=='straight'&&
    e.ms<=pot&&pot-e.ms<=225);
  const cue=clock.when(0),contact=clock.when(hit),drop=clock.when(jaw?pot:(pocket.back_ms??pot));
  if(!(peak(cue,left)>peak(cue,right)&&peak(contact,left)<peak(contact,right)))
    throw Error('Camera pan did not follow the cut');
  peak(drop,right);
  for(const v of right.subarray((contact+400)*48,(contact+850)*48))
    if(Math.abs(v)>.001)throw Error('Repeated sound during hold');
  if(Math.abs(pos-clock.length)>2048)throw Error('Truncated audio');
  return {codec:format.mux.codec,primingSamples:track.delay,seconds:encoded/1e6,cue,contact,drop};
}

function bundledHost(app){
  // Only the Mac launcher supports --host. Use the same embedded Python
  // and arguments as Launcher.cs for Windows, with no interactive windows.
  const cwd=path.dirname(app),stdio=['pipe','pipe','inherit'];
  if(process.platform==='win32'){
    return spawn(path.join(cwd,'runtime','python.exe'),['-I','-B','-X','utf8','-u','app/host.py'],
      {cwd,windowsHide:true,stdio})
  }
  return spawn(app,['--host'],{stdio})
}

async function run(){
  const host=process.env.STUDIO_APP
    ? bundledHost(process.env.STUDIO_APP)
    : spawn(process.env.STUDIO_PYTHON||path.join(core,'.venv','Scripts','python.exe'),
    ['-B','-X','utf8','-u','-m','studio.host'],{cwd:root,windowsHide:true,stdio:['pipe','pipe','inherit']});
  let browser;
  try{
    const port=await new Promise((yes,no)=>{
      host.once('error',no);host.once('exit',()=>no(Error('Server failed to start')));
      readline.createInterface({input:host.stdout}).once('line',line=>yes(Number(line)))
    });
    const url='http://127.0.0.1:'+port;
    browser=await chromium.launch({channel:process.env.STUDIO_BROWSER||'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
    const page=await browser.newPage({viewport:{width:1366,height:768}});
    require('../../tools/browser-diagnostics.cjs').watch(page);
    const problems=[];
    page.on('pageerror',e=>problems.push(e.message));
    page.on('console',m=>{if(m.type()==='error'&&m.text().includes('Shader'))problems.push(m.text())});
    const query=f=>page.evaluate(f),click=s=>page.evaluate(sel=>document.querySelector(sel).click(),s);
    async function ready(test){
      for(let n=0;n<240;n++){
        if(await query(test))return;
        await page.waitForTimeout(170)
      }
      const info=await query(()=>({
        page:location.pathname,preset:typeof state==='undefined'?null:state?.preset,
        connection:document.querySelector('#status')?.textContent,
        clearance:document.querySelector('#railLimit')?.title
      }));
      throw Error(test.toString()+'  '+JSON.stringify(info)+'  '+problems.join(' '))
    }
    await page.goto(url);
    await ready(()=>!!(window.RoomArt&&document.querySelector('#export').onclick&&RoomArt.current.preview));
    await ready(()=>typeof recorded!=='undefined'&&!!recorded);
    const [soft,medium,firm,nap,catchPot,jaw,power,contact]=await query(tableAudioCheck);
    assert.ok(soft.rms<medium.rms&&medium.rms<firm.rms);
    assert.ok(soft.edge*1.5<medium.edge&&medium.edge*1.5<firm.edge);
    assert.ok(firm.tail>soft.tail*2&&firm.edge<.009);
    assert.ok(medium.rms<contact.rms*.22);
    assert.ok(nap.rms>.00003&&nap.rms<.00025&&nap.rms<soft.rms&&nap.edge>.004);
    assert.ok(power.rms>5*Math.max(catchPot.rms,jaw.rms)&&power.edge>catchPot.edge);
    console.log('PASS: cushion dynamics, quiet cloth, gentle pots, rattles and clean power pots');
    assert.ok(await query(()=>{
      const {pan,attenuation}=RoomArt.soundPosition(state.balls.cue);
      return Number.isFinite(pan)&&Math.abs(pan)<=.85&&attenuation>=.62&&attenuation<=1
    }));
    const surface=await query(checkBridgeMesh);
    assert.equal(surface.cases,15);
    assert.ok(surface.parts>=7&&surface.worst>=-.01,JSON.stringify(surface));
    console.log('PASS: bridge mesh samples',surface);
    const desk=name=>click('[data-desk="'+name+'"]');
    assert.equal(await query(()=>$('desk').dataset.view),'practice');
    assert.ok(await query(()=>$('pace').textContent.includes(Math.hypot(...preview.cue_velocity[0]).toFixed(2)+' m/s')));
    const initialVersion=await query(()=>state.version);
    await desk('film');
    await click('#angles button:nth-child(2)');
    assert.equal(await query(()=>RoomArt.options.camera),'top');
    await click('#overlays button:first-child');
    assert.ok(await query(()=>RoomArt.options.dots&&$('dots').checked));
    await click('#overlays button:first-child');
    await desk('practice');
    assert.equal(await query(()=>state.version),initialVersion);
    await click('[data-cam="cue"]');
    // Test the actual sighting camera, where the whole ferrule is just a
    // few pixels long. Sample the barrel transversely, away from both seams.
    const metal=await query(async()=>{
      const {Vector3,PerspectiveCamera}=await import('/vendor/three.js');
      const {canvas,rack,view}=RoomArt,w=canvas.width,h=canvas.height;
      const lens=new PerspectiveCamera(view.fov,w/h,.05,30);
      lens.position.copy(view.eye);lens.lookAt(view.centre);lens.updateMatrixWorld();
      const ferrule=rack.cue.getObjectByName('Ferrule');
      const point=new Vector3(0,-10.4,4.75).applyMatrix4(ferrule.matrixWorld).project(lens);
      const x=Math.round((point.x+1)*w/2),y=Math.round((1-point.y)*h/2);
      const radius=Math.round(h*.0034/Math.tan(Math.PI*view.fov/360)/RoomArt.options.cueDistance);
      const c=document.createElement('canvas');c.width=2*radius;c.height=1;
      const ctx=c.getContext('2d');
      ctx.drawImage(canvas,x-radius,y,c.width,1,0,0,c.width,1);
      const d=ctx.getImageData(0,0,c.width,1).data;
      const green=[],tint=[];
      for(let i=0;i<d.length;i+=4){green.push(d[i+1]);tint.push(d[i]-d[i+2])}
      return {range:Math.max(...green)-Math.min(...green),gold:Math.max(...tint)}
    });
    assert.ok(metal.range>30&&metal.gold>20,'Ferrule highlight lost in cue view '+JSON.stringify(metal));
    const angle=()=>query(()=>shot.azimuth_deg),start=await angle();
    await click('#pivotBridge');await click('#hand');
    const stance=()=>query(()=>({anchor:RoomArt.bridge.anchor,eye:RoomArt.view.eye.toArray(),
      centre:RoomArt.view.centre.toArray(),turn:RoomArt.current.pivot?.turnDeg??0,
      pose:RoomArt.current.shot,preview:preview.action}));
    function aligned({eye,centre,pose,anchor}){
      const a=pose.azimuth_deg*Math.PI/180;
      const across=p=>(p[0]-anchor[0])*Math.cos(a)-(p[2]-anchor[2])*Math.sin(a);
      assert.ok(Math.abs(across(eye))<1e-8&&Math.abs(across(centre))<1e-8,
        'rear view should be in the plane of the cue and bridge');
    }
    await ready(()=>!!preview&&!!RoomArt.bridge);
    const base=await stance();
    await page.locator('#handSlide').fill('6');
    await ready(()=>preview?.action.left_mm===6&&!!limitNow());
    const backHand=await stance();
    const span=(p,q)=>1000*Math.hypot(p[0]-q[0],p[2]-q[2]);
    assert.ok(span(base.anchor,backHand.anchor)<1e-6,'bridge moved while pivoting around it');
    assert.ok(span(base.eye,backHand.eye)<1e-6,'camera followed the cue');
    assert.ok(Math.abs(backHand.preview.azimuth_deg-start-backHand.turn)<1e-8);
    assert.equal(backHand.preview.azimuth_deg,backHand.pose.azimuth_deg);
    assert.equal(await query(()=>$('followCue').checked),false);
    await click('#followCue');
    const tracking=await stance();
    aligned(tracking);
    assert.ok(span(tracking.eye,backHand.eye)>1);
    assert.deepEqual(tracking.anchor,backHand.anchor);
    assert.deepEqual(tracking.pose,backHand.pose);
    assert.deepEqual(tracking.preview,backHand.preview);
    await click('#cameraSave');await click('#followCue');
    assert.deepEqual(await stance(),backHand);
    await click('#cameraRecall');
    assert.ok(await query(()=>$('followCue').checked));
    assert.deepEqual(await stance(),tracking);
    await click('#followCue');
    assert.match(await query(()=>$('impactPoint').textContent),/左5\.30/);
    await click('#roundTip');
    await ready(()=>preview?.action.tip_crown_mm===9.6&&!!limitNow());
    const rounded=await stance();
    assert.ok(span(base.anchor,rounded.anchor)<1e-6);
    assert.ok(Math.abs(await query(()=>preview.strike.contact_left_mm)-6*26.19375/35.79375)<1e-8);
    assert.match(await query(()=>$('impactPoint').textContent),/左3\.69/);
    await click('#roundTip');
    await ready(()=>!!preview&&!preview.action.tip_crown_mm&&!!limitNow());
    await click('#pivotGrip');
    await ready(()=>!!preview&&!!limitNow());
    const frontHand=await stance();
    assert.ok(Math.abs(span(base.anchor,frontHand.anchor)-4.9)<.001,'bridge should move around the rear hand');
    assert.ok(Math.abs(frontHand.preview.azimuth_deg-start-frontHand.turn)<1e-8);
    await click('#followCue');aligned(await stance());
    await click('#pivotParallel');await ready(()=>!!preview&&!!limitNow());
    const parallel=await stance();
    aligned(parallel);
    assert.ok(Math.abs(span(base.eye,parallel.eye)-6)<1e-6,'parallel english must shift the eye 6 mm');
    await click('#followCue');
    assert.ok(span(base.eye,(await stance()).eye)<1e-6);
    await click('#center');await click('#hand');
    await ready(()=>!!preview&&!!limitNow());
    assert.ok(Math.abs(await angle()-start)<1e-8);
    console.log('PASS: projected bridge and rear hand pivots, camera and preview');
    const mouse=page.mouse;
    await mouse.move(360,377);await mouse.move(610,141);await mouse.click(577,354);
    assert.equal(await angle(),start);
    await mouse.move(440,333);await mouse.down();await mouse.move(540,465,{steps:5});await mouse.up();
    assert.ok(Math.abs(await angle()-start+4.2)<1e-6);
    await page.keyboard.down('Shift');await mouse.down();await mouse.move(640,380);await mouse.up();await page.keyboard.up('Shift');
    const fine=await angle();assert.ok(Math.abs(fine-start+4.6)<1e-6);
    const height=()=>query(()=>RoomArt.options.cueHeight);
    assert.equal(await height(),14,'horizontal and fine drags should keep the camera height');
    assert.equal(await query(()=>RoomArt.options.cueDistance),.92);
    await mouse.move(725,410);await mouse.wheel(0,-130);
    await ready(()=>RoomArt.options.cueDistance<.92);
    const zoomed=await query(()=>RoomArt.options.cueDistance);
    // Start vertically, then move mostly sideways. The drag must stay on height.
    await mouse.down();await mouse.move(727,397);await mouse.move(830,350);await mouse.up();
    assert.ok(Math.abs(await height()-21.2)<1e-6,'vertical left drag should raise the camera');
    assert.equal(await angle(),fine);
    assert.equal(await query(()=>RoomArt.options.cueDistance),zoomed);
    await mouse.down();await mouse.move(830,380);await mouse.up();
    assert.ok(Math.abs(await height()-17.6)<1e-6,'downward left drag should lower the camera');
    await mouse.down({button:'right'});await mouse.move(775,295);await mouse.up({button:'right'});
    assert.ok(Math.abs(await height()-17.6)<1e-6,'right drag must not operate the camera');
    assert.equal(await angle(),fine);
    assert.equal(await query(()=>RoomArt.options.camera),'cue');
    await mouse.dblclick(411,342);assert.equal(await angle(),fine);
    assert.equal(await height(),14);
    assert.equal(await query(()=>RoomArt.options.cueDistance),.92);
    await mouse.move(540,370);await mouse.down();await mouse.move(548,370);
    await mouse.move(570,275);await mouse.up();
    assert.ok(Math.abs(await angle()-fine+1.26)<1e-6,'horizontal lock was lost');
    assert.equal(await height(),14);
    await mouse.down();await mouse.move(570,248);await query(()=>window.dispatchEvent(new Event('blur')));
    const stopped=await height();await mouse.move(570,346);await mouse.up();
    assert.equal(await height(),stopped,'height should stop on blur');
    assert.equal(await query(()=>state.version),initialVersion);
    await query(()=>reset('bridge','practice'));
    await ready(()=>state.preset==='bridge'&&!!preview&&!!limitNow());
    await click('[data-cam="bridge"]');
    const ranges=await query(()=>limitNow().ranges_deg);
    assert.deepEqual(ranges,[[18.3,85]]);
    assert.equal(await query(()=>RoomArt.current.obstruction),'blue');
    assert.equal(await query(()=>RoomArt.options.hand),false);
    assert.equal(await query(()=>$('hand').checked),false);
    assert.equal(await query(()=>RoomArt.bridge),null);
    await click('#hand');
    assert.equal(await query(()=>RoomArt.bridge?.visible),true);
    const pose=await query(()=>RoomArt.bridge);
    await click('#hand');assert.equal(await query(()=>RoomArt.bridge),null);
    await click('#hand');assert.deepEqual(await query(()=>RoomArt.bridge),pose);
    assert.ok(pose.supported>=2&&!pose.fallback);
    const readView=()=>query(()=>{const {centre,dist,eye,fov}=RoomArt.view;return {
      centre:centre.toArray(),eye:eye.toArray(),dist,fov,angle:shot.azimuth_deg,mode:RoomArt.options.camera,
      yaw:RoomArt.options.azimuth,hand:RoomArt.bridge?.visible
    }});
    const norm=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
    for(const cam of ['wide','top','close','follow','side','bridge','club']){
      await click('[data-cam="'+cam+'"]');
      const start=await readView();
      assert.equal(!!start.hand,['close','side','bridge'].includes(cam),cam);
      assert.equal(await query(()=>RoomArt.options.hand),true,'camera must preserve hand preference');
      await mouse.move(475,320);await mouse.down();
      await mouse.move(479,320);
      const first=await readView();
      assert.equal(first.mode,'orbit',cam);
      assert.ok(norm(first.centre,start.centre)<1e-6&&Math.abs(first.dist-start.dist)<1e-6,cam+' focus or lens jumped');
      assert.ok(norm(first.eye,start.eye)<start.dist*.016,cam+' eye discontinuity');
      await mouse.move(560,298);
      const turn=await readView();
      assert.ok(Math.abs(turn.yaw-first.yaw+81*.21)<1e-5);
      await mouse.move(475,320);await mouse.up();
      await mouse.move(610,358);
      const final=await readView();
      assert.ok(norm(final.eye,start.eye)<1e-5&&Math.abs(final.fov-start.fov)<1e-5,cam+' failed round-trip');
      assert.equal(final.angle,start.angle)
    }
    await click('[data-cam="top"]');
    const beforeRight=await readView();
    await mouse.move(475,320);await mouse.down({button:'right'});
    await mouse.move(605,253);await mouse.up({button:'right'});
    assert.deepEqual(await readView(),beforeRight,'right drag must not orbit');
    await mouse.move(475,320);await mouse.down();await mouse.move(488,320);
    await query(()=>window.dispatchEvent(new Event('blur')));
    const blurred=await readView();
    await mouse.move(595,355);await mouse.up();
    assert.deepEqual(await readView(),blurred);
    await click('[data-cam="cue"]');
    assert.ok((await readView()).hand);
    await click('#hand');
    await click('[data-cam="wide"]');
    await click('[data-cam="bridge"]');
    assert.ok(!(await readView()).hand);
    await click('#hand');
    for(const k of ['jump','masse']){
      await page.evaluate(k=>reset(k,'practice'),k);
      await ready(()=>!!limitNow()&&['jump','masse'].includes(state.preset)&&!!RoomArt.bridge);
      assert.equal(await query(()=>state.preset),k);
      const p=await query(()=>RoomArt.bridge);
      assert.ok(p.visible&&p.supported>=2&&p.axial_mm<100&&!p.fallback,k)
    }
    await query(()=>reset('bridge','practice'));
    await ready(()=>state.preset==='bridge'&&!!limitNow());
    await click('#center');
    await ready(()=>limitNow()?.effective_deg===16.2);
    await click('[data-cam="club"]');
    assert.equal(await query(()=>RoomArt.options.camera),'club');
    // A camera outside the room must still see the baize.
    assert.ok(await query(()=>{
      const dst=document.createElement('canvas');dst.width=48;dst.height=32;
      const ctx=dst.getContext('2d');ctx.drawImage(RoomArt.canvas,0,0,48,32);
      const data=ctx.getImageData(0,0,48,32).data;let cloth=0;
      for(let i=0;i<data.length;i+=4)if(data[i+1]>65&&data[i+1]>1.65*data[i])cloth++;
      return cloth>65
    }), 'Club camera must see the table');
    const initial=await query(()=>[state.version,JSON.stringify(state.balls),limitNow().effective_deg]);
    await click('#tableFinish');
    await ready(()=>$('cueDetail').dataset.view==='butt');
    const profile=()=>query(()=>{
      const canvas=$('cueProfile'),g=canvas.getContext('2d');
      return [.045,.4,.65,.956].every(x=>g.getImageData(x*canvas.width,canvas.height/2,1,1).data[3]>180)
    });
    assert.ok(await profile(),'The whole cue is visible beside the close-up');
    await click('#cuePreview .openCue');
    await ready(()=>$('fullCue').dataset.zoom==='3');
    await click('#cueShowroom .magnification button:last-child');
    await ready(()=>$('fullCue').dataset.zoom==='9');
    await click('#cueShowroom .fullClose');
    await ready(()=>!$('cueShowroom')&&$('dialog').open);
    await click('[data-part=end]');
    await ready(()=>$('cueDetail').dataset.view==='end');
    await click('#matchCue');
    assert.equal(await query(()=>RoomArt.options.cueModel),'burl');
    for(const name of ['olive','rose','snake','burl','tulip','macassar','maple','ebony']){
      await click('[data-model="'+name+'"]');
      const size=await query(()=>{
        const model=RoomArt.rack.cue.children[0];
        const tip=model.getObjectByName('Leather tip'),collar=model.getObjectByName('Ferrule');
        const design=RoomArt.rack.designs[RoomArt.options.cueModel];
        if(!model.getObjectByName('Extension socket')||
          !!model.getObjectByName('Joint butt')!==!!design.joint||
          (collar.material.name==='Satin nickel')!==!!design.silver)return [];
        if(collar.material.metalness!==1||tip.material.metalness!==0||
          !tip.material.bumpMap||!tip.material.roughnessMap)return [];
        let max=0,end=0;
        for(const {geometry:g} of model.children){
          const p=g.attributes.position;
          for(let j=0;j<p.count;j++){
            const t=-p.getY(j);
            if(!Number.isFinite(t+p.getX(j)+p.getZ(j)))return [];
            if(t<15.81)max=Math.max(max,Math.hypot(p.getX(j),p.getZ(j)));
            end=Math.max(end,t)
          }
        }
        return [RoomArt.options.cueModel,RoomArt.rack.cue.name,Math.round(max*2000*model.scale.x*100)/100,end*model.scale.y]
      });
      assert.deepEqual(size,[name,name,9.5,1.45]);
    }
    const choose=async (id,value)=>page.selectOption('#'+id,value);
    await choose('cueShaft','birdseye');
    await choose('cueButt','macassar');
    await choose('cueJoint','true');
    await ready(()=>RoomArt.rack.cue.name==='birdseye-macassar-1');
    assert.deepEqual(await query(()=>{
      const m=RoomArt.rack.cue;
      return [m.getObjectByName('Shaft').material.name,m.getObjectByName('Joint shaft').material.name,
        m.getObjectByName('Ferrule').material.name==='Satin nickel',!!m.getObjectByName('Joint butt')]
    }),['birdseye','Satin nickel',false,true]);
    await choose('cueJoint','false');
    await ready(()=>RoomArt.rack.cue.name==='birdseye-macassar-0');
    assert.ok(await query(()=>{
      const m=RoomArt.rack.cue;
      return !m.getObjectByName('Joint butt')&&!m.getObjectByName('Joint shaft')&&
        m.getObjectByName('Shaft').material.name==='birdseye'&&
        JSON.parse(localStorage.getItem('ds-cueParts')).cueJoint===false
    }));
    await click('[data-model="ebony"]');
    await ready(()=>RoomArt.rack.cue.name==='ebony'&&$('cueShaft').value==='ash');
    await click('[data-part="tip"]');
    await ready(()=>document.querySelector('[data-part="tip"]').getAttribute('aria-pressed')==='true');
    assert.ok(await query(()=>{
      const c=$('cueDetail'),ctx=c.getContext('2d');
      const pixels=ctx.getImageData(0,0,c.width,c.height).data;
      let wood=0;
      for(let i=0;i<pixels.length;i+=4)if(pixels[i]>110)wood++;
      return wood>2000
    }));
    await click('[data-part="face"]');
    await ready(()=>{
      const c=$('cueDetail'),ctx=c.getContext('2d');
      const [r,g,b]=ctx.getImageData(c.width/2,c.height/2,1,1).data;
      return b>r+20&&g>r
    });
    const signatures=new Set();
    for(const id of ['theatre','hall','club']){
      await click('[data-venue="'+id+'"]');
      await ready(()=>$('dialog').open&&$('cueDetail').dataset.view==='cloth');
      await click('#close');
      assert.equal(await query(()=>RoomArt.options.venue),id);
      const rendered=await query(()=>{
        const c=document.createElement('canvas');c.width=120;c.height=80;
        const ctx=c.getContext('2d');ctx.drawImage(RoomArt.canvas,0,0,120,80);
        const data=ctx.getImageData(0,0,120,80).data;
        let hash=0,green=0;
        for(let i=0;i<data.length;i+=4){
          if(i<4*120*32)hash=(Math.imul(31,hash)+data[i]+7*data[i+2])|0;
          if(i>4*120*33&&i<4*120*62&&data[i+1]>65&&data[i+1]>data[i]*1.65)green++
        }
        return {hash,green}
      });
      signatures.add(rendered.hash);
      assert.ok(rendered.green>90,id+' camera cuts the table');
      if(id!=='club'){
        // The near plane must not cut through the carpet or through a
        // table corner when a wide shot is reframed for a phone.
        const framing=await query(()=>{
          const a=RoomArt,checks=[];
          const c=document.createElement('canvas');c.width=120;c.height=200;
          const ctx=c.getContext('2d');
          try{
            for(const size of [[640,360],[360,640]]){
              a.resize(size);a.paint({...a.current});
              ctx.drawImage(a.canvas,0,0,120,200);
              const row=ctx.getImageData(0,197,120,1).data;
              const tones=new Set();
              for(let x=0;x<120;x++)tones.add(row[x*4]+row[x*4+1]+row[x*4+2]);
              const field=ctx.getImageData(0,60,120,100).data;
              let left=120,right=0;
              for(let i=0;i<field.length;i+=4){
                if(field[i+1]<75||field[i+1]<field[i]*2||field[i+1]<field[i+2]*1.28)continue;
                const x=i/4%120;left=Math.min(x,left);right=Math.max(x,right)
              }
              checks.push({tones:tones.size,span:right-left,portrait:size[0]<size[1],left,right})
            }
          }finally{a.resize(null);a.paint({...a.current})}
          return checks
        });
        for(const check of framing){
          assert.ok(check.tones>6&&check.span>30,id+JSON.stringify(check));
          if(check.portrait)assert.ok(check.left>0&&check.right<119,id+JSON.stringify(check))
        }
        for(const view of ['house','reverse']){
          await click('#tableFinish');
          await click('[data-detail="'+view+'"]');
          assert.ok(await query(()=>RoomArt.options.camera==='orbit'&&RoomArt.view.dist>5&&!$('dialog').open))
        }
        await click('[data-cam="club"]')
      }
      assert.deepEqual(await query(()=>[state.version,JSON.stringify(state.balls),limitNow().effective_deg]),initial);
      await click('#tableFinish')
    }
    assert.equal(signatures.size,3,'the club camera must show distinct rooms');
    // Inspect the actual table, not a separate equipment preview. The
    // openings must be clear at the centres supplied by the engine.
    for(const key of ['corner','centre','net','slide']){
      await click('[data-detail="'+key+'"]');
      await ready(()=>!$('dialog').open&&RoomArt.options.camera==='orbit');
      const framing=await query(async()=>{
        const {canvas,options,view}=RoomArt;
        const {Vector3,PerspectiveCamera}=await import('/vendor/three.js');
        const table=await (await fetch('/api/table')).json();
        const {width:w,height:h}=canvas;
        const cam=new PerspectiveCamera(view.fov,w/h,.003,30);
        cam.position.copy(view.eye);cam.lookAt(view.centre);cam.updateMatrixWorld();
        const hole=table.pockets.find(([z,x])=>z>0&&(options.target[1]>2?x>0:x===0));
        const p=new Vector3(hole[1],0,hole[0]).project(cam);
        const c=document.createElement('canvas');c.width=16;c.height=16;
        const context=c.getContext('2d');
        context.drawImage(canvas,(1+p.x)*w/2-8,(1-p.y)*h/2-8,16,16,0,0,16,16);
        const pixels=context.getImageData(0,0,16,16).data;
        let cloth=0;
        for(let i=0;i<pixels.length;i+=4)if(pixels[i+1]>1.5*pixels[i]&&pixels[i+1]>55)cloth++;
        return {above:view.centre.y>0,visible:Math.abs(p.x)<.91&&Math.abs(p.y)<.91,cloth}
      });
      if(key==='slide'||key==='net')assert.ok(!framing.above);
      else assert.ok(framing.above&&framing.visible&&framing.cloth<40,key+' pocket '+JSON.stringify(framing));
      assert.deepEqual(await query(()=>[state.version,JSON.stringify(state.balls),limitNow().effective_deg]),initial);
      await click('#tableFinish')
    }
    assert.equal(await query(()=>RoomArt.options.baize),'classic');
    // Selecting tone and wear is independent of the dots, the cue model
    // and the position. Both choices can be made in one open dialog.
    const previousBall=await query(()=>[RoomArt.options.dots,RoomArt.options.cueModel,RoomArt.color('cue')]);
    await click('[data-tone="cream"]');await click('[data-wear="used"]');
    assert.deepEqual(await query(()=>[RoomArt.options.cueTone,RoomArt.options.cueWear,
      localStorage.getItem('ds-cueTone'),localStorage.getItem('ds-cueWear')]),['cream','used','cream','used']);
    assert.notEqual(await query(()=>RoomArt.color('cue')),previousBall[2]);
    await click('[data-tone="ivory"]');await click('[data-wear="new"]');
    assert.deepEqual(await query(()=>[RoomArt.options.dots,RoomArt.options.cueModel,RoomArt.color('cue')]),previousBall);
    const samples=new Set();
    for(const fabric of ['tournament','emerald','vivid','pine','meadow','brushed','teal','classic']){
      await click('[data-baize="'+fabric+'"]');
      assert.equal(await query(()=>RoomArt.options.baize),fabric);
      assert.equal(await query(()=>localStorage.getItem('ds-baize')),fabric);
      assert.equal(await query(()=>RoomArt.options.finish),'walnut');
      await ready(()=>$('dialog').open&&$('cueDetail').dataset.cloth===RoomArt.options.baize);
      samples.add(await query(()=>{
        const c=$('cueDetail'),g=c.getContext('2d');
        return [...g.getImageData(c.width*.3,c.height*.88,3,3).data].join(',')
      }));
    }
    assert.equal(samples.size,8,'All eight rendered cloth samples must be distinct');
    await click('[data-finish="graphite"]');
    await click('[data-detail="handle"]');
    await ready(()=>!$('dialog').open&&RoomArt.options.camera==='orbit');
    const distance=await query(()=>RoomArt.options.distance);
    await click('#tableFinish');await click('[data-detail="stick"]');
    assert.ok(await query(()=>RoomArt.options.distance)>distance);
    assert.equal(await query(()=>RoomArt.options.baize),'classic');
    assert.equal(await query(()=>RoomArt.options.finish),'graphite');
    assert.deepEqual(await query(()=>[state.version,JSON.stringify(state.balls),limitNow().effective_deg]),initial);
    await click('[data-cam="bridge"]');
    await query(()=>reset('rail','practice'));
    await ready(()=>state.preset==='rail'&&!!preview&&!!limitNow());
    assert.ok(await query(()=>RoomArt.bridge?.visible&&RoomArt.bridge.deck&&RoomArt.bridge.supported>=2));
    assert.equal(await query(()=>preview.action.elevation_deg),29.9);
    assert.equal(await query(()=>RoomArt.current.shot.elevation_deg),29.9);
    await click('#guide');await click('#center');
    await ready(()=>limitNow()?.effective_deg===23.4);
    await query(()=>change(()=>shot.azimuth_deg=180));
    await ready(()=>limitNow()?.effective_deg===4.2);
    assert.equal(await query(()=>limitNow().ball),'red1');
    await query(()=>change(()=>shot.azimuth_deg=150));
    await ready(()=>limitNow()?.effective_deg===1.5);
    assert.equal(await query(()=>document.querySelector('#elevation').value),'1.5');
    // The timeline, real post-pot frame, selected camera and parked state
    // use the same pocket, even after the last on-table physics tick.
    await query(()=>reset('cut','practice'));
    await ready(()=>state.preset==='cut'&&!blocked()&&!!limitNow());
    await query(()=>change(()=>Object.assign(shot,{drive:.971,azimuth_deg:0,left_mm:0,up_mm:0,elevation_deg:0})));
    await ready(()=>!blocked()&&!!limitNow());
    await click('#shoot');
    await ready(()=>!!playing);
    const at=await query(()=>{
      const pot=playing.events.find(e=>e.kind==='pot');
      $('timeline').value=pot.ms+96;$('timeline').oninput();
      return [pot.pocket,playing.duration,RoomArt.duration(playing),+$('timeline').max]
    });
    assert.equal(at[0],'RM');assert.ok(at[2]>at[1]);assert.equal(at[3],at[2]);
    await click('#export');await ready(()=>$('dialog').open&&!!$('filmOut'));
    assert.equal(await query(()=>Math.round(+$('filmOut').value*1000)),at[2]);
    assert.ok(await query(()=>$('filmAudio').checked));
    console.log('PASS: decoded slow-motion export with freeze and pan',await query(exportAudioCheck));
    await click('#close');
    await click('#tableFinish');await click('[data-detail="slide"]');
    await ready(()=>RoomArt.options.targetY<0&&paused);
    assert.ok(await query(()=>RoomArt.returnFrame.poses.red1[1]<-.065&&Math.hypot(...RoomArt.returnFrame.nets.RM)>.001));
    const rest=await query(()=>{
      $('timeline').value=$('timeline').max;$('timeline').oninput();
      return RoomArt.returnFrame.poses.red1.slice(0,3)
    });
    assert.ok(rest[0]>.25&&rest[1]<-.19);
    await click('#skip');
    await ready(()=>!playing&&state.caught?.length===1);
    assert.deepEqual(await query(()=>RoomArt.returnFrame.poses.red1.slice(0,3)),rest);
    // Right click still removes a ball in the editor. A drag returning to the
    // same pixel is not a click, even when contextmenu fires on pointerdown.
    await query(()=>reset('cut','practice'));await click('[data-cam="top"]');await click('#edit');
    await ready(()=>edit&&state.preset==='cut'&&!blocked());
    const red=await query(()=>{
      const box=RoomArt.canvas.getBoundingClientRect();
      for(let y=Math.ceil(box.top);y<box.bottom;y+=4)for(let x=Math.ceil(box.left);x<box.right;x+=4){
        const p=RoomArt.coords({clientX:x,clientY:y}),r=state.balls.red1;
        if(Math.hypot(p[0]-r[0],p[1]-r[1])<.02)return {x,y}
      }
    });
    assert.ok(red,'red must be visible in top view');
    await mouse.move(red.x,red.y);await mouse.down({button:'right'});
    await mouse.move(red.x+45,red.y);await mouse.move(red.x,red.y);await mouse.up({button:'right'});
    assert.ok(await query(()=>!!state.balls.red1&&!busy&&RoomArt.options.camera==='top'));
    await mouse.click(red.x,red.y,{button:'right'});
    await ready(()=>!state.balls.red1&&!busy);await click('#aim');
    await query(()=>reset('line','match',null,'precise'));
    const beforeTrial=await query(()=>JSON.stringify(state));
    await desk('review');
    await click('#inspect');
    await ready(()=>!!document.querySelector('[data-route]'));
    assert.equal(await query(()=>$('verdict').querySelectorAll('li').length),3);
    await click('[data-route="0"]');
    await ready(()=>!!preview&&preview.first==='red15');
    assert.equal(await query(()=>JSON.stringify(state)),beforeTrial,'aiming must not commit a shot');
    await click('#morePlan');
    assert.ok(await query(()=>$('dialog').open&&$('content').textContent.includes('预计球路')));
    await click('#close');
    await click('#collapse');
    assert.equal(await query(()=>$('desk').dataset.view),'play');
    await query(()=>reset('rack','match',0,'standard'));
    await click('#stop');
    await desk('review');
    assert.ok(await query(()=>cpuPaused&&!document.querySelector('[data-route]')));
    await click('#stop');
    await ready(()=>!!playing?.plan?.strategy);
    assert.ok(await query(()=>$('verdict').textContent.includes('本杆决策')));
    await click('#skip');
    assert.ok(await query(()=>state.turn===1&&state.shots===1&&$('verdict').textContent.includes('上次 AI 决策')));
    await query(()=>reset('rail','practice'));
    // Let the reset finish resolving its clearance before navigating away.
    await ready(()=>state.preset==='rail'&&!polling&&!blocked()&&!!limitNow()&&(!$('guide').checked||!!preview));
    const shared=await query(()=>[state.version,state.balls,limitNow().effective_deg]);
    // Observe the first read on the new page separately from rendering the
    // 2D controls. A slow transport must not consume the UI readiness budget.
    const [firstRead]=await Promise.all([
      page.waitForResponse(r=>r.url()===url+'/api/state',{timeout:90000}),
      page.goto(url+'/flat',{timeout:90000})
    ]);
    assert.equal(firstRead.status(),200);
    assert.equal((await firstRead.json()).state.version,shared[0]);
    await ready(()=>typeof state!=='undefined'&&state?.preset==='rail'&&!!limitNow());
    await ready(()=>typeof recorded!=='undefined'&&!!recorded);
    assert.deepEqual(await query(()=>[state.version,state.balls,limitNow().effective_deg]),shared);
    await click('#guide');
    assert.equal(await query(()=>limitNow().effective_deg),29.9);
    await query(()=>reset('bridge','practice'));
    await ready(()=>state.preset==='bridge'&&!!limitNow());
    assert.deepEqual(await query(()=>limitNow().ranges_deg),ranges);
    await click('#shoot');await ready(()=>!!playing||!!last);
    assert.equal(await query(()=>last.action.elevation_deg),18.3);
    await click('#skip');
    if(process.platform==='darwin'){
      await ready(()=>!blocked()&&state.can_undo);
      await page.keyboard.press('Meta+z');
      await ready(()=>state.shots===0&&state.can_redo);
      await page.keyboard.press('Meta+Shift+z');
      await ready(()=>state.shots===1&&state.can_undo);
    }
    await query(()=>reset('cut','match',null,'master'));
    await desk('review');
    await click('#inspect');
    await ready(()=>!!document.querySelector('[data-route]'));
    await click('[data-route="0"]');
    await ready(()=>!!preview&&$('pace').textContent.includes('m/s'));
    assert.equal(await query(()=>state.shots),0);
    await query(()=>reset('practice','practice'));
    assert.ok(await query(()=>!document.querySelector('[data-route]')&&$('morePlan').hidden));
    assert.deepEqual(problems,[]);
    console.log('PASS: stable aim, fine drag, free hover, zoom, height, reset, 3D + 2D clearance and shot.')
  }finally{host.stdin.end();if(browser)await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
