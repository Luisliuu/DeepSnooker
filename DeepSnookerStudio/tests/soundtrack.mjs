import assert from 'node:assert/strict';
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
const noHit=filmClock({start:0,stop:600,lead:0,fps:30,speed:1,hold:true});
assert.equal(noHit.duration,1020);
assert.equal(noHit.frame(31).tick,600);
assert.equal(noHit.when(300),300);
console.log('PASS 18 rate/fps combinations, exact cuts, lead, freeze, silent tails and camera changes');
