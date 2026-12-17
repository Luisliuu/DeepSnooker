// One-piece covered pocket irons, tied cotton bags and suspended ball rails.
// Contact points come from the physics table. All dimensions below are metres.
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
        outgoingLight*=.88+.19*grain+.112*(marbling-.73);
        outgoingLight+=vec3(.098,.083,.067)*pow(rimCos,3.);
        outgoingLight*=.51+.49*smoothstep(-.043,.048,roomPoint.y);
        #include <opaque_fragment>
      `)
    }
  }
}

export function fitPockets(mouths,{L,W,mesh,box,tube,cone,lit,leather,brim,rope,rubber,dark,gold}){
  const shade=new T.MeshBasicMaterial({color:0x090a0a,transparent:true,opacity:.39,depthWrite:false});
  const lining=lit(0x25160d,.92),wire=lit(0x191920,.32,.28);
  lining.side=T.DoubleSide;
  rope.name='Cotton net';
  rope.userData.pocket=previous=>{
    rope.customProgramCacheKey=()=>'knotted-cotton';
    rope.onBeforeCompile=s=>{
      previous(s);
      s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
        float height=roomPoint.y;
        float inner=smoothstep(.01,.41,normalize(cameraPosition-roomPoint).y);
        float well=1.-smoothstep(-.072,.009,height);
        outgoingLight*=mix(.91,1.,smoothstep(-.075,-.015,height));
        outgoingLight*=1.-inner*(.11+.33*well)*(1.-smoothstep(-.009,.012,height));
        #include <opaque_fragment>
      `)
    }
  };
  // The cloth rolls over the edge of the slate, exposing a dark undercut.
  for(const [x,z,r,i,s] of mouths){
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
    const out=V(i,0,s).normalize(),reach=corner?.085:.062;
    const base=V(x,-.124,z).addScaledVector(out,reach);
    const N=32,K=7;
    const strand=(j,k,sign)=>{
      const f=k/K,a=TAU*(j+sign*k*.5)/N;
      const offset=Math.sin(Math.PI*f);
      const d=.00138*sign*Math.cos(k*Math.PI)+.0006*offset*Math.sin(11*a+f);
      const radius=.071-(.071-.035)*f+.006*offset+d;
      const p=point(a,radius,-.018-.106*f);
      return p.addScaledVector(out,reach*(f+.09*offset))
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
    // Long black rubber-covered wires carry the balls along the apron.
    // Behind the black spot there is extra space for the cluster of reds.
    const run=corner?V(-i,0,0):V(1,0,0);
    const extent=corner?(i>0?.505:.367):.31;
    const far=corner?W+.119:W+.132;
    const runner=(d,y,delta)=>V(base.x,y,s*far).addScaledVector(run,d).add(V(0,0,s*delta));
    for(const sign of [-1,1]){
      const offset=sign*.021;
      const p=base.clone().add(V(0,0,offset*s));
      for(const near of [-1,1]){
        const start=p.clone().addScaledVector(run,near*.026);
        cone(start.x,-.136,start.z,.0053,.0053,.024,gold,16);
        const at=(d,y)=>runner(d,y,offset);
        const elbow=[start.clone().setY(-.144),start.clone().setY(-.164),
          at(near*.026+.008,-.189),at(near*.026+.028,-.204),
          at(near*.026+.059,near>0?-.2095:-.207)];
        if(near===-1)elbow.push(at(.115,-.211),at(extent-.04,-.222),at(extent-.009,-.222),at(extent,-.211));
        tube(elbow,.00385,wire,near===-1?38:19)
      }
    }
    tube([runner(extent,-.212,-.021),runner(extent,-.205,-.018),runner(extent,-.205,.018),runner(extent,-.212,.021)],.00385,wire,14);
    const end=runner(extent-.008,-.218,0);
    const anchor=V(end.x,-.058,s*(W+.148));
    const strap=box(end.x,-.135,(end.z+anchor.z)/2,.017,.166,.0036,dark,.0015);
    strap.rotation.x=Math.atan2(anchor.z-end.z,.16);
    const stud=cone(anchor.x,-.055,anchor.z+s*.008,.0058,.0058,.006,gold,20);
    stud.rotation.x=Math.PI/2;
    tube([runner(extent-.008,-.216,-.024),runner(extent-.008,-.226,-.021),
      runner(extent-.008,-.226,.021),runner(extent-.008,-.216,.024)],.0038,dark,9)
  }
}
