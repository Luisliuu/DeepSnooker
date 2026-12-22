// Small DOM/Canvas doubles exercise the real startup scripts without a network or browser.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=process.argv[2]||path.join(__dirname,'..','room');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const noop=()=>{};
const state={version:1,preset:'practice',mode:'practice',cloth:'standard',shots:0,turn:0,on:'any',
  balls:{cue:[.45,1.6],red1:[1,1.6]},scores:[0,0],best:0,break_score:0};
async function start(opts={}){
  const metrics={frames:0,rounded:0,arcs:0,errors:[]};
  const gradient=()=>({addColorStop:noop});
  function canvas(){
    if(opts.noCanvas)return null;
    return new Proxy({
      getTransform:()=>({a:1}),drawImage(){if(opts.paintError)throw new Error('paint blocked');metrics.frames++},
      roundRect:opts.legacy?undefined:()=>metrics.rounded++,arcTo(){metrics.arcs++},
      createRadialGradient:gradient,createLinearGradient:gradient,
      getImageData(){
        if(opts.privacy)throw new Error('Pixel reads are blocked');
        return {data:new Uint8ClampedArray(8)}
      }
    },{get:(target,key)=>key in target?target[key]:noop});
  }
  function element(){
    return {clientWidth:900,style:{setProperty:noop},classList:{toggle:noop,remove:noop},hidden:true,open:false,
      textContent:'',insertAdjacentHTML:noop,removeAttribute:noop,setAttribute:noop,addEventListener:noop,
      getContext:canvas,showModal(){this.open=true},querySelectorAll:()=>[]};
  }
  const el=Object.fromEntries([...(read('index.html')+read('pivot.js')).matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],element()]));
  const context=vm.createContext({document:{getElementById:id=>el[id],querySelectorAll:()=>[],
      createElement:element,addEventListener:noop},window:{devicePixelRatio:1,addEventListener:noop},
    location:{protocol:'http:',host:'127.0.0.1:8765'},ResizeObserver:class{observe(){}},
    setInterval:noop,setTimeout:noop,clearTimeout:noop,clearInterval:noop,cancelAnimationFrame:noop,
    console:{warn:noop,error:(...args)=>metrics.errors.push(args.join(' '))},
    async fetch(url){
      if(url==='/api/clearance')return {ok:true,status:200,json:async()=>({allowed:true,ranges_deg:[[0,85]]})};
      assert.ok(url.startsWith('/api/state'));
      if(opts.offline)throw new Error('offline');
      if(opts.blocked)return {status:403,ok:false,json:async()=>{throw new Error('no body')}};
      return {status:url.includes('?since=')?204:200,ok:true,json:async()=>({state,last:null})};
    }});
  if(opts.legacy)vm.runInContext('Array.prototype.at=undefined',context);
  for(const name of ['pivot.js','client.js','board.js','table.js','desk.js','room.js'])vm.runInContext(read(name),context,{filename:name});
  await new Promise(resolve=>setImmediate(resolve));
  return {el,metrics,shot:()=>vm.runInContext('({...shot})',context),showLine:()=>vm.runInContext(`
    lastPlan={level:'precise',position_model:'position_v1',strategy:'attack',decisions:[],
      sequence:[{target:'red15',pocket:'LT',action:{drive:1},cue:[.68,3.10]}],alternatives:[],
      reason:'test',context:{lead:0,remaining:147}};
    $('analysis').onclick()`,context),showMaster:()=>vm.runInContext(`
    lastPlan={model:'pot_v1',strategy:'attack',decisions:[],alternatives:[],
      reason:'test',context:{lead:0,remaining:7}};
    $('analysis').onclick()`,context),poll:()=>vm.runInContext('poll()',context)};
}
(async()=>{
  // Headers can arrive before the body stream is aborted. Keep non-2xx
  // responses and malformed JSON distinct from transport interruptions.
  for(const [status,error] of [[200,new DOMException('timeout','AbortError')],
      [200,new TypeError('stream closed')],[200,new SyntaxError('bad JSON')],
      [410,new TypeError('stream closed')]]){
    const calls=[];
    const client=vm.runInNewContext(read('client.js')+'\nSnookerClient',{
      document:{},async fetch(url,options){
        calls.push([url,options.method||'GET']);
        return {status,ok:status===200,json:async()=>{throw error}};
      }
    });
    const interrupted=status===200&&error.name!=='SyntaxError';
    const check=e=>interrupted ? e===error : e.status===status;
    await assert.rejects(client.request('state'),check);
    await assert.rejects(client.request('step',{version:1}),check);
    assert.deepEqual(calls,[['/api/state','GET'],['/api/step','POST']]);
  }
  for(const opts of [{},{legacy:true},{privacy:true}]){
    const {el,metrics}=await start(opts);
    console.log(JSON.stringify(opts),el.status.textContent,'frames',metrics.frames);
    assert.ok(metrics.frames>0);
    assert.equal(el.shoot.disabled,false);
    assert.equal(el.problem.hidden,true);
    if(opts.legacy)assert.ok(metrics.arcs>0);
  }
  {
    const {frame,contact,sight}=vm.runInNewContext(read('pivot.js')+'\nCuePivot',{});
    const radius=26.19375;
    // Independently project the 3D point on the line of sphere centres
    // onto a stationary camera plane, including raised and mirrored strokes.
    for(const mode of ['parallel','bridge','grip'])for(const crown of [0,9.6]){
      for(const x of [-12,0,12])for(const y of [-5,0,5])for(const elevation of [0,10,85]){
        const shot={left_mm:x,up_mm:y,elevation_deg:elevation,tip_crown_mm:crown};
        const pivot=frame({mode,bridge:220,grip:1200},x);
        const hit=contact(shot,pivot);
        const a=(pivot?.turnDeg||0)*Math.PI/180,e=elevation*Math.PI/180;
        const c=Math.cos(a),s=Math.sin(a),C=Math.cos(e),S=Math.sin(e);
        const d=Math.sqrt((radius+crown)**2-x*x-y*y);
        const axes=[[s*C,c*C,-S],[c,-s,0],[s*S,c*S,C]];
        const p=axes[0].map((v,i)=>(-d*v+x*axes[1][i]+y*axes[2][i])*radius/(radius+crown));
        assert.ok(Math.abs(Math.hypot(...p)-radius)<1e-9);
        assert.ok(Math.abs(p[0]-hit.left)<1e-9);
        assert.ok(Math.abs(p[1]*S+p[2]*C-hit.up)<1e-9);
        assert.ok(Math.abs(p[2]-hit.height)<1e-9);
        for(const base of [0,90,215,359]){
          const yaw=(base+(pivot?.turnDeg||0)+360)%360;
          const pose=Object.freeze({...shot,azimuth_deg:yaw});
          const fixed=sight(pose,pivot,false),tracking=sight(pose,pivot,true);
          assert.ok(Math.abs((fixed.azimuth_deg-base+540)%360-180)<1e-9);
          assert.deepEqual([fixed.dx,fixed.dy,fixed.dz],[0,0,0]);
          assert.equal(tracking.azimuth_deg,yaw);
          // Resolve the camera shift in the actual cue's three axes.
          const aim=yaw*Math.PI/180,{dx,dy,dz}=tracking;
          const forward=dx*Math.cos(aim)+dy*Math.sin(aim);
          assert.ok(Math.abs((dy*Math.cos(aim)-dx*Math.sin(aim))*1000-x)<1e-9);
          assert.ok(Math.abs((forward*S+dz*C)*1000-y)<1e-9);
          assert.ok(Math.abs(forward*C-dz*S)<1e-12);
        }
      }
    }
  }
  {
    const {el,shot}=await start();
    const edit=(id,value)=>{
      const node=el[id];node.valueAsNumber=value;
      (node.oninput||node.onchange)()
    };
    const turn=(x,d)=>Math.asin(x/d)*180/Math.PI;
    function check(angle,left,up=0){
      const s=shot();
      assert.ok(Math.abs((s.azimuth_deg-angle+540)%360-180)<1e-9,JSON.stringify({s,angle}));
      assert.ok(s.left_mm===left&&s.up_mm===up);
      assert.equal(s.drive,1.178);
      assert.equal(s.elevation_deg,1.5);
      assert.ok(!('pivot' in s));
    }
    edit('angle',359);
    edit('side',6);check(359,6);
    el.pivotBridge.onclick();check(359+turn(6,220),6);
    assert.match(el.handMotion.textContent,/后手右移26.7/);
    assert.match(el.impactPoint.textContent,/左5\.30/);
    el.roundTip.checked=true;el.roundTip.onchange();check(359+turn(6,220),6);
    assert.equal(shot().tip_crown_mm,9.6);
    assert.match(el.impactPoint.textContent,/左3\.69/);
    el.roundTip.checked=false;el.roundTip.onchange();
    assert.ok(!('tip_crown_mm' in shot()));
    edit('pivotDistance',180);check(359+turn(6,180),6);
    edit('handSlide',-6);check(359+turn(-6,180),-6);
    el.pivotGrip.onclick();check(359+turn(-6,1200),-6);
    assert.match(el.handMotion.textContent,/手架右移/);
    edit('handSlide',-6);check(359+turn(6,1200),6);
    edit('up',12);check(359+turn(5,1200),5,12);
    assert.equal(+el.handSlide.max,5);
    for(let i=0;i<100;i++)edit('handSlide',i%2?5:-5);
    el.pivotBridge.onclick();check(359+turn(-5,180),-5,12);
    el.center.onclick();check(359,0);
    edit('handSlide',5);edit('angle',33);check(33,5);
    el.pivotParallel.onclick();check(33-turn(5,180),5);
    el.pivotBridge.onclick();el.neutral.onclick();check(33-turn(5,180),0);
    console.log('Both pivots, hand direction, wrap, tip limits, re-aim and centring passed.');
  }
  assert.ok(read('index.html').includes('value="master"'));
  const master=await start({});
  master.showMaster();
  assert.ok(master.el.dialog.open);
  assert.match(master.el.content.innerHTML,/大师.*13/);
  assert.ok(read('index.html').includes('value="century"'));
  assert.ok(read('index.html').includes('value="precise"'));
  const line=await start({});
  line.showLine();
  assert.match(line.el.content.innerHTML,/精控连杆.*预计球路.*红球 15.*0.68/);
  const opts={offline:true};
  const app=await start(opts);
  assert.match(app.el.status.textContent,/重连/);
  assert.equal(app.el.shoot.disabled,true);
  opts.offline=false;
  await app.poll();
  assert.equal(app.el.shoot.disabled,false);
  assert.ok(app.metrics.frames>0);
  const denied=await start({blocked:true});
  assert.match(denied.el.problemDetail.textContent,/403/);
  for(const options of [{noCanvas:true},{paintError:true}]){
    const missing=await start(options);
    await missing.poll();
    assert.match(missing.el.status.textContent,/绘制/);
    assert.equal(missing.el.problem.hidden,false);
    assert.equal(missing.el.shoot.disabled,true);
  }
  console.log('Rendering, blocked requests, disconnect and recovery passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
