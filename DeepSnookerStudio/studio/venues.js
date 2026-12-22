// The buildings use the main table's coordinates in metres and share its light rig.
// A local frame faces +Z. Repeated fittings share geometry and a single draw per batch.
import * as T from './vendor/three.js';
import {RoundedBoxGeometry} from './vendor/rounded.js';
import {theatre} from './theatre.js';
import {hall} from './hall.js';

function workshop(root,texture,stage,wellLighting){
  const sets=new Map(),frame=new T.Matrix4(),dummy=new T.Object3D();
  const cube=new T.BoxGeometry(),sphere=new T.SphereGeometry(.5,16,10);
  const padded=new RoundedBoxGeometry(1,1,1,1,.12);
  const cylinder=new T.CylinderGeometry(.5,.5,1,16);
  const plane=new T.PlaneGeometry(),up=new T.Vector3(0,1,0);
  const matte=new T.MeshStandardMaterial({roughness:.82});
  const brass=new T.MeshStandardMaterial({metalness:.44,roughness:.34});
  const light=new T.MeshBasicMaterial();
  const maps=new Map();
  let seed=52;
  const rng=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  function at(x=0,z=0,yaw=0){frame.makeRotationY(yaw).setPosition(x,0,z)}
  function put(g,x,y,z,w,h,d,color,m=matte,tilt=0,turn=0){
    if(tilt?.isQuaternion)dummy.quaternion.copy(tilt);
    else dummy.rotation.set(tilt,0,turn);
    dummy.position.set(x,y,z);dummy.scale.set(w,h,d);dummy.updateMatrix();
    if(!sets.has(m))sets.set(m,new Map());
    const parts=sets.get(m);
    if(!parts.has(g))parts.set(g,[]);
    parts.get(g).push([new T.Matrix4().multiplyMatrices(frame,dummy.matrix),new T.Color(color)])
  }
  const box=(...args)=>put(cube,...args),round=(...args)=>put(padded,...args);
  const tube=(x,y,z,r,h,color,rot=0,m=brass)=>put(cylinder,x,y,z,r*2,h,r*2,color,m,0,rot);
  const ball=(x,y,z,r,color,m)=>put(sphere,x,y,z,r*2,r*2,r*2,color,m);
  function rod(a,b,r,color,m=brass){
    const v=new T.Vector3(...b).sub(new T.Vector3(...a)),h=v.length();
    const q=new T.Quaternion().setFromUnitVectors(up,v.normalize());
    put(cylinder,...a.map((p,k)=>(p+b[k])/2),2*r,h,2*r,color,m,q)
  }
  function print(x,y,z,w,h,map,tint=0xffffff,tilt=0){
    if(!maps.has(map))maps.set(map,new T.MeshBasicMaterial({map}));
    put(plane,x,y,z,w,h,1,tint,maps.get(map),tilt)
  }
  const glow=texture(96,96,(c,w,h)=>{
    const g=c.createRadialGradient(48,48,0,48,48,47);
    const falloff=stage
      ?[[0,1],[.038,.66],[.09,.28],[.18,.105],[.3,.039],[.5,.013],[.8,.003],[1,0]]
      :[[0,1],[.09,.63],[.26,.24],[.54,.075],[1,0]];
    for(const [t,a] of falloff)g.addColorStop(t,'rgba(255,255,255,'+a+')');
    c.fillStyle=g;c.fillRect(0,0,w,h)
  });
  const bloom=new T.MeshBasicMaterial({map:glow,blending:T.AdditiveBlending,transparent:true,depthWrite:false});
  // Camera-facing emission around the light source, batched even in the bar.
  bloom.onBeforeCompile=s=>{
    s.vertexShader=s.vertexShader.replace('#include <project_vertex>',`
      vec4 mvPosition=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
      mvPosition.xy+=position.xy*vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
      gl_Position=projectionMatrix*mvPosition;
    `)
  };
  const flare=(x,y,z,w,h,color)=>put(plane,x,y,z,w,h,1,color,bloom);
  function shadow(c,x,z,w,h,intensity=.8){
    c.save();c.translate(x,z);c.scale(w,h);
    const g=c.createRadialGradient(0,0,.05,0,0,1);
    for(const [t,a] of [[0,1],[.37,.79],[.68,.28],[1,0]])g.addColorStop(t,'rgba(3,3,8,'+a*intensity+')');
    c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore()
  }
  function floor(draw){
    const map=texture(2048,1536,(c,w,h)=>{
      c.scale(w/26,h/19.5);c.translate(13,9.75);
      draw(c);
      shadow(c,0,0,3.18,2.04,.94);
      for(const x of [-1.64,-.55,.55,1.64])for(const z of [-.8,.8]){
        shadow(c,x,z,.37,.25);shadow(c,x,z,.18,.14)
      }
      const img=c.getImageData(0,0,w,h),d=img.data;
      for(let i=0;i<d.length;i+=4){
        const v=(rng()+rng()-1)*9;
        d[i]+=v;d[i+1]+=v;d[i+2]+=v
      }
      c.putImageData(img,0,0)
    });
    const deck=new T.Mesh(new T.PlaneGeometry(26,19.5),new T.MeshBasicMaterial({map}));
    // These two rooms use a baked carpet. It must receive the same
    // pocket occlusion as the club floor when visible through the net.
    deck.material.onBeforeCompile=s=>{
      s.vertexShader='varying vec3 roomPoint;\n'+s.vertexShader.replace('#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nroomPoint=(modelMatrix*vec4(transformed,1.)).xyz;');
      s.fragmentShader='varying vec3 roomPoint;\n'+s.fragmentShader.replace('#include <opaque_fragment>',
        wellLighting+'\n#include <opaque_fragment>')
    };
    deck.rotation.x=-Math.PI/2;deck.position.y=-.841;root.add(deck)
  }
  function shade(code){
    // Analytic spill and occlusion, shared across instances. A material with
    // an explicit map can add stitching, lettering or brass over the base pass.
    for(const material of sets.keys())if(material.isMeshStandardMaterial){
      material.customProgramCacheKey=()=>stage?'sheffield':'snooker-centre';
      material.onBeforeCompile=s=>{
        s.vertexShader='varying vec3 venueP;\n'+s.vertexShader.replace('#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvenueP=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;');
        s.fragmentShader='varying vec3 venueP;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
          vec3 p=venueP;
          vec3 n=inverseTransformDirection(normal,viewMatrix);
          float up=max(0.,n.y);
          float rim=pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),3.);
          ${code}
          #include <opaque_fragment>
        `)
      }
    }
  }
  function done(){
    for(const [mat,parts] of sets)for(const [geometry,members] of parts){
      const output=new T.InstancedMesh(geometry,mat,members.length);
      members.forEach(([matrix,color],i)=>{output.setMatrixAt(i,matrix);output.setColorAt(i,color)});
      root.add(output)
    }
    sets.clear()
  }
  return {root,at,box,round,tube,ball,light,brass,print,floor,done,texture,put,rod,flare,shadow,shade,rng}
}

export function installVenues(root,club,texture,fixture,wellLighting=''){
  const rooms=new Map([['club',club]]);
  return id=>{
    if(!rooms.has(id)){
      const room=new T.Group(),kit=workshop(room,texture,id==='theatre',wellLighting);
      if(id==='hall')hall(kit);
      else{
        const truss=new T.Group(),rig=workshop(truss,texture,true);
        theatre(kit,rig);rig.done();
        fixture.add(truss);room.userData.truss=truss
      }
      kit.done();rooms.set(id,room);root.add(room)
    }
    for(const [key,group] of rooms){
      group.visible=key===id;
      if(group.userData.truss)group.userData.truss.visible=group.visible
    }
    return rooms.get(id).userData
  }
}
