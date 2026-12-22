// Turned in millimetres from the apex of the tip towards the butt (-Y).
// +Z is the sighting face. All surface detail stays inside clearance.py's sweep.
import * as T from './vendor/three.js';
import {shaftRadius as radius,tipRadius} from './rig.js';
import {texture} from './interior.js';
import {polishedBrass} from './materials.js';
import {designs,matchingCue} from './catalogue.js';

const pi=Math.PI;

const random=seed=>()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);

// Reconstruct ring-porous ash at two scales. Each layer intersects the
// turned blank on both faces. Individual vessels run with the fibres, so
// even the dark area at the head of a chevron breaks up into small streaks.
function ashBlank(warm){
  const rand=random(warm?7143:9132);
  const field=Float32Array.from({length:65536},()=>rand()*2-1);
  const sample=(u,v,count)=>{
    let x=u*count,y=v;
    const a=Math.floor(x),b=Math.floor(y)*521;
    x-=a;y-=Math.floor(y);x=x*x*(3-2*x);y=y*y*(3-2*y);
    const l=b+(a&(count-1)),r=b+((a+1)&(count-1));
    return (1-y)*((1-x)*field[l&65535]+x*field[r&65535])+
      y*((1-x)*field[(l+521)&65535]+x*field[(r+521)&65535])
  };
  return texture(512,4096,(ctx,w,h)=>{
    const image=ctx.createImageData(w,h),d=image.data;
    const gap=warm?1.89:1.72;
    for(let j=0;j<h;j++){
      const t=1050*j/h,r=radius(t),lean=.0041*Math.sin(t*.016)+.0026*Math.sin(t*.029);
      const drift=t/(warm?145:133)+.038*Math.sin(t*.012)+.015*Math.sin(t*.032);
      for(let i=0;i<w;i++){
        const u=i/w,b=4*(i+j*w);
        const layerWobble=sample(u,t/84,8);
        const s=u+lean+.00165*layerWobble+.00053*sample(u,t/19,16);
        const face=Math.cos(2*pi*(s-.5)),depth=1-Math.abs(face);
        const wedge=(Math.sqrt(depth+.0036)-.06)/.94179838;
        const layer=Math.sign(face)*(1-.685*depth-.315*wedge);
        const p=drift+layer*r/gap+.026*layerWobble+.009*sample(s,t/9,64);
        const phase=p+.059*Math.sin(2.1*p)+.019*Math.sin(4.63*p);
        const edge=phase-Math.round(phase);
        const warp=s+.0012*sample(u,t/30,32);
        const rays=sample(warp,t/39,32),strands=sample(warp,t/17,128);
        const vessel=sample(warp,t/4.8,256),fuzz=sample(warp,t/2,128);
        const cut=edge+.022*strands+.011*fuzz;
        const line=Math.exp(-cut*cut*513);
        const band=Math.exp(-((cut-.046)**2)*103);
        const late=Math.exp(-((cut+.165)**2)*39);
        const speck=Math.max(0,vessel+.29*fuzz+.22*strands);
        // A pale band of summer growth follows the porous spring layer.
        // Broader medullary rays survive the grazing, minified playing view.
        const fibres=.103*rays+.094*strands+.059*vessel+.034*fuzz+.036*(rand()-.5);
        const pigment=.5+.31*sample(warp,t/20,64)+.14*sample(warp,t/6,32);
        const pores=Math.max(0,.57*strands+.68*vessel+.71*fuzz-.38);
        const dark=line*(.088+.41*pigment+.43*speck)+band*(.067+.33*speck)+.072*speck**3+.23*pores;
        const grain=fibres-dark+.046*late-.033*Math.sin(phase*2*pi);
        const fade=Math.max(0,1-t/118);
        const tone=(warm?-.034:0)+.049*layerWobble;
        d[b]=220+193*grain+190*tone-26*fade;
        d[b+1]=188+205*grain+215*tone-13*fade;
        d[b+2]=142+193*grain+248*tone+9*fade;
        d[b+3]=255
      }
    }
    ctx.putImageData(image,0,0)
  })
}

function timber(kind){
  if(kind==='ash'||kind==='honey')return ashBlank(kind==='honey');
  const rng=random(66+kind.charCodeAt(0)),maple=kind==='maple';
  const base={maple:[236,205,161],ebony:[30,20,17],olive:[174,120,54],rose:[140,58,33],
    snake:[154,76,39],burl:[188,122,69],tulip:[198,113,77],macassar:[74,46,34]}[kind];
  return texture(384,maple?4096:2048,(c,w,h)=>{
    const img=c.createImageData(w,h),d=img.data;
    const profile=Array.from({length:w},(_,i)=>{
      const a=2*pi*(i/w-.5);
      return [Math.cos(a),Math.sin(a),Math.cos(7*a),Math.sin(16*a)]
    });
    for(let j=0;j<h;j++){
      const t=(maple?0:800)+j/h*(maple?1050:660);
      const lean=.035*Math.sin(t*.013)+.014*Math.sin(t*.037);
      for(let i=0;i<w;i++){
        const [x,z,wave,burr]=profile[i],n=4*(i+j*w);
        const v=x+z*lean+.007*wave;
        const grain=i*.77+1.2*Math.sin(t*.021+wave)+.7*Math.sin(t*.014+z*4);
        let f=.021*(rng()-.5)+.019*Math.sin(grain)+.018*Math.cos(grain*2.04);
        if(maple){
          const stripe=t*.34+1.1*v+1.25*Math.sin(t*.086+z)+.31*wave+.16*Math.sin(t*.237+4*z);
          f+=.034*Math.sin(stripe)+.009*Math.sin(2*stripe)+.018*Math.sin(grain*.23)+.013*wave
        }else{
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
          f+=.04*Math.sin(grain*.52)+.045*(rng()-.5)
        }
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
    else normals.push(x/radius(-y),-0.0068,z/radius(-y))
  }
  g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));add(g,material)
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

function makeModel(id,wood,kit){
  const model=new T.Group(),spec=designs[id];
  const {hide}=kit,metal=spec.silver?kit.silver:kit.brass;
  model.scale.setScalar(.001);
  const add=(g,m)=>{const mesh=new T.Mesh(g,m);model.add(mesh);return mesh};
  const mat=(color,roughness,metalness=0,map=null)=>new T.MeshStandardMaterial({color,roughness,metalness,map});
  const turn=(profile,m)=>add(new T.LatheGeometry(profile.slice().reverse().map(([t,r])=>new T.Vector2(r,-t)),96),m);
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
  turn([[15.68,tip-.03],[15.8,tip]],black);
  const fixed=t=>()=>t;
  const cut=(a,top,depth)=>top+depth*(1-Math.max(Math.abs(Math.cos(a)),Math.abs(Math.sin(a))))/.29289322;
  // Both sides use the same radial station at a joint. Successive veneer
  // layers share the previous cut, including at the heels of the points.
  let point=a=>spec.border?cut(a,833,180):cut(a,891,137);
  blank(add,fixed(15.8),point,wood(spec.shaft),true);
  for(const color of spec.border||[]){
    const prev=point;point=a=>prev(a)+8;
    blank(add,prev,point,mat(color,.36))
  }
  const ebony=wood('ebony');
  if(spec.joint){
    blank(add,point,fixed(1035),ebony);
    const shoulder=(a,b)=>turn([[a,radius(a)-.052],[a+.08,radius(a)-.013],
      [a+.14,radius(a+.14)],[b-.14,radius(b-.14)],[b-.08,radius(b)-.013],[b,radius(b)-.052]],metal);
    shoulder(1035,1040.42).name='Joint shaft';
    turn([[1040.42,radius(1040.42)-.052],[1040.68,radius(1040.68)-.052]],black);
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

export function cueRack(renderer,field){
  const cue=new T.Group(),models=new Map(),woods=new Map(),partsKit=hardware(field);
  function wood(kind){
    if(!woods.has(kind)){
      if(kind==='smoked'){
        const base=wood('ash'),smoked=base.clone();
        smoked.onBeforeCompile=base.onBeforeCompile;smoked.color.setHex(0xdeb995);
        woods.set(kind,smoked);return smoked
      }
      const map=timber(kind),satin=kind==='ash'||kind==='honey'||kind==='maple';
      const mat=new T.MeshPhysicalMaterial({map,roughness:satin?.51:.31,clearcoat:satin?.08:.38,
        clearcoatRoughness:satin?.42:.27,bumpMap:map,bumpScale:satin?.000042:.000018});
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
            vec3 sight=normalize(vViewPosition);
            vec3 across=cross(stickAxis,sight);
            float flank=dot(normal,across)/max(length(across),.0001);
            float wash=exp2(-24.*pow(abs(flank-.34),2.));
            outgoingLight*=1.-.34*flank*flank;
            outgoingLight+=vec3(.070,.058,.042)*wash*clamp(grain.g*1.35,0.,1.);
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
  function get(id){
    if(!models.has(id))models.set(id,makeModel(id,wood,partsKit));
    return models.get(id)
  }
  function select(id){
    if(cue.name===id)return;
    cue.clear();cue.add(get(id));cue.name=id
  }
  // Render a second view of the same meshes. Offscreen only, so this never
  // changes a recording, the playing camera, or the position of the live cue.
  const gallery=new T.Scene(),swivel=new T.Group(),lens=new T.OrthographicCamera();
  gallery.background=new T.Color(0x282b2b);
  gallery.add(swivel,new T.HemisphereLight(0xfff7ea,0xc6d6de,1.04));
  for(const [x,y,z,power,color] of [[-1,4,2,2.7,0xffefdc],[1,-3,-1,.85,0xffdaac],[2,1,-3,2.6,0xfff6ed]]){
    const light=new T.DirectionalLight(color,power);light.position.set(x,y,z);gallery.add(light)
  }
  lens.position.z=2;
  const parts={whole:[725,1560],tip:[13,44],face:[4,35],grain:[405,224],splice:[1090,463],butt:[1395,165]};
  let target=null;
  function inspect(canvas,id,part,roll){
    const {width:w,height:h}=canvas;
    if(!target)target=new T.WebGLRenderTarget(w,h,{samples:4,colorSpace:T.SRGBColorSpace});
    target.setSize(w,h);
    if(swivel.name!==id){
      swivel.name=id;swivel.clear();swivel.add(get(id).clone())
    }
    const [centre,span]=parts[part],width=span*.001,height=width*h/w;
    const obj=swivel.children[0];obj.position.y=centre*.001;obj.rotation.y=roll;
    const tilt={tip:-.43,face:-1.22,butt:.24,grain:-.67};
    swivel.rotation.set(0,tilt[part]??0,-pi/2+(part==='face'?.043:.129),'YZX');
    Object.assign(lens,{left:-width/2,right:width/2,bottom:-height/2,top:height/2,near:.1,far:4});
    lens.updateProjectionMatrix();
    const prev=renderer.getRenderTarget(),pixels=new Uint8Array(w*h*4);
    try{
      renderer.setRenderTarget(target);renderer.render(gallery,lens);
      renderer.readRenderTargetPixels(target,0,0,w,h,pixels)
    }finally{renderer.setRenderTarget(prev)}
    const c=canvas.getContext('2d'),image=c.createImageData(w,h);
    for(let y=0;y<h;y++)image.data.set(pixels.subarray(y*w*4,(y+1)*w*4),(h-1-y)*w*4);
    c.putImageData(image,0,0)
  }
  return {cue,select,designs,matchingCue,inspect,release(){target?.dispose();target=null}}
}
