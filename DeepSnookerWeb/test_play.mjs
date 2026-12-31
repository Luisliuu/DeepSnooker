// Pure, deterministic input and display tests. No running server required.
import assert from 'node:assert/strict';
import {impacts,sample} from '../DeepSnookerStudio/studio/play/sound.js';
import {cueColour} from '../DeepSnookerStudio/studio/resin.js';
import {designs,shafts,butts,cloths,cueParts,configureCue} from '../DeepSnookerStudio/studio/catalogue.js';

import {blend,delta,rear,cueLevel,planCamera,during,followThrough,inspect,walk,pocketView,fixedView,position} from './play/camera.js';
import {aim,pose,tipAt,angleAt,backswing,bearing,guide,power,travel,pullDistance,feedback,drawDistance} from './play/stroke.js';

import {drills,practiceRequest,retryRequest,nominations,computer,playing,matchPrompt,initialAim} from './play/game.js';
import {available,fits} from './play/editor.js';
import {aimingDrag,isAimTap,powerDrag,slideStroke,spinDrag,spinPreset} from './play/input.js';

import {spread,simulated,previewQueue} from './play/guides.js';
import {aimingEngine} from './play/prediction.js';
import {mixCue,liveCue} from './play/live.js';
import {parseBulletin} from './play/bulletin.js';

// Check the keypad convention, sign of side spin and the physical tip limit.
{
  for(let n=1;n<=9;n++){
    const p=spinPreset('Digit'+n,10);
    assert.deepEqual(p,spinPreset('Numpad'+n,10));
    assert.equal(Math.sign(p.left_mm),1-(n-1)%3);
    assert.equal(Math.sign(p.up_mm),Math.floor((n-1)/3)-1);
    const strong=spinPreset('Digit'+n,10,true);
    assert.ok(Math.abs(Math.hypot(strong.left_mm,strong.up_mm)-(n===5?0:8.2))<1e-7);
    assert.ok(Math.abs(Math.hypot(p.left_mm,p.up_mm)-(n===5?0:5.5))<1e-7);
  }
  assert.equal(spinPreset('Digit0',10),null);
  const t={left_mm:2,up_mm:-1};
  assert.deepEqual(spinDrag(t,2,3,10,100),t);
  const edge=spinDrag(t,250,-100,10,100);
  assert.ok(edge.left_mm<0&&edge.up_mm>0&&Math.hypot(edge.left_mm,edge.up_mm)<=10);
}

// With the free pitch gesture disabled, even a steep diagonal turns the cue.
{
  const drag=aimingDrag({spatial:true,touch:false,allowPitch:false,width:1280});
  assert.equal(Math.abs(drag(0,52).degrees),0);
  assert.ok(drag(40,58).degrees<0);
  const stroke=points=>{
    const move=slideStroke(200,1500);
    return points.map(([y,t])=>move(y,t)).at(-1);
  };
  const slow=stroke([[0,0],[90,120],[50,200],[0,300]]);
  const fast=stroke([[0,0],[90,120],[50,160],[-30,240]]);
  assert.equal(slow.strength,1/3);
  assert.equal(fast.strength,2/3);
  assert.equal(fast.peak,.45);
  assert.equal(stroke([[80,0],[40,40],[-5,85]]).strength,fast.strength);
  assert.equal(stroke([[90,0],[-20,40]]).strength,1);
  assert.equal(stroke([[80,0],[80,120],[40,160],[40,162],[0,202]]).strength,63/65/1.5);
  assert.equal(stroke([[90,0],[90,90],[-10,190]]).strength,2/3);
  assert.equal(stroke([[14,3],[-30,34]]).strength,undefined);
  assert.equal(stroke([[40,3],[-30,344]]).strength,undefined);
  assert.equal(stroke([[80,0],[-20,70],[-50,80]]),null);
}

{
  const item={id:'n1',zh:'约球',en:'Match',until:9000};
  const feed=o=>'<script type="application/json" id="ds-bulletin">'+JSON.stringify(o)+'</script>';
  assert.deepEqual(parseBulletin(feed(item),8000),item);
  assert.equal(parseBulletin(feed(item),9000),null);
  for(const invalid of [{id:' '},{zh:15},{en:''},{until:'9000'},{en:'a'.repeat(361)}]){
    assert.equal(parseBulletin(feed({...item,...invalid}),8000),null);
  }
  for(const prefix of ['',feed(item).slice(0,-4),feed(item).replace('{','?')]){
    assert.equal(parseBulletin(prefix,8000),null);
  }
}

// Crossing north must take the 2° arc with continuous elevation, spin and pull.
const nearNorth={shot:pose(359),offset:10};
const pastNorth={shot:pose(1,{left_mm:2,up_mm:-4,elevation_deg:8.5}),offset:80};
assert.deepEqual(mixCue(nearNorth,pastNorth,.5),{shot:pose(0,{left_mm:1,up_mm:-2,elevation_deg:5}),offset:45});
assert.equal(mixCue(pastNorth,nearNorth,.25).shot.azimuth_deg,.5);

// Simulate a busy compositor that never grants an animation frame.
{
  const globals={matchMedia:()=>({matches:false}),requestAnimationFrame:()=>1,
    cancelAnimationFrame:()=>{},document:{hidden:false}};
  const saved=Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis,globals);
  const observed=[];
  const link=liveCue(()=>{},()=>observed.push(link.pose.offset));
  link.reset({version:3,seq:0});
  link.accept([5,[1,0,0,3,45]],nearNorth);
  link.accept([7,[4,0,0,3,28]],nearNorth);
  link.accept([6,[2,0,0,3,88]],nearNorth);
  await new Promise(resolve=>setTimeout(resolve,185));
  assert.equal(observed.at(-1),28);
  assert.equal(link.cursor,7);
  assert.equal(observed.length,3);
  link.stop();
  for(const key of Object.keys(globals)){
    if(saved[key])Object.defineProperty(globalThis,key,saved[key]);
    else delete globalThis[key];
  }
}

// Even if two requests stall, only the newest unsent pose should survive.
{
  const packets=[],ack=[];
  const cancel=globalThis.cancelAnimationFrame;
  globalThis.cancelAnimationFrame=()=>{};
  const link=liveCue(packet=>{
    packets.push(packet);
    return new Promise(resolve=>ack.push(resolve));
  },()=>{});
  link.reset({version:7,seq:15});
  link.offer(pose(10),0);
  link.offer(pose(15),2);
  await new Promise(resolve=>setTimeout(resolve,120));
  link.offer(pose(20),10);
  link.offer(pose(25),22);
  assert.deepEqual(packets.map(p=>p.seq),[16,17]);
  ack[1]();
  await new Promise(resolve=>setTimeout(resolve,120));
  assert.deepEqual(packets.map(p=>p.cue[0]),[10,15,25]);
  assert.equal(packets[2].cue[4],22);
  link.stop();
  ack[0]({busy:true});ack[2]();
  if(cancel)globalThis.cancelAnimationFrame=cancel;
  else delete globalThis.cancelAnimationFrame;
}

assert.equal(Object.keys(cloths).length,8);
assert.deepEqual(Object.keys(butts),Object.keys(designs));
const builds=new Set(),originals=new Set();
for(const cueShaft in shafts)for(const cueButt in butts)for(const cueJoint of [true,false]){
  const opt={cueModel:'olive'};
  configureCue(opt,{cueJoint});configureCue(opt,{cueShaft});configureCue(opt,{cueButt});
  const {shaft,butt,joint,key,preset}=cueParts(opt);
  assert.deepEqual([shaft,butt,joint],[cueShaft,cueButt,cueJoint]);
  builds.add(key);
  if(preset)originals.add(preset);
  configureCue(opt,{cueModel:cueButt});
  assert.deepEqual(cueParts(opt),cueParts(cueButt));
  configureCue(opt,{cueModel:'olive',cueShaft,cueJoint:false});
  assert.equal(cueParts(opt).joint,false);
  assert.equal(cueParts(opt).shaft,cueShaft)
}
assert.equal(builds.size,96);assert.equal(originals.size,8);
assert.deepEqual(cueParts({cueModel:'constructor',cueJoint:'false',cueShaft:'__proto__'}),cueParts('ebony'));

const finishes=['white','ivory','cream'].flatMap(cueTone=>
  ['new','used'].map(cueWear=>cueColour({cueTone,cueWear})));
assert.equal(new Set(finishes).size,6);
assert.equal(cueColour(),cueColour({cueTone:'ivory',cueWear:'new'}));
assert.equal(cueColour({cueTone:'unknown',cueWear:'unknown'}),cueColour());
assert.ok(parseInt(finishes[0].slice(-2),16)>parseInt(finishes[4].slice(-2),16));

// A queued pointerup retains its original timestamp even on a slow frame.
for(const [spatial,limit] of [[true,320],[false,480]]){
  const tap={kind:'aim',started:1000},up={timeStamp:1030};
  assert.ok(isAimTap(tap,up,spatial));
  assert.ok(isAimTap(tap,{timeStamp:1000+limit},spatial));
  assert.ok(!isAimTap(tap,{timeStamp:1001+limit},spatial));
  assert.ok(!isAimTap({...tap,moved:true},up,spatial));
  assert.ok(!isAimTap({...tap,inspecting:true},up,spatial));
  assert.ok(!isAimTap({...tap,kind:'wheel'},up,spatial));
}

// A slow nudge, a long sweep, Shift mid-drag and a pitch-only drag.
for(const spatial of [true,false])for(const touch of [true,false]){
  const start=()=>aimingDrag({spatial,touch,width:touch?390:1440});
  const a=start();
  assert.equal(a(2,1),null);
  const p=a(21,0).degrees;
  assert.ok(p<0,'right drag turns clockwise in either camera');
  assert.ok(Math.abs(p)<Math.abs(a(42,0).degrees));
  assert.ok(Math.abs(a(42,0,true).degrees)<1e-12);
  assert.ok(Math.abs(a(52,0,true).degrees+(spatial ? .03:.06))<1e-12);
  for(const sign of [-1,1]){
    const dial=aimingDrag({spatial,touch,dial:true,width:800});
    assert.equal(Math.sign(dial(20*sign,0).degrees),-sign);
  }
  assert.ok(Math.abs(a(52,0,false).degrees)<1e-12);
  const smooth=start();
  let sum=0;
  for(let i=0;i<=160;i++)sum+=smooth(i,0)?.degrees??0;
  assert.ok(Math.abs(sum-start()(160,0).degrees)<1e-9);
  assert.ok(Math.abs(sum+smooth(0,0).degrees)<1e-9);
  if(spatial){
    const eye=start();
    assert.ok(eye(1,-16).pitch>0);
    assert.equal(eye(50,-16).pitch,eye(1,-16).pitch);
    assert.equal(Math.abs(eye(12,0).pitch),0);
  }
  for(const span of [59,122,320]){
    const rail={touch,span,top:61,amount:0,handle:38};
    const tap=powerDrag({...rail,start:61+.25*span});
    assert.equal(tap.kind,'set');
    assert.equal(tap.value(0,0),.25);
    const held=powerDrag({...rail,start:61+span*.38+4,amount:.38});
    assert.equal(held.kind,'set');
    assert.equal(held.value(0,0),.38);
    assert.equal(held.value(64,12),null);
    const pull=powerDrag({...rail,start:61});
    assert.equal(pull.kind,'pull');
    assert.equal(pull.value(0,2),0);
    assert.equal(pull.value(0,span),1);
    assert.equal(pull.value(0,-5),0);
  }
}

// Reference lie for geometry, camera and sound tests only.
const layout = {
  cue:[.415,1.445], red1:[.99,1.585],
  yellow:[1.1854,.737], green:[.5926,.737], brown:[.889,.737],
  blue:[.889,1.7845], pink:[.889,2.67675], black:[.889,3.245]
};
const zone = {center:[1.205,1.64], radius:.13};
const table={width:1.778,length:3.569,radius:.02619375};
assert.deepEqual(Object.keys(drills),['practice','longpot','lineup','pink_t','around_black','cushions']);
for(const key of ['solo','draw','rail','line','pack','freeball','bridge','masse','jump']){
  assert.throws(()=>practiceRequest(key));
}
assert.throws(()=>practiceRequest('middle'));
for(const key of Object.keys(drills)){
  const request=practiceRequest(key);
  assert.equal(request.preset,key);
  assert.deepEqual(retryRequest(request),request);
}
assert.deepEqual(retryRequest({mode:'practice',setup:layout}).balls,layout);
assert.throws(()=>retryRequest({mode:'match'}));
assert.equal(available(layout,'red'),'red2');
assert.equal(available(layout,'blue'),null);
assert.ok(fits(table,layout,'red1',[1,2]));
assert.ok(!fits(table,layout,'red1',layout.blue));
assert.ok(!fits(table,layout,'red1',[0,1]));
const match={turn:1,cpu:0,mode:'match',balls:layout,on:'red',free_ball:true};
assert.ok(playing(match));
assert.ok(!playing({...match,pending:{}}));
assert.ok(!playing({...match,done:true}));
assert.ok(!playing({...match,tie_choice:true}));
assert.ok(computer({...match,turn:0}));
assert.ok(!computer({...match,turn:0,done:true}));
assert.match(matchPrompt(match),/自由球/);
assert.equal(nominations(match).length,6);
assert.equal(initialAim({...match,on:'black',free_ball:false},table),bearing(layout.cue,layout.black));
assert.equal(aim({cue:layout.cue,red2:[.2,.2]}),bearing(layout.cue,[.2,.2]));
assert.equal(aim(layout),bearing(layout.cue,layout.red1));
assert.equal(pose(-.05).azimuth_deg,359.95);
assert.equal(guide(layout,aim(layout),table).hit,'red1');
assert.ok(Math.abs(guide(layout,aim(layout),table).exit[1]-1.7845)<.01);
assert.equal(guide(layout,aim(layout)+30,table).hit,undefined);
assert.equal(power(0,8),0);
assert.ok(Math.abs(power(.45,8)-(.05+.45*7.95))<1e-7);
for(const max of [1,4,8]){
  assert.equal(power(1.2,max),max);
  let p=0;
  for(let n=1;n<=1000;n++){
    const q=power(n/1000,max);
    assert.ok(q>p&&q<=max);
    assert.ok(Math.abs(travel(q,max)-n/1000)<1e-6);
    p=q;
  }
}
for(const touch of [true,false]){
  const dead=touch?8:4;
  assert.equal(pullDistance(-12,168,touch),0);
  assert.equal(pullDistance(dead,168,touch),0);
  assert.equal(pullDistance(168,168,touch),1);
  assert.equal(pullDistance(220,168,touch),1);
}
const shot={start:layout,pots:{red1:'RM'},points:1,first:'red1',state:{mode:'practice',setup:layout,balls:{cue:zone.center}}};
assert.match(feedback(shot),/红球入袋/);
assert.match(feedback({...shot,pots:{black:'RT'},points:7,state:{balls:{black:[.889,3.245]}}}),/黑球已回点.*7 分/);
assert.match(feedback({...shot,state:{preset:'longpot',balls:{cue:layout.red1}}}),/0.0 厘米/);
assert.match(feedback({...shot,state:{preset:'around_black',balls:{cue:zone.center}}}),/红球已清完/);
assert.match(feedback({...shot,foul:'母球落袋'}),/母球落袋/);
assert.match(feedback({...shot,pots:{cue:'LT'},off_table:['blue'],state:{balls:{blue:[.889,1.7845]}},
  foul:'母球落袋'}),/母球落袋.*蓝球已回点/);
assert.doesNotMatch(feedback({...shot,state:{balls:{blue:[.48,1.17]}}}),/已回点/);
const soloShot={start:{cue:[.5,1]},state:{preset:'custom'},events:[{kind:'rail',ball:'cue'}],initial_speed_m_s:1.25};
assert.match(feedback(soloShot),/1.25 m.s · 触库 1 次/);
assert.match(feedback({...soloShot,events:[]}),/触库 0 次/);
const draw={action:{azimuth_deg:90},ticks:[0,35,40,100,150],duration:150,
  events:[{ms:35,kind:'contact',balls:['red1','cue']},{ms:100,kind:'rail',ball:'cue'}],
  paths:{cue:[[1,1],[1,1.3],[1,1.31],[1,1.2],[1,.9]]}};
assert.ok(Math.abs(drawDistance(draw)-.11)<1e-6);
assert.equal(drawDistance({...draw,events:[]}),0);
assert.match(feedback({...shot,...draw,state:{preset:'draw'}}),/11.0 厘米/);
assert.match(feedback({...shot,state:{preset:'rail'},clearance:{effective_deg:22}}),/22.0°/);
assert.match(feedback({...shot,state:{preset:'freeball'}}),/解球成功/);
assert.match(feedback({...shot,state:{preset:'line',balls:layout}}),/1 颗红球/);
// Input coordinates use cue-left and cue-up, independent of the camera.
assert.deepEqual(pose(19,{...tipAt(4,-7,13),elevation_deg:24}),
  {azimuth_deg:19,left_mm:4,up_mm:-7,elevation_deg:24});
for(let i=0;i<=360;i++){
  const t=i*Math.PI/180,v=tipAt(30*Math.cos(t),30*Math.sin(t),13);
  const norm=Math.hypot(v.left_mm,v.up_mm);
  assert.ok(norm<=13&&norm>12.999);
}
assert.equal(angleAt(43,130,85),0);
assert.equal(angleAt(62,16,85),45);
assert.equal(angleAt(165,-3,85),85);
assert.equal(backswing(1,1.5),110);
assert.ok(backswing(1,85)<backswing(1,1.5));
for(const linear of [false,true]){
  assert.equal(power(1,8,linear),8);
  assert.equal(power(0,8,linear),0);
  for(const u of [.1,.12,.45,.8,1])assert.ok(Math.abs(travel(power(u,8,linear),8,linear)-u)<1e-6);
}
assert.equal(power(.5,8),power(.5,8,true));
assert.ok(Math.abs(power(.5,8,false)-(.05+.3875*7.95))<1e-8);
for(let i=1;i<=100;i++){
  const gain=power(i/100,8,false)-power((i-1)/100,8,false);
  assert.ok(gain>0&&gain<.116);
}
const headOn=spread(layout,aim(layout),table);
assert.equal(headOn.rings.length,1);
assert.equal(headOn.lines.filter(l=>l.fan).length,1);
const cut=spread(layout,aim(layout)+2,table);
assert.equal(cut.lines.filter(l=>l.fan).length,2);
const bank=spread({cue:[.55,1.2]},0,table);
assert.equal(bank.lines[0].points[1][0],table.width-table.radius);
assert.equal(bank.rings.length,0);
assert.ok(bank.lines[1].points[1][0]<bank.lines[1].points[0][0]);
const trial={
  ticks:[0,24,40,96],first:'red1',pots:{red1:2},events:[{kind:'pot',ball:'red1',ms:40}],
  paths:{cue:[[.4,.8,0],[.4,1,.04],[.41,1.2,0],[.6,1.9,0]],
    red1:[[.41,1.2,0],[.41,1.2,0],[0,1.78,-.002],[9,9,-.09]],
    blue:[[.45,2,0],[.45,2,0]]}
};
const marks=simulated(trial,table);
assert.equal(marks.lines.length,2);
assert.equal(marks.lines[0].points[1][2],.04);
assert.deepEqual(marks.lines[1].points.at(-1),trial.paths.red1[2]);
assert.equal(marks.rings.length,1);
assert.deepEqual(marks.rings[0].p,trial.paths.cue.at(-1));
assert.equal(simulated({...trial,truncated:true},table).rings.length,0);
// Worker cancellation must never trigger a late HTTP preview or a second
// stroke. Only preview and clearance can use the fallback channel.
{
  const NativeWorker=globalThis.Worker;
  let worker,reads=0;
  globalThis.Worker=class {
    constructor(){worker=this}
    postMessage(packet){this.packet=packet}
    terminate(){}
  };
  try{
    const engine=aimingEngine(()=>++reads);
    const state={version:2,balls:{cue:[.5,.5]},cloth:'standard',extra:'not forwarded'};
    const body={version:2,action:{azimuth_deg:90,drive:1}};
    // The renderer can still be loading when the first pose is queued.
    // Only send the public geometry once and never warm up via HTTP.
    const warmEngine=aimingEngine(()=>++reads);
    warmEngine.prepare(table);
    const early=worker;
    assert.deepEqual(early.packet,{kind:'prepare',table});
    warmEngine.prepare(table);
    assert.equal(worker,early);
    const firstPose=warmEngine.request('clearance',body,state,table);
    assert.equal(worker,early);
    assert.equal(early.packet.table,null);
    early.onmessage({data:{id:early.packet.id,result:{allowed:true}}});
    assert.deepEqual(await firstPose,{allowed:true});
    assert.equal(reads,0);
    // A blocked first frame can deliver an overdue timer ahead of a reply.
    // A genuinely stalled worker still falls back once, on the original budget.
    const {setTimeout,clearTimeout}=globalThis;
    const timers=new Map();
    const tick=()=>{
      assert.equal(timers.size,1);
      const [[callback,ms]]=timers;
      timers.delete(callback);
      callback();
      return ms;
    };
    try{
      globalThis.setTimeout=(callback,ms)=>{timers.set(callback,ms);return callback};
      globalThis.clearTimeout=callback=>timers.delete(callback);
      let fallbacks=0;
      for(const warmed of [false,true]){
        const slow=aimingEngine(()=>++fallbacks);
        if(warmed){
          const pose=slow.request('clearance',body,state,table);
          tick();
          worker.onmessage({data:{id:worker.packet.id,result:{allowed:true}}});
          assert.deepEqual(await pose,{allowed:true});
          assert.equal(timers.size,0);
          assert.equal(slow.local,true);
        }
        const stuck=slow.request('preview',body,state,table);
        let elapsed=0;
        while(timers.size&&elapsed<5000)elapsed+=tick();
        assert.equal(elapsed,warmed?1000:4000);
        assert.equal(slow.local,false);
        assert.equal(await stuck,warmed?2:1);
      }
    }finally{
      Object.assign(globalThis,{setTimeout,clearTimeout});
    }
    const failed=aimingEngine(()=>++reads);
    failed.prepare(table);
    worker.onmessage({data:{failed:true}});
    assert.equal(failed.local,false);
    assert.equal(reads,0);
    assert.equal(await failed.request('clearance',body,state,table),1);
    reads=0;
    const abort=new AbortController();
    const query=engine.request('preview',body,state,table,abort.signal);
    assert.ok(!('extra' in worker.packet.state));
    abort.abort();
    await assert.rejects(query,/Cancelled/);
    worker.onmessage({data:{id:worker.packet.id,result:trial}});
    await assert.rejects(engine.request('step',body,state,table),/Invalid/);
    await assert.rejects(engine.request('cpu',body,state,table),/Invalid/);
    await assert.rejects(engine.request('preview',{...body,version:1},state,table),/Stale/);
    assert.equal(reads,0);
    const pending=engine.request('clearance',body,state,table);
    worker.onmessageerror();
    assert.equal(await pending,1);
    assert.equal(engine.local,false);
    assert.equal(await engine.request('preview',body,state,table),2);
  }finally{
    if(NativeWorker)globalThis.Worker=NativeWorker;
    else delete globalThis.Worker;
  }
}
// Delay the first response while angle and version change. Only the
// newest pose may draw, and switching off invalidates an in-flight job.
const calls=[];
let draws=0;
const queue=previewQueue(body=>new Promise(resolve=>calls.push({body,resolve})),()=>draws++,0);
const tick=()=>new Promise(resolve=>setTimeout(resolve,10));
queue.update({version:1},table);await tick();
queue.update({version:2},table);
const fresh=queue.update({version:3},table);
await tick();assert.equal(calls.length,1);
calls[0].resolve(trial);await tick();
assert.equal(draws,0);assert.equal(calls[1].body.version,3);
calls[1].resolve(trial);await tick();
assert.equal(draws,1);assert.equal(fresh.status,'ready');
queue.update({version:4},table);await tick();queue.clear();
calls[2].resolve(trial);await tick();assert.equal(draws,1);
// Release the cue during a slow preview. No stale repaint or queued preview
// should race the single write, even when the last preview rejects.
for(const fail of [false,true]){
  let finish,requests=0,writes=0;
  const q=previewQueue(()=>new Promise((resolve,reject)=>{
    requests++;finish=()=>fail?reject(Error('preview unavailable')):resolve(trial);
  }),()=>assert.fail('stale preview painted during shot'),0);
  q.update({version:5},table);await tick();
  q.update({version:5,drive:2},table);
  const shot=q.beforeShot().then(()=>writes++);
  await tick();assert.equal(writes,0);
  finish();await shot;await tick();
  assert.equal(requests,1);assert.equal(writes,1);
}
assert.equal(delta(359,1),2);
assert.equal(delta(1,359),-2);
const action=pose(aim(layout)),from=rear(layout.cue,action,12,1.9);
const shifted=rear(layout.cue,{...action,dx:-.006,dy:.002,dz:.003},12,1.9);
assert.equal(shifted.yaw,from.yaw);
assert.ok(Math.abs(shifted.x-from.x+.006)<1e-10);
assert.ok(Math.abs(shifted.y-from.y-.002)<1e-10);
assert.equal(shifted.z,.003);
assert.equal(blend(shifted,walk(table,90,1.9),.5).z,.0015);
assert.equal(blend({...from,yaw:359},{...from,yaw:1},.5).yaw,0);
const result={action,start:layout,initial_speed_m_s:1.3,first:'red1',ticks:[0,546,2500],duration:2500,
  paths:{cue:[layout.cue,[.94,1.57],zone.center],red1:[layout.red1,layout.red1,[1.78,1.7845]]},
  events:[{ms:1,time_ms:1,kind:'contact',support:true},{ms:546,time_ms:545.7,kind:'contact',balls:['cue','red1']},
    {ms:2499,time_ms:2499,kind:'pot',ball:'red1'}]};
for(const aspect of [.4,.7,1,1.9,3.2]){
  // Rebuild the eye from the renderer's focus and boom. Measure perpendicular
  // to the shaft, including a shifted aim line, independently of its pitch.
  const rad=Math.PI/180;
  for(const elevation_deg of [0,1.5,4.2,9,18,36]){
    const sight={...action,elevation_deg,dx:.004,dy:-.006,dz:.008};
    const yaw=sight.azimuth_deg*rad;
    for(const depth of [-50,0,40]){
      let lastPitch=-1;
      for(const level of [cueLevel.min,2,cueLevel.normal,8,12,30,cueLevel.max]){
        const v=rear(layout.cue,sight,level,aspect,depth);
        const back=v.dist*Math.cos(v.pitch*rad)-
          (v.x-layout.cue[0]-sight.dx)*Math.cos(yaw)-(v.y-layout.cue[1]-sight.dy)*Math.sin(yaw);
        const up=v.z-sight.dz+v.dist*Math.sin(v.pitch*rad);
        const gap=up*Math.cos(elevation_deg*rad)-back*Math.sin(elevation_deg*rad);
        assert.ok(v.pitch>lastPitch&&gap>=.05-1e-9);
        lastPitch=v.pitch;
        assert.equal(inspect(v,15,0).pitch,v.pitch);
        if(level===cueLevel.min)assert.ok(Math.abs(gap-.05)<1e-9);
        if(level===cueLevel.normal)assert.ok(Math.abs(gap-.085)<1e-9);
        if(level<=cueLevel.normal&&elevation_deg<=9){
          const lowerEdge=Math.atan2(up,back)+Math.asin(table.radius/Math.hypot(up,back));
          assert.ok(lowerEdge<(v.pitch+.45*v.fov)*rad,'cue ball clipped');
        }
      }
    }
  }
  for(const elevation_deg of [1.5,4.4,26,55,69,85]){
    const view=rear(layout.cue,{...action,elevation_deg},12,aspect);
    const near=rear(layout.cue,{...action,elevation_deg},12,aspect,40);
    const far=rear(layout.cue,{...action,elevation_deg},12,aspect,-50);
    assert.deepEqual(near,rear(layout.cue,{...action,elevation_deg},12,aspect,60));
    assert.deepEqual(far,rear(layout.cue,{...action,elevation_deg},12,aspect,-60));
    const eye=v=>{
      const pitch=v.pitch*Math.PI/180;
      const offset=Math.hypot(v.x-layout.cue[0],v.y-layout.cue[1]);
      return Math.hypot(v.dist*Math.cos(pitch)-offset,v.dist*Math.sin(pitch))
    };
    assert.ok(Math.abs(eye(far)-eye(view)-.5)<1e-8&&Math.abs(eye(view)-eye(near)-.4)<1e-8);
    if(elevation_deg===1.5&&aspect>=1.38)assert.ok(Math.abs(eye(view)-.84)<1e-8);
    assert.ok(near.dist<rear(layout.cue,{...action,elevation_deg},12,aspect,14).dist);
    assert.ok(far.dist>rear(layout.cue,{...action,elevation_deg},12,aspect,-16).dist);
    assert.ok(near.dist<view.dist&&view.dist<far.dist);
    for(const camera of [near,far]){
      assert.equal(camera.yaw,view.yaw);
      if(elevation_deg>=55){
        assert.equal(camera.fov,view.fov);assert.equal(camera.pitch,view.pitch);
        const anchor=v=>Math.hypot(v.x-layout.cue[0],v.y-layout.cue[1])/v.dist;
        assert.ok(Math.abs(anchor(camera)-anchor(view))<1e-10);
      }else assert.ok(near.pitch>view.pitch&&view.pitch>far.pitch);
    }
    const plan=planCamera(result,view,aspect);
    assert.deepEqual(during(plan,360),view);
    const zoom=t=>(during(plan,t).fov-view.fov)/(plan.end.fov-view.fov);
    assert.ok(zoom(545.7)>0&&zoom(545.7)<.02);
    assert.ok(Math.abs(zoom(1230)-.5)<1e-9);
    assert.ok(Math.abs(zoom(2100)-1)<1e-9);
    assert.ok(zoom(376)<.00001&&1-zoom(2084)<.00001);
    assert.deepEqual(during(plan,-90),view);
    assert.deepEqual(during(plan,2500),plan.end);
    assert.equal(plan.end.yaw,view.yaw);
    assert.ok(Object.values(plan.end).every(Number.isFinite));
    assert.ok(Math.abs(plan.end.dist*Math.sin(plan.end.pitch*rad)+table.radius-.90)<1e-8);
    if(elevation_deg<55)assert.equal(view.yaw,action.azimuth_deg);
  }
  const tiny={...result,events:[],first:null,paths:{cue:[layout.cue,layout.cue,[.43,1.45]]}};
  assert.ok(during(planCamera(tiny,from,aspect),750).fov>from.fov);
  for(const duration of [180,360,500,950,1450,2099]){
    const short=planCamera({...tiny,duration,ticks:[0,duration/2,duration]},from,aspect);
    assert.deepEqual(during(short,0),from);
    assert.deepEqual(during(short,duration+200),short.end);
    if(duration<=360)assert.deepEqual(short.end,from);
    else{
      const span=short.frames[0].fov-from.fov;
      assert.ok(short.end.fov>from.fov&&short.end.fov<short.frames[0].fov);
      assert.ok((short.end.fov-during(short,duration-16).fov)/span<.0001);
    }
  }
  for(let yaw=0;yaw<360;yaw+=15){
    const p=planCamera(result,{...from,yaw},aspect,table);
    for(const f of p.frames){
      const s=Math.sin(f.pitch*rad),c=Math.cos(f.pitch*rad),tan=Math.tan(f.fov*rad/2);
      for(const x of [0,table.width])for(const y of [0,table.length]){
        const forward=(x-f.x)*Math.cos(yaw*rad)+(y-f.y)*Math.sin(yaw*rad);
        const cross=(y-f.y)*Math.cos(yaw*rad)-(x-f.x)*Math.sin(yaw*rad);
        const depth=f.dist+forward*c;
        assert.ok(Math.abs(cross)+table.radius<depth*tan*aspect);
        assert.ok(Math.abs(forward*s)+table.radius<depth*tan);
        assert.ok(depth>Math.max(.027,f.dist-2.55));
      }
    }
  }
}
const gap=(time,p)=>followThrough({playing:result,time,shot:action},{cue:p},result.events[1]);
assert.equal(gap(0,layout.cue),0);
assert.ok(gap(40,[.425,1.445])<0&&gap(40,[.425,1.445])>=-.00851);
assert.ok(gap(230,[.75,1.53])>0);
const saved=JSON.stringify(result);
for(const aspect of [.4,.8,1.25,1.9,3.2]){
  for(const s of [-1,1])for(const i of [-1,0,1]){
    const r=.067,z=s*(i?.91414:.95978),x=i*1.8095;
    const view=pocketView(table,[z,x,r,i,s],aspect);
    const yaw=view.yaw*Math.PI/180;
    assert.equal(view.x,z+table.width/2);
    assert.equal(view.y,x+table.length/2);
    assert.ok(Math.cos(yaw)*s>.7&&Math.sin(yaw)*i>=(i?.7:0));
    assert.ok(2*view.dist*Math.tan(view.fov*Math.PI/360)*aspect>=4*r);
    assert.equal(inspect(view,20,5).macro,1);
  }
  const base=walk(table,action.azimuth_deg,aspect);
  for(const mode of ['top','side','wide','pocket','impact']){
    const fixed=fixedView(mode,table,result,aspect);
    assert.ok(Object.values(fixed).every(Number.isFinite));
    assert.ok(fixed.dist>0&&fixed.fov<90);
    if(mode==='top')assert.ok(fixed.pitch>89);
    if(mode==='impact')assert.ok(Math.abs(fixed.x-.94)<1e-6);
    if(mode==='pocket')assert.ok(fixed.x>1.77);
  }
  assert.ok(Math.abs(delta(base.yaw,inspect(base,720,0).yaw))<1e-9);
  assert.equal(inspect(base,35,200).pitch,89.85);
  assert.equal(inspect(base,20,-45,.0001).dist,.24);
  assert.equal(inspect(base,12,-22,100).dist,5.8);
  const follow=planCamera(result,from,aspect);
  assert.notEqual(during(follow,1300).x,during(follow,1900).x);
  const frame=during(follow,1932);
  during(follow,217);during(follow,2470);
  assert.deepEqual(during(follow,1932),frame);
  for(let t=0;t<=2500;t+=16){
    const a=during(follow,t),b=during(follow,t+16);
    assert.ok(Math.hypot(b.x-a.x,b.y-a.y)<.055);
    assert.ok(Math.abs(a.pitch-b.pitch)<1.25);
  }
}
assert.deepEqual(position(result,'cue',-40),layout.cue);
assert.deepEqual(position(result,'blue',420),layout.blue);
const sequence=impacts(result);
assert.deepEqual(sequence.map(h=>h.kind),['cue','contact','pot']);
assert.equal(sequence[1].time,545.7);
const chain={...result,events:[...result.events.slice(0,2),{...result.events[1],time_ms:547},
  {time_ms:850,kind:'rail',ball:'cue'},result.events[2]]};
assert.deepEqual(impacts(chain).map(e=>e.kind),['cue','contact','rail','pot']);
for(const kind of ['cue','contact','rail','pot']){
  const soft=sample({kind,speed:.2},0),firm=sample({kind,speed:2.2},0);
  assert.ok(soft.volume<firm.volume&&firm.volume<=1);
  assert.ok(soft.filter<firm.filter);
  for(let i=0;i<20;i++){
    const snd=sample({kind,speed:i/5},i);
    const [first,last]={cue:[0,5],contact:[6,11],rail:[12,15],pot:[19,20]}[kind];
    assert.ok(snd.slot>=first&&snd.slot<=last&&snd.rate>.9&&snd.rate<1.1);
    assert.ok(snd.layers.every(l=>l.slot>=first&&l.slot<=last&&l.weight>0));
    assert.ok(Math.abs(Math.hypot(...snd.layers.map(l=>l.weight))-1)<1e-7);
  }
}
assert.equal(JSON.stringify(result),saved);
console.log('PASS drills, placement, match states, stroke, aim, gesture cancellation, replay framing, seeking, free orbit, contact timing and sound dynamics');
