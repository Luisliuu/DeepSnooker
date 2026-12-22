// Open Palm Hand (CC0). See vendor/open-palm.LICENSE.txt.
// This reader targets only the bundled, uncompressed, single-mesh glTF.
import * as T from './vendor/three.js';
import {V,texture} from './interior.js';
import {solveBridge,bind,rest,palm,shaftRadius} from './rig.js';
const {clamp,smoothstep:smooth}=T.MathUtils,TAU=Math.PI*2;

export async function loadHand(){
  const response=await fetch('/vendor/open-palm.glb');
  if(!response.ok)throw Error('无法读取手部模型');
  const data=await response.arrayBuffer(),header=new DataView(data);
  const n=header.getUint32(12,true),offset=n+28;
  const gl=new TextDecoder().decode(new Uint8Array(data,20,n));
  const {bufferViews,accessors,images}=JSON.parse(gl);
  function array(id,Type=Float32Array){
    const a=accessors[id],v=bufferViews[a.bufferView];
    return new Type(data,offset+v.byteOffset,v.byteLength/Type.BYTES_PER_ELEMENT)
  }
  async function image({bufferView,mimeType}){
    const v=bufferViews[bufferView],start=offset+v.byteOffset;
    const bitmap=await createImageBitmap(new Blob([data.slice(start,start+v.byteLength)],{type:mimeType}),
      {colorSpaceConversion:'none',premultiplyAlpha:'none'});
    const t=new T.Texture(bitmap);t.flipY=false;t.anisotropy=4;t.needsUpdate=true;return t
  }
  const [map,orm,normalMap]=await Promise.all(images.map(image));
  map.colorSpace=T.SRGBColorSpace;
  const mat=new T.MeshStandardMaterial({map,roughnessMap:orm,roughness:.84,normalMap,
    normalScale:new T.Vector2(.63,.63),color:0xffe1cd,side:T.DoubleSide});
  const g=new T.BufferGeometry(),raw=array(0),face=array(3,Uint32Array);
  // Reflection reverses winding. Retain separate UV islands but weld the
  // pose weights and lighting normals across their shared vertices.
  for(let i=0;i<face.length;i+=3)[face[i+1],face[i+2]]=[face[i+2],face[i+1]];
  g.setIndex(new T.BufferAttribute(face,1));g.setAttribute('uv',new T.BufferAttribute(array(2),2));
  g.setAttribute('position',new T.BufferAttribute(new Float32Array(raw.length),3));
  const ids=[],points=[],adj=[],lookup=new Map();
  for(let i=0;i<raw.length;i+=3){
    const p=bind([raw[i]*100,raw[i+1]*100,raw[i+2]*100]);
    const key=p.map(x=>Math.round(x*1000)).join('/');
    if(!lookup.has(key)){
      lookup.set(key,points.length);points.push(p);adj.push(new Set())
    }
    ids.push(lookup.get(key))
  }
  for(let i=0;i<face.length;i++){
    const a=ids[face[i]],b=ids[face[i+(i%3===2?-2:1)]];
    adj[a].add(b);adj[b].add(a)
  }
  // Stable skin variation around joints and compressed pads.
  const tones=[];
  for(const id of ids){
    const p=points[id],colour=new T.Color(0xfff5ec);
    let tint=0;
    for(const row of rest)for(const j of [0,1,2,3]){
      const d=p.reduce((s,v,k)=>s+(v-row[j][k])**2,0);
      tint+=Math.exp(-d/190)*(j===3?.63:.36)
    }
    colour.lerp(new T.Color(0xe79c94),Math.min(.65,tint));
    tones.push(colour.r,colour.g,colour.b)
  }
  g.setAttribute('color',new T.Float32BufferAttribute(tones,3));mat.vertexColors=true;
  mat.color.setHex(0xffeee0);
  const coords=new Float32Array(raw.length);
  for(let i=0;i<ids.length;i++)coords.set(points[ids[i]],3*i);
  g.setAttribute('bindPoint',new T.BufferAttribute(coords,3));
  g.setAttribute('contact',new T.BufferAttribute(new Float32Array(ids.length),1));
  const grain=texture(256,256,ctx=>{
    const image=ctx.createImageData(256,256);let seed=113;
    for(let j=0;j<image.data.length;j++){
      seed=1664525*seed+1013904223>>>0;image.data[j]=j%4===3?255:seed>>>24
    }
    ctx.putImageData(image,0,0)
  });
  grain.colorSpace=T.NoColorSpace;
  mat.onBeforeCompile=shader=>{
    shader.uniforms.grain={value:grain};
    shader.vertexShader='attribute vec3 bindPoint; attribute float contact; varying float occlusion; varying vec3 tissue;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\ntissue=bindPoint;occlusion=contact;');
    shader.fragmentShader='uniform sampler2D grain; varying float occlusion; varying vec3 tissue;\n'+shader.fragmentShader
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        vec2 st=tissue.xz+tissue.y*vec2(.69,.39);
        vec3 pore=texture2D(grain,st/82.).rgb-.5;
        vec3 tone=texture2D(grain,st/624.).rgb-.5;
        float dorsal=smoothstep(-5.,6.,tissue.y)*(1.-smoothstep(-10.,12.,tissue.x));
        float along=tissue.x+.09*tissue.z;
        float tendon=sin((tissue.z-0.08*tissue.x)*.345+.35*sin(along*.07));
        float crease=sin(along*2.48+.31*sin(tissue.z*1.42));
        float folds=exp(-pow(abs(along+3.)/6.,2.))*dorsal*crease;
        float distal=exp(-pow(abs(along-38.)/6.,2.))+exp(-pow(abs(along-61.)/4.,2.));
        float joint=distal*(.5+.5*sin(4.7*along+.74*sin(.91*tissue.z)+.2*tone.r));
        float lines=pow(.5+.5*cos(.32*st.y+.038*st.x+.53*sin(.118*st.x)),10.);
        normal=normalize(normal+pore*.13+vec3(.069*folds,.047*joint,.054*tendon*dorsal));
      `).replace('#include <opaque_fragment>',`
        outgoingLight*=1.+.083*pore.x+.118*tone+.069*folds+.041*tendon*dorsal-.082*joint;
        outgoingLight*=vec3(1.)-vec3(.071,.027,.026)*lines*dorsal;
        outgoingLight*=mix(vec3(.46,.35,.32),vec3(1.),occlusion);
        outgoingLight+=vec3(.013,.004,.002)*pow(1.-abs(dot(normal,normalize(vViewPosition))),2.);
        #include <opaque_fragment>
      `)
  };
  const skin=weightField(points,adj);
  return {g,mat,points,adj,ids,skin}
}

// Sixteen influences: palm and three links per digit. Diffuse labels on
// mesh edges, never across a small air gap between neighbouring fingers.
function weightField(points,adj){
  const bones=rest.flatMap((row,i)=>row.slice(1).map((p,j)=>{
    const a=V(...row[j]),axis=V(...p).sub(a);
    return {a,axis,l:axis.lengthSq(),i,j}
  }));
  let weights=points.map(p=>{
    const w=new Float32Array(16),v=V(...p);
    let winner=0,best=Infinity;
    for(const [k,{a,axis,l,i,j}] of bones.entries()){
      const d=v.clone().sub(a),t=clamp(d.dot(axis)/l,0,1);
      const cost=d.addScaledVector(axis,-t).lengthSq();
      if(cost>=best)continue;
      best=cost;winner=k+1
    }
    const b=bones[winner-1],thumb=b.i===4;
    const influence=thumb?smooth(-p[1]+p[2]*.66,2,25)*smooth(p[0],-53,-15):
       smooth(p[0]-rest[b.i][0][0],-11,12);
    w[0]=1-influence;w[winner]=influence;return w
  });
  for(let pass=0;pass<10;pass++)weights=weights.map((w,i)=>{
    const next=new Float32Array(16);
    for(const j of adj[i])for(let k=0;k<16;k++)next[k]+=weights[j][k];
    for(let k=0;k<16;k++)next[k]=.37*w[k]+.63*next[k]/(adj[i].size||1);
    return next
  });
  return weights.map(w=>{
    const pairs=Array.from(w,(x,i)=>[i,x]).filter(([,x])=>x>.001);
    const total=pairs.reduce((a,[,x])=>a+x,0);
    return pairs.map(([i,x])=>[i,x/total])
  })
}

// Explicit parented Three.js bones. Local joint rotations come from the
// solved chain. Skin on the CPU so the shaft and cushion can compress pads
// after linear blend skinning, before normals and outlines are generated.
function skeleton(group){
  const root=new T.Bone();root.name='palm';group.add(root);
  const bones=[root],bindInv=[new T.Matrix4()];
  for(const [i,row] of rest.entries()){
    let parent=root;
    for(let j=0;j<3;j++){
      const bone=new T.Bone();bone.name=['index','middle','ring','little','thumb'][i]+'.'+j;
      parent.add(bone);parent=bone;bones.push(bone);
      bindInv.push(new T.Matrix4().makeTranslation(...row[j].map(x=>-x)))
    }
  }
  const rig=new T.Skeleton(bones,bindInv);
  return pose=>{
    const u=V(...pose.body([0,0,0]));
    const basis=[[1,0,0],[0,1,0],[0,0,1]].map(p=>V(...pose.body(p)).sub(u));
    root.position.copy(u);root.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(...basis));
    root.updateMatrix();
    const transforms=[root.matrix.clone()];
    for(const [i,row] of pose.rows.entries()){
      let parent=root.matrix;
      for(let j=0;j<3;j++){
        const k=1+i*3+j,bone=rig.bones[k];
        const direction=pts=>V(...pts[j+1]).sub(V(...pts[j])).normalize();
        const from=direction(rest[i]),to=direction(row);
        const rot=new T.Quaternion().setFromUnitVectors(from,to);
        const M=new T.Matrix4().makeRotationFromQuaternion(rot).setPosition(...row[j]);
        const local=parent.clone().invert().multiply(M);
        local.decompose(bone.position,bone.quaternion,bone.scale);bone.updateMatrix();
        parent=parent.clone().multiply(bone.matrix);
        transforms.push(parent.clone().multiply(rig.boneInverses[k]))
      }
    }
    return transforms
  }
}

// An open bridge is a groove, not a hole through the hand. Before the
// radial contact solve, bend the web down under the shaft. Otherwise two
// neighbours can be projected onto opposite sides of the same cylinder.
function groove(p,pose){
  const {S,C,h,q}=pose;
  const n=(p.y-h)*C+p.x*S,t=q-p.x*C+(p.y-h)*S;
  const r=shaftRadius(t)+.47,z=Math.abs(p.z);
  if(t<0||n< -r||z>r+4)return;
  const side=smooth(z,1.5,r+4),depth=Math.min(1,(n+r)/r);
  p.z+=Math.sign(p.z)*2.1*depth*4*side*(1-side);
  if(Math.abs(p.z)>=r)return;
  const lip=-Math.sqrt(r*r-p.z*p.z);
  if(n<=lip)return;
  p.y+=(lip-n)*C;p.x+=(lip-n)*S
}
// Project on all constraints together. A correction at the shaft may put
// a pad back inside the cushion, so re-evaluate the floor at the new X/Z.
function conform(p,pose){
  const {S,C,h,q,skinFloor:ground,nearby}=pose;
  for(let pass=0;pass<5;pass++){
    let moved=false;
    p.y=Math.max(ground(p.x,p.z)+.23,p.y);
    for(const [x,y,z] of nearby){
      const dx=p.x-x,dy=p.y-y,dz=p.z-z,r2=dx*dx+dy*dy+dz*dz;
      if(r2>=26.57**2)continue;
      const k=26.62/Math.sqrt(Math.max(r2,.0001));
      if(r2<.0001)p.y=y+26.62;
      else if(y+dy*k<ground(p.x,p.z)+.23){
        // Slide along the bed instead of alternating between ball and slate.
        const r=Math.sqrt(26.62**2-dy*dy),l=Math.hypot(dx,dz);
        p.x=x+(l>1e-4?dx/l:1)*r;p.z=z+(l>1e-4?dz/l:0)*r
      }else p.set(x+dx*k,y+dy*k,z+dz*k);
      moved=true
    }
    const normal=(p.y-h)*C+p.x*S,axial=q-p.x*C+(p.y-h)*S;
    const clearance=shaftRadius(axial)+.27,dist=Math.hypot(p.z,normal);
    if(axial>=0&&dist<clearance-.001){
      const push=(clearance-dist)/Math.max(.001,dist);
      if(dist<.001||p.y+normal*push*C<ground(p.x,p.z)+.23){
        p.z=(p.z<0?-1:1)*Math.sqrt(clearance**2-normal**2)
      }else{
        p.z*=1+push;p.y+=normal*push*C;p.x+=normal*push*S
      }
      moved=true
    }
    if(!moved)break
  }
  p.y=Math.max(ground(p.x,p.z)+.23,p.y)
}
// Project each nail bed onto the skinned distal phalanx. The local frame
// follows the digit even when an elevated bridge turns the finger vertical.
function manicure(group,asset){
  const {ids,g,skin}=asset,faces=g.index.array,n=16;
  const material=new T.MeshPhysicalMaterial({vertexColors:true,roughness:.41,clearcoat:.18,clearcoatRoughness:.28,side:T.DoubleSide});
  const patches=rest.map((_,i)=>{
    const triangles=[],colors=[],idx=[];
    for(let k=0;k<faces.length;k+=3){
      const a=ids[faces[k]];
      if(skin[a].some(([b,w])=>b===3*i+3&&w>.03))triangles.push([a,ids[faces[k+1]],ids[faces[k+2]]])
    }
    const mesh=new T.BufferGeometry();
    for(let j=0;j<=n;j++)for(let k=0;k<=n;k++){
      const u=j/n,v=2*k/n-1,m=Math.min(u,1-u,(1-Math.abs(v))/2);
      const rim=clamp(1-19*m,0,1);
      const color=new T.Color(0xd48e7e).lerp(new T.Color(0xf1ceb7),
        .35*(1-smooth(u+v*v*.13,.05,.17))+.67*smooth(u-.06*v*v,.81,.91));
      color.lerp(new T.Color(0xa05d50),.36*rim);colors.push(color.r,color.g,color.b);
      const a=j*(n+1)+k;if(j&&k)idx.push(a-n-2,a-n-1,a,a-n-2,a,a-1)
    }
    mesh.setIndex(idx);mesh.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    mesh.setAttribute('position',new T.Float32BufferAttribute(new Float32Array(colors.length),3));
    group.add(new T.Mesh(mesh,material));
    return {mesh,triangles}
  });
  const ray=new T.Ray(),hit=V(),offset=V();
  return (pose,vertices)=>{
    for(const [i,{mesh,triangles}] of patches.entries()){
      const thumb=i===4,row=pose.rows[i],tip=V(...row[3]);
      const d=tip.clone().sub(V(...row[2])).normalize();
      const lateral=d.clone().cross(thumb?V(-.32,.1,1):V(0,1,0)).normalize();
      const outward=lateral.clone().cross(d).normalize(),pos=mesh.attributes.position;
      const size=[1,1,.96,.84,1.23][i];
      ray.direction.copy(outward).negate();
      for(let j=0;j<=n;j++)for(let k=0;k<=n;k++){
        const u=j/n,v=2*k/n-1;
        const along=(u-.72)*12.6+(1.3*v*v+.65*v**4)*(1-1.7*u);
        const side=4.66*v*(.57+.43*Math.pow(4*u*(1-u),.25));
        offset.copy(tip).addScaledVector(d,along*size).addScaledVector(lateral,side*size);
        ray.origin.copy(offset).addScaledVector(outward,17);
        let distance=20;
        for(const [a,b,c] of triangles){
          if(ray.intersectTriangle(vertices[a],vertices[b],vertices[c],false,hit))
            distance=Math.min(distance,hit.distanceTo(ray.origin))
        }
        const rim=clamp(1-18*Math.min(u,1-u,(1-Math.abs(v))/2),0,1);
        offset.addScaledVector(outward,17-distance+.17+.16*(1-v*v)-.25*rim);
        groove(offset,pose);conform(offset,pose);
        pos.setXYZ(j*(n+1)+k,offset.x,offset.y,offset.z)
      }
      pos.needsUpdate=true;mesh.computeVertexNormals();mesh.computeBoundingSphere()
    }
  }
}
function sculpt(group,asset){
  const {g,mat,points,adj,ids,skin}=asset;
  group.add(new T.Mesh(g,mat));
  const matrices=skeleton(group);
  const sleevePose=tailor(group),nails=manicure(group,asset);
  const contact=g.attributes.contact,ambient=new Float32Array(points.length);
  const solved=points.map(()=>V()),normals=points.map(()=>V());
  const t=V(),p=V(),q=V(),v=V();
  return pose=>{
    const ms=matrices(pose);
    for(let i=0;i<points.length;i++){
      const src=points[i],out=solved[i].set(0,0,0);
      p.set(...src);q.set(...palm(src));
      for(const [bone,w] of skin[i])out.addScaledVector(t.copy(bone?p:q).applyMatrix4(ms[bone]),w);
      // Tuck the cut end of the asset inside the cuff, including wrist roll.
      const cuff=smooth(-src[0],76,107);
      if(cuff){
        const y=clamp((src[1]-15)*.55,-10,10),z=clamp((src[2]+26)*.66,-17,17);
        out.lerp(t.set(...pose.body([Math.max(src[0],-110),-18+y,-51+z])),cuff)
      }
      groove(out,pose);conform(out,pose)
    }
    // Relax compressed webbing locally. UVs stay fixed in the bind pose.
    for(let i=0;i<points.length;i++){
      t.set(0,0,0);for(const j of adj[i])t.add(solved[j]);
      if(adj[i].size)solved[i].lerp(t.divideScalar(adj[i].size),.18);
      groove(solved[i],pose);conform(solved[i],pose);normals[i].set(0,0,0)
    }
    const pos=g.attributes.position;
    // A triangle can cut the cue even when its corners are outside it.
    // Probe the edge midpoints and the centroid, then distribute corrections.
    const {q:axial,S,C,h,ground}=pose;
    const face=g.index.array;
    function spread(a,b,c){
      t.copy(a).add(b);
      if(c)t.add(c);
      t.multiplyScalar(c?1/3:.5);
      p.copy(t);conform(p,pose);p.sub(t);
      if(p.lengthSq()<.0004)return;
      p.clampLength(0,2.4);
      a.add(p);b.add(p);conform(a,pose);conform(b,pose);
      if(c){c.add(p);conform(c,pose)}
    }
    // Only the small band adjacent to the cue or a step in the rail
    // needs the higher order check. Contact is recomputed on pose changes.
    for(let pass=0;pass<2;pass++){
      for(let i=0;i<face.length;i+=3){
        const a=solved[ids[face[i]]],b=solved[ids[face[i+1]]],c=solved[ids[face[i+2]]];
        const nearCue=Math.abs(a.z)<19&&Math.abs((a.y-h)*C+a.x*S)<19;
        if(!nearCue&&(!pose.deck||Math.max(a.y,b.y,c.y)<24||Math.min(a.y,b.y,c.y)>53))continue;
        spread(a,b);spread(a,c);spread(b,c);spread(a,b,c)
      }
    }
    for(const [i,a] of solved.entries()){
      const t=axial-a.x*C+(a.y-h)*S;
      const radial=Math.hypot(a.z,(a.y-h)*C+a.x*S)-shaftRadius(t);
      const cloth=smooth(a.y-ground(a.x,a.z),.16,9);
      const shaft=t>0?smooth(radial,.16,7):1;
      ambient[i]=(.23+.77*cloth)*(.18+.82*shaft)
    }
    for(let i=0;i<ids.length;i++){
      const a=solved[ids[i]];pos.setXYZ(i,a.x,a.y,a.z);contact.setX(i,ambient[ids[i]])
    }
    contact.needsUpdate=true;
    pos.needsUpdate=true;g.computeVertexNormals();
    const normal=g.attributes.normal;
    for(let i=0;i<ids.length;i++)normals[ids[i]].add(v.fromBufferAttribute(normal,i));
    for(let i=0;i<ids.length;i++){const a=normals[ids[i]].normalize();normal.setXYZ(i,a.x,a.y,a.z)}
    normal.needsUpdate=true;g.computeBoundingSphere();nails(pose,solved);sleevePose(pose)
  }
}
function tailor(group){
  const forms=[];
  function add(g,m){
    group.add(new T.Mesh(g,m));forms.push([g,g.attributes.position.array.slice()])
  }
  // Shirt linen and wool, including irregular folds at the cuff.
  function sleeve(profile,mat){
    const p=[],idx=[],n=64;
    // Subdivide cloth along the arm before fitting it over a rail edge.
    // A long strip across the back of the cuff can otherwise cut the wood.
    const sections=[profile[0]];
    for(let j=1;j<profile.length;j++){
      const a=profile[j-1],b=profile[j];
      const steps=Math.max(1,Math.ceil(Math.abs(b[0]-a[0])/(b[0]>-230?3:15)));
      for(let k=1;k<=steps;k++)sections.push(a.map((value,i)=>value+(b[i]-value)*k/steps))
    }
    for(const [j,[x,h,w]] of sections.entries())for(let i=0;i<=n;i++){
      const a=TAU*i/n,F=x< -146?Math.sin(6*a+.019*x)*1.28+Math.sin(9*a-.005*x)*.81:0;
      const Y=22+Math.max(0,-x-145)*.27,Z=-51+(x+110)*.34;
      p.push(x+Math.sin(a)*4,Y+(h+F)*Math.cos(a),Z+(w+F)*Math.sin(a));
      const k=p.length/3-1;
      if(i&&j)idx.push(k-n-2,k,k-n-1,k-n-2,k-1,k)
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setIndex(idx);
    add(g,mat)
  }
  const cloth=(color,opts)=>new T.MeshStandardMaterial({color,roughness:.89,side:T.DoubleSide,...opts});
  sleeve([[-92,15,24],[-92,19,31],[-93,21,33],[-95,21,34],[-106,21.5,34],[-124,22,35],[-139,22,36],[-149,19,32]],cloth(0xd9d4c5));
  sleeve([[-97,21.34,34.3],[-97.6,21.34,34.3]],cloth(0xb0a694));
  const jacket=cloth(0x202a36,{transparent:true,side:T.FrontSide});
  jacket.onBeforeCompile=s=>{
    s.vertexShader='varying float reach;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nreach=-position.x;');
    s.fragmentShader='varying float reach;\n'+s.fragmentShader.replace('#include <opaque_fragment>','diffuseColor.a*=1.-smoothstep(345.,610.,reach);\n#include <opaque_fragment>')
  };
  sleeve([[-141,18,29],[-142,23,38],[-144,24,39],[-150,23,39],[-156,23,39],[-160,22,39],[-169,25,39],[-175,26,40],[-189,25,41],[-225,34,46],[-252,37,46],[-285,42,51],[-343,49,53],[-429,57,62],[-630,68,72]],jacket);
  const pearl=new T.MeshStandardMaterial({color:0xdcd5c1,roughness:.29,metalness:.18});
  for(const [r,h,m] of [[5.6,1.1,cloth(0x64594d)],[4.96,1.31,pearl]]){
    const g=new T.SphereGeometry(1,24,12);g.scale(r,r,h);
    g.translate(-116,23,-18.4+(r<5?.86:0));add(g,m)
  }
  const thread=cloth(0xc5c0b6);
  for(const x of [-95.3,-97.7,-137]){
    const path=[];
    for(let j=0;j<=72;j++){
      const a=TAU*j/72,b=x< -120?1.043:1;
      path.push(V(x+4*Math.sin(a),22+21.2*b*Math.cos(a),-51+(x+110)*.34+34.25*b*Math.sin(a)))
    }
    add(new T.TubeGeometry(new T.CatmullRomCurve3(path),96,.23,5,false),thread)
  }
  const button=new T.MeshStandardMaterial({color:0x332c24,roughness:.32});
  for(let j=0;j<3;j++){
    const x=-172-j*15;
    const g=new T.SphereGeometry(5.6,16,10);
    g.scale(1,.9,.39);g.translate(x,32+j*3,-51+(x+110)*.34+39);add(g,button)
  }
  return pose=>{
    const {body,ground,yaw,wrist}=pose;
    for(const [g,src] of forms){
      const pos=g.attributes.position;
      for(let j=0;j<src.length;j+=3){
        const x=src[j],y=src[j+1],z=src[j+2];
        const f=smooth(-x,94,176),dx=x+90,dy=y-22,dz=z+50;
        const hand=body([x,y-40,z]),arm=[wrist[0]+dx*Math.cos(yaw*.45)-dz*Math.sin(yaw*.45),
          wrist[1]+dy+.12*(-x-90),wrist[2]+dx*Math.sin(yaw*.45)+dz*Math.cos(yaw*.45)];
        const [u,v,w]=hand.map((h,i)=>h*(1-f)+arm[i]*f);
        const p=V(u,Math.max(v,ground(u,w)+.28),w);
        conform(p,pose);pos.setXYZ(j/3,p.x,p.y,p.z)
      }
      pos.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere()
    }
  }
}

function contactShadows(group){
  const map=texture(96,96,c=>{
    const gradient=c.createRadialGradient(48,48,0,48,48,48);
    gradient.addColorStop(0,'#000');gradient.addColorStop(.5,'rgba(0,0,0,.47)');
    gradient.addColorStop(1,'rgba(0,0,0,0)');c.fillStyle=gradient;c.fillRect(0,0,96,96)
  });
  const g=new T.PlaneGeometry(2,2);g.rotateX(-Math.PI/2);
  const marks=Array.from({length:10},()=>{
    const o=new T.Mesh(g,new T.MeshBasicMaterial({map,color:0x07150f,transparent:true,depthWrite:false}));
    group.add(o);return o
  });
  return pose=>{
    const pads=pose.rows.slice(0,4).map(r=>r[3]);
    pads.push(pose.body([-39,-18,-40]),pose.wrist,...pose.rows.slice(0,4).map(row=>row[2]));
    for(const [i,[x,y,z]] of pads.entries()){
      const floor=pose.ground(x,z),m=marks[i],small=i<4||i>=6;
      m.visible=floor>=0;
      m.position.set(x,floor+.14,z);m.scale.set(small?19:71,1,small?14:49);
      m.material.opacity=clamp(.93-(y-floor-(small?7:13))*(small?.032:.012),0,i>=6?.54:.91)
    }
  }
}
export function openBridge(scene,spec,asset){
  const group=new T.Group();group.scale.setScalar(.001);scene.add(group);
  const pose=sculpt(group,asset),shadow=contactShadows(group);
  let status=null,prev='';
  function place(show,b,shot,framing,bridgeSpan){
    group.visible=!!show;
    if(!b.cue){status=null;prev='';return}
    if(!show&&!framing)return;
    const key=JSON.stringify([b,shot.azimuth_deg,shot.elevation_deg,shot.up_mm,shot.left_mm,shot.tip_crown_mm,bridgeSpan]);
    if(prev===key)return;
    const p=solveBridge(b,shot,spec.pockets,bridgeSpan);
    group.position.set(p.x*.001,0,p.z*.001);group.rotation.y=p.a-Math.PI/2;
    pose(p);shadow(p);
    const mm=v=>Math.round(v*10)/10;
    status={visible:true,span_mm:mm(p.d),height_mm:mm(p.h),axial_mm:mm(p.q),deck:p.deck,
      pivotFallback:bridgeSpan!=null&&Math.abs(p.d-bridgeSpan)>.01,
      supported:p.support,fallback:p.support<2||p.impact>1,angles:p.angles.map(row=>row.map(mm)),
      anchor:[p.x*.001,p.h*.001,p.z*.001]};
    prev=key
  }
  return {place,get guide(){return status},get status(){return group.visible?status:null}}
}
