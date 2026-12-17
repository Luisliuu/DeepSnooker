// No browser or network required. Run with Node 22+.
import assert from 'node:assert/strict';
import {solveBridge,axis,rest,shaftRadius} from '../studio/rig.js';
assert.equal(2*shaftRadius(0),9.5);
assert.equal(2*shaftRadius(15.8),9.5);
assert.equal(2*shaftRadius(1450),29.3);
for(let t=1;t<=1450;t++){
  assert.ok(shaftRadius(t)>=shaftRadius(t-1));
  assert.ok(shaftRadius(t)<=Math.min(15,5.85+t*.00765))
}
const length=(a,b)=>Math.hypot(...a.map((v,j)=>v-b[j]));
const base={azimuth_deg:90,elevation_deg:18.3,up_mm:-4,left_mm:0};
const cue=[.889,1.5245];
const plain=solveBridge({cue},base),bridge=solveBridge({cue,blue:[.889,1.4085]},base);
assert.notDeepEqual(bridge.rows,plain.rows);
assert.ok(bridge.impact<1&&bridge.support>=2);
const edge=solveBridge({cue:[.04,1.34]},{...base,azimuth_deg:0,elevation_deg:29.9,up_mm:-5});
assert.ok(edge.deck&&edge.support>=2);
const lateral=axis(cue,{...base,left_mm:9}).at(180);
assert.ok(Math.abs(lateral.z+9)<1e-7);
const pile={cue};
for(let i=0;i<15;i++)pile['red'+i]=[.81+(i%3)*.055,1.46-Math.floor(i/3)*.055];
const blocked=solveBridge(pile,base);
assert.ok(blocked.rows.length===5);
let count=0;
for(const angle of [0,30,90,135,188,270,358]){
  for(const elevation of [1.5,10,25,33,50,65,80,85]){
    for(const [left,up] of [[0,0],[12,4],[-12,-4],[0,-14],[0,14]]){
      const shot={azimuth_deg:angle,elevation_deg:elevation,left_mm:left,up_mm:up};
      const p=solveBridge({cue,red1:[.993,1.61]},shot);
      assert.ok([p.h,p.d,p.score,p.q,...p.rows.flat(2)].every(Number.isFinite));
      assert.ok(p.q>=32&&p.q<=300&&p.support<=4);
      for(const [i,row] of p.rows.entries()){
        for(let j=1;j<4;j++)assert.ok(Math.abs(length(row[j],row[j-1])-length(rest[i][j],rest[i][j-1]))<1e-7);
        const [mcp,pip,dip]=p.angles[i];
        if(i<4){
          assert.ok(mcp>=-22.001&&mcp<=88.001&&pip>=2.999&&pip<=58.001);
          assert.ok(Math.abs(dip-.62*pip)<1e-6)
        }else assert.ok(pip<62.001&&dip<=52)
      }
      for(const [x,y,z] of p.contacts)assert.equal(p.ground(x,z),y);
      count++
    }
  }
}
console.log('PASS:',count,'bridge poses, fixed bone lengths, support, cue offset and occlusion');
