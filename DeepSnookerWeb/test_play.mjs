// Pure, deterministic input and display tests. No running server required.
import assert from 'node:assert/strict';
import {impacts,sample} from '../DeepSnookerStudio/studio/play/sound.js';
import {blend,delta,rear,planCamera,during,followThrough,inspect,walk,pocketView,fixedView,position} from './play/camera.js';
import {aim,pose,tipAt,angleAt,backswing,bearing,guide,power,travel,pullDistance,feedback,drawDistance} from './play/stroke.js';

import {drills,practiceRequest,retryRequest,nominations,computer,playing,matchPrompt,initialAim} from './play/game.js';
import {available,fits} from './play/editor.js';

// Reference lie for geometry, camera and sound tests only.
const layout = {
  cue:[.415,1.445], red1:[.99,1.585],
  yellow:[1.1854,.737], green:[.5926,.737], brown:[.889,.737],
  blue:[.889,1.7845], pink:[.889,2.67675], black:[.889,3.245]
};
const zone = {center:[1.205,1.64], radius:.13};
const table={width:1.778,length:3.569,radius:.02619375};
assert.equal(Object.keys(drills).length,10);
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
assert.ok(Math.abs(power(.45,8)-.9894903125)<1e-7);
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
assert.match(feedback({...shot,foul:'母球落袋'}),/母球落袋/);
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
assert.ok(Math.abs(power(.12,8,true)-power(.45,8))<.02);
assert.ok(power(.22,8,true)>4*power(.22,8));
assert.equal(delta(359,1),2);
assert.equal(delta(1,359),-2);
const action=pose(aim(layout)),from=rear(layout.cue,action,12,1.9);
assert.equal(blend({...from,yaw:359},{...from,yaw:1},.5).yaw,0);
const result={action,start:layout,initial_speed_m_s:1.3,first:'red1',ticks:[0,546,2500],duration:2500,
  paths:{cue:[layout.cue,[.94,1.57],zone.center],red1:[layout.red1,layout.red1,[1.78,1.7845]]},
  events:[{ms:1,time_ms:1,kind:'contact',support:true},{ms:546,time_ms:545.7,kind:'contact',balls:['cue','red1']},
    {ms:2499,time_ms:2499,kind:'pot',ball:'red1'}]};
for(const aspect of [.4,.7,1,1.9,3.2]){
  for(const elevation_deg of [1.5,4.4,26,55,69,85]){
    const view=rear(layout.cue,{...action,elevation_deg},12,aspect);
    const plan=planCamera(result,view,aspect);
    assert.deepEqual(during(plan,545.7),view);
    assert.deepEqual(during(plan,-90),view);
    assert.deepEqual(during(plan,2500),plan.end);
    assert.equal(plan.end.yaw,view.yaw);
    assert.ok(Object.values(plan.end).every(Number.isFinite));
    assert.ok(plan.end.dist*Math.sin(plan.end.pitch*Math.PI/180)<=2.440001);
    if(elevation_deg<55)assert.equal(view.yaw,action.azimuth_deg);
  }
  const tiny={...result,events:[],first:null,paths:{cue:[layout.cue,layout.cue,[.43,1.45]]}};
  assert.deepEqual(during(planCamera(tiny,from,aspect),750),from);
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
    assert.ok(snd.slot>=0&&snd.slot<=12&&snd.rate>.9&&snd.rate<1.1);
  }
}
assert.equal(JSON.stringify(result),saved);
console.log('PASS drills, placement, match states, stroke and aim, replay framing, seeking, free orbit, contact timing and sound dynamics');
