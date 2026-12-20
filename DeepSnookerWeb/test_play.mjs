// Pure, deterministic input and display tests. No running server required.
import assert from 'node:assert/strict';
import {blend,delta,rear,planCamera,during,followThrough} from './play/camera.js';
import {layout,aim,pose,tipAt,angleAt,backswing,bearing,guide,power,travel,pullDistance,currentDrill,feedback,zone} from './play/stroke.js';

const table={width:1.778,length:3.569,radius:.02619375};
assert.equal(aim(layout),bearing(layout.cue,layout.red1));
assert.equal(pose(-.05).azimuth_deg,359.95);
assert.equal(guide(layout,aim(layout),table).hit,'red1');
assert.ok(Math.abs(guide(layout,aim(layout),table).exit[1]-1.7845)<.01);
assert.equal(guide(layout,aim(layout)+30,table).hit,undefined);
assert.ok(currentDrill({mode:'practice',setup:layout}));
assert.ok(!currentDrill({mode:'match',setup:layout}));
assert.ok(!currentDrill({mode:'practice',setup:{...layout,cue:[.6,.8]}}));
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
const shot={start:layout,pots:{red1:'RM'},points:1,first:'red1',state:{balls:{cue:zone.center}}};
assert.match(feedback(shot),/走位成功/);
assert.doesNotMatch(feedback({...shot,pots:{red1:'LM'}}),/走位成功/);
assert.doesNotMatch(feedback({...shot,foul:'母球落袋'}),/走位成功/);
assert.doesNotMatch(feedback({...shot,state:{balls:layout}}),/走位成功/);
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
  events:[{ms:1,time_ms:1,kind:'contact',support:true},{ms:546,time_ms:545.7,kind:'contact'},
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
console.log('PASS input curves, spin limits, cue motion, camera hand-off, drill isolation and feedback');
