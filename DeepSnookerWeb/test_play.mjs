// Pure, deterministic input and display tests. No running server required.
import assert from 'node:assert/strict';
import {layout,aim,pose,bearing,guide,power,travel,pullDistance,currentDrill,feedback,zone} from './play/stroke.js';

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
console.log('PASS input travel, limits, aim, drill isolation and feedback');
