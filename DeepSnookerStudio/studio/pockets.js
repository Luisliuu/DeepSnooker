// One-piece covered pocket irons, tied cotton bags and suspended ball rails.
// Contact points come from the physics table. All dimensions below are metres.
import {chute,netTop,hoopY} from './returns.js';
import * as T from './vendor/three.js';

const V=(...p)=>new T.Vector3(...p),TAU=Math.PI*2;


// Shared by the wood, leather and the lining, from the intersections of
// the extended nose lines. These offsets never move a contact point.
export const ironJoint={corner:.018};

// Dimensions common to the wooden cap, the folded cloth and each pocket
// iron. The cap is seated on the flat part of the cushion, in metres.
export function railFit(profile,end){
  const cloth=profile[3][1],wood=cloth+.0045,thickness=.007;
  const inside=.046,outside=.154;
  // The cloth ends at the dark rail cheeks. The leather sits farther
  // back between the wooden caps, clear of the playable rubber.
  const [[throat,depth],[mouth,join]]=end,roll=.0096;
  return {cloth,wood,thickness,inside,outside,seat:wood-thickness,
    throat,depth,mouth,join,roll,middle:mouth+.008,
    centre:(inside+outside)/2,width:outside-inside,
    sideLimit:outside-.012,cornerLimit:outside+ironJoint.corner-.016}
}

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
    float wellTransmission=1.;
    if(roomPoint.y<-.011 && cameraPosition.y>.001){
      vec2 slit=abs(mix(cameraPosition.xz,roomPoint.xz,cameraPosition.y/(cameraPosition.y-roomPoint.y)));
      vec3 hole=slit.x<.7?${hole(false)}:${hole(true)};
      float through=1.-smoothstep(hole.z-.003,hole.z+.009,length(slit-hole.xy));
      float shade=smoothstep(.014,.145,-roomPoint.y);
      // The middle outlet is directly in line with a high camera. Shade
      // the ring and the rails below it without blacking out the upper net.
      float extinction=slit.x<.7?.9994:.984;
      wellTransmission=1.-through*shade*extinction;
      outgoingLight*=wellTransmission;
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
  Object.assign(hide,{name:'Rolled pocket leather',bumpMap:grain,bumpScale:.000205,side:T.DoubleSide});
  hide.userData.pocket=previous=>{
    hide.customProgramCacheKey=()=>'hide';
    hide.onBeforeCompile=s=>{
      previous(s);
      Object.assign(s.uniforms,{centers:receivers.centers,count:receivers.count});
      s.vertexShader='attribute vec3 alongArch; varying vec3 archCoord;\n'+
        s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\narchCoord=alongArch;');
      s.fragmentShader='varying vec3 archCoord;\n'+pocketContact+s.fragmentShader.replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor+=.27*(.71-texture2D(bumpMap,vBumpMapUv).r)
          -.13*(1.-smoothstep(.001,.019,abs(archCoord.z)));
      `).replace('#include <opaque_fragment>',`
        float grain=texture2D(bumpMap,vBumpMapUv).r;
        float marbling=texture2D(bumpMap,vBumpMapUv*.113).r;
        vec2 metres=vBumpMapUv/22.;
        float rimCos=clamp(1.-abs(dot(normal,normalize(vViewPosition))),0.,1.);
        vec3 n=inverseTransformDirection(normal,viewMatrix);
        float crown=smoothstep(-.005,.008,archCoord.z);
        float top=max(0.,n.y);
        // Twin impressions from the edge tool. Subtle raised ridges catch
        // the overhead strip and the unsealed edge darkens towards the bag.
        float groove=min(abs(archCoord.z+.0018),abs(archCoord.z+.0039));
        float aa=max(.00010,.54*fwidth(archCoord.z));
        float pressed=(1.-smoothstep(.00015,.00048+aa,groove))*min(1.,.00059/aa);
        float ridge=(1.-smoothstep(0.,.00053+aa,abs(groove-.00065)))*min(1.,.00042/aa);
        float rubbed=1.-smoothstep(.002,.012,abs(archCoord.z+.009));
        float folds=texture2D(bumpMap,metres*vec2(6.4,1.4)).r-.72;
        float face=max(1.-smoothstep(-.0005,.010,archCoord.z),archCoord.y);
        float shoulder=1.-smoothstep(.0,.027,min(archCoord.x,1.-archCoord.x));
        // Gathered hide on the inside of the bend. Fine folds disappear
        // at a distance, leaving the broader variations in the tanning.
        float curl=metres.x*452.+3.1*sin(metres.x*171.)+4.3*folds+archCoord.z*59.;
        float gather=pow(.5+.5*cos(curl),7.)*(1.-smoothstep(.35,2.,fwidth(curl)));
        float age=.59*(grain-.72)+.41*(marbling-.72)+folds*(.28+.37*face);
        float panel=1.-smoothstep(.012,.026,roomPoint.y);
        float rim=1.-smoothstep(.0,.004,abs(roomPoint.y-.020));
        float oil=texture2D(bumpMap,metres*vec2(2.1,3.4)).r;
        float glint=pow(rimCos,3.);
        outgoingLight*=vec3(.965,.899,.812)*(.84+.083*crown+age+.34*(oil-.7));
        outgoingLight*=1.-.18*gather*(.21+.76*face+panel*.58);
        outgoingLight*=1.-.29*rim*(1.-face)-.27*panel*(1.-face);
        outgoingLight*=1.-.31*pressed+.13*ridge;
        outgoingLight+=vec3(.105,.061,.037)*rubbed*(.21+grain);
        outgoingLight+=vec3(.067,.050,.031)*crown*top*(.21+grain);
        outgoingLight+=vec3(.082,.071,.052)*glint;
        float underRoll=1.-smoothstep(.0,.009,abs(roomPoint.y-.019));
        outgoingLight*=1.-.21*underRoll*(1.-face);
        outgoingLight*=1.-.51*shoulder;
        float cutEdge=1.-smoothstep(-.061,-.054,roomPoint.y);
        outgoingLight*=1.-.49*cutEdge;
        float sides=1.-smoothstep(.018,.29,min(archCoord.x,1.-archCoord.x));
        outgoingLight*=1.-sides*face*(.78-.69*crown);
        outgoingLight*=mix(1.,.041+.959*smoothstep(.004,.043,roomPoint.y),face);
        outgoingLight*=1.-.93*face*(1.-smoothstep(.006,.011,roomPoint.y));
        if(abs(roomPoint.x)<.14){
          float returnLight=smoothstep(.012,.035,roomPoint.y)*(1.-.83*sides);
          outgoingLight*=vec3(1.02,1.13,1.23);
          outgoingLight+=vec3(.18,.134,.089)*returnLight*face*(.85+age);
        }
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
export function pocketIron([x,z,r,i,s],L,W,fit){
  const corner=i!==0;
  const {wood,inside,outside}=fit;
  const joint=(corner?ironJoint.corner:fit.middle)+.00065;
  const cx=Math.abs(x)-L,cz=Math.abs(z)-W,radius=r-(corner?.009:.011);
  const a0=corner?-Math.asin((cz+joint)/radius):0;
  const a1=corner?Math.PI/2+Math.asin((cx+joint)/radius):Math.PI;
  // Form the U around the mouth, then turn each end forward into the
  // wood. Control the depth of the shoulder separately from the width:
  // cutting concentric ellipses at the cap leaves diagonal wedges here.
  const halfAngle=1.26;
  function middleArch(t,dr){
    const f=dr/fit.roll,a=(1-2*t)*halfAngle;
    const width=lerp(fit.mouth+.00065,joint,f);
    const end=fit.depth+.007-.012*f;
    const arc=(Math.cos(a)-Math.cos(halfAngle))/(1-Math.cos(halfAngle));
    return [width*Math.sin(a)/Math.sin(halfAngle),lerp(end,cz+radius+dr,arc)]
  }
  const edge=t=>{
    if(!corner){
      const [x,z]=middleArch(t,0);
      return [x,z,joint*(1-2*t),outside+.010*4*t*(1-t)]
    }
    const a=lerp(a0,a1,t);
    // The corner strap is tangent to both outside rails. Bring the two
    // inside corners back to the wood exactly over the cloth returns.
    const ix=cx+radius*Math.cos(a)-(cx+radius*Math.cos(a0)-inside)*(1-smooth(t,0,.19));
    const iz=cz+radius*Math.sin(a)-(cz+radius*Math.sin(a1)-inside)*(1-smooth(1-t,0,.19));
    const b=t*Math.PI/2;
    return [ix,iz,(outside+joint)*Math.cos(b)-joint,(outside+joint)*Math.sin(b)-joint]
  };
  const arch=(t,k,y)=>{
    const [ix,iz,ox,oz]=edge(t);
    const w=Math.hypot(ox-ix,oz-iz);
    const gather=1-smooth(Math.min(t,1-t),0,.055);
    const skirt=1-smooth(y,-.059,-.048);
    const scallop=.00037*(1-Math.cos(TAU*(corner?22:17)*t));
    const rise=(corner?.00065:.00045)*Math.sin(Math.PI*t)**2;
    const pad=Math.sin(Math.PI*t)**2;
    const fold=.00059*Math.sin(42*t+.5)*Math.sin(16*t)*pad;
    const hem=smooth(k,.79,.91)*(1-smooth(y,-.054,.018));
    const pleat=(fold+.0016*Math.sin(Math.PI*t))*hem/w;
    const tuck=smooth(k,.30,.98)*smooth(y,wood-.007,wood);
    const h=y+rise*smooth(y,.020,wood)+skirt*(scallop+.009*gather)
      -.00068*pad*tuck*Math.sin(Math.PI*k)**2;
    if(corner){
      const roll=fit.roll/w;
      const u=k<.24?k*roll/.24:k<.76?lerp(roll,.76,(k-.24)/.52):k;
      return V(i*(L+lerp(ix,ox,u+pleat)),h,s*(W+lerp(iz,oz,u+pleat)))
    }
    const [rx,rz]=middleArch(t,fit.roll*Math.min(1,k/.24));
    // Roll the last few millimetres down over the cheek. The top of the
    // outer flange stays level with the timber all the way to the joint.
    const heel=gather*(1-smooth(k,0,.24))*smooth(y,fit.seat-.004,wood);
    if(k<=.24)return V(rx,h-.0046*heel,s*(W+rz));
    const f=(k-.24)/.76+pleat;
    // The skirt hangs lowest at the centre. Roll the outside shoulders
    // down into the cap ends and let the bottom binding follow that arc.
    const rounded=(1-2*t)**2;
    const wrap=rounded*smooth(k,.55,.995)*smooth(y,.002,wood);
    const trim=(.016*rounded-.008*gather)*smooth(k,.74,.88)*(1-smooth(y,-.062,-.009));
    return V(lerp(rx,ox,f),h-.009*wrap+trim,s*(W+lerp(rz,oz,f)))
  };
  // A short turned-under inner lip, a level top, the outer binding and
  // the hanging skirt. The inner raw edge sits clear of the net below.
  const section=[[.088,.0062],[.043,.006],[.018,.0066],[.004,.00765],[0,.0093],
    [0,.015],[0,wood-.014],[.002,wood-.0105],[.006,wood-.0082],
    [.014,wood-.0065],[.028,wood-.0048],[.049,wood-.0033],[.078,wood-.0021],
    [.117,wood-.0011],[.166,wood-.00042],[.207,wood-.0001],[.24,wood],
    [.40,wood],[.58,wood],[.72,wood],[.79,wood-.00013],[.87,wood-.00057],
    [.925,wood-.00145],[.965,wood-.00295],[.988,wood-.0049],[1,wood-.008],
    [1.001,.024],[.994,.0216],[.976,.0202],[.954,.0197],[.951,.0184],
    [.955,.014],[.964,.008],[.969,-.017],[.956,-.039],[.93,-.053],[.924,-.054],
    [.924,-.055],[.93,-.056],
    [.923,-.061],[.911,-.062],[.879,-.062],[.866,-.061],[.869,-.057],
    [.89,-.036],[.901,-.019],[.90,.001],[.78,.004],[.39,.005],[.088,.0062]];
  // The side-pocket binding is laced just under a short rolled return.
  // Leave more of the net visible above the slate from a player's eye.
  const lift=corner?0:.008;
  for(const p of section)if(p[0]<.1)p[1]+=lift*(1-smooth(p[1],.0093,wood-.014));
  const rows=112,skin=sweep(rows,section,arch);
  const coords=[],uv=skin.attributes.uv;
  const rim=section.findIndex(([u])=>u===.014);
  for(let j=0;j<=rows;j++){
    const offset=j*section.length,zero=uv.getY(offset+rim);
    for(let k=0;k<section.length;k++){
      // Signed distance over the rolled lip, independent of skirt length.
      coords.push(j/rows,smooth(k,section.length-10,section.length-6),uv.getY(offset+k)-zero)
    }
  }
  skin.setAttribute('alongArch',new T.Float32BufferAttribute(coords,3));
  // Close each visible cut end of the turned leather down to the lining.
  // Use the very same roll stations so no sky can show between them.
  const gussets=[];
  if(!corner)for(const t of [0,1]){
    const rim=section.filter(([k,y])=>k<=.24&&y>=wood-.0065);
    const side=sweep(1,rim,(u,k,y)=>arch(t,k,lerp(fit.seat,y,u)));
    const uv=side.attributes.uv,coords=[];
    for(let j=0;j<uv.count;j++)coords.push(t,0,uv.getY(j));
    side.setAttribute('alongArch',new T.Float32BufferAttribute(coords,3));
    gussets.push(side)
  }
  // Locate the holes on the inner return itself, so the attachment
  // points follow changes to the opening and mirrored handedness.
  const tieAt=delta=>{
    if(Math.abs(delta)>1.08)return null;
    const span=corner?a1-a0:2.09;
    const t=.5+(delta+.012*Math.sin(7*delta+.42))*(i||1)*s/span;
    return arch(T.MathUtils.clamp(t,.012,.988),.031,.0076+lift)
  };
  // Below the end grain, the dark facing carries the original last
  // jaw station into the recess. Its top is covered by the rail cap.
  const [backWidth,back]=corner?[0,0]:middleArch(0,0);
  const cheek=(sign,u,y)=>{
    const z=lerp(fit.join,back,u);
    const front=z<=fit.depth;
    const blend=front?(fit.depth-z)/(fit.depth-fit.join):(z-fit.depth)/(back-fit.depth);
    const w=front?blend*blend*(1.4-.4*blend):smooth(blend,0,1);
    const width=lerp(fit.throat,front?fit.mouth:backWidth,w);
    const shade=smooth(y,.001,.032)*(1-smooth(y,.032,fit.seat));
    const undercut=(1-smooth(y,-.038,.012))*.026;
    return V(sign*(lerp(fit.mouth,width,shade)+undercut),y,s*(W+z))
  };
  // The folded cloth ends against the lacquer on top of the lining.
  // Give the fold its own rounded cross-section. Pulling the end of
  // the whole cushion back over this gap would warp its vertical face.
  const fold=(sign,u,k,drop)=>{
    const start=fit.mouth+.003;
    const x=lerp(start,fit.middle+.006,k);
    const reach=(fit.depth-.005-fit.join)*smooth(k,0,.59);
    const z=lerp(fit.join-.003,fit.join+reach,u);
    const hem=.0017*smooth(u,.73,1)*smooth(k,0,.5);
    return V(x*sign,fit.cloth-drop-hem,s*(W+z))
  };
  return {skin,arch,tieAt,cheek,gussets,lift,fold}
}

// Only the slate-facing part of each opening is covered with baize.
// Leave a small overlap behind each jaw, never a green wall at the rear.
export function slateArc([x,z,r,i,s],L,W,fit){
  const end=fit.inside+.011;
  const reach=i?Math.PI/4+Math.asin((end-Math.max(Math.abs(x)-L,Math.abs(z)-W))/r)
    :Math.acos((Math.abs(z)-W-end)/r);
  const inward=Math.atan2(-s,-i);
  return (t,d,h)=>{
    const a=inward+(2*t-1)*reach;
    return V(x+Math.cos(a)*(r+d),h,z+Math.sin(a)*(r+d))
  }
}

// The top of the cotton bag runs beneath the leather apron. Draw in
// the back of the weave until it has cleared the skirt, then leave the
// existing centre line and the rolling outlet untouched.
export function pocketNet(c,i,s,fit,L,W,tieAt){
  const N=i?36:40,K=i?10:12,angle=Math.atan2(s,i);
  const strand=(j,k,sign)=>{
    const f=k/K,theta=TAU*(j+sign*k*.5)/N;
    const offset=Math.sin(Math.PI*f),slack=Math.sin(k*Math.PI)**2;
    const a=theta+offset*(.025*Math.sin(7*theta+f*4)+.015*Math.sin(13*theta-k)
      +.016*slack*Math.sin(5*theta+sign*1.7+k));
    const d=.00119*sign*Math.cos(k*Math.PI)+.0015*offset*Math.sin(11*a+f);
    const rear=smooth(Math.cos(a-angle),-.23,.70);
    const radius=c.r+.001-(c.r+.001-.035)*f+.005*offset+d
      -.006*rear*offset*(1-smooth(f,.27,.64))
      +(.012-.019*rear)*(1-smooth(f,.06,.49));
    const [cx,cz]=c.center(f);
    const y=netTop+(hoopY-netTop)*f+offset*(.0028*Math.cos(5*a+f*6)-.0018*slack);
    const p=V(cx+Math.cos(a)*radius,y,cz+Math.sin(a)*radius);
    const shield=smooth(y,-.087,-.058);
    if(i){
      const dx=i*p.x-L+ironJoint.corner,dz=s*p.z-W+ironJoint.corner;
      const r=Math.hypot(dx,dz),bound=fit.cornerLimit;
      if(r>bound){
        p.x-=i*dx*(1-bound/r)*shield;
        p.z-=s*dz*(1-bound/r)*shield;
      }
    }else{
      // Gather the first rows into the width of the sewn return before
      // the bag spreads under the rail. Keep the outlet on its old axis.
      const tuck=rear*(1-smooth(f,0,.37));
      p.x-=.24*(p.x-cx)*tuck;
      p.z-=s*.009*tuck;
      p.z-=s*shield*Math.max(0,s*p.z-W-fit.sideLimit);
    }
    return p
  };
  // Lace the fixed top row through the return of the leather. Each
  // pair of adjacent diagonals shares a hole and meets the moving net
  // at netTop, where the deformation field is zero.
  function anchor(j,extend=false){
    const a=TAU*j/N-angle;
    const d=Math.atan2(Math.sin(a),Math.cos(a));
    return tieAt(extend?T.MathUtils.clamp(d,-1.08,1.08):d)
  }
  // The centre of each crossing belongs to both helices. A tight wrap
  // traps them against one another without welding the whole bag solid.
  const crossing=(j,k)=>strand(j,k,1).lerp(strand(j+k,k,-1),.5);
  // The top row is tied to the leather. Four alternating half steps
  // bridge the longer gap to the free net. Adjacent threads share the
  // same knot centre, with an over/under offset along the bag radius.
  function bridge(j,row,turn){
    const p=anchor(j,true).lerp(crossing(j,0),row/4);
    const inward=V(c.x-p.x,0,c.z-p.z).normalize();
    const sag=Math.sin(row*Math.PI/4);
    p.y+=.00135*Math.sin(j*2.54+row)*sag;
    return p.addScaledVector(inward,.0041*sag+.00108*turn*(row%2?1:-1))
  }
  const lace=(j,turn)=>{
    const end=anchor(j-turn);
    if(!end)return [];
    const start=strand(j,0,turn),bend=end.clone().lerp(start,.50);
    const inward=V(c.x-bend.x,0,c.z-bend.z).normalize();
    bend.addScaledVector(inward,.0029+.00085*turn);
    const loop=end.clone().addScaledVector(inward,.0019);
    loop.y-=.00195;
    if(i)return [end,loop,bend,start];
    return [end,loop,bridge(j-turn*.5,1,turn),bridge(j,2,turn),bridge(j+turn*.5,3,turn),start]
  };
  return {N,K,strand,lace,crossing,anchor,bridge}
}

export function fitPockets(mouths,{L,W,fit,receivers,mesh,box,tube,cone,lit,leather,brim,rope,rubber,green,dark,gold}){
  const lining=lit(0x130c07,.92),wire=lit(0x29282d,.31,.39);
  lining.side=T.DoubleSide;
  // The last part of the dark facing turns down into the shadow of
  // the roll. Only the exposed strip picks up light reflected by cloth.
  lining.userData.pocket=previous=>{
    lining.customProgramCacheKey=()=>'pocket-facing';
    lining.onBeforeCompile=s=>{
      previous(s);
      s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
        if(abs(roomPoint.x)<.10){
          float d=abs(roomPoint.z)-${W};
          float edge=smoothstep(${fit.throat},${fit.mouth+.001},abs(roomPoint.x));
          float spill=1.-smoothstep(${fit.join},${fit.depth},d);
          float shoulder=smoothstep(.012,.036,roomPoint.y);
          outgoingLight*=.035+.965*edge*(.24+.76*shoulder);
          outgoingLight+=vec3(.0004,.0051,.00065)*spill*edge*shoulder;
        }
        #include <opaque_fragment>
      `)
    }
  };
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
        vec3 shiny=reflect(-normalize(vViewPosition),normal);
        float strip=pow(max(0.,1.-abs(shiny.y-.41)),14.);
        outgoingLight+=vec3(.13,.11,.092)*strip*wellTransmission;
        outgoingLight*=.16+.84*smoothstep(.026,.061,nearest);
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
        varying vec2 lay;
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
        lay=uv;
        if(position.y<${netTop}&&position.y>${hoopY+.010}){
          int which=(position.z>0.?3:0)+(position.x>1.?2:(position.x< -1.?0:1));
          float f=clamp((${netTop}-position.y)/${netTop-hoopY-.010},0.,1.);
          float freeSpan=sin(3.14159265*f);
          transformed+=sways[which]*vec3(1.,-.94,1.)*freeSpan;
          press(transformed,loadA[which],freeSpan);
          press(transformed,loadB[which],freeSpan);
          // The upper net cannot push through the stiff leather apron.
          // It can swing freely again below the apron and at the outlet.
          float shield=smoothstep(-.087,-.062,transformed.y);
          if(abs(position.x)>1.){
            vec2 arm=abs(transformed.xz)-vec2(${L-ironJoint.corner},${W-ironJoint.corner});
            float reach=length(arm);
            if(reach>${fit.cornerLimit}){
              transformed.xz-=sign(position.xz)*arm*(1.-${fit.cornerLimit}/reach)*shield;
            }
          }else{
            transformed.z-=sign(position.z)*max(0.,abs(transformed.z)-${W+fit.sideLimit})*shield;
          }
        }
      `);
      s.fragmentShader=pocketContact+'varying float stress; varying vec2 lay;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
        float height=roomPoint.y;
        float sight=normalize(cameraPosition-roomPoint).y;
        float inner=smoothstep(.015,.29,sight);
        float well=1.-smoothstep(-.117,-.024,height);
        float exposure=smoothstep(-.082,-.018,height);
        // Tube UVs measure turns along the original cord, so the plies
        // follow knots and travel with the mesh when a ball stretches it.
        float twist=18.84956*(lay.x+lay.y);
        float fade=1.-smoothstep(.55,3.14,fwidth(twist));
        float braid=.15*cos(twist)-.115*pow(.5-.5*cos(twist),6.);
        float fibre=.048*sin(twist*4.)*(1.-smoothstep(.35,1.5,fwidth(twist)));
        float recess=1.-.53*smoothstep(-.089,-.038,height)*(1.-smoothstep(-.019,.012,height));
        outgoingLight*=(.84+.19*exposure+braid*fade+fibre)*(1.-.54*stress)*recess;
        float cuff=1.-smoothstep(.001,.013,abs(height+.135));
        outgoingLight*=1.-.36*cuff;
        // Cord crossing the shadow of the lip receives much less light
        // than the freely hanging net on the outside of the table.
        float incident=localShade(roomPoint,inverseTransformDirection(normal,viewMatrix));
        outgoingLight*=incident*incident;
        vec3 cotton=outgoingLight;
        float tie=smoothstep(-.027,-.006,height)*(1.-smoothstep(.011,.017,height));
        outgoingLight*=1.-(.90-.29*inner)*tie;
        float skylight=smoothstep(.33,.72,sight)*(1.-.81*well);
        outgoingLight*=1.-inner*(.67+.27*well-.32*skylight)*(1.-smoothstep(-.01,.011,height));
        outgoingLight*=1.-.74*inner*smoothstep(.028,.075,-height);
        // The slate shadows the front of the cotton bag. The higher
        // lacing receives daylight through the gap between the two jaws.
        if(abs(roomPoint.x)<.16 && height<.025){
          float lateral=1.-smoothstep(.020,.059,abs(roomPoint.x));
          float back=smoothstep(.036,.123,abs(roomPoint.z)-${W});
          float level=smoothstep(-.134,-.026,height);
          float shade=(.018+.982*back)*(.034+.966*lateral)*level;
          float lip=1.-.48*smoothstep(.002,.016,height);
          float underHide=smoothstep(.091,.122,abs(roomPoint.z)-${W})*smoothstep(.5,.97,sight);
          // The tight first rows receive less fill behind the binding.
          float seam=1.-.25*smoothstep(-.021,-.006,height);
          vec3 bounce=diffuseColor.rgb*incident*(.092+.09*exposure)*(1.-.54*stress);
          vec3 lit=(cotton*.68+bounce)*shade*lip*seam*(1.-.62*underHide);
          outgoingLight=mix(cotton,lit,inner);
        }
        #include <opaque_fragment>
      `)
    }
  };
  function cord(path,r,steps,sides=6){
    const line=new T.CatmullRomCurve3(path);
    const g=new T.TubeGeometry(line,steps,r,sides,false);
    const turns=line.getLength()/(r*5.8),uv=g.attributes.uv;
    for(let k=0;k<uv.count;k++)uv.setX(k,turns*uv.getX(k));
    mesh(g,rope)
  }
  // The cloth rolls over the edge of the slate, exposing a dark undercut.
  for(const [index,mouth] of mouths.entries()){
    const c=nets[index],i=mouth[3],s=mouth[4];
    const corner=i!==0;
    const collar=slateArc(mouth,L,W,fit);
    // Draped baize follows the slate cut, then turns under a recessed
    // skirt. No opaque floor across the mouth or the path of the ball.
    mesh(sweep(60,[[.002,-.00001],[.0001,-.00006],[-.0013,-.00055],[-.0025,-.0017],
      [-.0032,-.0035],[-.0034,-.006],[-.0033,-.015],[-.003,-.024],[-.002,-.03],
      [-.001,-.0325],[.001,-.0334],[.004,-.034]],collar),rubber);
    mesh(sweep(52,[[.001,-.025],[0,-.033],[.001,-.035],[.005,-.037]],collar),lining);

    const {skin,arch,tieAt,cheek,gussets,lift,fold}=pocketIron(mouth,L,W,fit);
    mesh(skin,leather);
    for(const g of gussets)mesh(g,leather);
    // Close the two exposed cut ends under the wood. The pocket itself
    // remains open. This masks the rail support behind the last stitch.
    for(const t of [0,1]){
      const end=(u,k,y)=>arch(t,lerp(.003,.95,u),y);
      if(corner)mesh(sweep(1,[[0,fit.seat],[0,-.054]],end),lining);
      else{
        mesh(sweep(12,[[0,fit.seat],[0,.005]],end),lining);
        // Turn the lining back into the cushion and behind the leather
        // skirt. The club room and the timber bearer must not show through
        // the two ends when the pocket is viewed across the cloth.
        const face=(u,k,y)=>{
          const sign=t?1:-1;
          const p=cheek(sign,T.MathUtils.clamp((u-.125)/.625,0,1),y);
          p.x+=sign*(k+.034*(1-smooth(u,0,.125))+.001*smooth(u,.75,1));
          p.z+=s*.044*smooth(u,.75,1);
          return p
        };
        const side=[[.012,.0359],[.003,.036],[.001,.0357],
          ...[.035,.033,.032,.027,.022,.015,.009,.002,-.004,-.012,-.024,-.036,-.050].map(y=>[0,y])];
        mesh(sweep(48,side,face),lining);
        const tuck=[[0,.003],[.04,.001],[.09,.0003],[.15,.00009],[.25,.00006],
          [.36,.0001],[.47,.00022],[.55,.0004],[.64,.00066],[1,.0012]];
        mesh(sweep(12,tuck,(u,k,drop)=>fold(t?1:-1,u,k,drop)),green)
      }
    }
    const seam=Array.from({length:65},(_,j)=>arch(j/64,.971,.01975));
    tube(seam,.00095,brim,72);
    // A fine inset saddle stitch on the rolled edge. Use the same section
    // coordinates as the hide, including the wider middle-pocket shoulders.
    const fine=corner?26:19;
    const puncture=new T.SphereGeometry(corner?.00116:.00082,8,4);
    const hole=t=>arch(t,.053,fit.wood-.00327);
    for(let j=0;j<=fine;j++){
      const t=.028+.944*j/fine;
      const p=hole(t);mesh(puncture,brim,p.x,p.y,p.z);
      if(j===fine)break;
      const back=t+.944/fine;
      cord([p,arch(t+.12/fine,.05,fit.wood-.00265),arch(t+.49/fine,.056,fit.wood-.00246),
        arch(back-.11/fine,.057,fit.wood-.00249),hole(back)],corner?.00058:.00043,6,5)
    }
    const n=corner?19:10;
    const awl=new T.SphereGeometry(.00195,8,5);
    for(let j=0;j<=n;j++){
      const t=(.012+.976*j/n);
      const p=arch(t,.991,.0205);
      mesh(awl,brim,p.x,p.y,p.z);
      if(j===n)break;
      const stitch=(u,k,h)=>arch(t+.976*u/n,k,h);
      // Waxed cord is drawn into the awl holes, with a small sag between.
      const line=[stitch(0,.987,.0206),stitch(.11,1.003,.0208),
        stitch(.3,1.005,.0201),stitch(.64,1.005,.0194),stitch(.91,1.001,.0195),stitch(1,.987,.0206)];
      cord(line,.00121,9)
    }
    // Burnished welts along the underside of the apron.
    for(const [k,h,r] of [[.926,-.0548,.00075],[.922,-.0607,.00108]]){
      tube(Array.from({length:81},(_,j)=>arch(j/80,k,h)),r,brim,84,6)
    }
    // Shift the bottom hoop towards the outside so it clears the apron.
    // The net fans across the underside of the iron before drawing in.
    const base=V(c.baseX,hoopY,c.baseZ);
    const {N,K,strand,lace,crossing,anchor:eyelet,bridge}=pocketNet(c,i,s,fit,L,W,tieAt);
    const binding=Array.from({length:49},(_,k)=>arch(.10+.8*k/48,.004,.0072+lift));
    tube(binding,.00095,lining,52,6);
    // Waxed twine passes back through the holes at the base of the hide.
    if(!corner)for(let j=0;j<N;j++){
      const a=eyelet(j),b=eyelet(j+1);
      if(!a||!b)continue;
      const bow=a.clone().lerp(b,.5);
      const inward=V(c.x-bow.x,0,c.z-bow.z).normalize();
      bow.addScaledVector(inward,.0038);
      bow.y+=.0012;
      cord([a,bow,b],.00117,7)
    }
    const drawstring=Array.from({length:N+1},(_,j)=>crossing(j,0));
    cord(drawstring,corner?.0015:.00114,2*N);
    for(let j=0;j<N;j++)for(const turn of [-1,1]){
      const upper=lace(j,turn);
      const knots=Array.from({length:K*2+1},(_,k)=>strand(j,k*.5,turn));
      if(upper.length){
        cord(upper,corner?.00112:.00123,corner?10:19);
        if(turn===1){
          const p=upper[0];mesh(awl,brim,p.x,p.y,p.z)
        }
      }
      cord(knots,.00132,K*4,5)
    }
    // Oblique wraps show the over/under crossing through the opening.
    const knot=new T.TorusGeometry(.00158,.0009,4,7);
    knot.scale(.83,1.18,1);
    if(!corner)for(let j=0;j<N;j++)if(eyelet(j)){
      for(let row=1;row<=3;row++){
        if(!eyelet(j+row))continue;
        const u=j+row*.5,p=bridge(u,row,0);
        const wrap=mesh(knot,rope,p.x,p.y,p.z);
        wrap.rotation.set(Math.PI/2+(row%2?.32:-.32),-TAU*u/N,0,'YXZ')
      }
    }
    for(let k=0;k<K;k++)for(let j=0;j<N;j++){
      const p=crossing(j,k);
      const wrap=mesh(knot,rope,p.x,p.y,p.z);
      wrap.rotation.set(Math.PI/2+(k%2?.32:-.32),-TAU*(j+k*.5)/N,0,'YXZ')
    }
    for(let k=0;k<=3;k++){
      const ring=new T.TorusGeometry(.035+k*.00094,k===0?.0037:.00167,8,56);
      ring.rotateX(Math.PI*.5);
      mesh(ring,k===0?gold:rope,base.x,base.y+k*.0037-.002,base.z)
    }
    for(let j=0;j<N;j++){
      const a=TAU*j/N,wrap=(r,y)=>V(base.x+Math.cos(a)*r,base.y+y,base.z+Math.sin(a)*r);
      cord([wrap(.035,.009),wrap(.039,.007),wrap(.039,.0003),wrap(.036,-.003)],.00125,8,5)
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
        cone(p.x,p.y,p.z,.0055,.005,.012,gold,20);
        cone(p.x,p.y-.004,p.z,.0056,.0056,.0011,brim,16);
        cone(p.x,p.y-.006,p.z,.0057,.0047,.002,gold,16)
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
