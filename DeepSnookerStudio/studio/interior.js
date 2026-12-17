// Original table and room, metres. X down the long rail, Y up, Z towards the player.
import {installVenues} from './venues.js';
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
function baize(){
  return texture(3072,1536,(c,w,h)=>{
    const g=c.createRadialGradient(.52*w,h*.46,8,.50*w,h*.50,.55*w);
    g.addColorStop(0,'#218c68');g.addColorStop(.63,'#147c58');g.addColorStop(1,'#0b5a43');
    c.fillStyle=g;c.fillRect(0,0,w,h);
    const b=c.getImageData(0,0,w,h),d=b.data;
    for(let i=0;i<d.length;i+=4){
      const n=(rand()+rand()-1)*11;d[i]+=n;d[i+1]+=n;d[i+2]+=n
    }
    c.putImageData(b,0,0);
    c.save();c.scale(w/(2*L+.20),h/(2*W+.20));c.translate(L+.1,W+.1);
    c.strokeStyle='rgba(244,245,211,.78)';c.lineWidth=.0016;
    const x=.737-L;
    c.beginPath();c.moveTo(x,-W);c.lineTo(x,W);c.moveTo(x,.2964);c.arc(x,0,.2964,Math.PI/2,1.5*Math.PI);c.stroke();
    c.fillStyle='#e1e0bd';
    for(const [a,z] of [[0,0],[x,0],[x,.2964],[x,-.2964],[L*.5,0],[L-.324,0]]){
      c.beginPath();c.arc(a,z,.0042,0,TAU);c.fill()
    }
    // Soft ambient occlusion under each cushion. Leave the mouths unshaded.
    for(let i=0;i<4;i++){
      const long=i%2===0,l=long?L:W,b=long?W:L;
      const shadow=c.createLinearGradient(0,b-.052,0,b+.012);
      shadow.addColorStop(0,'#021b1200');shadow.addColorStop(.7,'#02130d34');shadow.addColorStop(1,'#02130dcc');
      c.fillStyle=shadow;
      // Taper occlusion into the throat, avoiding a hard rectangular shadow.
      const start=long?.042:-.064,stop=l-.052;
      for(let k=0;k<2;k++){
        c.save();if(k)c.scale(-1,1);
        c.fillRect(start+.064,b-.052,stop-start-.128,.07);
        for(let n=0;n<32;n++){
          c.globalAlpha=(n+.5)/32;
          c.fillRect(start+n*.002,b-.052,.0022,.07);
          c.fillRect(stop-(n+1)*.002,b-.052,.0022,.07)
        }
        c.restore()
      }
      c.rotate(Math.PI/2)
    }
    c.restore()
  })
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
  const tube=(pts,r,m,n=16)=>mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts),n,r,8,false),m);
  const {timber,finishShader,palette}=finishes(texture,rand);
  const dark=lit(0x191611,.43),gold=lit(0xd6a461,.29,.58),trim=lit(0xa97a40,.41,.39),
    leather=lit(0x804531,.51),brim=lit(0x492716,.56),well=unlit(0x060909),
    rope=lit(0xc3a277,.8),wood=timber(),
    woodEnd=timber(true),apron=timber(false,true),
    green=lit(0x146747,.95),rubber=lit(0x0c5138,.98),oak=lit(0x341c16,.44),railMark=lit(0xf5d9a5,.26);
  function nap(){
    // A tile of fine brushed fibres. Filtering removes high-frequency detail at distance.
    const cloth=texture(512,512,(c,w,h)=>{
      c.fillStyle='#808080';c.fillRect(0,0,w,h);
      for(let i=0;i<46000;i++){
        const x=rand()*w,y=rand()*h;
        const l=rand()*11+2,d=(rand()-.5)*5;
        c.lineWidth=.45+rand()*1.5;c.strokeStyle=rand()<.51?'#ffffff4b':'#00000052';
        c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+.46*l,y+d*.31,x+l,y+d);c.stroke();
        if(x+l>w){c.beginPath();c.moveTo(x-w,y);c.lineTo(x+l-w,y+d);c.stroke()}
      }
    });
    cloth.colorSpace=T.NoColorSpace;
    return cloth
  }
  const fibres=nap();
  const stamp=(text,bg,fg,w=768,h=128,size=74)=>unlit(0xffffff,texture(w,h,(c,w,h)=>{
    c.fillStyle=bg;c.fillRect(0,0,w,h);c.fillStyle=fg;c.font='500 '+size+'px Georgia, serif';c.textAlign='center';c.textBaseline='middle';c.fillText(text,w/2,h*.54)
  }));
  // Cut back the load-bearing frame at all six pockets to expose the nets.
  box(0,-.135,0,3.434,.23,1.73,apron,.019);
  for(const sign of [-1,1]){
    for(const j of [-1,1])box(j*.899,-.135,sign*.911,1.604,.23,.12,apron,.014);
    box(sign*1.786,-.135,0,.158,.23,1.59,apron,.014)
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
    for(const x of [-.893,.893]){
      const z=s*(W+.10);
      box(x,.002,z,1.618,.099,.108,wood,.008);
      box(x,-.053,z,1.618,.015,.117,dark,.003);
      box(x,-.063,z,1.614,.004,.115,gold);
      box(x,.05155,z+s*.036,1.59,.001,.0016,trim);
      for(let k=-1;k<=1;k++)cone(x+k*.446,.0518,z,.004,.004,.001,railMark,12)
    }
    box(s*(L+.10),.002,0,.108,.099,1.618,woodEnd,.008);
    box(s*(L+.1),-.053,0,.117,.015,1.618,dark,.003);
    box(s*(L+.1),-.063,0,.115,.004,1.618,gold);
    for(let k=-1;k<=1;k++)cone(s*(L+.10),.0518,k*.446,.004,.004,.001,railMark,12)
  }
  // A real cut-out bed, with open side and corner throats below the nose.
  const A=L+.1,B=W+.1,bed=new T.Shape();
  bed.moveTo(-A,-B);bed.lineTo(A,-B);bed.lineTo(A,B);bed.lineTo(-A,B);bed.closePath();
  const mouths=spec.pockets.map(([z,x,r,i,s])=>[x,z,r,i,s]);
  // Punch the openings in an oversized sheet and crop its hidden outer edge to the rail.
  const ax=A+.06,bz=B+.06;
  const sheet=new T.Shape([[-ax,-bz],[ax,-bz],[ax,bz],[-ax,bz]].map(p=>new T.Vector2(...p)));
  for(const [x,z,r] of mouths){
    const cut=new T.Path();cut.absarc(x,-z,r,0,TAU,true);sheet.holes.push(cut)
  }
  const slate=new T.ShapeGeometry(sheet,48),p=slate.attributes.position,uv=slate.attributes.uv;
  for(let i=0;i<p.count;i++){
    const x=T.MathUtils.clamp(p.getX(i),-L-.122,L+.122),y=T.MathUtils.clamp(p.getY(i),-W-.122,W+.122);
    p.setXY(i,x,y);uv.setXY(i,x/(2*A)+.5,y/(2*B)+.5)
  }
  const felt=unlit(0xffffff,baize());
  felt.onBeforeCompile=s=>{
    s.uniforms.napMap={value:fibres};
    s.vertexShader='varying vec3 feltRay;\n'+s.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nfeltRay=cameraPosition-(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader='uniform sampler2D napMap; varying vec3 feltRay;\n'+s.fragmentShader.replace('#include <color_fragment>',`
    vec2 edge=abs(vMapUv-.5)*vec2(3.769,1.978)-vec2(1.7845,.889);
    if(edge.x+edge.y>.15 || edge.y>.103 || edge.x>.103)discard;
    vec2 metres=(vMapUv-.5)*vec2(3.769,1.978);
    if(((edge.x>-.085&&edge.y>-.086)||abs(metres.x)<.086)&&max(edge.x,edge.y)>.043)discard;
    vec3 eye=normalize(feltRay);
    float fine=texture2D(napMap,metres*11.74).r-.5;
    float brush=texture2D(napMap,metres*vec2(3.43,5.67)+.17).r-.5;
    float nap=pow(1.-abs(eye.y),3.)*(.91+.33*eye.x);
    float sweep=texture2D(napMap,metres*vec2(.044,.233)+.41).r-.5;
    // Integrated pools under the two rows of ceiling diffusers.
    vec2 nearPanel=abs(metres);
    float spread=exp(-1.18*pow(nearPanel.y,2.))*
      (.94*exp(-.86*metres.x*metres.x)+.74*exp(-1.27*pow(abs(nearPanel.x-1.08),2.)));
    float beam=.69+.328*spread+.074*sweep;
    beam*=1.-.12*smoothstep(-.14,-.005,max(edge.x,edge.y));
    beam+=.007*sin(metres.y*41.9+.1*brush);
    vec2 velour=metres*vec2(5.25,18.2)+vec2(.63,.12);
    float lint=texture2D(napMap,velour).r-.5;
    float weave=cos(metres.y*11300.+fine)*cos(metres.x*9200.+brush);
    float fade=1.-smoothstep(.00015,.00042,length(fwidth(metres)));
    diffuseColor.rgb*=beam*(1.+.55*fine+.21*brush+.22*lint+.044*weave*fade+.034*eye.x);
    diffuseColor.rgb+=vec3(.015,.047,.027)*nap*(1.+fine);`)
  };
  mesh(slate,felt).rotation.x=-Math.PI/2;
  function cushion(origin,tangent,normal,span,middle){
    // Sweep a padded nose along the rounded jaw. Dimensions in metres.
    const ends=spec.end,corners=spec.corner;
    const raw=[...(middle?ends:corners),...corners.map(([d,v])=>[span-d,v]).reverse()];
    // Round the folded end under each iron, inside the solver's polygon.
    const path=[];
    for(let j=0;j<raw.length-1;j++){
      const [x,z]=raw[j],[u,v]=raw[j+1],n=j===0||j===raw.length-2?9:1;
      for(let k=0;k<n;k++)path.push([x+(u-x)*k/n,z+(v-z)*k/n])
    }
    path.push(raw.at(-1));
    const sections=spec.profile;
    const vertex=(j,k)=>{
      const [u,d]=path[j],[r,y]=sections[k];
      const rim=1-T.MathUtils.smoothstep(Math.min(j,path.length-1-j),0,6);
      const drop=rim*rim*Math.max(0,y-.026)*.59;
      const width=1-Math.min(.96,d/.062);
      return origin.clone().addScaledVector(tangent,u).addScaledVector(normal,d+r*width).add(V(0,y-drop,0))
    };
    const g=new T.BufferGeometry(),vertices=[],index=[];
    const width=sections.length;
    for(let j=0;j<path.length;j++){
      for(let k=0;k<width;k++){
        vertices.push(...vertex(j,k).toArray());
        if(j&&k){
          const a=j*width+k;
          index.push(a-width-1,a-1,a,a-width-1,a,a-width)
        }
      }
    }
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));g.setIndex(index);
    g.computeVertexNormals();green.side=T.DoubleSide;mesh(g,green);
    // Close each padded end under the folded leather.
    for(const j of [0,path.length-1]){
      const end=new T.BufferGeometry(),v=[];
      for(let k=1;k<width-1;k++)for(const n of [0,k,k+1])v.push(...vertex(j,n).toArray());
      end.setAttribute('position',new T.Float32BufferAttribute(v,3));end.computeVertexNormals();mesh(end,rubber)
    }
    rubber.side=T.DoubleSide
  }
  for(const s of [-1,1]){
    for(const i of [-1,1])cushion(V(0,0,s*W),V(i,0,0),V(0,0,s),L,true);
    cushion(V(s*L,0,-W),V(0,0,1),V(s,0,0),W*2,false)
  }
  for(const [x,z,r,i,s] of mouths){
    const normal=i?Math.atan2(s,i):s*Math.PI*.5, arc=i?Math.PI*1.14:Math.PI*.96;
    const point=(a,rad,y)=>V(x+Math.cos(a)*rad,y,z+Math.sin(a)*rad);
    const curve=(rad,y,angle=arc)=>Array.from({length:25},(_,k)=>point(normal+(k/24-.5)*angle,rad,y));
    const g=new T.CylinderGeometry(r,.064,.029,72,1,true);well.side=T.DoubleSide;mesh(g,well,x,-.015,z);
    // Dark green cloth wraps the exposed edge of the slate.
    const facing=new T.CylinderGeometry(r-.0002,.065,.016,72,1,true);mesh(facing,rubber,x,-.0084,z);
    // Turned leather cover with a recessed liner, raised welt and hand stitching.
    const cross=[[-.007,-.011],[-.008,.024],[-.007,.038],[-.005,.044],[0,.049],
                 [.006,.051],[.029,.051],[.037,.049],[.043,.043],[.045,.037],[.045,-.022]];
    const shell=new T.BufferGeometry(),v=[],tri=[];
    const angle=t=>normal+(t-.5)*arc;
    for(let j=0;j<=64;j++){
      cross.forEach(([d,h],k)=>{
        v.push(...point(angle(j/64),r+d,h).toArray());
        if(j&&k){
          const a=j*cross.length+k;
          tri.push(a-12,a-1,a,a-12,a,a-11)
        }
      })
    }
    shell.setAttribute('position',new T.Float32BufferAttribute(v,3));shell.setIndex(tri);
    shell.computeVertexNormals();leather.side=T.DoubleSide;mesh(shell,leather);
    // Rolled inner lip with a dark contact line at the junction of felt and hide.
    tube(curve(r-.006,.041),.0022,brim,60);
    tube(curve(r-.0075,.0335),.00071,brim,72);
    tube(curve(r+.043,.038),.00095,brim,72);
    tube(curve(r+.042,.043),.0016,brim,60);
    tube(curve(r+.004,.0503),.0009,brim,60);
    tube(curve(r+.032,.05025),.00094,brim,60);
    for(const band of [.008,.028]){
      const step=1/Math.round(arc*(r+band)/.0064);
      for(let j=step;j<1-step;j+=step){
        const a=point(angle(j),r+band,.05119),b=point(angle(j+.65*step),r+band,.05119);
        const d=b.clone().sub(a),p=a.clone().lerp(b,.5);
        const stitch=cone(p.x,p.y,p.z,.00044,.00044,d.length(),rope,6);
        stitch.quaternion.setFromUnitVectors(V(0,1,0),d.normalize())
      }
    }
    // Recessed impressions at each end of the saddle stitches.
    for(const band of [.008,.028]){
      const n=Math.round(arc*(r+band)/.0064);
      for(let j=1;j<n-1;j++){
        const p=point(angle(j/n),r+band,.051);
        cone(p.x,.05103,p.z,.00077,.00066,.00016,brim,7)
      }
    }
    for(const t of [.17,.83]){
      const p=point(angle(t),r+.018,.0514);
      cone(p.x,.0511,p.z,.005,.005,.0007,brim,20);
      cone(p.x,.0517,p.z,.0031,.0041,.001,gold,24);
      const slit=box(p.x,.0522,p.z,.0044,.0001,.00047,brim);slit.rotation.y=-angle(t)
    }
    tube(curve(r-.008,.012,arc*.982),.00072,brim,72);
    for(let j=0;j<29;j++){
      const a=angle((j+.22)/29),b=angle((j+.82)/29);
      tube([point(a,r-.0078,.0105),point((a+b)*.5,r-.0088,.0103),point(b,r-.0078,.0105)],.00052,trim,3)
    }
    for(const side of [-1,1]){
      const a=normal+side*arc*.5;
      const pos=point(a,r+.018,.003);
      const cap=box(pos.x+.007*Math.cos(normal),.006,pos.z+.007*Math.sin(normal),.047,.09,.066,leather,.012);
      cap.rotation.y=-a
    }
    // Soft hide apron under the iron. The laces pass over its turned edge.
    const lip=[],lipFaces=[],span=arc*(i?.755:.88);
    for(let j=0;j<=80;j++){
      const a=normal+(j/80-.5)*span;
      const drop=.059-.013*Math.pow(2*j/80-1,4)+.00125*Math.cos(j*Math.PI);
      const section=[[.043,.028],[.046,.016],[.045,-.011],[.039,-drop+.005],[.038,-drop],[.036,-drop+.0001],[.034,-drop+.005]];
      for(const [k,[off,height]] of section.entries()){
        lip.push(...point(a,r+off,height).toArray());
        const n=lip.length/3-1;
        if(k&&j)lipFaces.push(n-8,n-1,n,n-8,n,n-7)
      }
    }
    const flap=new T.BufferGeometry();flap.setAttribute('position',new T.Float32BufferAttribute(lip,3));flap.setIndex(lipFaces);
    flap.computeVertexNormals();mesh(flap,leather);
    tube(curve(r+.046,.013,span),.0019,brim,60);
    const laces=Math.ceil(span*(r+.046)/.015);
    for(let j=0;j<laces;j++){
      const a=normal+(j/laces-.5)*span,b=a+span/laces;
      tube([point(a,r+.045,.013),point(a+.017,r+.048,.0125),point(b-.024,r+.048,.0129),point(b-.01,r+.045,.013)],.00125,rope,6)
    }
    // Interwoven double helices, tightened in the bottom rows. Lower ring,
    // ferrules and the two steel ball runners sit on the outside of the skirt.
    const N=28,K=10;
    const lace=(j,k,sign)=>{
      const u=k/K,t=u*(2-u);
      const angle=TAU*(j+sign*k*.5)/N;
      const radius=.078-.0385*t+.0014*sign*Math.cos(k*Math.PI);
      const y=-.016-.147*(1.36*u-.36*u*u);
      return point(angle,radius,y).addScaledVector(out,t*.060)
    };
    const out=V(Math.cos(normal),0,Math.sin(normal)),across=V(-out.z,0,out.x);
    for(let j=0;j<N;j++){
      for(const turn of [-1,1]){
        const knots=Array.from({length:K*2+1},(_,k)=>lace(j,k*.5,turn));
        tube(knots,.00144,rope,K*3)
      }
    }
    for(let k=0;k<3;k++){
      const ring=new T.TorusGeometry(.039+k*.0014,.0018,7,64);
      ring.rotateX(Math.PI*.5);
      mesh(ring,rope,x+out.x*.060,-.163+k*.004,z+out.z*.060)
    }
    const chute=(u,y,v)=>V(x,y,z).addScaledVector(out,u).addScaledVector(across,v);
    const ring=new T.TorusGeometry(.041,.0036,8,52);ring.rotateX(Math.PI/2);
    mesh(ring,gold,x+.06*out.x,-.168,z+.06*out.z);
    for(const sign of [-1,1]){
      const k=sign*.021;
      for(const u of [.025,.095]){
        const p=chute(u,-.18,k);cone(p.x,p.y,p.z,.006,.006,.028,gold,16)
      }
      tube([chute(.095,-.179,k),chute(.095,-.231,k),chute(.087,-.254,k),chute(.057,-.264,k),
        chute(-.033,-.269,k),chute(-.062,-.267,k),chute(-.079,-.236,k),chute(-.084,-.206,k)],.0042,dark,26);
      tube([chute(.025,-.179,k),chute(.024,-.219,k),chute(.015,-.251,k),chute(-.001,-.266,k)],.0038,dark,14)
    }
    tube([chute(-.072,-.269,-.026),chute(-.073,-.270,0),chute(-.072,-.269,.026)],.005,trim,6)
  }
  for(const side of [-1,1]){
    const x=side*.89;
    box(x,-.147,.972,.34,.066,.008,trim,.003);
    mesh(new T.PlaneGeometry(.33,.055),stamp('D E E P   S N O O K E R','#301c16','#dfbc89',960,160,63),x,-.147,.977)
  }
  // Raised fielded panels, quartered veneer, flush sights and rebate around the cushion cap.
  const veneer=timber();
  scene.userData.finish=palette([wood,woodEnd,apron,veneer,leather,brim,rope,felt,green]);
  scene.userData.finish('walnut');
  const brassEdge=lit(0xc99050,.31,.56),liming=lit(0xe3bf82,.46,.18);
  for(let i=0;i<4;i++){
    const short=i%2,n=root.children.length,w=short?L:W;
    for(const cx of short?[0]:[-.893,.893]){
      // Fine double stringing inlaid into the lacquer.
      for(const d of [.065,.068,.131])
        box(cx,.05164,w+d,1.596,.00037,d===.065?.0019:.00085,d===.068?dark:brassEdge);
      for(const side of [-1,1]){
        const x=cx+side*.786;
        box(x,.05169,w+.098,.0013,.00032,.066,brassEdge);
        box(x-side*.006,.05163,w+.098,.0007,.00027,.066,dark)
      }
      for(const dx of [-.446,0,.446]){
        const x=cx+dx;
        mesh(new T.TorusGeometry(.0058,.00075,6,32),brassEdge,x,.05164,w+.10).rotation.x=Math.PI/2;
        for(const side of [-1,1]){
          const diamond=box(x+side*.010,.05173,w+.1,.004,.0005,.004,liming);
          diamond.rotation.y=Math.PI/4
        }
      }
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
        #include <opaque_fragment>
      `)
    };
    if([green,rubber,leather,brim].includes(m)){
      const cloth=m===green||m===rubber;
      const original=m.onBeforeCompile;
      m.customProgramCacheKey=()=>cloth?'wool':'leather';
      m.onBeforeCompile=s=>{
        original(s);
        s.uniforms.napMap={value:fibres};
        s.fragmentShader='uniform sampler2D napMap;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
          vec2 u=roomPoint.xz+roomPoint.y*vec2(.69,.92);
          float a=texture2D(napMap,u*10.7).r-.5;
          float b=texture2D(napMap,u.yx*6.8+.13).r-.5;
          outgoingLight*=${cloth?'(.72+.47*smoothstep(.027,.05,roomPoint.y))*(1.+.56*a+.2*b)':'(.71+.29*smoothstep(.009,.05,roomPoint.y))*(1.+.48*(a+b)+.059*sin(1170.*u.x+11.*sin(571.*u.y))*smoothstep(.012,.031,roomPoint.y))'};
          #include <opaque_fragment>
        `)
      }
    }
    if(m===rope){
      const base=m.onBeforeCompile;
      m.customProgramCacheKey=()=>'cord';
      m.onBeforeCompile=s=>{
        base(s);
        s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
          float inside=1.-smoothstep(.063,.095,max(abs(roomPoint.x)-1.7845,abs(roomPoint.z)-.889));
          outgoingLight*=1.-.68*inside*(1.-smoothstep(-.056,.015,roomPoint.y));
          #include <opaque_fragment>
        `)
      }
    }
    if(m.userData.timber)finishShader(m);
    for(const [i,gs] of batches.entries()){
      if(!gs.length)continue;
      mesh(mergeGeometries(gs),m,0,0,0,i?club:root);
      for(const p of gs)p.dispose()
    }
  }
  scene.userData.venue=installVenues(root,club,texture);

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
    const lamp=unlit(0xffdfaa),lightMat=unlit(0xfff4da);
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
        for(const [t,k] of [[0,'#203143'],[.54,'#4a6576'],[.83,'#bb8a69'],[1,'#413933']])g.addColorStop(t,k);
        c.fillStyle=g;c.fillRect(0,0,w,h);
        for(let j=0;j<3;j++)for(let i=0;i<24;i++){
          const x=i*67-42,y=384+rand()*322+j*90;
          c.fillStyle=['#3e4652','#303942','#202630'][j];c.fillRect(x,y,69,h-y);
          c.fillRect(x+8,y-12,32,16);
          for(let v=y+12;v<h;v+=20)for(let u=x+9;u<x+60;u+=16){
            if(rand()<.62)continue;
            c.fillStyle=rand()<.3?'#d9b28199':'#86a0ab66';c.fillRect(u,v,6,10)
          }
        }
        const grad=c.createLinearGradient(0,0,w,0);
        for(const [t,k] of [[0,'#0f141bb0'],[.15,'#0f141b00'],[.6,'#0f141b00'],[1,'#0f141bba']])grad.addColorStop(t,k);
        c.fillStyle=grad;c.fillRect(0,0,w,h)
      });
      mesh(new T.PlaneGeometry(2.18,1.495),unlit(0xffffff,panes),0,1.253,z+.078);
      for(let j=-3;j<=3;j++)box(j*.358,1.255,z+.102,Math.abs(j)===3?.087:.029,1.543,.086,oak);
      for(const y of [.495,1.021,1.523,2.015])box(0,y,z+.105,2.22,.037,.092,oak);
      box(0,.463,z+.137,2.44,.081,.29,oak2,.019);
      box(0,2.074,z+.116,2.39,.095,.201,oak,.012);
      const velvet=lit(0x3c2524,.91);
      for(const s of [-1,1])for(let j=0;j<6;j++){
        const x=s*(.93+j*.055);
        cone(x,1.269,z+.222,.045,.066,1.59,velvet,12);
        cone(x,.834,z+.222,.069,.069,.039,trim,12)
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
          cone(x,-.28,z+.19,.014,.021,.43,dark);
          cone(x,.464,z+.19,.0055,.014,1.06,a);
          cone(x,1.002,z+.19,.007,.007,.018,trim)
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
    for(const x of [-1.05,0,1.05])for(const z of [-.2,.2])box(x,1.343,z,.90,.014,.38,lightMat,.006);
    for(const s of [-1,1])for(const t of [-1,1])cone(s*1.23,2.06,t*.4,.009,.009,1.34,trim,8);
    for(const obj of root.children.slice(n))fixture.add(obj);
    scene.userData.fixture=fixture

  }
}
