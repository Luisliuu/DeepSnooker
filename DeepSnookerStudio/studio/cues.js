// Turned in millimetres from the apex of the tip towards the butt (-Y).
// +Z is the sighting face. All surface detail stays inside clearance.py's sweep.
import * as T from './vendor/three.js';
import {shaftRadius as radius,tipRadius} from './rig.js';
import {texture} from './interior.js';
import {equipmentPreview} from './equipment.js';
import {polishedBrass} from './materials.js';
import {designs,matchingCue,shafts,cueParts,configureCue,cueControls,saveCue,restoreCue} from './catalogue.js';

const pi=Math.PI;

const random=seed=>()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);

// Ring spacing (mm), grain runout and the colour of the planed blank.
// Each front has its own cut as well as a different stain.
const cuts={
  ash:[9132,1.76,139,221,190,146],honey:[7143,2.13,155,209,163,102],
  smoked:[3389,1.92,172,175,124,85],fine:[9361,1.32,106,230,205,167],
  maple:[5811,0,0,234,199,148],birdseye:[7919,0,0,235,210,169]
};

function shaftMap(kind){
  const [seed,gap,run,red,green,blue]=cuts[kind],rand=random(seed);
  const field=Float32Array.from({length:65536},()=>rand()*2-1);
  const sample=(u,v,count)=>{
    let x=u*count,y=v;
    const a=Math.floor(x),b=Math.floor(y)*521;
    x-=a;y-=Math.floor(y);x=x*x*(3-2*x);y=y*y*(3-2*y);
    const l=b+(a&(count-1)),r=b+((a+1)&(count-1));
    return (1-y)*((1-x)*field[l&65535]+x*field[r&65535])+
      y*((1-x)*field[(l+521)&65535]+x*field[(r+521)&65535])
  };
  // A bird's eye bends the neighbouring fibres. Work in unwrapped mm
  // and take the shortest arc across the back seam of the turned blank.
  const eyes=[];
  if(kind==='birdseye')for(let i=0;i<76;i++){
    const u=rand(),t=rand()*1025,count=1+Math.floor(3*rand());
    for(let n=0;n<count;n++)eyes.push({
      u:(1+u+.19*(rand()-.5))%1,t:t+rand()*19,size:.44+.54*rand(),skew:rand()-.5,
      length:.25+.47*rand(),tone:.48+.5*rand()
    })
  }
  return texture(512,4096,(ctx,w,h)=>{
    const image=ctx.createImageData(w,h),d=image.data;
    const fine=kind==='fine';
    for(let j=0;j<h;j++){
      const t=1050*(j+.5)/h,r=radius(t);
      const lean=.0041*Math.sin(t*.016)+.0026*Math.sin(t*.029+seed)+.004*sample(.1,t/160,8);
      const drift=gap?t/run+.055*Math.sin(t*.012+seed)+.024*Math.sin(t*.032):0;
      const nearby=eyes.filter(e=>Math.abs(t-e.t)<9);
      const end=Math.max(0,1-t/130)**2;
      for(let i=0;i<w;i++){
        const u=(i+.5)/w,b=4*(i+j*w);
        const wobble=sample(u,t/76,8);
        let s=u+lean+.00145*wobble+.00048*sample(u,t/21,16);
        let figure=0;
        if(gap){
          // Intersect gently wandering growth rings with the taper. The
          // reverse face runs out the other way. Break up the earlywood
          // lines with short longitudinal chains of open vessels.
          const face=Math.cos(2*pi*(s-.5)),depth=1-Math.abs(face);
          const peak=(Math.sqrt(depth+.0025)-.05)/.951249;
          const layer=Math.sign(face)*(1-.64*depth-.36*peak);
          const p=drift+layer*r/gap+.034*wobble+.011*sample(s,t/9,64);
          const phase=p+.066*Math.sin(2.1*p+seed)+.019*Math.sin(4.63*p);
          const edge=phase-Math.round(phase);
          const pores=sample(s,t/11,128),short=sample(s,t/3.7,256);
          const cut=edge+.023*pores+.012*short;
          const line=Math.exp(-cut*cut*(fine?740:490));
          const band=Math.exp(-((cut-.059)**2)*94);
          const pigment=.52+.30*sample(s,t/22,64)+.14*sample(s,t/6,32);
          const open=Math.max(0,short+.44*pores);
          figure=(fine?.75:1)*(.053*Math.exp(-((cut+.146)**2)*39)
            -line*(.043+.35*pigment+.41*open)-band*(.046+.31*open)-.024*Math.sin(phase*2*pi))
        }else{
          for(const e of nearby){
            const diff=u-e.u,x=(diff-Math.round(diff))*2*pi*r/e.size,y=(t-e.t)/e.size;
            const cross=x+y*e.skew+.15*Math.sin(y*1.5);
            const d2=cross**2+e.length*y*y;
            if(d2>30)continue;
            const nick=sample(u,t*1.32,128),ring=Math.sqrt(d2)+.21*nick;
            const halo=Math.exp(-d2*.17);
            figure+=e.tone*(-.52*Math.exp(-ring*ring*2.1)+.064*Math.exp(-((ring-1)**2)*4)
              -.083*Math.exp(-((ring-1.56)**2)*8)*Math.max(0,.63+cross*.62+nick)+.083*cross*halo);
            s-=cross*.020*halo
          }
          // Fiddleback bands cross the longitudinal grain and taper off
          // unevenly as the figure turns around the shaft.
          const fold=sample(s,t/24,4),runout=sample(s,t/13,8);
          const ripple=t*.404+3.5*fold+.84*runout+.26*sample(s,t/10,16);
          const strength=kind==='maple'?.053+.03*wobble+.028*fold:.012;
          figure+=strength*(Math.sin(ripple)+.27*Math.sin(2*ripple+.54))+.018*runout
        }
        const warp=s+.0012*sample(u,t/30,32);
        const rays=sample(warp,t/44,32),strands=sample(warp,t/19,128);
        const vessel=sample(warp,t/4.8,256),fuzz=sample(warp,t/2,128);
        const pores=Math.max(0,.56*strands+.71*vessel+.61*fuzz-.42);
        const fibres=.086*rays+.087*strands+.049*vessel+.031*fuzz-.24*pores;
        const grain=figure+(gap?1:.69)*fibres+.043*(rand()-.5)+.038*wobble;
        // Faded traces of chalk near the ferrule cling more to open grain.
        const chalk=end*(.65+.24*sample(u,t/15,16)+.68*pores);
        d[b]=red+186*grain-43*chalk;
        d[b+1]=green+199*grain-20*chalk;
        d[b+2]=blue+203*grain+14*chalk;
        d[b+3]=255
      }
    }
    ctx.putImageData(image,0,0)
  })
}

function timber(kind){
  if(Object.hasOwn(shafts,kind))return shaftMap(kind);
  const rng=random(66+kind.charCodeAt(0));
  const base={ebony:[30,20,17],olive:[174,120,54],rose:[140,58,33],
    snake:[154,76,39],burl:[188,122,69],tulip:[198,113,77],macassar:[74,46,34]}[kind];
  return texture(384,2048,(c,w,h)=>{
    const img=c.createImageData(w,h),d=img.data;
    const profile=Array.from({length:w},(_,i)=>{
      const a=2*pi*(i/w-.5);
      return [Math.cos(a),Math.sin(a),Math.cos(7*a),Math.sin(16*a)]
    });
    for(let j=0;j<h;j++){
      const t=800+660*j/h;
      const lean=.035*Math.sin(t*.013)+.014*Math.sin(t*.037);
      for(let i=0;i<w;i++){
        const [x,z,wave,burr]=profile[i],n=4*(i+j*w);
        const v=x+z*lean+.007*wave;
        const grain=i*.77+1.2*Math.sin(t*.021+wave)+.7*Math.sin(t*.014+z*4);
        let f=.021*(rng()-.5)+.019*Math.sin(grain)+.018*Math.cos(grain*2.04);
        const line=18*z+6*v+wave+2.5*Math.sin(t*.061+z*4)+1.3*Math.cos(t*.117+x*7);
        const slow=22*v-14*z+.56*Math.sin(t*.033+wave)+1.18*Math.cos(x*6+t*.016);
        const vein=Math.sin(slow+.38*Math.sin(line))*.5+.5;
        if(kind==='burl'){
          const whorl=6*Math.sin(line*.48)+5*Math.cos(t*.137+3*z+wave)+3*Math.sin(slow*.56);
          f+=.133*Math.sin(whorl)+.087*Math.cos(whorl*2.38)+.089*burr-.37*Math.cos(whorl*.495)**12
        }else if(kind==='snake'){
          const bar=Math.sin(t*.56+2.4*x+wave+.57*Math.sin(line))+.36*Math.sin(t*.94+z*5);
          f+=.17*vein-.53*Math.max(0,bar)**2*(.28+.72*vein)-.21*Math.sin(line*2)**8
        }else if(kind==='macassar'||kind==='ebony'){
          f+=(kind==='ebony'?.26:1)*(.56*Math.sin(slow)+.23*Math.sin(slow*3.2)+.19*Math.cos(line))
        }else{
          f+=.126*Math.sin(line)+.069*Math.sin(line*3.7)+.069*burr-.24*Math.cos(line*2)**10;
          if(kind==='tulip')f+=.16-.34*vein
        }
        f+=.04*Math.sin(grain*.52)+.045*(rng()-.5);
        for(let k=0;k<3;k++)d[n+k]=base[k]*(1+f*(1+.19*k));
        d[n+3]=255
      }
    }
    c.putImageData(img,0,0);
    for(let i=0;i<5600;i++){
      c.fillStyle=rng()<.86?'#2e100e30':'#ffddac30';
      c.fillRect(w*rng(),h*rng(),.22+rng()*.82,2+24*rng()**3)
    }
  })
}

// The joins are actual edges shared by adjacent cut surfaces. A rounded
// point is the intersection of the shaft and a plane at a shallow angle.
function blank(add,first,last,material,shaft=false,flat=false){
  const positions=[],uv=[],indices=[],segments=160;
  const rows=flat||shaft?40:10;
  for(let j=0;j<=rows;j++)for(let i=0;i<=segments;i++){
    const u=i/segments,a=(u-.5)*2*pi;
    const t=T.MathUtils.lerp(first(a),last(a),j/rows),r=radius(t);
    const x=r*Math.sin(a),z=flat?Math.min(r*Math.cos(a),12.9+(1444-t)*.009):r*Math.cos(a);
    positions.push(x,-t,z);uv.push(u,1-(shaft?t/1050:(t-800)/660));
    const b=j*(segments+1)+i;
    if(i&&j)indices.push(b-segments-2,b-1,b,b-segments-2,b,b-segments-1)
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(indices);
  // Continue the specular lobe across flush inlays and the UV seam.
  const normals=[];
  for(let k=0;k<positions.length;k+=3){
    const [x,y,z]=positions.slice(k,k+3);
    if(flat&&z>=12.9+(1444+y)*.009-.0001)normals.push(0,-.009,1);
    else{
      const r=radius(-y),slope=(radius(.1-y)-radius(-.1-y))/.2;
      normals.push(x/r,slope,z/r)
    }
  }
  g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));return add(g,material)
}
// A disk UV continues over the shoulder onto the burnished hide. Mapping
// by distance along the profile avoids a seam or a pinch at the impact point.
function leatherTip(){
  const rng=random(1719),tip=tipRadius,steps=128;
  const profile=Array.from({length:33},(_,i)=>{
    const r=(tip-.18)*i/32;
    return [9.6-Math.sqrt(9.6**2-r*r),r]
  });
  profile.push([1.23,tip-.119],[1.30,tip-.068],[1.38,tip-.036],[1.50,tip-.012],
    [1.78,tip],[2.34,tip],[3.85,tip-.012],[4.72,tip-.015],[4.92,tip-.04]);
  const distance=[0];
  for(let i=1;i<profile.length;i++){
    const [t,r]=profile[i],[prev,r0]=profile[i-1];
    distance.push(distance[i-1]+Math.hypot(t-prev,r-r0))
  }
  const span=2*distance.at(-1)+.3,n=profile.length;
  const g=new T.LatheGeometry(profile.reverse().map(([t,r])=>new T.Vector2(r,-t)),steps);
  const uv=g.attributes.uv;
  for(let i=0;i<uv.count;i++){
    const angle=2*pi*Math.floor(i/n)/steps,r=distance[n-1-i%n]/span;
    uv.setXY(i,.5+r*Math.cos(angle),.5+r*Math.sin(angle))
  }
  const lattice=Float32Array.from({length:65536},()=>rng()*2-1);
  const noise=(x,y)=>{
    const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j,k=i+j*319;
    return (1-b)*((1-a)*lattice[k&65535]+a*lattice[k+1&65535])+
      b*((1-a)*lattice[k+319&65535]+a*lattice[k+320&65535])
  };
  const size=768;
  let relief;
  const map=texture(size,size,(ctx,w,h)=>{
    const image=ctx.createImageData(w,h),d=image.data;
    relief=ctx.createImageData(w,h);
    const mask=relief.data,smooth=T.MathUtils.smoothstep;
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const x=span*((i+.5)/w-.5),y=span*((j+.5)/h-.5),k=4*(i+j*w);
      const r=Math.hypot(x,y),angle=Math.atan2(y,x);
      const mottling=noise(x*1.32,y*1.32),patch=noise(x*4,y*4);
      const fine=noise(x*15,y*15),grain=rng()-.5;
      const fibres=noise(x*5+y*2,y*31-x*13);
      const nick=grain*.063+fine*.067+patch*.15+mottling*.089;
      // Wiped, slightly compressed centre. Short arcs left by the chalk
      // break up at the shoulder, revealing flecks of the underlying hide.
      const wear=1-smooth(Math.hypot(x-.26,y+.25)+nick*2,.32,1.78);
      const scour=Math.sin(33*Math.hypot(x-1.38,y+.6)+patch*.84);
      const pores=Math.max(0,grain+.47*fine+.23*fibres-.39);
      const coverage=1-smooth(r+nick*1.62+pores*.65,4.69,5.30);
      const blue=coverage*(1-.18*wear-.27*pores)+
        (1-coverage)*Math.max(0,2.6*pores-.23)*(1-smooth(r,5.1,6.18));
      const coat=Math.min(1,blue);
      const powder=16*mottling+17*patch+23*fine+48*grain+6*scour+10*fibres-48*pores;
      // The side is darker and smoother from burnishing. Fine compressed
      // grain follows the circumference, without painted dividing rings.
      const line=noise(9*Math.cos(angle)+4*Math.sin(angle),r*19+.5*patch);
      const cut=12*line+8*patch+7*mottling+12*grain-41*pores;
      const hide=cut+14*Math.exp(-((r-5.3)**2)*5)-13*smooth(r,8.03,8.45);
      const edge=1-smooth(Math.abs(r-5.39+nick*.63),0,.23);
      const dust=edge*(.14+.34*Math.max(0,patch+fine))+.38*pores*(1-smooth(r,5.46,6.84));
      d[k]=(82+hide)*(1-coat)+(70+powder)*coat+12*dust;
      d[k+1]=(51+hide*.82)*(1-coat)+(139+powder)*coat+78*dust;
      d[k+2]=(39+hide*.68)*(1-coat)+(160+powder)*coat+128*dust;
      d[k+3]=255;
      mask[k]=125+cut*1.6+coat*(34+powder*1.66);
      mask[k+1]=112+19*line+coat*(130-17*wear)+12*fine;
      mask[k+3]=255
    }
    ctx.putImageData(image,0,0)
  });
  const surface=texture(size,size,c=>c.putImageData(relief,0,0));
  surface.colorSpace=T.NoColorSpace;
  const m=new T.MeshStandardMaterial({name:'Chalked leather',map,bumpMap:surface,bumpScale:.000042,
    roughnessMap:surface,roughness:1,metalness:0});
  return {g,m}
}

function hardware(field){
  // Directional wear in the ferrule modulates roughness, not its base colour.
  const brushed=texture(384,256,(c,w,h)=>{
    const rng=random(331),b=c.createImageData(w,h);
    for(let y=0;y<h;y++){
      const lane=24*rng(),nick=rng()<.025?42:0;
      for(let x=0;x<w;x++){
        const bevel=1-T.MathUtils.smoothstep(Math.min(y,h-1-y),0,9);
        const v=178+lane+29*rng()+nick+25*bevel+9*Math.sin(x*.096+y*.013);
        b.data.set([v,v,v,255],(y*w+x)*4)
      }
    }
    c.putImageData(b,0,0)
  });
  const silver=polishedBrass(field,brushed);
  silver.color.setHex(0xd4dbde);silver.roughness=.29;silver.name='Satin nickel';
  return {brass:polishedBrass(field,brushed),silver,hide:leatherTip()}
}

function makeModel(id,joint,wood,kit){
  const model=new T.Group(),spec=designs[id];
  const {hide}=kit,metal=spec.silver?kit.silver:kit.brass;
  model.scale.setScalar(.001);
  const add=(g,m)=>{const mesh=new T.Mesh(g,m);model.add(mesh);return mesh};
  const mat=(color,roughness,metalness=0,map=null)=>new T.MeshStandardMaterial({color,roughness,metalness,map});
  const turn=(profile,m,steps=96)=>add(new T.LatheGeometry(profile.slice().reverse().map(([t,r])=>new T.Vector2(r,-t)),steps),m);
  const black=mat(0x120f10,.39),tip=tipRadius;
  add(hide.g,hide.m).name='Leather tip';
  turn([[4.92,tip-.04],[5.13,tip-.04]],black);
  // Keep the central barrel cylindrical. Support rings isolate the
  // polished bevels so their normals don't run down the whole ferrule.
  const ferrule=turn([[5.13,tip-.04],[5.15,tip-.017],[5.18,tip-.004],[5.21,tip],
    [5.27,tip],[15.53,tip],[15.60,tip],[15.64,tip-.006],[15.68,tip-.03]],metal);
  ferrule.name='Ferrule';
  const {position,uv}=ferrule.geometry.attributes;
  for(let i=0;i<uv.count;i++)uv.setY(i,(-position.getY(i)-5.13)/10.55);
  turn([[15.68,tip-.03],[15.8,tip]],black,160);
  const fixed=t=>()=>t;
  const cut=(a,top,depth)=>top+depth*(1-Math.max(Math.abs(Math.cos(a)),Math.abs(Math.sin(a))))/.29289322;
  // Both sides use the same radial station at a joint. Successive veneer
  // layers share the previous cut, including at the heels of the points.
  let point=a=>spec.border?cut(a,833,180):cut(a,891,137);
  // The shaft timber and ferrule finish are fitted when the cue is ordered.
  blank(add,fixed(15.8),point,black,true).name='Shaft';
  for(const color of spec.border||[]){
    const prev=point;point=a=>prev(a)+8;
    blank(add,prev,point,mat(color,.36))
  }
  const ebony=wood('ebony');
  if(joint){
    blank(add,point,fixed(1035),ebony);
    // Roll both lips into a recessed dark mating line. The outside edges
    // meet the ebony at its exact diameter, with the same radial divisions.
    const shoulder=(a,b)=>turn([[a,radius(a)],[a+.08,radius(a+.08)],
      [a+.16,radius(a+.16)],[b-.16,radius(b-.16)],[b-.08,radius(b-.08)],[b,radius(b)]],metal,160);
    shoulder(1035,1040.42).name='Joint shaft';
    turn([[1040.42,radius(1040.42)],[1040.49,radius(1040.49)-.055],
      [1040.61,radius(1040.61)-.055],[1040.68,radius(1040.68)]],black,160);
    shoulder(1040.68,1046).name='Joint butt';
    point=fixed(1046)
  }
  if(spec.facing){
    // Single front splice cut from a flat, or four opposing wedges. Clip
    // the single splice on the hidden half so it cannot wrap into a band.
    let seam=a=>spec.single?Math.min(1443,1056+432*(1-Math.cos(a))):cut(a,1064,195);
    blank(add,point,seam,ebony,false,spec.single);
    for(const color of spec.lines){
      const prev=seam;seam=a=>Math.min(1443,prev(a)+(spec.spacing||12));
      blank(add,prev,seam,mat(color,.34),false,spec.single)
    }
    const inner=a=>spec.single?Math.min(1443,1228+472*(1-Math.cos(a))):cut(a,1202,145);
    blank(add,seam,inner,wood(spec.facing),false,spec.single);
    blank(add,inner,fixed(1443),ebony,false,true)
  }else blank(add,point,fixed(1443),ebony,false,true);

  const badge=texture(768,288,(c,w,h)=>{
    const enamel=c.createLinearGradient(0,0,w*.17,h);
    enamel.addColorStop(0,'#322c26');enamel.addColorStop(.42,spec.silver?'#14202b':'#161311');
    enamel.addColorStop(1,'#080707');c.fillStyle=enamel;c.fillRect(0,0,w,h);
    c.strokeStyle=c.fillStyle=spec.silver?'#e4ebf1':'#ecc58a';c.textAlign='center';
    for(const [inset,weight] of [[12,10],[24,3]]){
      c.beginPath();c.ellipse(w/2,h/2,w/2-inset,h/2-inset,0,0,pi*2);c.lineWidth=weight;c.stroke()
    }
    c.font='bold 75px Georgia,serif';c.fillText('DeepSnooker',384,161);
    c.font='32px Georgia,serif';c.fillText('—   '+spec.code+'   —',384,212);
    for(const x of [80,688]){c.beginPath();c.arc(x,144,7,0,2*pi);c.fill()}
  });
  // The oval sits on the planed flat. Its rolled rim stays below the
  // cylinder of the uncut shaft even at the widest point.
  const flat=new T.Group();flat.position.set(0,-1394,13.385);flat.rotation.x=.009;
  flat.rotation.z=pi/2;
  const plate=add(new T.CircleGeometry(1,80),mat(0xffffff,.28,.23,badge));
  plate.scale.set(15.9,5.4,1);
  const rim=add(new T.TorusGeometry(1,.013,8,96),metal);
  rim.scale.set(15.9,5.4,9);
  for(const piece of [plate,rim]){
    piece.position.copy(flat.position);piece.quaternion.copy(flat.quaternion)
  }
  // Flat also crosses the tail collar. Cut a flush recess for an extension.
  const collar=turn([[1443,radius(1443)],[1443.6,radius(1443)],[1444,14.55],[1448,14.55],[1449,14.21],[1450,13.25],[1450,7.3]],black);
  const p=collar.geometry.attributes.position;
  for(let i=0;i<p.count;i++)p.setZ(i,Math.min(p.getZ(i),12.9+(1444+p.getY(i))*.009));
  collar.geometry.computeVertexNormals();
  const socket=[[1450,7.3],[1450,7.08],[1449.82,6.92],[1449.82,5.26],[1449.62,5.05]];
  for(let k=0;k<8;k++)socket.push([1449.5-k,4.86],[1449.23-k,4.63],[1448.79-k,4.9]);
  turn([...socket,[1441,4.86]],metal).name='Extension socket';
  turn([[1441,4.86],[1441,0]],black);
  return model
}

export function cueRack(renderer,field,tableSample){
  const cue=new T.Group(),models=new Map(),woods=new Map(),partsKit=hardware(field);
  // Fine longitudinal burnishing. Keep the pore relief separate from
  // the dark growth rings so the wood never reads as carved grooves.
  const polish=texture(512,512,(ctx,w,h)=>{
    const rand=random(5743);
    ctx.fillStyle='#999';ctx.fillRect(0,0,w,h);
    for(let i=0;i<26000;i++){
      const x=rand()*w,y=rand()*h,length=1+27*rand()**3;
      ctx.fillStyle=rand()<.35?'#5247396b':'#f9eac840';
      ctx.fillRect(x,y,.4+rand(),length);
      if(y+length>h)ctx.fillRect(x,y-h,1,length)
    }
  });
  polish.colorSpace=T.NoColorSpace;polish.repeat.y=13;
  function wood(kind){
    if(!woods.has(kind)){
      const map=timber(kind),satin=Object.hasOwn(shafts,kind);
      const mat=new T.MeshPhysicalMaterial({name:kind,map,roughness:satin?.80:.31,clearcoat:satin?.10:.38,
        clearcoatRoughness:satin?.39:.27,bumpMap:satin?polish:map,bumpScale:satin?.000024:.000018,
        roughnessMap:satin?polish:null});
      if(satin){
        mat.onBeforeCompile=s=>{
          // Project the cylindrical normal across the view of the shaft.
          // Soft grazing reflections break up over the open, darker pores.
          s.vertexShader='varying vec3 stickAxis;\n'+s.vertexShader.replace('#include <begin_vertex>',
            '#include <begin_vertex>\nstickAxis=normalize(mat3(modelViewMatrix)*vec3(0.,1.,0.));');
          s.fragmentShader='varying vec3 stickAxis;\n'+s.fragmentShader.replace('#include <map_fragment>',`
            vec3 grain=texture2D(map,vMapUv,-.48).rgb;
            diffuseColor.rgb*=grain;`).replace('#include <roughnessmap_fragment>',`
            #include <roughnessmap_fragment>
            roughnessFactor+=.14*(.42-grain.g);`).replace('#include <opaque_fragment>',`
            vec3 sight=isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition);
            vec3 across=cross(stickAxis,sight);
            float flank=dot(normal,across)/max(length(across),.0001);
            float wash=exp2(-30.*pow(abs(flank-.34),2.));
            float fill=exp2(-64.*pow(abs(flank+.72),2.));
            outgoingLight*=1.-.43*flank*flank;
            outgoingLight+=(vec3(.093,.082,.061)*wash+vec3(.022,.030,.032)*fill)
              *clamp(grain.g*1.66,0.,1.)*clamp(1.57-roughnessFactor,.45,1.25);
            #include <opaque_fragment>`)
        }
      }else{
        // Narrow reflections following the polished butt pick up the
        // sighting flat and continue seamlessly over the figured timber.
        mat.onBeforeCompile=s=>{
          s.vertexShader='varying vec3 buttAxis;\n'+s.vertexShader.replace('#include <begin_vertex>',
            '#include <begin_vertex>\nbuttAxis=normalize(mat3(modelViewMatrix)*vec3(0.,1.,0.));');
          s.fragmentShader='varying vec3 buttAxis;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
            vec3 eye=isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition);
            vec3 crossAxis=cross(buttAxis,eye);
            float flank=dot(normal,crossAxis)/max(.001,length(crossAxis));
            float strip=exp2(-155.*pow(abs(flank-.47),2.));
            float fill=exp2(-92.*pow(abs(flank+.73),2.));
            float gleam=.53+.47*min(1.,diffuseColor.r*2.);
            outgoingLight+=gleam*(vec3(.12,.106,.084)*strip+vec3(.04,.049,.052)*fill);
            #include <opaque_fragment>`)
        }
      }
      woods.set(kind,mat)
    }
    return woods.get(kind)
  }
  function fit(group,input){
    const {shaft,butt,joint,key}=cueParts(input);
    if(group.name===key)return;
    // 16 possible cuts. Live and inspection copies share buffers, never
    // the mutable mesh bindings. Changing just the shaft reuses the cut.
    const cut=butt+Number(joint);
    if(group.userData.cut!==cut){
      if(!models.has(cut))models.set(cut,makeModel(butt,joint,wood,partsKit));
      group.clear();group.add(models.get(cut).clone());group.userData.cut=cut
    }
    group.getObjectByName('Shaft').material=wood(shaft);
    group.getObjectByName('Ferrule').material=shaft==='smoked'?partsKit.silver:partsKit.brass;
    group.name=key
  }
  const select=input=>fit(cue,input);
  // Render a second view of the same meshes. Offscreen only, so this never
  // changes a recording, the playing camera, or the position of the live cue.
  const gallery=new T.Scene(),swivel=new T.Group(),lens=new T.OrthographicCamera();
  gallery.add(swivel,new T.HemisphereLight(0xfff7ea,0xc6d6de,1.04));
  for(const [x,y,z,power,color] of [[-1,4,2,2.7,0xffefdc],[1,-3,-1,.85,0xffdaac],[2,1,-3,2.6,0xfff6ed]]){
    const light=new T.DirectionalLight(color,power);light.position.set(x,y,z);gallery.add(light)
  }
  lens.position.z=2;
  // Stations measured from the tip. Frame the entire decorated handle on
  // selection, keeping the small maker's plate as its own, closer view.
  const parts={whole:[725,1540],tip:[13,44],face:[4,35],grain:[405,224],
    joint:[1040.55,100],splice:[1155,272],butt:[1209,541],end:[1395,146]};
  const tilt={tip:-.43,face:-1.22,butt:.12,end:.31,grain:-.67};
  let target,buffer,image,layer,backdrop,backKey,profileKey,sample;
  // One small render target on the playing renderer. Transfer only the
  // requested rectangle and reuse the buffers through a drag.
  function capture(w,h,render){
    const previous=renderer.getRenderTarget(),alpha=renderer.getClearAlpha();
    const clear=renderer.getClearColor(new T.Color());
    if(!target){
      // The inspection canvases already render at 1080px or wider and
      // downsample in CSS. Read this target directly: resolving an MSAA
      // buffer before readback can alias the read/draw FBOs on SwiftShader.
      // The table renderer and the depth-of-field pass keep their own AA.
      target=new T.WebGLRenderTarget(w,h,{samples:0,colorSpace:T.SRGBColorSpace});
      layer=document.createElement('canvas');
    }
    if(w>target.width||h>target.height)target.setSize(Math.max(w,target.width),Math.max(h,target.height));
    if(!image||image.width!==w||image.height!==h){
      layer.width=w;layer.height=h;
      image=layer.getContext('2d').createImageData(w,h);
      buffer=new Uint8Array(w*h*4)
    }
    try{
      target.viewport.set(0,0,w,h);
      renderer.setRenderTarget(target);renderer.setClearColor(0,0);render();
      renderer.readRenderTargetPixels(target,0,0,w,h,buffer)
    }finally{
      renderer.setRenderTarget(previous);renderer.setClearColor(clear,alpha)
    }
    for(let y=0;y<h;y++)image.data.set(buffer.subarray(y*w*4,(y+1)*w*4),(h-1-y)*w*4);
    layer.getContext('2d').putImageData(image,0,0);
    return layer
  }
  function portrait(w,h,part,roll,strip=false,range=parts[part]){
    const [centre,span]=range,width=span*.001,height=width*h/w;
    const obj=swivel.children[0];obj.position.y=centre*.001;obj.rotation.y=roll;
    const angle=strip?0:part==='face'?.043:part==='whole'?.22:part==='butt'?.20:.129;
    swivel.rotation.set(0,tilt[part]??0,-pi/2+angle,'YZX');
    Object.assign(lens,{left:-width/2,right:width/2,bottom:-height/2,top:height/2,near:.1,far:4});
    lens.updateProjectionMatrix();
    return capture(w,h,()=>renderer.render(gallery,lens))
  }
  function inspect(canvas,input,part,roll,profile,range){
    const ctx=canvas.getContext('2d'),survey=part==='survey';
    // The full-length viewer needs high resolution only on the shaft.
    const w=survey?1080:canvas.width,h=survey?440:canvas.height;
    fit(swivel,input);
    const cloth=part==='cloth';
    const key=[input.baize,input.venue,input.finish,cloth,cloth&&input.cueTone,
      cloth&&input.cueWear,cloth&&input.dots,cloth&&input.dotSize,w,h].join('/');
    if(key!==backKey){
      sample??=tableSample();
      backdrop??=document.createElement('canvas');
      backdrop.width=w;backdrop.height=h;
      const bed=backdrop.getContext('2d');
      bed.drawImage(capture(w,h,()=>sample(w/h,cloth,input)),0,0);
      if(!cloth){
        const soft=bed.createRadialGradient(w*.52,h*.44,h*.1,w*.5,h*.5,w*.63);
        soft.addColorStop(0,'#020a0717');soft.addColorStop(1,'#010907b3');
        bed.fillStyle=soft;bed.fillRect(0,0,w,h)
      }
      backKey=key
    }
    ctx.drawImage(backdrop,0,0,canvas.width,canvas.height);
    if(survey){
      const {width,height}=canvas;
      const slice=height/2;
      ctx.save();
      ctx.shadowColor='#000c';ctx.shadowBlur=10;ctx.shadowOffsetY=9;
      ctx.drawImage(portrait(width,slice,'whole',roll,true),0,0);
      ctx.shadowBlur=19;ctx.shadowOffsetY=20;
      ctx.drawImage(portrait(width,slice,'survey',roll,true,range),0,slice);
      ctx.restore();
      return
    }
    if(!cloth){
      ctx.save();
      ctx.shadowColor='#000c';ctx.shadowBlur=part==='whole'?7:15;ctx.shadowOffsetY=part==='whole'?6:15;
      ctx.drawImage(portrait(w,h,part,roll),0,0);
      ctx.restore()
    }
    if(profile&&profileKey!==swivel.name){
      const g=profile.getContext('2d');
      g.clearRect(0,0,profile.width,profile.height);
      g.drawImage(portrait(profile.width,profile.height,'whole',0,true),0,0);
      profileKey=swivel.name
    }
  }
  // Aim a real room camera at the fitted, elevated shaft. Project its two
  // endpoints onto the horizontal and vertical camera axes so the crop stays
  // on the timber even at steep elevations and on small portrait screens.
  function sideView(aspect,whole){
    const axis=new T.Vector3(0,-1,0).applyQuaternion(cue.quaternion);
    const yaw=Math.atan2(axis.x,axis.z)+1.22,pitch=.64;
    const up=new T.Vector3(-Math.sin(yaw)*Math.sin(pitch),Math.cos(pitch),-Math.cos(yaw)*Math.sin(pitch));
    const right=new T.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
    const normal=new T.Vector3().crossVectors(right,up);
    const half=whole?.775:.28;
    const h=Math.abs(axis.dot(up))*half+.05,w=Math.abs(axis.dot(right))*half+.043;
    const depth=Math.abs(axis.dot(normal))*half;
    return {centre:cue.position.clone().addScaledVector(axis,whole?.71:1.21),
      azimuth:yaw*180/pi,pitch:pitch*180/pi,
      distance:depth+Math.max(h,w/Math.max(.25,aspect))/Math.tan(18.5*pi/180)}
  }
  return {cue,select,designs,matchingCue,configureCue,cueControls,saveCue,restoreCue,inspect,equipmentPreview,sideView,
    release(){
      target?.dispose();
      target=layer=image=buffer=backdrop=backKey=profileKey=null
    }}
}
