// One-piece covered pocket irons, tied cotton bags and suspended ball rails.
// Contact points come from the physics table. All dimensions below are metres.
import {chute,netTop,hoopY} from './returns.js';
import * as T from './vendor/three.js';

const V=(...p)=>new T.Vector3(...p),TAU=Math.PI*2;


// Shared by the wood, leather and the lining, from the intersections of
// the extended nose lines. These offsets never move a contact point.
export const ironJoint={middle:.058,corner:.018};

// Sweep a section in order, with metric UVs across the roll and along its arch.
function sweep(rows,section,point){
  const xyz=[],uv=[],indices=[],width=section.length;
  let length=0,prev;
  for(let i=0;i<=rows;i++){
    const t=i/rows,c=point(t,...section[Math.floor(width/2)]);
    if(i)length+=prev.distanceTo(c);
    prev=c;
    let depth=0,p;
    for(let j=0;j<width;j++){
      const q=point(t,...section[j]);
      if(j)depth+=p.distanceTo(q);
      p=q;xyz.push(q.x,q.y,q.z);uv.push(length,depth);
      const a=i*width+j;
      if(j&&i)indices.push(a-width-1,a-1,a,a-width-1,a,a-width)
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(indices);g.computeVertexNormals();
  return g
}

// Trace the sight line to the slate plane. The underside, gold hoop and
// floor lose light with depth only when seen through a real opening. Views
// from the side still see the open net, the elbow and the return wire.
export function pocketShade(spec){
  function hole(corner){
    const [z,x,r]=spec.pockets.find(p=>!!p[3]===corner);
    return 'vec3('+[Math.abs(x),Math.abs(z),r].map(v=>v.toFixed(6)).join(',')+')'
  }
  return `
    if(roomPoint.y<-.011 && cameraPosition.y>.001){
      vec2 slit=abs(mix(cameraPosition.xz,roomPoint.xz,cameraPosition.y/(cameraPosition.y-roomPoint.y)));
      vec3 hole=slit.x<.7?${hole(false)}:${hole(true)};
      float through=1.-smoothstep(hole.z-.003,hole.z+.009,length(slit-hole.xy));
      float shade=smoothstep(.014,.145,-roomPoint.y);
      outgoingLight*=1.-through*shade*.984;
    }
  `
}

// Directional contact shadow on the rolled lip and the hide. A broad
// lobe points away from the table lights and a tight one follows contact.
export const pocketContact=`
  uniform vec3 centers[22];
  uniform int count;
  float localShade(vec3 p,vec3 normalW){
    float shadow=0.;
    for(int i=0;i<22;i++){
      if(i>=count)break;
      vec3 delta=centers[i]-p;
      float d2=dot(delta,delta);
      if(d2>.0081)continue;
      float d=sqrt(d2);
      vec3 dir=delta/max(.0001,d);
      float face=max(0.,dot(normalW,dir));
      float proximity=1.-smoothstep(.026,.068,d);
      vec3 light=normalize(vec3(-p.x*.53,1.33,-p.z*.85));
      float projected=smoothstep(.22,.97,dot(dir,light))*(1.-smoothstep(.032,.09,d));
      shadow=max(shadow,.79*proximity*proximity*face+.43*projected);
    }
    return 1.-min(.87,shadow);
  }
`;

export function hideGrain(hide,texture,receivers){
  // Cellular relief on the hide. Creases move with the wrapped profile.
  const grain=texture(384,384,(c,w,h)=>{
    let seed=741;
    const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const data=c.createImageData(w,h),cells=48;
    const sites=Array.from({length:cells*cells},()=>[rand(),rand()]);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const u=x*cells/w,v=y*cells/h;
      let first=5,next=5;
      for(let i=Math.floor(u)-1;i<=Math.floor(u)+1;i++)for(let j=Math.floor(v)-1;j<=Math.floor(v)+1;j++){
        const [dx,dy]=sites[(i+cells)%cells+cells*((j+cells)%cells)];
        const d=(u-i-dx)**2+(v-j-dy)**2;
        if(d<first){next=first;first=d}else next=Math.min(next,d)
      }
      const p=(y*w+x)*4;
      const l=144+63*Math.min(1,3*(next-first))+32*(rand()-.5);
      data.data.set([l,l,l,255],p)
    }
    c.putImageData(data,0,0)
  });
  grain.colorSpace=T.NoColorSpace;grain.repeat.set(22,22);
  Object.assign(hide,{name:'Rolled pocket leather',bumpMap:grain,bumpScale:.000135,side:T.DoubleSide});
  hide.userData.pocket=previous=>{
    hide.customProgramCacheKey=()=>'hide';
    hide.onBeforeCompile=s=>{
      previous(s);
      Object.assign(s.uniforms,{centers:receivers.centers,count:receivers.count});
      s.vertexShader='attribute vec2 alongArch; varying vec2 archCoord;\n'+
        s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\narchCoord=alongArch;');
      s.fragmentShader='varying vec2 archCoord;\n'+pocketContact+s.fragmentShader.replace('#include <opaque_fragment>',`
        float grain=texture2D(bumpMap,vBumpMapUv).r;
        float marbling=texture2D(bumpMap,vBumpMapUv*.113).r;
        vec2 metres=vBumpMapUv/22.;
        float rimCos=clamp(1.-abs(dot(normal,normalize(vViewPosition))),0.,1.);
        vec3 n=inverseTransformDirection(normal,viewMatrix);
        float crown=smoothstep(.036,.052,roomPoint.y);
        float top=max(0.,n.y);
        // Twin impressions from the edge tool. Subtle raised ridges catch
        // the overhead strip and the unsealed edge darkens towards the bag.
        float groove=min(abs(metres.y-.0795),abs(metres.y-.0817));
        float aa=max(.00010,.54*fwidth(metres.y));
        float pressed=(1.-smoothstep(.00015,.00048+aa,groove))*min(1.,.00059/aa);
        float ridge=(1.-smoothstep(0.,.00053+aa,abs(groove-.00065)))*min(1.,.00042/aa);
        float rubbed=1.-smoothstep(.003,.016,abs(metres.y-.065));
        float folds=texture2D(bumpMap,metres*vec2(6.4,1.4)).r-.72;
        float face=max(1.-smoothstep(.07,.10,metres.y),archCoord.y);
        float shoulder=1.-smoothstep(.0,.027,min(archCoord.x,1.-archCoord.x));
        float age=.51*(grain-.72)+.35*(marbling-.72)+folds*(.16+.24*face);
        float glint=pow(rimCos,3.);
        outgoingLight*=vec3(.99,.954,.923)*(.87+.073*crown+age);
        outgoingLight*=1.-.31*pressed+.13*ridge;
        outgoingLight+=vec3(.105,.061,.037)*rubbed*(.21+grain);
        outgoingLight+=vec3(.067,.050,.031)*crown*top*(.21+grain);
        outgoingLight+=vec3(.082,.071,.052)*glint;
        float underRoll=1.-smoothstep(.0,.012,abs(roomPoint.y-.019));
        outgoingLight*=1.-.21*underRoll*(1.-face);
        outgoingLight*=1.-.32*shoulder;
        float sides=1.-smoothstep(.018,.29,min(archCoord.x,1.-archCoord.x));
        outgoingLight*=1.-sides*face*(.85-.80*crown);
        outgoingLight*=mix(1.,.026+.974*smoothstep(-.023,.050,roomPoint.y),face);
        outgoingLight*=1.-.96*archCoord.y;
        outgoingLight*=localShade(roomPoint,n);
        #include <opaque_fragment>
      `)
    }
  }
}

const {smoothstep:smooth,lerp}=T.MathUtils;

// World space, X down the long side. Expose this construction separately
// so symmetry, height and clearance can be checked without a renderer.
export function pocketIron([x,z,r,i,s],L,W){
  const corner=i!==0;
  // The leather fits between two butt joints. The centre iron returns
  // on itself with a pair of swept shoulders. The corner turns 90 degrees.
  const arch=(t,k,y)=>{
    const end=Math.min(t,1-t);
    const gather=1-smooth(end,0,.055);
    const skirt=1-smooth(y,-.059,-.048);
    const scallop=.00125*(1-Math.cos(TAU*(corner?22:17)*t));
    // The iron sits proud of the horizontal cushion tops. Set the
    // flanges flush with the rebated wood and crown the centre gently.
    const seat=1-smooth(end,0,.39);
    const raised=y-(.0096*seat+.00072)*smooth(y,.016,.052)
      +skirt*(scallop+.009*gather);
    if(corner){
      const cx=Math.abs(x)-L,cz=Math.abs(z)-W;
      const joint=ironJoint.corner+.0008;
      const radius=r-.009;
      const a=lerp(-Math.asin((cz+joint)/radius),Math.PI/2+Math.asin((cx+joint)/radius),t);
      // The hide closes over each tucked end of the green cover. The
      // central opening and outer flange keep their original radii.
      const overlap=.017;
      const ix=cx+radius*Math.cos(a)-overlap*(1-smooth(t,0,.19));
      const iz=cz+radius*Math.sin(a)-overlap*(1-smooth(1-t,0,.19));
      const span=Math.asin(joint/.153);
      const angle=lerp(-span,Math.PI/2+span,t);
      const ox=.153*Math.cos(angle),oz=.153*Math.sin(angle);
      return V(i*(L+lerp(ix,ox,k)),raised,s*(W+lerp(iz,oz,k)))
    }
    // At a middle pocket the leather starts BEHIND the green returns.
    // Its ends are almost tangent to the two parallel timber cheeks.
    const depth=Math.abs(z)-W,radius=r-.011;
    const a=Math.PI*t;
    const ix=(radius+.006*gather)*Math.cos(a),iz=depth+radius*Math.sin(a);
    const ox=(ironJoint.middle+.001)*Math.sin(1.09*(1-2*t))/Math.sin(1.09);
    const oz=.153+.012*Math.sin(a);
    return V(lerp(ix,ox,k),raised,s*(W+lerp(iz,oz,k)))
  };
  // Crown with a rolled inner rim, a narrow undercut at the lacing
  // and a thinner hanging skirt. Press marks and tooling follow the UVs.
  const section=[[.047,-.033],[.022,-.029],[.010,-.020],[.002,-.008],[0,.017],
    [.003,.030],[.010,.036],[.025,.040],[.05,.0438],[.087,.0468],[.128,.0489],
    [.165,.0499],[.203,.0505],[.253,.0511],[.34,.0516],[.52,.05195],
    [.68,.05165],[.796,.051],[.854,.0502],[.905,.0488],[.948,.0462],
    [.978,.0428],[.994,.0387],[1,.034],[1.001,.024],[.994,.0216],[.976,.0202],
    [.954,.0197],[.951,.0184],[.955,.014],[.964,.008],[.969,-.017],
    [.95,-.039],[.929,-.055],[.923,-.061],[.911,-.062],[.879,-.062],
    [.866,-.061],[.869,-.057],[.89,-.036],[.901,-.019],[.78,-.015],[.39,-.017],[.047,-.033]];
  const rows=112,skin=sweep(rows,section,arch);
  const coords=[];
  for(let j=0;j<=rows;j++)for(let k=0;k<section.length;k++){
    coords.push(j/rows,smooth(k,section.length-9,section.length-6))
  }
  skin.setAttribute('alongArch',new T.Float32BufferAttribute(coords,2));
  return {skin,arch}
}

export function fitPockets(mouths,{L,W,receivers,mesh,box,tube,cone,lit,leather,brim,rope,rubber,dark,gold}){
  const lining=lit(0x25160d,.92),wire=lit(0x191920,.32,.28);
  lining.side=T.DoubleSide;
  wire.userData.pocket=previous=>{
    wire.customProgramCacheKey=()=>'return-wire';
    wire.onBeforeCompile=s=>{
      previous(s);
      s.uniforms.centers=receivers.centers;s.uniforms.count=receivers.count;
      s.fragmentShader='uniform vec3 centers[22]; uniform int count;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
        float nearest=.070;
        for(int i=0;i<22;i++){
          if(i>=count)break;
          nearest=min(nearest,length(centers[i]-roomPoint));
        }
        outgoingLight*=.23+.77*smoothstep(.026,.060,nearest);
        #include <opaque_fragment>
      `)
    }
  };
  // Batches already have world-space vertices. Deform just the tied cotton
  // between two fixed bands. Knots, crossings and strands share the same field.
  const nets=mouths.map(([x,z,r,i,s])=>chute([z,x,r,i,s]));
  const sways=nets.map(()=>V()),loads=nets.map(()=>V()),seconds=nets.map(()=>V());
  const ends=[];
  function setLoad(frame){
    nets.forEach((c,k)=>{
      sways[k].fromArray(frame?.nets[c.code]||[0,0,0]);
      const balls=frame?.loads[c.code]||[];
      loads[k].fromArray(balls[0]||[0,2,0]);seconds[k].fromArray(balls[1]||[0,2,0]);
      ends[k](frame?.extra[c.code]||0)
    })
  }
  rope.name='Cotton net';
  rope.userData.pocket=previous=>{
    rope.customProgramCacheKey=()=>'knotted-cotton';
    rope.onBeforeCompile=s=>{
      previous(s);
      Object.assign(s.uniforms,{centers:receivers.centers,count:receivers.count,sways:{value:sways},loadA:{value:loads},loadB:{value:seconds}});
      s.vertexShader=`
        uniform vec3 sways[6],loadA[6],loadB[6];
        varying float stress;
        void press(inout vec3 p, vec3 ball, float freeSpan){
          vec3 d=p-ball;
          float r=length(d);
          float local=(1.-smoothstep(.028,.061,r))*freeSpan;
          // Strand contact plus a wider, softer bulge as neighbouring
          // meshes take up the slack. Do not pull either binding loose.
          p+=d/max(.00001,r)*(max(0.,.0286-r)*min(1.,freeSpan*5.)+.005*local);
          stress=max(stress,local);
        }
      `+s.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        stress=0.;
        if(position.y<${netTop}&&position.y>${hoopY+.010}){
          int which=(position.z>0.?3:0)+(position.x>1.?2:(position.x< -1.?0:1));
          float f=clamp((${netTop}-position.y)/${netTop-hoopY-.010},0.,1.);
          float freeSpan=sin(3.14159265*f);
          transformed+=sways[which]*vec3(1.,-.94,1.)*freeSpan;
          press(transformed,loadA[which],freeSpan);
          press(transformed,loadB[which],freeSpan);
        }
      `);
      s.fragmentShader=pocketContact+'varying float stress;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
        float height=roomPoint.y;
        float sight=normalize(cameraPosition-roomPoint).y;
        float inner=smoothstep(.015,.29,sight);
        float well=1.-smoothstep(-.117,-.024,height);
        float exposure=smoothstep(-.082,-.018,height);
        float braid=sin(2261.*roomPoint.y+950.*(roomPoint.x-roomPoint.z));
        float fade=1.-smoothstep(.0003,.0025,length(fwidth(roomPoint)));
        float recess=1.-.53*smoothstep(-.089,-.038,height)*(1.-smoothstep(-.019,.012,height));
        outgoingLight*=(.69+.25*exposure+.069*braid*fade)*(1.-.58*stress)*recess;
        // Cord crossing the shadow of the lip receives much less light
        // than the freely hanging net on the outside of the table.
        float incident=localShade(roomPoint,inverseTransformDirection(normal,viewMatrix));
        outgoingLight*=incident*incident;
        float skylight=smoothstep(.33,.72,sight)*(1.-.81*well);
        outgoingLight*=1.-inner*(.77+.17*well-.34*skylight)*(1.-smoothstep(-.01,.011,height));
        #include <opaque_fragment>
      `)
    }
  };
  // The cloth rolls over the edge of the slate, exposing a dark undercut.
  for(const [index,[x,z,r,i,s]] of mouths.entries()){
    const c=nets[index];
    const corner=i!==0;
    const point=(a,radius,y)=>V(x+Math.cos(a)*radius,y,z+Math.sin(a)*radius);
    const collar=(t,d,h)=>point(TAU*t,r+d,h);
    // Draped baize follows the slate cut, then turns under a recessed
    // skirt. No opaque floor across the mouth or the path of the ball.
    mesh(sweep(112,[[.002,-.00001],[.0001,-.00006],[-.0013,-.00055],[-.0025,-.0017],
      [-.0032,-.0035],[-.0034,-.006],[-.0033,-.015],[-.003,-.024],[-.002,-.03],
      [-.001,-.0325],[.001,-.0334],[.004,-.034]],collar),rubber);
    mesh(sweep(96,[[.001,-.025],[0,-.033],[.001,-.035],[.005,-.037]],collar),lining);

    const {skin,arch}=pocketIron([x,z,r,i,s],L,W);
    mesh(skin,leather);
    const seam=Array.from({length:65},(_,j)=>arch(j/64,.971,.01975));
    tube(seam,.00095,brim,72);
    const n=corner?13:8;
    const awl=new T.SphereGeometry(.00183,8,5);
    for(let j=0;j<=n;j++){
      const t=(.012+.976*j/n);
      const p=arch(t,.988,.0205);
      mesh(awl,brim,p.x,p.y,p.z);
      if(j===n)break;
      const stitch=(u,k,h)=>arch(t+.976*u/n,k,h);
      // Waxed cord is drawn into the awl holes, with a small sag between.
      const line=[stitch(.015,.971,.0206),stitch(.08,1.006,.0204),
        stitch(.3,1.007,.0198),stitch(.65,1.005,.0196),stitch(.91,1.001,.0202),stitch(.986,.969,.0206)];
      tube(line,.00146,rope,9)
    }
    // Shift the bottom hoop towards the outside so it clears the apron.
    // The net fans across the underside of the iron before drawing in.
    const base=V(c.baseX,hoopY,c.baseZ);
    const N=36,K=10;
    const strand=(j,k,sign)=>{
      // Both strands share a slightly uneven knot lattice. The half
      // step between crossings has a little extra hanging length.
      const f=k/K,theta=TAU*(j+sign*k*.5)/N;
      const offset=Math.sin(Math.PI*f),slack=Math.sin(k*Math.PI)**2;
      const a=theta+offset*(.029*Math.sin(7*theta+f*4)+.018*Math.sin(13*theta-k));
      const d=.00103*sign*Math.cos(k*Math.PI)+.0011*offset*Math.sin(11*a+f);
      const radius=c.r+.001-(c.r+.001-.035)*f+.007*offset+d+.012*(1-smooth(f,.06,.49));
      const [cx,cz]=c.center(f);
      const y=netTop+(hoopY-netTop)*f+offset*(.0022*Math.cos(5*a+f*6)-.0011*slack);
      return V(cx+Math.cos(a)*radius,y,cz+Math.sin(a)*radius)
    };
    for(let j=0;j<N;j++)for(const turn of [-1,1]){
      const knots=Array.from({length:K*2+1},(_,k)=>strand(j,k*.5,turn));
      tube(knots,.00114,rope,K*3,5)
    }
    // Pin the cord crossings with compressed knots. Reuse the small
    // geometry for every knot before the static mesh is batched.
    const knot=new T.SphereGeometry(.00192,5,3);
    for(let k=1;k<K;k++)for(let j=0;j<N;j++){
      const p=strand(j,k,1).lerp(strand(j+k,k,-1),.5);
      mesh(knot,rope,p.x,p.y,p.z)
    }
    for(let k=0;k<=3;k++){
      const ring=new T.TorusGeometry(.035+k*.00094,k===0?.0037:.00167,8,56);
      ring.rotateX(Math.PI*.5);
      mesh(ring,k===0?gold:rope,base.x,base.y+k*.0037-.002,base.z)
    }
    // Open elbow. The rear uprights turn into the two rolling wires.
    // The forward pair flare out around the ball before meeting the rails.
    const {extent,track,halfTrack,wire:thickness,grade,slope}=c;
    const runner=(d,y,delta)=>V(base.x+c.sign*d,y,base.z+delta);
    const endParts=[],sleeves=[];
    for(const side of [-1,1]){
      const o=halfTrack*side;
      for(const a of [-1,1]){
        const p=runner(a*.028,hoopY-.006,o);
        cone(p.x,p.y,p.z,.005,.0047,.012,gold,16)
      }
      const at=(d,y,offset=o)=>runner(d,y,offset);
      const elbow=[at(-.028,hoopY-.01),at(-.028,-.178),at(-.025,-.203),at(-.017,-.216),at(0,track(0)),at(.02,track(.02))];
      tube(elbow,thickness,wire,24);
      tube([at(.028,hoopY-.01),at(.029,-.166,.032*side),at(.032,-.188,.034*side),
        at(.034,-.208,.033*side),at(.036,track(.036),o)],thickness,wire,22);
      const end=extent-.029;
      tube([at(.02,track(.02)),at(end,track(end))],thickness,wire,2);
      const sleeve=tube([V(),V(c.sign,0,0)],thickness,wire,2);
      sleeve.position.copy(at(end,track(end)));sleeves.push(sleeve);
      endParts.push(tube([at(end,track(end)),at(end+.015,track(end+.015)),at(extent-.005,track(extent)+.003),
        at(extent,track(extent)+.014),at(extent,track(extent)+.021)],thickness,wire,11))
    }
    const tip=track(extent);
    endParts.push(tube([runner(extent,tip+.021,-halfTrack),runner(extent,tip+.024,-.014),
      runner(extent,tip+.024,.014),runner(extent,tip+.021,halfTrack)],.0048,dark,12));
    const end=runner(extent,tip,0),anchor=V(end.x,-.058,s*(W+.148));
    const strap=box(end.x,(tip+anchor.y)/2,(end.z+anchor.z)/2,.017,anchor.y-tip,.0036,dark,.0015);
    const stud=cone(anchor.x,-.055,anchor.z+s*.008,.0058,.0058,.006,gold,20);
    stud.rotation.x=Math.PI/2;
    const holder=new T.Group();
    holder.name='Wire rail '+c.code;
    strap.parent.add(holder);
    holder.add(...endParts,strap,stud,...sleeves);
    // Only the end fitting moves if a long practice sequence fills one rail.
    const tipGroup=new T.Group();holder.add(tipGroup);tipGroup.add(...endParts);
    ends.push(extra=>{
      for(const part of sleeves){
        part.visible=extra>0;
        // A scale on the wire cross-section would flatten it. Stretch
        // the centreline only. The sleeve geometry lies on the local X axis.
        part.scale.set(extra*slope||1,1,1);part.rotation.z=-c.sign*Math.atan(grade)
      }
      tipGroup.position.set(c.sign*extra,-grade*extra,0);
      stud.position.x=strap.position.x=end.x+c.sign*extra;
      const height=anchor.y-tip+grade*extra;
      strap.position.y=anchor.y-height/2;
      strap.rotation.x=Math.atan2(anchor.z-end.z,height);
      strap.scale.y=Math.hypot(height,anchor.z-end.z)/(anchor.y-tip)
    })
  }
  setLoad();
  return setLoad
}
