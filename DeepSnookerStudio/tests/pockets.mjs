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
const fit=railFit(table.profile,table.end);
near(fit.wood,.0425);
const mirrors=new Map();
for(const s of [-1,1])for(const i of [-1,0,1]){
  const x=i*1.8095,z=s*(i?.91414:.95978),r=i?.067:.067095;
  const spec=[x,z,r,i,s];
  const {skin,arch,tieAt,gussets}=pocketIron(spec,L,W,fit);
  assert.equal(gussets.length,i?0:2);
  for(const piece of gussets){
    for(const name of ['position','normal','uv','alongArch']){
      assert.ok(piece.attributes[name].array.every(Number.isFinite))
    }
    piece.dispose()
  }
  const {position,normal,uv,alongArch}=skin.attributes;
  for(const attr of [position,normal,uv,alongArch]){
    assert.equal(attr.count,position.count);
    assert.ok(attr.array.every(Number.isFinite));
  }
  assert.ok(skin.index.array.every(n=>n<position.count));
  const half=i?ironJoint.corner:fit.middle;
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
    if(!i&&y>=0)assert.ok(s*position.getZ(k)>=W+fit.join-1e-6,'leather reaches in front of the cloth seam');
    points.push(dx*(i||1),dz*s,y);
    crown=Math.max(crown,y);
    lowest=Math.min(lowest,y);
  }
  // Both shoulders must be flush with the wooden caps. Bound any
  // rise above the wood at the centre, even if the rail height changes.
  near(crown,fit.wood+(i?.00065:.00045));
  const changed=table.profile.map(([d,h],n)=>[d,n===3?h+.001:h]);
  const higher=pocketIron(spec,L,W,railFit(changed,table.end));
  near(Math.max(...higher.skin.attributes.position.array.filter((_,n)=>n%3===1))-crown,.001);
  higher.skin.dispose();
  for(const t of [0,1]){
    const inner=arch(t,0,fit.wood),outer=arch(t,1,fit.wood);
    const depth=q=>(!i||t)?s*q.z-W:i*q.x-L;
    near(depth(outer),fit.outside);
    if(i)near(depth(inner),fit.inside);
    else{
      assert.ok(depth(inner)>fit.depth&&depth(inner)<depth(middle));
      near(Math.abs(inner.x),fit.mouth+.00065);
      const heel=arch(t,.24,fit.wood);
      assert.ok(depth(heel)<depth(inner)&&depth(heel)>fit.join,'side roll must turn forward into the cap');
      assert.ok(heel.y-inner.y>.003,'hide does not roll down into the cheek');
      assert.ok(depth(arch(.5,1,fit.wood))>depth(outer)+.005,'flat rear apron');
      assert.ok(arch(t,.922,-.0607).y>arch(.5,.922,-.0607).y+.010,'skirt must turn up at the ends');
      const end=s>0?t:1-t;
      assert.ok(tieAt(t?1.08:-1.08).distanceTo(arch(end,.031,.0156))<.004,'side eyelet leaves the roll')
    }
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
  const {N,K,strand,lace,crossing,bridge}=pocketNet(c,i,s,fit,L,W,tieAt);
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
      if(!i){
        assert.ok(upper[0].y>.012&&upper[0].y<.020,'upper tie must meet the short return');
        assert.equal(upper.length,6);
        for(let row=1;row<=3;row++){
          const u=j+(row-2)*sign*.5,point=upper[row+1];
          assert.ok(upper[row].y>point.y&&point.y>netTop);
          near(point.distanceTo(bridge(u,row,0)),.00108);
          const other=lace(j+(row-2)*sign,-sign);
          if(other.length)near(point.distanceTo(other[row+1]),.00216)
        }
      }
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
  if(side){
    // Each green nose meets the dark cheek at contact height. The
    // leather rolls between the cap ends farther back in the pocket.
    const s=Math.sign(out.z),t=along.x>0?0:1;
    const {arch,skin,cheek,fold}=pocketIron([0,s*.95978,.067095,0,s],L,W,fit);
    const start=V().fromBufferAttribute(p,nose);
    near(start.distanceTo(cheek(along.x,0,section[nose][1])),0);
    near(start.dot(along),table.end[1][0]);
    assert.ok(fit.middle>fit.mouth&&fit.middle-fit.mouth<fit.roll);
    near(arch(t,.24,.032).dot(along)-fit.middle,.00065);
    near(arch(t,0,.032).dot(along)-start.dot(along),.00065);
    const hem=fold(along.x,1,.4,0);
    assert.ok(hem.dot(along)<fit.middle&&hem.dot(out)-W>fit.join+.009,'uncovered cap end');
    assert.ok(fold(along.x,1,0,0).dot(along)>=fit.mouth+.003);
    for(let j=0;j<p.count;j++){
      const point=V().fromBufferAttribute(p,j).sub(origin);
      if(point.dot(along)>.110)continue;
      assert.ok(point.dot(along)>=table.end[1][0]-1e-6,'baize protrudes into the middle pocket');
      if(point.dot(along)<fit.mouth+.003)assert.ok(point.dot(out)<=fit.join+.00016);
    }
    const reach=arch(t,0,.032).dot(out)-W;
    const rear=cheek(along.x,(fit.depth-fit.join)/(reach-fit.join),.032);
    near(rear.dot(along),table.end[0][0]);near(rear.dot(out)-W,table.end[0][1]);
    // Require a smooth single arch, with no second projecting shoulder.
    let last=Infinity,depth=0;
    for(let k=0;k<=256;k++){
      const q=arch(t+(1-2*t)*k/512,0,.032);
      assert.ok(q.dot(along)<=last+1e-7&&q.dot(out)>=depth-1e-7);
      last=q.dot(along);depth=q.dot(out)
    }
    skin.dispose()
  }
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
console.log('PASS level cushion tops, matched middle-pocket seams, jaw stations and throat widths');
