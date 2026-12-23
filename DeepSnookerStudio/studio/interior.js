// Original table and room, metres. X down the long rail, Y up, Z towards the player.
import {installVenues} from './venues.js';
import {cloth} from './cloth.js';
import {fitPockets,hideGrain,pocketShade,ironJoint,railFit} from './pockets.js';
import {finishes} from './finishes.js';
import * as T from './vendor/three.js';
import {RoundedBoxGeometry} from './vendor/rounded.js';
import {mergeGeometries} from './vendor/merge.js';

export const L=1.7845,W=.889,R=.02619375;
export const V=(x,y,z)=>new T.Vector3(x,y,z);
const TAU=2*Math.PI;
let seed=43109;
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
export function texture(w,h,paint){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  paint(c.getContext('2d'),w,h);
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;
  t.anisotropy=8;t.wrapS=t.wrapT=T.RepeatWrapping;return t
}
function grain(base,horizontal=true){
  return texture(1024,512,(c,w,h)=>{
    c.fillStyle=base;c.fillRect(0,0,w,h);
    if(!horizontal){c.translate(w,0);c.rotate(Math.PI/2);[w,h]=[h,w]}
    for(let i=0;i<h*2;i++){
      const y=rand()*h,dir=rand()>.46;
      c.strokeStyle=dir?'rgba(255,172,94,.085)':'rgba(25,5,3,.18)';
      c.lineWidth=rand()*1.8+.15;c.beginPath();
      for(let x=0;x<=w;x+=6)c.lineTo(x,y+3*Math.sin(y*.045+x*.014)+6*Math.sin(x*.007+Math.sin(y*.015))+rand()*.9);
      c.stroke()
    }
  })
}
// Section of the covered rubber in metres. The table profile describes
// the swept-shaft clearance envelope. Keep the playing nose and put a
// level top under that envelope, with a small roll along each edge.
export function cushionSection(profile){
  const [,height]=profile[2],top=profile[3][1];
  return [[.018,-.034],[.017,-.023],[.016,-.012],[.015,-.004],
    [.012,.0002],[.011,.002],[.008,.017],[.0065,.022],
    [.0047,.025],[.0023,.027],[.0012,.0285],[.00041,.0296],
    [.00010,.0307],[0,height],[.00045,.03288],[.00105,.03408],
    [.00166,.03525],[.00219,.03631],[.00268,.03718],
    [.00315,.03766],[.00377,.03791],[.0045,top],[.007,top],
    [.017,top],[.029,top],[.039,top],[.043,top],[.0445,top-.00012],
    [.0455,top-.00046],[.0463,top-.001],[.048,top-.004],[.052,.028],
    [profile.at(-1)[0],0]]
}

// Interpolate the jaw stations with the same tangent on either side.
// A cubic joins the straight bank with zero slope and never interpolates
// across the full length of a cushion.
export function jawPath(stations,side){
  const folds=side?[]:[[-.010,.087],[.000,.077]];
  const pts=[...folds,...stations].map(p=>new T.Vector2(...p));
  const tangents=pts.map((p,k)=>{
    const incoming=k?p.clone().sub(pts[k-1]).normalize():new T.Vector2();
    const outgoing=k+1<pts.length?pts[k+1].clone().sub(p).normalize():new T.Vector2();
    if(k===0)return side?new T.Vector2(0,-1):outgoing;
    if(k===pts.length-1)return new T.Vector2(1,0);
    // Limit each handle to half the change on either adjoining span.
    // In particular, a 1 mm station before the straight must not send
    // the curve through the nose line or back across the opening.
    const t=incoming.clone().add(outgoing).normalize();
    for(const axis of ['x','y']){
      const a=incoming[axis],b=outgoing[axis];
      const max=a*b>0?1.5*Math.min(Math.abs(a),Math.abs(b)):0;
      t[axis]=T.MathUtils.clamp(t[axis],-max,max);
    }
    return t;
  });
  const path=[pts[0].toArray()];
  for(let k=1;k<pts.length;k++){
    const l=pts[k-1],r=pts[k],distance=l.distanceTo(r);
    const curve=new T.CubicBezierCurve(l,l.clone().addScaledVector(tangents[k-1],distance/3),
      r.clone().addScaledVector(tangents[k],-distance/3),r);
    const steps=Math.ceil(distance/.00185);
    for(let n=1;n<=steps;n++)path.push(curve.getPoint(n/steps).toArray());
  }
  return path
}

export function coveredRail(spec,origin,tangent,normal,span,middle){
  const fit=railFit(spec.profile,spec.end),corner=jawPath(spec.corner,false);
  const path=[...(middle?jawPath(spec.end,true).filter(([,d])=>d<=fit.join):corner),
    ...corner.map(([u,d])=>[span-u,d]).reverse()];
  const sections=cushionSection(spec.profile);
  const g=new T.BufferGeometry(),vertices=[],index=[],uv=[];
  const width=sections.length;
  const wrap=[0];
  for(let k=1;k<width;k++){
    const [x,y]=sections[k],p=sections[k-1];
    wrap.push(wrap[k-1]+Math.hypot(x-p[0],y-p[1]));
  }
  const nose=wrap[sections.findIndex(([r])=>r===0)];
  let length=0;
  for(let j=0;j<path.length;j++){
    const [u,d]=path[j];
    if(j)length+=Math.hypot(u-path[j-1][0],d-path[j-1][1]);
    const a=path[Math.max(0,j-1)],b=path[Math.min(path.length-1,j+1)];
    const du=b[0]-a[0],dd=b[1]-a[1],len=Math.hypot(du,dd)||1;
    const side=middle&&u<span*.5;
    // Only turn down the hidden return into the iron. A dip along
    // the approach would make the level crown look like a ramp.
    const back=side?0:T.MathUtils.smoothstep(d,.048,.081);
    const tuck=side?0:T.MathUtils.smoothstep(d,.019,.067);
    const skirt=T.MathUtils.smoothstep(d,.007,.049);
    for(let k=0;k<width;k++){
      const [r,y]=sections[k];
      const under=1-T.MathUtils.smoothstep(y,-.002,.027);
      const radius=r*(1-.35*back)*(1-.63*skirt*under);
      let depth=d+radius*T.MathUtils.lerp(Math.max(.08,du/len),.28,tuck);
      const along=u+radius*T.MathUtils.lerp(-dd/len,Math.sign(u-span/2)*.08,tuck);
      // Cut across the roll at the shared nose. The outer edge of the
      // fold has to continue below the rounded corner of the wood.
      if(side){
        const behind=T.MathUtils.smoothstep(along,fit.mouth+.003,fit.middle+.009);
        depth=Math.min(depth,fit.join+.00015+.021*behind)
      }
      // Roll the end into the leather, keeping the underside open for the net.
      const fold=side?0:T.MathUtils.smoothstep(depth,fit.inside,.076);
      const dip=.022*fold*T.MathUtils.smoothstep(y,-.009,.045);
      const hem=y<-.004?T.MathUtils.lerp(-.004,y,skirt):y;
      const point=origin.clone().addScaledVector(tangent,along)
        .addScaledVector(normal,depth).add(V(0,hem-dip,0));
      vertices.push(...point.toArray());uv.push(length,wrap[k]-nose);
      if(j&&k){
        const at=j*width+k;
        index.push(at-width-1,at-1,at,at-width-1,at,at-width);
      }
    }
  }
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(index);
  g.computeVertexNormals();
  const parts=[g];
  const faces=T.ShapeUtils.triangulateShape(sections.map(p=>new T.Vector2(...p)),[]);
  for(const j of [0,path.length-1]){
    const end=new T.BufferGeometry(),v=[],coords=[];
    for(const face of faces)for(const k of face){
      const n=j*width+k;
      v.push(...vertices.slice(n*3,n*3+3));
      coords.push(...sections[k])
    }
    end.setAttribute('position',new T.Float32BufferAttribute(v,3));
    end.setAttribute('uv',new T.Float32BufferAttribute(coords,2));end.computeVertexNormals();
    parts.push(end)
  }
  return parts
}

export function build(scene,spec){
  seed=43109;
  const root=new T.Group();scene.add(root);scene.userData.architecture=root;
  const lit=(color,roughness=.57,metalness=0,map=null)=>new T.MeshStandardMaterial({color,map,roughness,metalness});
  const unlit=(color,map=null)=>new T.MeshBasicMaterial({color,map});
  const mesh=(g,m,x=0,y=0,z=0,group=root)=>{
    const o=new T.Mesh(g,m);o.position.set(x,y,z);group.add(o);return o
  };
  const box=(x,y,z,a,b,d,m,r=0)=>mesh(r?new RoundedBoxGeometry(a,b,d,2,r):new T.BoxGeometry(a,b,d),m,x,y,z);
  const cone=(x,y,z,a,b,h,m,n=24)=>mesh(new T.CylinderGeometry(a,b,h,n),m,x,y,z);
  const tube=(pts,r,m,n=16,sides=8)=>mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts),n,r,sides,false),m);
  const {timber,finishShader,palette}=finishes(texture,rand);
  const dark=lit(0x191611,.43),gold=lit(0xd6a461,.29,.58),trim=lit(0xa97a40,.41,.39),
    leather=lit(0xd5ac82,.55),brim=lit(0x925936,.56),rope=lit(0xf5f3ea,.88),
    wood=timber(),woodEnd=timber(),apron=timber(false,true),oak=lit(0x341c16,.44);
  const {felt,bank:green,facing:rubber,cover,receivers,select}=cloth(texture,spec,L,W);
  hideGrain(leather,texture,receivers);
  const wellLighting=pocketShade(spec);
  const fit=railFit(spec.profile,spec.end);
  const stamp=(text,bg,fg,w=768,h=128,size=74)=>unlit(0xffffff,texture(w,h,(c,w,h)=>{
    c.fillStyle=bg;c.fillRect(0,0,w,h);c.fillStyle=fg;c.font='500 '+size+'px Georgia, serif';c.textAlign='center';c.textBaseline='middle';c.fillText(text,w/2,h*.54)
  }));
  // Cut back the load-bearing frame at all six pockets to expose the nets.
  box(0,-.151,0,3.434,.198,1.73,apron);
  for(const sign of [-1,1]){
    for(const j of [-1,1]){
      box(j*.899,-.151,sign*.911,1.604,.198,.12,apron,.005);
      box(j*.895,-.031,sign*.897,1.615,.046,.088,dark,.003)
    }
    box(0,-.033,sign*.854,.199,.054,.061,dark,.002);
    box(sign*1.786,-.151,0,.158,.198,1.59,apron,.005)
  }
  for(const s of [-1,1]){
    for(const j of [-1,1]){
      // Finish each brass bead at the rebate, before the net recess.
      box(j*.899,-.213,s*.970,1.569,.006,.005,trim);
      box(j*.899,-.095,s*.970,1.569,.003,.005,trim);
      box(j*.899,-.258,s*.948,1.596,.027,.042,oak,.009);
      box(j*1.688,-.155,s*.970,.009,.122,.005,trim);
      box(j*.111,-.155,s*.970,.009,.122,.005,trim)
    }
    box(s*1.843,-.258,0,.042,.027,1.574,oak,.009);
    for(const x of [-1.64,-.55,.55,1.64]){
      const z=s*.80;
      const profile=[[.117,0],[.119,.024],[.104,.035],[.10,.055],[.078,.083],[.063,.23],[.068,.27],[.10,.31],[.105,.34],[.085,.365],[.074,.384],[.091,.42],[.115,.45],[.118,.61]];
      mesh(new T.LatheGeometry(profile.map(p=>new T.Vector2(...p)),32),apron,x,-.84,z);
      for(const [a,y] of [[.115,-.818],[.094,-.773],[.108,-.505],[.089,-.453],[.11,-.392]])cone(x,y,z,a,a,.009,gold,32);
      box(x,-.29,z,.235,.165,.235,oak,.014)
    }
    // Run the wooden caps to the perpendicular cushion nose. Leave
    // the central break for the two straight flanges of the side iron.
    // Undercut the inside faces of the wooden caps behind the jaws.
    // The playing-side corner of a rectangular block would show in the throat.
    const gap=fit.middle,setback=ironJoint.corner;
    function cap(length,x,z,short){
      // The cap and its support have different stop lines. The upright
      // below the cover must stay behind the entire cloth-covered jaw.
      for(const crown of [true,false]){
        const height=crown?fit.thickness:.083;
        const g=new RoundedBoxGeometry(length,height,fit.width,3,crown?.0022:.002);
        const pos=g.attributes.position;
        for(let k=0;k<pos.count;k++){
          const u=pos.getX(k),v=pos.getZ(k);
          const corner=short||u*s*x>0;
          const inset=crown?0:(corner?.057:.043);
          const inside=1-T.MathUtils.smoothstep(v,-fit.width/2,fit.width/2);
          if(crown&&!corner&&v<0){
            // Ease just the two inner corners either side of the middle
            // pocket. Keep the small vertical radius on the lacquer.
            const n=g.attributes.normal,dx=Math.abs(n.getX(k)),dz=Math.abs(n.getZ(k));
            const r=Math.max(1e-6,Math.hypot(dx,dz)),cut=.0048;
            pos.setX(k,u-Math.sign(u)*cut*(1-dx/r));
            pos.setZ(k,v+cut*(1-dz/r))
          }else pos.setX(k,u-Math.sign(u)*inside*inset)
        }
        const o=mesh(g,short?woodEnd:wood,x,(crown?fit.wood:fit.seat)-height/2,z);
        o.rotation.y=short?s*Math.PI/2:s<0?Math.PI:0
      }
    }
    for(const j of [-1,1]){
      const x=j*(L-setback+gap)*.5,z=s*(W+fit.centre),len=L-setback-gap;
      cap(len,x,z,false);
      box(x,-.053,z,len-.088,.015,.112,dark,.003);
      box(x,-.063,z,len-.088,.004,.110,gold);
      box(x,fit.cloth+.0002,s*(W+fit.inside+.0002),len-.034,.0011,.0012,dark,.00040)
    }
    const len=2*(W-setback);
    cap(len,s*(L+fit.centre),0,true);
    box(s*(L+.1),-.053,0,.112,.015,len-.088,dark,.003);
    box(s*(L+.1),-.063,0,.110,.004,len-.088,gold);
    box(s*(L+fit.inside+.0002),fit.cloth+.0002,0,.0012,.0011,len-.034,dark,.00040)
  }
  const mouths=spec.pockets.map(([z,x,r,i,s])=>[x,z,r,i,s]);
  // The shader clips the exact six circles. Triangulating a metre-long
  // sheet between small round holes makes needle triangles that can crack
  // at camera-dependent subpixel positions on mobile and software GPUs.
  const slate=new T.PlaneGeometry(2*(L+.12),2*(W+.12));
  mesh(slate,felt).rotation.x=-Math.PI/2;
  function cushion(...args){
    for(const g of coveredRail(spec,...args))mesh(g,green)
  }
  for(const s of [-1,1]){
    for(const i of [-1,1])cushion(V(0,0,s*W),V(i,0,0),V(0,0,s),L,true);
    cushion(V(s*L,0,-W),V(0,0,1),V(s,0,0),W*2,false)
  }
  receivers.load=fitPockets(mouths,{L,W,fit,receivers,mesh,box,tube,cone,lit,leather,brim,rope,rubber,green,dark,gold});
  for(const side of [-1,1]){
    const x=side*.89;
    box(x,-.147,.972,.34,.066,.008,trim,.003);
    mesh(new T.PlaneGeometry(.33,.055),stamp('D E E P   S N O O K E R','#301c16','#dfbc89',960,160,63),x,-.147,.977)
  }
  // Inlaid side aprons. Keep the sight line across the top of the rail clear.
  const veneer=timber();
  scene.userData.baize=select;
  scene.userData.finish=palette([wood,woodEnd,apron,veneer,leather,brim,rope]);
  scene.userData.finish('walnut');
  const brassEdge=lit(0xc99050,.31,.56),liming=lit(0xe3bf82,.46,.18);
  for(let i=0;i<4;i++){
    const short=i%2,n=root.children.length,w=short?L:W;
    for(const cx of short?[0]:[-.893,.893]){
      // Walnut drop rail, bolt escutcheons and inset aprons below the lip.
      box(cx,-.032,w+.154,1.598,.004,.002,trim);
      box(cx,-.038,w+.154,1.594,.002,.002,dark);
      for(const dx of [-.69,-.22,.22,.69]){
        const x=cx+dx;
        for(const [r,d,m] of [[.015,.1545,dark],[.013,.156,trim],[.009,.157,gold]]){
          const bolt=cone(x,-.002,w+d,r,r,.002,m,20);bolt.rotation.x=Math.PI/2
        }
        box(x,-.002,w+.1581,.011,.0016,.0004,oak).rotation.z=.38+dx
      }
      for(const side of [-1,1]){
        const x=cx+side*.448,z=w+.083;
        box(x,-.153,z,.615,.103,.012,dark,.004);
        box(x,-.153,z+.005,.601,.092,.009,veneer,.004);
        for(const h of [-.192,-.114])box(x,h,z+.010,.578,.002,.0015,trim);
        for(const sign of [-1,1]){
          box(x+sign*.288,-.153,z+.010,.002,.080,.0015,trim);
          const stud=cone(x+sign*.258,-.153,z+.012,.011,.011,.005,gold,16);
          stud.rotation.x=Math.PI/2
        }
      }
      if(short||i===2){
        box(cx,-.147,w+.085,.34,.067,.014,brassEdge,.005);
        mesh(new T.PlaneGeometry(.316,.050),stamp('D E E P   S N O O K E R','#2c1914','#e9ca92',960,160,65),cx,-.147,w+.0923)
      }
      for(const dx of [-.16,.16])cone(cx+dx,-.147,w+.093,.003,.003,.003,gold,12).rotation.x=Math.PI/2
    }
    for(const o of root.children.slice(n)){
      o.position.applyAxisAngle(V(0,1,0),i*Math.PI/2);o.rotateOnWorldAxis(V(0,1,0),i*Math.PI/2)
    }
  }
  // Reeding on the eight turned legs, dark collars under the brass feet.
  for(const x of [-1.64,-.55,.55,1.64])for(const z of [-.8,.8]){
    for(const [y,r,h,m] of [[-.831,.12,.014,dark],[-.802,.105,.006,brassEdge],[-.575,.074,.012,oak],[-.733,.082,.007,trim],[-.585,.071,.004,brassEdge]]){
      cone(x,y,z,r,r,h,m,40)
    }
    for(let j=0;j<16;j++){
      const a=TAU*j/16,point=(r,y)=>V(x+r*Math.cos(a),y,z+r*Math.sin(a));
      tube([point(.076,-.732),point(.071,-.68),point(.065,-.59)],.0046,oak,4)
    }
    for(const s of [-1,1]){
      box(x,-.29,z+s*.118,.164,.105,.008,veneer,.004);
      cone(x,-.29,z+s*.124,.024,.024,.005,brassEdge,24).rotation.x=Math.PI/2
    }
  }
  const tableCount=root.children.length;
  furnish();
  const club=new T.Group(),furniture=new Set(root.children.slice(tableCount));
  root.add(club);
  // Batch the fixed architecture by material to keep camera moves smooth.
  // The equipment close-up shares only the finished table buffers. It has
  // its own camera, lights and balls and never touches the active frame.
  receivers.sample=[];
  const parts=new Map();
  for(const o of [...root.children]){
    if(!o.isMesh)continue;
    o.updateMatrix();
    const g=o.geometry.index?o.geometry.toNonIndexed():o.geometry;
    g.applyMatrix4(o.matrix);
    if(!g.attributes.uv)g.setAttribute('uv',new T.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));
    if(!parts.has(o.material))parts.set(o.material,[[],[]]);
    parts.get(o.material)[furniture.has(o)?1:0].push(g);root.remove(o)
  }
  for(const [m,batches] of parts){
    if(m.isMeshStandardMaterial)m.onBeforeCompile=s=>{
      s.vertexShader='varying vec3 roomPoint;\n'+s.vertexShader.replace('#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nroomPoint=(modelMatrix*vec4(transformed,1.)).xyz;');
      s.fragmentShader='varying vec3 roomPoint;\n'+s.fragmentShader.replace('#include <opaque_fragment>', `
        vec3 p=abs(roomPoint);
        float edge=max(p.x-.85,p.z);
        float outside=smoothstep(1.1,2.42,edge);
        float wallX=step(p.z+1.15,p.x);
        float span=mix(p.x,p.z,wallX);
        float dx=min(abs(span-1.45),abs(span-3.35)+4.*wallX);
        float dz=mix(abs(p.z-3.61),abs(p.x-4.76),wallX);
        vec3 lampDist=vec3(dx,(roomPoint.y-1.04)*.56,dz);
        float lamp=.13/(.065+dot(lampDist,lampDist));
        vec3 light=mix(vec3(.99),vec3(.27,.28,.31),outside)+vec3(1.,.66,.35)*lamp;
        float tableLamp=min(length(vec3(abs(p.x-2.79),roomPoint.y-.114,abs(p.z-3.035))),length(vec3(abs(roomPoint.x-4.18),roomPoint.y-.114,abs(roomPoint.z-2.25))));
        light+=vec3(1.,.59,.26)*.09/(.061+tableLamp*tableLamp);
        light+=vec3(.18,.27,.36)*smoothstep(3.2,4.8,roomPoint.x)*(1.-smoothstep(.86,2.17,p.z));
        float under=1.-smoothstep(-.3,0.,roomPoint.y);
        light*=1.-under*(.32+.26*smoothstep(1.85,3.63,edge));
        outgoingLight*=light;
        ${wellLighting}
        #include <opaque_fragment>
      `)
    };
    if(m===green||m===rubber)cover(m,m.onBeforeCompile);
    if(m.userData.pocket)m.userData.pocket(m.onBeforeCompile);
    if(m.userData.timber)finishShader(m);
    for(const [i,gs] of batches.entries()){
      if(!gs.length)continue;
      const merged=mesh(mergeGeometries(gs),m,0,0,0,i?club:root);
      if(!i&&[felt,green,wood,rubber].includes(m))receivers.sample.push(merged);
      for(const p of gs)p.dispose()
    }
  }
  scene.userData.venue=installVenues(root,club,texture,scene.userData.fixture,wellLighting);
  return receivers

  function furnish(){
    const wall=lit(0x293330,.98),panel=lit(0x323e38,.89),oak2=lit(0xffffff,.65,0,grain('#483029',false));
    const pattern=texture(1536,1536,(c,w,h)=>{
      for(let j=0;j<16;j++){
        for(let k=-1;k<4;k++){
          const x=(k+(j%2)*.5)*384,z=j*96;
          c.fillStyle='hsl('+Math.floor(18+rand()*10)+', 30%, '+(14+rand()*9)+'%)';c.fillRect(x,z,384,96);
          for(let t=0;t<280;t++){
            c.fillStyle=rand()<.5?'#d9935020':'#1b110f29';c.fillRect(x+rand()*316,z+rand()*95,rand()*68,.7)
          }
          c.strokeStyle='#130d0a84';c.strokeRect(x,z,384,96)
        }
      }
    });pattern.repeat.set(6,6);
    const floor=mesh(new T.PlaneGeometry(14,14),lit(0xffffff,.69,0,pattern),0,-.843,0);
    floor.rotation.x=-Math.PI/2;
    const carpet=texture(2048,1200,(c,w,h)=>{
      c.fillStyle='#44312a';c.fillRect(0,0,w,h);
      const grad=c.createRadialGradient(1024,600,230,1024,600,1130);
      grad.addColorStop(0,'#201a18');grad.addColorStop(.78,'#563d32');grad.addColorStop(1,'#322723');c.fillStyle=grad;c.fillRect(0,0,w,h);
      for(let i=0;i<w;i+=18)for(let j=0;j<h;j+=18){
        c.fillStyle=rand()>.4?'#d5af7133':'#171b1aaa';c.fillRect(i,j,2,2);
        c.strokeStyle='#17151335';c.beginPath();c.moveTo(i-9,j);c.lineTo(i,j+9);c.lineTo(i+9,j);c.stroke()
      }
      for(const inset of [9,15,28,58,64,74]){
        c.lineWidth=inset===28?5:2;c.strokeStyle='#ac875d';c.strokeRect(inset,inset,w-inset*2,h-inset*2)
      }
      for(let i=0;i<4;i++){
        c.save();c.translate(i%2?w:0,i>1?h:0);c.scale(i%2?-1:1,i>1?-1:1);
        c.strokeRect(43,43,61,61);c.restore()
      }
    });
    mesh(new T.PlaneGeometry(5.84,3.68),lit(0xffffff,.98,0,carpet),0,-.839,0).rotation.x=-Math.PI/2;
    const shade=texture(512,512,(c,w,h)=>{
      const g=c.createRadialGradient(256,256,8,256,256,256);
      g.addColorStop(0,'#000000c2');g.addColorStop(.65,'#00000082');g.addColorStop(1,'#00000000');c.fillStyle=g;c.fillRect(0,0,w,h)
    });
    function shadow(x,z,a,b){
      const o=unlit(0xffffff,shade);o.transparent=true;o.depthWrite=false;
      mesh(new T.PlaneGeometry(a,b),o,x,-.835,z).rotation.x=-Math.PI/2
    }
    shadow(0,0,5.75,3.64);
    for(const x of [-1.64,-.55,.55,1.64])for(const z of [-.8,.8])shadow(x,z,.72,.55);
    const lamp=unlit(0xffdfaa);
    const wash=texture(256,256,(c,w,h)=>{
      const g=c.createRadialGradient(128,128,6,128,128,128);
      g.addColorStop(0,'#ffae4dc9');g.addColorStop(.3,'#ff984446');g.addColorStop(1,'#ff883300');c.fillStyle=g;c.fillRect(0,0,w,h)
    });
    const halo=unlit(0xffffff,wash);halo.transparent=true;halo.depthWrite=false;halo.blending=T.AdditiveBlending;
    const lampShade=unlit(0xd7ab73),copper=lit(0xb77844,.38,.44);
    const binding=[0x532f29,0x30453f,0x2b3342,0x755032,0x412321].map(t=>lit(t,.79));
    function library(x,z){
      box(x,.32,z+.08,1.06,2.28,.13,oak,.018);
      for(const s of [-1,1]){
        box(x+s*.53,.32,z+.236,.07,2.30,.38,oak2);
        box(x+s*.53,.32,z+.428,.012,2.26,.008,trim);
        box(x+s*.243,-.451,z+.33,.475,.653,.146,oak2,.014);
        box(x+s*.243,-.45,z+.403,.368,.522,.02,oak,.01);
        cone(x+s*.076,-.374,z+.432,.022,.022,.034,gold).rotation.x=Math.PI/2
      }
      for(let k=0;k<5;k++){
        const y=-.09+.396*k;
        box(x,y,z+.264,1.09,.046,.404,oak2,.008);
        box(x,y-.005,z+.468,1.09,.005,.008,trim);
        if(k===4)continue;
        if(k===2){
          for(const dx of [-.31,0,.31]){
            const a=x+dx,b=z+.287,t=dx?.72:1;
            box(a,y+.052,b,.152,.06,.143,dark,.009);
            box(a,y+.052,b+.073,.09,.026,.003,trim);
            cone(a,y+.115,b,.018,.053,.080,gold);
            cone(a,y+.149+t*.061,b,t*.088,.026,.122*t,gold,36);
            cone(a,y+.149+t*.122,b,t*.094,t*.091,.014,gold,36);
            for(const s of [-1,1])tube([V(a+s*t*.079,y+.142+t*.106,b),V(a+s*t*.123,y+.167+t*.089,b),V(a+s*t*.117,y+.161+t*.04,b),V(a+s*t*.054,y+.171,b)],.006,gold,8)
          }
          continue
        }
        let v=-.48;
        while(v<.418){
          const w=.03+rand()*.043,h=.212+rand()*.11,b=z+.32+rand()*.025;
          const m=binding[Math.floor(rand()*binding.length)];
          box(x+v+w/2,y+.024+h/2,b,w-.002,h,.206,m);
          for(const t of [.074,h-.027])box(x+v+w/2,y+t,b+.104,w-.004,.004,.002,trim);
          v+=w
        }
      }
      box(x,1.534,z+.241,1.18,.066,.49,oak,.012);
      shadow(x,z+.33,1.69,.98)
    }
    function readingLight(x,z){
      const b=z+.72;
      shadow(x,b,1.32,1.22);
      cone(x,-.813,b,.211,.25,.047,oak,36);
      cone(x,-.567,b,.067,.108,.46,oak2,24);
      cone(x,-.323,b,.315,.294,.052,oak2,48);
      cone(x,-.317,b,.317,.317,.007,copper,48);
      cone(x,-.279,b,.086,.117,.041,copper,32);
      cone(x,-.116,b,.016,.025,.31,trim);
      cone(x,.036,b,.062,.048,.083,copper);
      cone(x,.154,b,.125,.205,.258,lampShade,36);
      for(const [r,h] of [[.125,.285],[.205,.026]])cone(x,h,b,r+.003,r+.003,.011,copper,48);
      cone(x,.307,b,.021,.017,.04,gold);
      for(let j=0;j<18;j++){
        const a=j/18*TAU;
        const bar=cone(x+.166*Math.cos(a),.154,b+.166*Math.sin(a),.0015,.0015,.265,trim,6);
        bar.quaternion.setFromUnitVectors(V(0,1,0),V(-.08*Math.cos(a),.26,-.08*Math.sin(a)).normalize())
      }
      mesh(new T.PlaneGeometry(1.24,1.18),halo,x,.145,b-.26);
      mesh(new T.PlaneGeometry(.82,.8),halo,x,.145,b+.224)
    }
    function scoreboard(z){
      const art=texture(1800,720,(c,w,h)=>{
        c.fillStyle='#241911';c.fillRect(0,0,w,h);
        c.textAlign='center';c.textBaseline='middle';
        for(const y of [194,478]){
          c.fillStyle='#bd9961';c.fillRect(47,y,1706,168);
          c.fillStyle='#1d1613';c.fillRect(53,y+5,1694,158);
          c.fillStyle='#d5b77c';c.font='36px Georgia';
          for(let i=0;i<=100;i++){
            const x=100+i*16;
            c.fillRect(x-1,y+115,2,i%5?16:34);
            if(i%5===0)c.fillText(String(i),x,y+60)
          }
        }
        c.fillStyle='#cdb28b';c.font='46px Georgia';c.fillText('D E E P    S N O O K E R',900,100);
        c.strokeStyle='#94683b';c.lineWidth=4;c.strokeRect(19,18,w-38,h-36)
      });
      box(0,1.024,z+.103,1.86,.80,.142,oak2,.016);
      mesh(new T.PlaneGeometry(1.8,.72),unlit(0xffffff,art),0,1.024,z+.177);
      for(const y of [1.087,.803]){
        box(0,y,z+.203,1.71,.012,.014,trim);
        for(const x of [-.803,.803])box(x,y,z+.204,.028,.086,.06,gold,.009);
        for(const x of [y>1?.192:-.256]){
          box(x,y,z+.226,.049,.043,.031,brassEdge,.007);
          cone(x,y+.045,z+.232,.001,.013,.06,liming);
          cone(x,y,z+.249,.013,.013,.026,gold).rotation.x=Math.PI/2
        }
      }
      for(const y of [.623,1.426])box(0,y,z+.105,1.94,.053,.22,oak,.007)
    }
    function timepiece(z){
      const dial=texture(720,720,c=>{
        c.fillStyle='#bda983';c.fillRect(0,0,720,720);c.translate(360,360);
        c.fillStyle='#251b14';c.textAlign='center';c.textBaseline='middle';c.font='54px Georgia';
        for(let i=0;i<60;i++){
          c.fillRect(-2,-336,4,i%5?14:32);
          if(!(i%5))c.fillText(['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI'][i/5],0,-257);
          c.rotate(TAU/60)
        }
        c.font='21px Georgia';c.fillText('S T U D I O',0,122);
        for(const [a,len,r] of [[-1,152,13],[.95,232,8],[2.48,267,3]]){
          c.save();c.rotate(a);c.fillRect(-r/2,-len,r,len+43);c.restore()
        }
      });
      for(const [r,d,m] of [[.437,.08,oak],[.399,.147,trim],[.386,.153,dark]])cone(0,1.18,z+d,r,r,.092,m,72).rotation.x=Math.PI/2;
      mesh(new T.CircleGeometry(.362,84),unlit(0xffffff,dial),0,1.18,z+.201);
      mesh(new T.TorusGeometry(.362,.008,8,84),gold,0,1.18,z+.205)
    }
    function bay(z){
      // Translucent evening view behind real muntins and a deep sill.
      const panes=texture(1400,860,(c,w,h)=>{
        const g=c.createLinearGradient(0,0,0,h);
        for(const [t,k] of [[0,'#101925'],[.41,'#2b3d54'],[.74,'#7e6973'],[1,'#433937']])g.addColorStop(t,k);
        c.fillStyle=g;c.fillRect(0,0,w,h);
        c.save();
        // Out-of-focus rooflines behind in-focus glass, hardware and drapes.
        for(let j=0;j<3;j++)for(let i=0;i<24;i++){
          const x=i*67-42,y=423+rand()*208+j*134;
          c.fillStyle=['#383849','#222837','#151b24'][j];c.fillRect(x,y,78,h-y);
          c.fillRect(x+8,y-12,32,16);c.fillRect(x+21,y-34,3,34);
          for(let v=y+12;v<h;v+=20)for(let u=x+9;u<x+60;u+=16){
            if(rand()<.62)continue;
            c.fillStyle=rand()<.3?'#ffb965dd':'#8692ab83';c.fillRect(u,v,8,12)
          }
        }
        c.filter='blur(4px)';c.drawImage(c.canvas,0,0);
        c.restore();
        // Distant headlamps, rain on the glass and reflections from the
        // six diffusers. The dark reveal occludes the outer reflections.
        for(let k=0;k<124;k++){
          const x=w*rand(),y=h*(.71+.29*rand()),r=2+rand()**2*9;
          c.fillStyle=['#ffb15c89','#c36d43a6','#b5dcff73','#fff3d397'][k%4];
          c.beginPath();c.arc(x,y,r,0,TAU);c.fill()
        }
        for(let i=0;i<480;i++){
          const x=rand()*w,y=rand()*h;
          c.fillStyle='#daeaff15';c.fillRect(x,y,1+rand(),rand()**4*70+2)
        }
        c.save();c.transform(1,.03,-.4,1,230,304);
        for(let j=0;j<2;j++)for(let i=0;i<3;i++){
          c.fillStyle='#ffedd808';c.fillRect(i*322,j*68,280,55);
          c.fillStyle='#ffebc80e';c.fillRect(i*322,j*68,280,5)
        }
        c.restore();
        const grad=c.createLinearGradient(0,0,w,0);
        for(const [t,k] of [[0,'#0f141bb0'],[.15,'#0f141b00'],[.6,'#0f141b00'],[1,'#0f141bba']])grad.addColorStop(t,k);
        c.fillStyle=grad;c.fillRect(0,0,w,h)
      });
      mesh(new T.PlaneGeometry(2.18,1.495),unlit(0xffffff,panes),0,1.253,z+.078);
      for(let j=-3;j<=3;j++)box(j*.358,1.255,z+.102,Math.abs(j)===3?.087:.029,1.543,.086,oak);
      for(const y of [.495,1.021,1.523,2.015])box(0,y,z+.105,2.22,.037,.092,oak);
      box(0,.463,z+.137,2.44,.081,.29,oak2,.019);
      box(0,2.074,z+.116,2.39,.095,.201,oak,.012);
      const velvet=lit(0x592e2c,.96);
      tube([V(-1.263,2.079,z+.252),V(0,2.079,z+.252),V(1.263,2.079,z+.252)],.017,trim,6);
      for(const s of [-1,1]){
        for(let j=0;j<7;j++){
          const p=(x,y)=>V(s*(x+j*.057),y,z+.242+.031*Math.cos(j*1.8));
          tube([p(.823,2.064),p(.883,1.54),p(.971,.872),p(.938,.725),p(.838,.478)],.053,velvet,15,9);
          mesh(new T.TorusGeometry(.026,.006,6,14),trim,s*(.823+j*.057),2.073,z+.252).rotation.y=Math.PI/2
        }
        tube([V(s*.924,.962,z+.202),V(s*.994,.876,z+.32),V(s*1.21,.853,z+.329),
          V(s*1.325,.903,z+.222)],.011,trim,16);
        tube([V(s*.359,.722,z+.161),V(s*.359,.884,z+.201),V(s*.359,.971,z+.161)],.009,gold,8)
      }
    }
    for(let i=0;i<4;i++){
      const n=root.children.length,end=i%2,l=end?3.75:4.9,z=end?-4.9:-3.75;
      box(0,1,z-.06,2*l,4,.13,wall);
      box(0,-.235,z+.01,2*l,1.22,.045,oak2);
      for(const y of [-.77,-.67,.263,.36,.42,2.28,2.33,2.43]){
        box(0,y,z+.054,2*l,.047,.067,oak);
        box(0,y+.024,z+.092,2*l,.006,.007,trim)
      }
      for(let j=-6;j<=6;j++){
        const x=j*.74;if(Math.abs(x)>l)continue;
        box(x,-.20,z+.055,.05,.95,.054,oak);
        box(x,1.36,z+.007,.022,1.8,.028,panel)
      }
      for(const x of [-3.35,-1.45,1.45,3.35]){
        if(end&&Math.abs(x)>2)continue;
        box(x,1.04,z+.045,.14,.37,.057,oak,.018);
        box(x,1.04,z+.09,.048,.42,.05,gold);
        cone(x,1.04,z+.136,.049,.049,.315,lamp);
        for(const sign of [-1,1]){
          const y=1.04+sign*.189;
          cone(x,y,z+.136,.034,.034,.02,copper);
          cone(x,y+sign*.027,z+.136,.017,.019,.038,gold);
          box(x+.042*sign,1.04,z+.161,.004,.325,.005,copper)
        }
        for(const y of [.88,1.2])cone(x,y,z+.136,.057,.057,.032,gold);
        mesh(new T.PlaneGeometry(1.37,2.28),halo,x,1.04,z+.11);
        mesh(new T.PlaneGeometry(.57,.96),halo,x,1.04,z+.202)
      }
      if(i===3)bay(z);
      else if(i===2)timepiece(z);
      else if(i===0)scoreboard(z);
      else{
      // Inset black and gold diagrams in oak frames.
      const art=texture(960,448,(c,w,h)=>{
        c.fillStyle='#152824';c.fillRect(0,0,w,h);
        c.strokeStyle='#937348';c.lineWidth=2;c.strokeRect(18,18,w-36,h-36);
        c.strokeStyle='#e1b46f';c.lineWidth=3;
        for(const x of [200,480,760]){
          c.beginPath();c.arc(x,199,108,0,TAU);c.stroke();
          c.beginPath();c.moveTo(x-94,260);c.lineTo(x+70,121);c.lineTo(x+38,287);c.stroke();
          for(const [u,v] of [[-94,260],[70,121],[38,287]]){
            c.beginPath();c.arc(x+u,v,11,0,TAU);c.fillStyle='#dcc188';c.fill()
          }
        }
        c.fillStyle='#ddbc86';c.font='26px Georgia';c.textAlign='center';c.fillText('T H E     G E O M E T R Y     O F     P L A Y',480,382)
      });
      box(0,1.16,z+.062,1.78,.86,.055,oak,.012);box(0,1.16,z+.094,1.72,.8,.02,trim);
      mesh(new T.PlaneGeometry(1.68,.766),unlit(0xffffff,art),0,1.16,z+.11);
      }
      if(i!==2)library(end?-2.55:-4.075,z);
      if(i!==1)readingLight(end?2.25:-2.79,z);
      if(!end){
        // Cue rack with ash shafts, ebonised splices and brass ferrules.
        const cx=2.36,a=lit(0xbd8e59,.46);
        box(cx,.34,z+.102,.90,2.02,.065,oak2,.012);
        for(const y of [-.53,.68,1.16])box(cx,y,z+.183,.96,.075,.165,oak,.012);
        for(let j=-3;j<=3;j++){
          const x=cx+j*.108;
          cone(x,-.28,z+.19,.0127,.01465,.43,dark);
          cone(x,.449,z+.19,.00475,.0127,1.03,a);
          cone(x,-.065,z+.19,.0127,.0127,.011,j%3?gold:copper);
          cone(x,.970,z+.19,.00475,.00475,.012,trim);
          cone(x,.978,z+.19,.00475,.00475,.005,dark);
          cone(x,-.484,z+.19,.015,.015,.006,trim)
        }
      }
      // Buttoned leather banquette, panelled front and brass-edged plinth.
      const seat=lit(0x62362b,.55),edge=lit(0x402019,.6),mid=end?0:-.52;
      box(mid,-.656,z+.46,3.41,.34,.77,oak,.035);
      box(mid,-.74,z+.86,3.34,.024,.02,trim);
      box(mid,-.119,z+.24,3.54,.72,.32,edge,.072);
      for(let j=-2;j<=2;j++){
        const x=mid+j*.634;
        box(x,-.408,z+.60,.626,.174,.63,seat,.077);
        box(x,-.052,z+.288,.626,.625,.31,seat,.09);
        for(const s of [-1,1]){
          tube([V(x+s*.297,-.303,z+.394),V(x+s*.301,-.033,z+.411),
            V(x+s*.29,.186,z+.405),V(x+s*.243,.232,z+.409),V(x,.242,z+.413)],.005,edge,12);
          tube([V(x+s*.295,-.428,z+.89),V(x+s*.27,-.439,z+.909),V(x,-.439,z+.916)],.005,edge,6)
        }
        for(const h of [-.144,.071])for(const side of [-1,1]){
          const button=cone(x+side*.14,h,z+.447,.012,.012,.016,trim,8);button.rotation.x=Math.PI/2
        }
      }
      for(const x of [mid-1.68,mid+1.68])box(x,-.316,z+.55,.22,.44,.84,seat,.095);
      shadow(mid,z+.54,4.9,2.06);
      const objs=root.children.slice(n);
      for(const o of objs){o.position.applyAxisAngle(V(0,1,0),i*Math.PI/2);o.rotateOnWorldAxis(V(0,1,0),i*Math.PI/2)}
    }
    box(0,2.77,0,11,.04,9,wall);
    // Suspended snooker light; viewed from below during the low angle shots.
    const fixture=new T.Group();scene.add(fixture);
    const n=root.children.length;
    box(0,1.41,0,3.27,.105,1.18,dark,.021);
    for(const side of [-1,1]){
      box(0,1.40,side*.59,3.22,.009,.004,trim);
      box(side*1.635,1.40,0,.004,.009,1.16,trim);
      for(const x of [-1.05,0,1.05])box(x,1.346,side*.2,.927,.022,.409,oak,.009)
    }
    box(0,1.354,0,3.25,.014,1.16,trim,.004);
    // Recessed opal diffusers project below the wood lip at Y=1.335.
    // The broad illumination on the bed and the glints on the balls
    // follow these same panel positions.
    const lens=texture(512,192,(ctx,w,h)=>{
      const gradient=ctx.createLinearGradient(0,0,0,h);
      for(const [t,color] of [[0,'#e1bb85'],[.035,'#ffedc7'],[.25,'#fffef6'],
        [.5,'#fff8e2'],[.75,'#fffef6'],[.965,'#ffedc7'],[1,'#e1bb85']])gradient.addColorStop(t,color);
      ctx.fillStyle=gradient;ctx.fillRect(0,0,w,h);
      ctx.fillStyle='#d8a9320d';for(let u=0;u<w;u+=4)ctx.fillRect(u,0,1,h)
    });
    const lightMat=unlit(0xffffff,lens);lightMat.toneMapped=false;
    const diffuserGlow=texture(256,128,(ctx,w,h)=>{
      ctx.filter='blur(11px)';ctx.fillStyle='#ffefc7';ctx.fillRect(36,28,w-72,h-56)
    });
    const panelHalo=new T.MeshBasicMaterial({map:diffuserGlow,transparent:true,opacity:.26,
      blending:T.AdditiveBlending,depthWrite:false,toneMapped:false});
    for(const x of [-1.05,0,1.05])for(const z of [-.2,.2]){
      box(x,1.334,z,.903,.009,.384,trim,.004);
      box(x,1.329,z,.89,.009,.374,lightMat,.004);
      const glow=mesh(new T.PlaneGeometry(1.26,.68),panelHalo,x,1.323,z);
      glow.rotation.x=Math.PI/2
    }
    for(const s of [-1,1])for(const t of [-1,1])cone(s*1.23,2.06,t*.4,.009,.009,1.34,trim,8);
    for(const obj of root.children.slice(n))fixture.add(obj);
    scene.userData.fixture=fixture

  }
}
