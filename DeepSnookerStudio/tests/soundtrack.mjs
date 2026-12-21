import assert from 'node:assert/strict';
import {impacts,rollSampler,sample} from '../studio/play/sound.js';
import {filmClock,scoreShot} from '../studio/soundtrack.js';

const shot={
  start:{cue:[0,0],red1:[.5,0]},duration:1200,initial_speed_m_s:2,
  ticks:[0,120,285,500,900,901,1200],state:{version:3},
  paths:{cue:[[0,0],[.24,0],[.45,0],[.45,0],[.45,0],[.45,0],[.45,0]],
    red1:[[.5,0],[.5,0],[.5,0],[.75,0],[1.2,0],[1.2,0],[1.2,0]]},
  events:[{kind:'contact',support:true,ms:0,balls:['cue','red1']},
    {kind:'contact',ms:285,time_ms:284.42,balls:['cue','red1']},
    {kind:'pot',ms:901,ball:'red1'}]
};
const base={start:0,stop:1200,hit:285,lead:620,hold:true};
function record(clock){
  const track=scoreShot(shot,clock);
  for(let i=0;i<clock.count;i++){
    const f=clock.frame(i);
    track.capture(i,()=>({pan:f.afterHit ? .6 : -.6,attenuation:1}));
    if(!f.moving)assert.equal(track.roll[i].gain,0);
  }
  return track;
}
for(const fps of [24,30,60])for(const speed of [.1,.25,.5,1,2,4]){
  const clock=filmClock({...base,fps,speed});
  const {hits,roll}=record(clock);
  assert.equal(clock.length,clock.count*(48000/fps));
  assert.deepEqual(hits.map(h=>h.hit.kind),['cue','contact','pot']);
  assert.deepEqual(hits.map(h=>h.at),[620,620+285/speed,1620+901/speed].map(ms=>Math.round(48*ms)));
  assert.deepEqual(hits.map(h=>h.position.pan),[-.6,.6,.6]);
  assert.equal(roll.length,clock.count);
  for(let i=0;i<clock.count;i++){
    const t=i*1000/fps,f=clock.frame(i);
    if(t>=620+285/speed&&t<1620+285/speed)assert.equal(f.tick,285);
    assert.ok(i===0||f.tick>=clock.frame(i-1).tick);
  }
  const trimmed=filmClock({...base,start:285,lead:0,fps,speed});
  assert.deepEqual(record(trimmed).hits.map(h=>h.at),[0,Math.round(48*(1000+616/speed))]);
  const later=filmClock({...base,start:286,lead:0,fps,speed});
  assert.equal(later.accent,null);
  assert.deepEqual(record(later).hits.map(h=>h.at),[Math.round(48*615/speed)]);
  const early=filmClock({...base,stop:284,lead:0,fps,speed});
  assert.deepEqual(record(early).hits.map(h=>h.at),[0]);
}
// Sliding is a function of the contact patch. Compare identical centre
// paths with different spin, heights and pocket times.
const moving={start:{cue:[0,0,0]},initial_speed_m_s:1,duration:300,ticks:[0,100,200,300],
  paths:{cue:[[0,0,0],[.1,0,.01],[.2,0,0],[.3,0,0]]},events:[]};
const project=()=>({attenuation:1,pan:0});
const read=spin=>rollSampler({...moving,omega:{cue:[[0,spin,0]]}})(0,project);
assert.ok(read(0)[2].gain>0);
assert.equal(read(1/.02619375)[2].gain,0);
assert.ok(read(1/.02619375)[0].gain>0);
assert.ok(rollSampler(moving)(110,project).every(r=>!r.gain));
assert.deepEqual(impacts(moving).map(h=>h.kind),['cue','land']);
const pot={...moving,events:[{kind:'pot',ball:'cue',ms:190}]};
assert.ok(rollSampler(pot)(240,project).every(r=>!r.gain));
assert.deepEqual(impacts(pot).map(h=>h.kind),['cue','pot']);
const timing=filmClock({start:0,stop:1700,lead:0,hit:100,speed:.5,fps:30,hold:true});
const net=scoreShot(pot,timing,()=>[{kind:'wire',time:363},{kind:'stack',time:771}]);
assert.deepEqual(net.hits.slice(-2).map(h=>h.at/48),[1726,2542]);
for(const kind of ['cue','rail','contact','pot']){
  const levels=[.32,1.18,3.45].map(speed=>sample({kind,speed},3));
  assert.equal(new Set(levels.map(s=>s.filter)).size,3);
  assert.ok(levels.every((s,i)=>!i||s.volume>levels[i-1].volume));
  if(kind!=='pot')assert.equal(new Set(levels.map(s=>s.slot)).size,3);
}
const noHit=filmClock({start:0,stop:600,lead:0,fps:30,speed:1,hold:true});
assert.equal(noHit.duration,1020);
assert.equal(noHit.frame(31).tick,600);
assert.equal(noHit.when(300),300);
console.log('PASS 18 rate/fps combinations, exact cuts, lead, freeze, silent tails and camera changes');
