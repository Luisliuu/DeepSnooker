// Standalone, deterministic ball-return physics. No DOM or GPU required.
import assert from 'node:assert/strict';
import {collection,radius,hoopY} from '../studio/returns.js';

const spec={pockets:[-1,1].flatMap(s=>[-1,0,1].map(i=>
  [s*(i?.91414:.95978),i*1.8095,i?.067:.067095,i,s]))};
const L=1.7845,W=.889,rail=collection(spec,L,W);
const dist=(a,b)=>Math.hypot(...a.slice(0,3).map((v,i)=>v-b[i]));
const close=(a,b)=>assert.ok(dist(a,b)<1e-7,'pose mismatch '+a+' vs '+b);

function trial(c,times,previous=0){
  const ticks=times.flatMap(t=>[t-10,t]);
  const paths={},events=[];
  const caught_start=Array.from({length:previous},(_,i)=>['old'+i,c.code]);
  for(const [i,ms] of times.entries()){
    const ball='red'+i;
    paths[ball]=ticks.map(t=>{
      const f=t<ms?.01:0;
      return [W+c.z-Math.sign(c.z)*(.023+.52*f),L+c.x-.007-.19*f,-radius+.7*f]
    });
    events.push({ball,ms,kind:'pot',pocket:c.code})
  }
  return {ticks,paths,events,caught_start,duration:ticks.at(-1)}
}

for(const c of rail.chutes.values()){
  const clip=trial(c,[100]),duration=rail.duration(clip);
  assert.ok(duration>700&&duration<4000);
  const frame=t=>rail.sample(clip,t),pose=t=>frame(t).poses.red0;
  const [wire,stop]=rail.sounds(clip);
  assert.deepEqual(rail.sounds(clip).map(s=>s.kind),['wire','stop']);
  assert.ok(wire.time>100&&wire.time<stop.time&&stop.time<duration);
  for(const {time,point,speed} of [wire,stop]){
    const [x,y,z]=pose(time);
    close(point,[z+W,x+L,y]);assert.ok(speed>0);
  }
  const occupied=rail.sounds(trial(c,[100],1));
  assert.equal(occupied[1].kind,'stack');
  assert.ok(occupied[1].time<stop.time);
  assert.equal(pose(99),undefined);
  const [z,x,y]=clip.paths.red0[1];
  close(pose(100),[x-L,y+radius,z-W]);
  const snapshots=[];
  let peak=0,travel=0,lowest=0,prev=pose(100);
  for(let t=102;t<=duration;t+=2){
    const p=pose(t);
    snapshots.push(p);
    assert.ok(p.every(Number.isFinite)&&dist(p,prev)<.012,c.code+' discontinuity '+t);
    if(p[1]>hoopY)assert.ok(p[1]<=prev[1]);
    if(p[1]<-.18)travel=Math.max(travel,Math.abs(p[3])*radius*Math.sqrt(1-(c.halfTrack/(radius+c.wire))**2)/c.slope);
    lowest=Math.min(lowest,p[1]);
    peak=Math.max(peak,Math.hypot(...frame(t).nets[c.code]));
    prev=p
  }
  assert.ok(peak>.001&&peak<.03&&Math.hypot(...frame(duration).nets[c.code])<.00004);
  assert.ok(lowest<-.20&&Math.abs(travel-c.stop)<1e-6);
  const rest=pose(duration);
  assert.ok(Math.abs(rest[0]-(c.baseX+c.sign*c.stop))<1e-8);
  assert.ok(Math.abs(Math.hypot(rest[1]-c.track(c.stop),c.halfTrack)-radius-c.wire)<1e-8);
  const parked=rail.sample(null,0,[['red0',c.code]]).poses.red0;
  close(rest,parked);assert.ok(Math.abs(rest[3]-parked[3])<1e-8);
  close(rest,pose(duration-120));
  assert.deepEqual(pose(196),snapshots[47]);
  assert.equal(pose(1),undefined);
  for(const previous of [0,2,c.capacity]){
    // Two successive arrivals with an odd tick offset and a crowded rail.
    const pair=trial(c,[100,177],previous),end=rail.duration(pair);
    const parked=rail.sample(null,0,[...pair.caught_start,['red0',c.code],['red1',c.code]]).poses;
    assert.ok(end<5100,c.code+' failed to settle');
    for(let t=177;t<=end;t+=2){
      const {red0,red1,...old}=rail.sample(pair,t).poses;
      assert.ok(dist(red0,red1)>=2*radius-.00002,c.code+' overlap '+t);
      for(const v of Object.values(old))assert.ok(dist(v,red0)>=2*radius-.00002)
    }
    for(const [id,p] of Object.entries(rail.sample(pair,end).poses))close(p,parked[id])
  }
}
// Separate nets must remain independent if two pots share a tick.
const a=trial(rail.chutes.get('LB'),[250]),b=trial(rail.chutes.get('RT'),[250]);
const both={...a,paths:{...a.paths,blue:b.paths.red0},events:[...a.events,{...b.events[0],ball:'blue'}]};
for(const ms of [250,319,385,452,2500]){
  const combined=rail.sample(both,ms);
  close(combined.poses.red0,rail.sample(a,ms).poses.red0);
  close(combined.poses.blue,rail.sample(b,ms).poses.red0);
  assert.deepEqual(combined.nets.RT,rail.sample(b,ms).nets.RT)
}
assert.equal(rail.duration({events:[],duration:205}),205);
console.log('PASS: six pockets, handoff, net response, wire contact, queue, parking and rewind');
