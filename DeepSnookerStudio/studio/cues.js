// Turned in millimetres from the apex of the tip towards the butt (-Y).
// +Z is the sighting face. All surface detail stays inside clearance.py's sweep.
import * as T from './vendor/three.js';
import {shaftRadius as radius,tipRadius} from './rig.js';
import {texture} from './interior.js';

const designs={
  ebony:{name:'黑檀通杆',code:'I',note:'白蜡木前节 · 四面黑檀插花 · 一体通杆',facing:null,lines:[]},
  olive:{name:'橄榄木',code:'II',note:'白蜡木前节 · 紫白紫薄木镶线 · 黄铜接牙',facing:'olive',lines:[0x622439,0xffe8b5,0x57203d]},
  rose:{name:'红花梨',code:'III',note:'虎纹枫木前节 · 枫木与黑檀镶线 · 黄铜接牙',facing:'rose',lines:[0xe5b772,0x20140f,0xffefcb]}
};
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
  const base={maple:[240,204,151],ebony:[31,21,18],olive:[185,122,58],rose:[134,48,25]}[kind];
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
          const curl=kind==='ebony'?.12:1;
          const line=18*z+6*x+wave+curl*(2.5*Math.sin(t*.061+z*4)+1.3*Math.cos(t*.117+x*7));
          f+=.135*Math.sin(line)+.092*Math.sin(line*3.7)+.086*burr-.24*Math.cos(line*2)**10;
        }
        for(let k=0;k<3;k++)d[n+k]=base[k]*(1+f*(1+.3*k));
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
function makeModel(id,wood){
  const model=new T.Group(),spec=designs[id];
  model.scale.setScalar(.001);
  const add=(g,m)=>{const mesh=new T.Mesh(g,m);model.add(mesh);return mesh};
  const mat=(color,roughness,metalness=0,map=null)=>new T.MeshStandardMaterial({color,roughness,metalness,map});
  const turn=(profile,m)=>add(new T.LatheGeometry(profile.slice().reverse().map(([t,r])=>new T.Vector2(r,-t)),96),m);
  const noise=(streaks=false)=>texture(384,256,(c,w,h)=>{
    const rng=random(331),b=c.createImageData(w,h);
    for(let y=0;y<h;y++){
      const lane=streaks?26*rng():0;
      for(let x=0;x<w;x++){
        const v=streaks?196+lane+28*rng():105+150*rng();
        b.data.set([v,v,v,255],(y*w+x)*4)
      }
    }
    c.putImageData(b,0,0)
  });
  const dust=noise(),brushed=noise(true);
  const brass=mat(0xf2bf6e,.245,.76,brushed),edge=mat(0x915225,.34,.54);
  const black=mat(0x120f10,.39),leather=mat(0x673827,.72,0,brushed);
  const chalk=mat(0x5bc6d9,.96,0,dust);
  chalk.bumpMap=dust;chalk.bumpScale=.027;
  // Fine reflected bands of the long overhead softboxes on machined brass.
  brass.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
      float ndv=abs(dot(normal,normalize(vViewPosition)));
      float glint=exp(-pow(abs(ndv-.84)*13.,2.))+.6*exp(-pow(abs(ndv-.33)*18.,2.));
      outgoingLight+=diffuseColor.rgb*(.20+.78*glint+.25*pow(1.-ndv,3.));
      #include <opaque_fragment>`)
  };
  // Curved chalk dome, burnished laminated hide, glue line and ferrule.
  const tip=tipRadius;
  turn(Array.from({length:17},(_,i)=>{const r=(tip-.08)*i/16;return [10-Math.sqrt(100-r*r),r]})
    .concat([[1.34,tip-.03],[1.57,tip-.03]]),chalk);
  turn([[1.57,tip-.03],[1.83,tip-.02],[4.79,tip-.01],[4.92,tip-.04]],leather);
  for(let i=0;i<5;i++)turn([[2+i*.56,tip],[2.065+i*.56,tip]],edge);
  turn([[4.92,tip-.04],[5.13,tip-.04]],black);
  turn([[5.13,tip-.04],[5.21,tip],[15.42,tip],[15.68,tip-.03]],brass);
  turn([[15.68,tip-.03],[15.8,tip]],edge);
  const fixed=t=>()=>t;
  const cut=(a,top,depth)=>top+depth*(1-Math.max(Math.abs(Math.cos(a)),Math.abs(Math.sin(a))))/.29289322;
  const point=a=>cut(a,891,137);
  blank(add,fixed(15.8),point,wood(id==='rose'?'maple':id==='olive'?'honey':'ash'),true);
  const ebony=wood('ebony');
  blank(add,point,fixed(1035),ebony);
  if(spec.facing){
    turn([[1035,radius(1035)],[1035.24,12.75],[1040.4,12.75],[1040.55,12.68]],brass);
    turn([[1040.55,12.68],[1040.82,12.68]],black);
    turn([[1040.82,12.68],[1041,12.78],[1046,radius(1046)]],brass);
    let seam=a=>cut(a,1064,195);
    blank(add,fixed(1046),seam,ebony);
    for(const color of spec.lines){
      const prev=seam;seam=a=>prev(a)+12;
      blank(add,prev,seam,mat(color,.34))
    }
    // Dark surround at the heel, with a second point inside the facing.
    const inner=a=>cut(a,1202,145);
    blank(add,seam,inner,wood(spec.facing));
    blank(add,inner,fixed(1443),ebony,false,true)
  }else blank(add,fixed(1035),fixed(1443),ebony,false,true);

  const badge=texture(768,288,(c,w,h)=>{
    c.fillStyle='#1a1713';c.fillRect(0,0,w,h);
    c.strokeStyle=c.fillStyle='#ecc58a';c.textAlign='center';
    for(const [inset,weight] of [[12,10],[24,3]]){
      c.beginPath();c.ellipse(w/2,h/2,w/2-inset,h/2-inset,0,0,pi*2);c.lineWidth=weight;c.stroke()
    }
    c.font='bold 79px Georgia,serif';c.fillText('DeepSnooker',384,156);
    c.font='35px Georgia,serif';c.fillText('—     '+spec.code+'     —',384,211)
  });
  const plate=add(new T.CircleGeometry(1,80),mat(0xffffff,.31,.24,badge));
  plate.scale.set(16,6,1);plate.rotation.z=pi/2;plate.rotation.x=.009;
  plate.position.set(0,-1394,13.45);
  // Flat also crosses the tail collar. Cut a flush recess for an extension.
  const collar=turn([[1443,radius(1443)],[1443.6,radius(1443)],[1444,14.55],[1448,14.55],[1449,14.21],[1450,13.25],[1450,7.3]],black);
  const p=collar.geometry.attributes.position;
  for(let i=0;i<p.count;i++)p.setZ(i,Math.min(p.getZ(i),12.9+(1444+p.getY(i))*.009));
  collar.geometry.computeVertexNormals();
  turn([[1450,7.3],[1450,5.3],[1449,4.9],[1441,4.9]],brass);
  turn([[1441,4.9],[1441,0]],black);
  return model
}

export function cueRack(renderer){
  const cue=new T.Group(),models=new Map(),woods=new Map();
  function wood(kind){
    if(!woods.has(kind)){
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
      }
      woods.set(kind,mat)
    }
    return woods.get(kind)
  }
  function get(id){
    if(!models.has(id))models.set(id,makeModel(id,wood));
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
  const parts={whole:[725,1560],tip:[13,44],grain:[405,224],splice:[1090,463],butt:[1395,165]};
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
    swivel.rotation.set(0,part==='tip'?-.34:part==='butt'?.24:part==='grain'?-.67:0,-pi/2+.129,'YZX');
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
  return {cue,select,designs,inspect,release(){target?.dispose();target=null}}
}
