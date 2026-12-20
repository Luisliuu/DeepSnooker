// Check the actual procedural meshes independently of WebGL and DOM state.
import assert from 'node:assert/strict';
import {pocketIron,ironJoint} from '../studio/pockets.js';
import {radius} from '../studio/returns.js';

const L=1.7845,W=.889;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' vs '+y);
const mirrors=new Map();
for(const s of [-1,1])for(const i of [-1,0,1]){
  const x=i*1.8095,z=s*(i?.91414:.95978),r=i?.067:.067095;
  const {skin,arch}=pocketIron([x,z,r,i,s],L,W);
  const {position,normal,uv,alongArch}=skin.attributes;
  for(const attr of [position,normal,uv,alongArch]){
    assert.equal(attr.count,position.count);
    assert.ok(attr.array.every(Number.isFinite));
  }
  assert.ok(skin.index.array.every(n=>n<position.count));
  const half=i?ironJoint.corner:ironJoint.middle;
  const middle=arch(.5,0,.025);
  near(Math.hypot(middle.x-x,middle.z-z),r-(i?.009:.011));
  // The wooden end faces must meet the hide near both outside shoulders.
  const a=arch(0,1,.032),b=arch(1,1,.032);
  if(i){
    assert.ok(Math.abs(a.z)<W-half&&Math.abs(b.x)<L-half);
    near(Math.abs(a.x)-L,Math.abs(b.z)-W);
  }else{
    assert.ok(a.x>=half&&b.x<=-half);
    near(a.x,-b.x);
  }
  const points=[];
  let crown=-Infinity,lowest=Infinity;
  for(let k=0;k<position.count;k++){
    const dx=position.getX(k)-x,dz=position.getZ(k)-z,y=position.getY(k);
    assert.ok(Math.hypot(dx,dz)>radius,'iron blocks a centred ball');
    if(!i&&y>=0)assert.ok(s*dz>=-1e-6,'leather reaches in front of the middle jaws');
    points.push(dx*(i||1),dz*s,y);
    crown=Math.max(crown,y);
    lowest=Math.min(lowest,y);
  }
  assert.ok(crown>.051&&crown<=.0525);
  assert.ok(lowest<-.05);
  const key=!!i;
  if(mirrors.has(key)){
    const other=mirrors.get(key);
    assert.equal(points.length,other.length);
    points.forEach((v,k)=>near(v,other[k]));
  }else mirrors.set(key,points);
  skin.dispose();
}
console.log('PASS six pocket meshes, seams, mirrored profiles, open throats and crown height');
