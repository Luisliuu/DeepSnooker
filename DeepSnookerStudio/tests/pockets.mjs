// Check the actual procedural meshes independently of WebGL and DOM state.
import assert from 'node:assert/strict';
import {pocketIron,ironJoint,railFit,slateArc,pocketNet} from '../studio/pockets.js';
import {V,cushionSection,coveredRail,jawPath} from '../studio/interior.js';
import {radius,chute,netTop,hoopY} from '../studio/returns.js';

const L=1.7845,W=.889;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' vs '+y);
// Use the metric stations sent by /api/table. Test the actual swept
// vertices, including both orientations, independently of room lighting.
const table={
  profile:[[.019,-.004],[.001,.026],[0,.032],[.003,.038],[.038,.049],[.056,.049],[.056,0]],
  end:[[.034,.068],[.041,.044],[.055,.023],[.077,.008],[.100,.001],[.129,0]],
  corner:[[.008,.065],[.024,.039],[.043,.020],[.064,.007],[.092,.001],[.116,0]]
};
const fit=railFit(table.profile);
near(fit.wood,.0425);
const mirrors=new Map();
for(const s of [-1,1])for(const i of [-1,0,1]){
  const x=i*1.8095,z=s*(i?.91414:.95978),r=i?.067:.067095;
  const spec=[x,z,r,i,s];
  const {skin,arch,tieAt}=pocketIron(spec,L,W,fit);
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
  // Both shoulders must be flush with the wooden caps. Bound any
  // rise above the wood at the centre, even if the rail height changes.
  near(crown,fit.wood+(i?.00065:.00045));
  const changed=table.profile.map(([d,h],n)=>[d,n===3?h+.001:h]);
  const higher=pocketIron(spec,L,W,railFit(changed));
  near(Math.max(...higher.skin.attributes.position.array.filter((_,n)=>n%3===1))-crown,.001);
  higher.skin.dispose();
  for(const t of [0,1]){
    const inner=arch(t,0,fit.wood),outer=arch(t,1,fit.wood);
    const depth=q=>(!i||t)?s*q.z-W:i*q.x-L;
    near(depth(outer),fit.outside);
    near(depth(inner),i?fit.inside:Math.abs(z)-W);
    const flange=arch(t,.5,fit.wood);
    near(flange.y,fit.wood);
    const overlap=i?(t?L-i*flange.x:W-s*flange.z):Math.abs(flange.x);
    assert.ok(overlap>half&&overlap-half<.001);
  }
  const arc=slateArc(spec,L,W,fit);
  for(let j=0;j<=64;j++){
    const p=arc(j/64,0,0);
    near(Math.hypot(p.x-x,p.z-z),r);
    assert.ok(i*(p.x-x)+s*(p.z-z)<0,'cloth crosses the rear of the bag');
  }
  const c=chute([z,x,r,i,s]);
  const {N,K,strand,lace,crossing}=pocketNet(c,i,s,fit,L,W,tieAt);
  for(let k=0;k<K;k++)for(let j=0;j<N;j++){
    const knot=crossing(j,k);
    const left=strand(j,k,1),right=strand(j+k,k,-1);
    assert.ok(knot.distanceTo(left)<=.00121&&knot.distanceTo(right)<=.00121,'unbound cotton wrap');
    near(knot.distanceTo(crossing(j+N,k)),0);
    near(knot.y,left.y)
  }
  let ties=0;
  for(let j=0;j<N;j++)for(const sign of [-1,1]){
    const upper=lace(j,sign);
    if(upper.length){
      const shared=lace(j-2*sign,-sign);
      near(upper[0].distanceTo(shared[0]),0);
      near(upper.at(-1).distanceTo(strand(j,0,sign)),0);
      near(upper.at(-1).y,netTop);
      for(const p of upper)assert.ok(Math.hypot(p.x-x,p.z-z)>radius);
      ties++;
    }
    for(let k=0;k<=2*K;k++){
      const p=strand(j,k/2,sign);
      if(k===2*K)near(p.y,hoopY);
      if(p.y<-.058)continue;
      const extent=i?Math.hypot(i*p.x-L+half,s*p.z-W+half)-half:s*p.z-W;
      assert.ok(extent<fit.outside-.010,'cotton penetrates the leather apron');
      const [cx,cz]=c.center(k/(2*K));
      assert.ok(Math.hypot(p.x-cx,p.z-cz)>radius+.002,'net blocks the ball path');
    }
  }
  assert.ok(ties>=20&&ties<=28);
  assert.ok(lowest<-.05);
  const key=!!i;
  if(mirrors.has(key)){
    const other=mirrors.get(key);
    assert.equal(points.length,other.length);
    points.forEach((v,k)=>near(v,other[k]));
  }else mirrors.set(key,points);
  skin.dispose();
}
console.log('PASS six flush pocket joints, mirrored lips, clear openings and attached nets');

for(const side of [false,true]){
  const stations=side?table.end:table.corner;
  const path=jawPath(stations,side);
  for(const [x,y] of stations)assert.ok(path.some(([u,v])=>x===u&&y===v));
  const [x,y]=path.at(-2),[u,v]=path.at(-1);
  assert.ok(Math.abs((v-y)/(u-x))<.006,'jaw must meet the straight without a kink');
  for(let i=1;i<path.length;i++){
    const [x,y]=path[i],[u,v]=path[i-1];
    assert.ok(y>=0&&y<=v&&Math.hypot(x-u,y-v)<.0021);
    if(side)assert.ok(x>=stations[0][0],'return narrows the throat');
  }
}
const section=cushionSection(table.profile);
const nose=section.findIndex(([r])=>r===0);
assert.deepEqual(section[nose],[0,.032]);
const flat=section.flatMap(([,y],i)=>y===.038?[i]:[]);
assert.ok(section[flat.at(-1)][0]-section[flat[0]][0]>=.038);
for(const [r,y] of section.slice(nose)){
  assert.ok(y<=Math.min(.038,.032+2*r)+1e-8,'surface exceeds cue envelope');
}
function checkBank(origin,along,out,span,side){
  const parts=coveredRail(table,origin,along,out,span,side);
  for(const g of parts){
    for(const k of ['position','uv','normal'])assert.ok(g.attributes[k].array.every(Number.isFinite));
  }
  const {position:p,uv}=parts[0].attributes;
  assert.ok(parts[0].index.array.every(i=>i<p.count));
  let ends=0;
  for(let j=0;j<p.count;j+=section.length){
    const q=V().fromBufferAttribute(p,j+nose).sub(origin);
    near(uv.getY(j+nose),0);
    if(Math.abs(q.dot(out))>1e-7)continue;
    near(q.y,.032);
    const s=q.dot(along);
    near(s,ends===0?(side ? .129 : .116):span-.116);
    for(let i=flat[0];i<=flat.at(-1);i++){
      const v=V().fromBufferAttribute(p,j+i).sub(origin);
      near(v.y,.038);near(v.dot(along),s);near(v.dot(out),section[i][0]);
    }
    ends++;
  }
  assert.equal(ends,2);
  for(const g of parts)g.dispose();
}
for(const s of [-1,1]){
  checkBank(V(s*L,0,-W),V(0,0,1),V(s,0,0),2*W,false);
  for(const i of [-1,1])checkBank(V(0,0,s*W),V(i,0,0),V(0,0,s),L,true);
}
console.log('PASS six level cushion tops, jaw control points, throat width and tangent transitions');
