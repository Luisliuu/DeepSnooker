// One-piece covered pocket irons, tied cotton bags and suspended ball rails.
// Contact points come from the physics table. All dimensions below are metres.
import {chute,netTop,hoopY} from './returns.js';
import * as T from './vendor/three.js';

const V=(...p)=>new T.Vector3(...p),TAU=Math.PI*2;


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

export function hideGrain(hide,texture){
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
  Object.assign(hide,{name:'Rolled pocket leather',bumpMap:grain,bumpScale:.000084,side:T.DoubleSide});
  hide.userData.pocket=previous=>{
    hide.customProgramCacheKey=()=>'hide';
    hide.onBeforeCompile=s=>{
      previous(s);
      s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
        float grain=texture2D(bumpMap,vBumpMapUv).r;
        float marbling=texture2D(bumpMap,vBumpMapUv*.084).r;
        float rimCos=clamp(1.-abs(dot(normal,normalize(vViewPosition))),0.,1.);
        float crown=smoothstep(.037,.051,roomPoint.y);
        float heightOnHide=vBumpMapUv.y/22.;
        float groove=min(abs(heightOnHide-.081),abs(heightOnHide-.0828));
        float pressed=1.-smoothstep(.00018,.0009+fwidth(groove),groove);
        float top=abs(dot(inverseTransformDirection(normal,viewMatrix),vec3(0.,1.,0.)));
        outgoingLight*=.91+.39*(grain-.71)+.34*(marbling-.73)+.10*crown;
        outgoingLight*=1.-.37*pressed;
        float rubbed=smoothstep(.055,.067,heightOnHide)*(1.-smoothstep(.070,.083,heightOnHide));
        outgoingLight+=vec3(.076,.043,.021)*rubbed*(.26+grain);
        outgoingLight*=.91+.09*smoothstep(.003,.032,vBumpMapUv.x/22.);
        outgoingLight+=vec3(.043,.034,.017)*crown*top*(.25+grain);
        outgoingLight+=vec3(.098,.083,.067)*pow(rimCos,3.);
        outgoingLight*=.21+.79*smoothstep(-.026,.046,roomPoint.y);
        #include <opaque_fragment>
      `)
    }
  }
}

export function fitPockets(mouths,{L,W,receivers,mesh,box,tube,cone,lit,leather,brim,rope,rubber,dark,gold}){
  const shade=new T.MeshBasicMaterial({color:0x090a0a,transparent:true,opacity:.50,depthWrite:false});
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
      Object.assign(s.uniforms,{sways:{value:sways},loadA:{value:loads},loadB:{value:seconds}});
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
      s.fragmentShader='varying float stress;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
        float height=roomPoint.y;
        float inner=smoothstep(.015,.48,normalize(cameraPosition-roomPoint).y);
        float well=1.-smoothstep(-.128,.002,height);
        float exposure=smoothstep(-.082,-.018,height);
        float braid=sin(2261.*roomPoint.y+950.*(roomPoint.x-roomPoint.z));
        float fade=1.-smoothstep(.0003,.0025,length(fwidth(roomPoint)));
        float recess=1.-.58*smoothstep(-.091,-.045,height)*(1.-smoothstep(-.019,.014,height));
        outgoingLight*=(.69+.25*exposure+.069*braid*fade)*(1.-.58*stress)*recess;
        outgoingLight*=1.-inner*(.25+.63*well)*(1.-smoothstep(-.01,.011,height));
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
    mesh(sweep(128,[[.001,.00003],[0,-.00014],[-.0012,-.001],[-.002,-.003],
      [-.0023,-.008],[-.002,-.016],[0,-.022]],collar),rubber);
    mesh(sweep(96,[[0,-.011],[-.0002,-.024],[.003,-.032],[.006,-.034]],collar),lining);

    // One quarter-turn between perpendicular wooden caps at a corner.
    // The inside edge follows the hole. The outside ends tangent to both
    // end faces. A middle iron instead makes a U between parallel caps.
    const arch=(t,width,y)=>{
      const fade=T.MathUtils.smoothstep(Math.min(t,1-t),0,.034);
      const u=T.MathUtils.lerp(-.017,1.017,t),k=width;
      const raised=y-(1-fade)*.002*T.MathUtils.smoothstep(y,.028,.05);
      if(corner){
        const cx=Math.abs(x)-L,cz=Math.abs(z)-W;
        const radius=r-.0076;
        const a=T.MathUtils.lerp(-Math.asin(cz/radius),Math.PI/2+Math.asin(cx/radius),u);
        const returnLip=(1-fade)*.004;
        const ix=cx+(radius-returnLip)*Math.cos(a),iz=cz+(radius-returnLip)*Math.sin(a);
        const side=.150,angle=u*Math.PI/2;
        const ox=side*Math.cos(angle),oz=side*Math.sin(angle);
        return V(i*(L+T.MathUtils.lerp(ix,ox,k)),raised,s*(W+T.MathUtils.lerp(iz,oz,k)))
      }
      const a=Math.PI*t;
      const ix=(r-.011+.029*Math.pow(Math.abs(Math.cos(a)),16))*Math.cos(a);
      const iz=W+.044+.086*Math.sin(a);
      const ox=.0855*Math.cos(a),oz=W+.167-.016*Math.pow(Math.abs(Math.cos(a)),8);
      return V(T.MathUtils.lerp(ix,ox,k),raised,s*T.MathUtils.lerp(iz,oz,k))
    };
    // Soft rounded lips. The crown remains level with the rail, with the
    // single laced seam below the top, on the outside of the table.
    const section=[[.02,-.034],[0,-.01],[0,.022],[.01,.035],[.032,.042],[.07,.046],
      [.13,.049],[.235,.0506],[.45,.0513],[.62,.0511],[.79,.0498],[.90,.0475],[.965,.043],
      [.994,.036],[1,.028],[.997,.021],[.986,.0195],[.977,.0186],[.996,.0175],
      [1,.013],[1.008,-.002],[1.034,-.032],[1.065,-.049],[1.066,-.054],[1.029,-.055],
      [.996,-.052],[.98,-.043],[.922,-.026],[.74,-.019],[.35,-.019],[.02,-.034]];
    mesh(sweep(84,section,arch),leather);
    const seam=Array.from({length:49},(_,j)=>arch(j/48,1,.0186));
    tube(seam,.0011,brim,64);
    const n=corner?11:14;
    for(let j=0;j<n;j++){
      const pos=k=>arch((j+k)/n,1.021,.0186);
      tube([arch((j+.02)/n,.99,.0186),pos(.12),pos(.8),arch((j+.946)/n,.99,.0186)],.00116,rope,6)
    }
    // Shift the bottom hoop towards the outside so it clears the apron.
    // The net fans across the underside of the iron before drawing in.
    const base=V(c.baseX,hoopY,c.baseZ);
    const N=32,K=7;
    const strand=(j,k,sign)=>{
      const f=k/K,a=TAU*(j+sign*k*.5)/N;
      const offset=Math.sin(Math.PI*f);
      const d=.00138*sign*Math.cos(k*Math.PI)+.0006*offset*Math.sin(11*a+f);
      const radius=.071-(.071-.035)*f+.006*offset+d;
      const [cx,cz]=c.center(f);
      return V(cx+Math.cos(a)*radius,netTop+(hoopY-netTop)*f,cz+Math.sin(a)*radius)
    };
    for(let j=0;j<N;j++)for(const turn of [-1,1]){
      const knots=Array.from({length:K*2+1},(_,k)=>strand(j,k*.5,turn));
      tube(knots,.00165,rope,K*3)
    }
    // Pin the cord crossings with compressed knots. Reuse the small
    // geometry for every knot before the static mesh is batched.
    const knot=new T.SphereGeometry(.00228,6,4);
    for(let k=1;k<K;k++)for(let j=0;j<N;j++){
      const p=strand(j,k,1).lerp(strand(j+k,k,-1),.5);
      mesh(knot,rope,p.x,p.y,p.z)
    }
    for(let k=0;k<=3;k++){
      const ring=new T.TorusGeometry(.035+k*.00094,k===0?.0037:.00167,8,56);
      ring.rotateX(Math.PI*.5);
      mesh(ring,k===0?gold:rope,base.x,base.y+k*.0037-.002,base.z)
    }
    // Light attenuation inside the throat. The veil is behind the upper
    // strands and faces up, leaving an actual open bag from the outside.
    const shadow=mesh(new T.CircleGeometry(r+.003,72),shade,x,-.031,z);
    shadow.rotation.x=-Math.PI*.5;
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
