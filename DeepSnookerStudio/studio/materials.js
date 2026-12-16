// Materials viewed from the actual tabletop. World axes are X along the long rail, Y up.
import * as T from './vendor/three.js';
import {texture,V,R} from './interior.js';

// Cache the static surroundings once. Nearby balls are reflected analytically per frame.
export function reflectionField(renderer,scene){
  const probe=new T.WebGLCubeRenderTarget(256,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
  const camera=new T.CubeCamera(.004,18,probe);
  camera.position.set(0,.055,0);
  scene.userData.fixture.visible=false;
  camera.update(renderer,scene);
  scene.userData.fixture.visible=true;
  const points=Array.from({length:22},()=>new T.Vector3());
  const tints=Array.from({length:22},()=>new T.Color());
  const uniforms={roomMap:{value:probe.texture},centers:{value:points},tints:{value:tints},count:{value:0}};
  return {uniforms,refresh(){
    const hidden=[];
    // Keep moving objects out of the static reflection probe.
    for(const node of scene.children)if(node.visible&&node!==scene.userData.architecture&&!node.isLight){
      hidden.push(node);node.visible=false
    }
    try{camera.update(renderer,scene)}finally{for(const node of hidden)node.visible=true}
  },update(objects){
    let i=0;
    for(const obj of Object.values(objects)){
      if(!obj.visible)continue;
      points[i].copy(obj.position);tints[i].copy(obj.material.uniforms.pigment.value);i++
    }
    uniforms.count.value=i
  }}
}

export function porcelain(pigment,field){
  return new T.ShaderMaterial({
    uniforms:{...field.uniforms,pigment:{value:new T.Color(pigment)},spots:{value:0}},
    vertexShader:`
      varying vec3 normalW,local,point;
      void main(){
        vec4 p=modelMatrix*vec4(position,1.);
        point=p.xyz;normalW=mat3(modelMatrix)*normal;local=normal;
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader:`
      uniform vec3 pigment,centers[22],tints[22];
      uniform int count;
      uniform float spots;
      uniform samplerCube roomMap;
      varying vec3 normalW,local,point;
      void main(){
        vec3 N=normalize(normalW),V=normalize(cameraPosition-point),H=reflect(-V,N);
        vec3 base=pigment;
        if(spots>.5){
          vec3 a=abs(normalize(local));
          base=mix(base,vec3(.58,.003,.008),smoothstep(.971,.975,max(a.x,max(a.y,a.z))));
        }
        float ndv=max(0.,dot(N,V));
        float fresnel=.043+.957*pow(1.-ndv,5.);
        vec3 L=normalize(vec3(-.36*point.x,1.38,-.58*point.z));
        float soft=clamp((dot(N,L)+.33)/1.33,0.,1.);
        float foot=smoothstep(-1.08,-.24,N.y+clamp((point.y-.0262*(1.+N.y))*16.,0.,1.));
        vec3 diffuse=base*(.215+.844*soft+.083*max(0.,dot(N,normalize(vec3(-.41,.47,.78)))));
        diffuse+=vec3(.005,.043,.021)*max(0.,-N.y)*(.38+base.g);
        // Parallax-correct the three ceiling softboxes at their actual height.
        vec2 uv=point.xz+H.xz*max(.001,1.336-point.y)/max(.002,H.y);
        float x=abs(uv.x);
        float panelX=min(x,abs(x-1.05));
        float border=max(panelX-.45,abs(uv.y)-.39);
        float aa=clamp(fwidth(border)*.48,.009,.14);
        float lamp=1.-smoothstep(-aa,aa,border);
        float lattice=.69+.31*smoothstep(.008,.045,abs(uv.y));
        lattice*=.76+.24*smoothstep(0.,.069,-border);
        vec3 refl=textureCube(roomMap,H,.6).rgb*1.7;
        refl+=vec3(.018,.021,.024);
        refl+=vec3(1.,.98,.93)*(lamp*lattice*14.5+1.22*exp(-max(0.,border)*5.));
        refl+=vec3(.35,.52,.43)*pow(max(0.,dot(H,normalize(vec3(-1.,.19,.24)))),48.);
        // The shiny lower hemisphere picks up the green playing surface.
        refl=mix(refl,vec3(.038,.27,.131),1.-smoothstep(-.24,-.02,H.y));
        float nearest=1.5,ao=1.;
        for(int i=0;i<22;i++){
          if(i>=count)break;
          vec3 d=centers[i]-point;
          float d2=dot(d,d),front=dot(H,d);
          if(d2<.00069)continue;
          if(d2<.013)ao*=1.-.32*max(0.,dot(N,normalize(d)))*(.00069/d2);
          float offset=d2-front*front;
          if(front>0.&&front<nearest&&offset<.00069){
            nearest=front;
            vec3 reflectedNormal=normalize(H*(front-sqrt(max(0.,.000686-offset)))-d);
            vec3 tint=tints[i]*(.34+.86*max(0.,reflectedNormal.y));
            refl=mix(refl,tint*2.2,1.-smoothstep(.00058,.00069,offset));
          }
        }
        vec3 radiance=diffuse*(1.-fresnel)*ao+refl*fresnel;
        radiance+=vec3(.082,.087,.085)*pow(1.-ndv,2.4)*(.45+.55*N.y);
        radiance*=mix(.065,1.,foot);
        gl_FragColor=vec4(radiance,1.);
        #include <colorspace_fragment>
      }`
  })
}

function ashGrain(){
  let seed=1236;
  const rng=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  return texture(512,2048,(c,w,h)=>{
    c.fillStyle='#e7bc83';c.fillRect(0,0,w,h);
    for(let j=0;j<620;j++){
      const x=rng()*w,phase=rng()*3;
      c.beginPath();c.moveTo(x,0);c.strokeStyle=j%5?'#83481616':'#87471538';c.lineWidth=rng()*2+.35;
      for(let y=0;y<h+5;y+=9)c.lineTo(x+Math.sin(.005*y+phase)*2+Math.sin(.013*y+x*.1)*1.7+rng()*.55,y);
      c.stroke()
    }
    // Splices at the thick end. Cylinder UV v=1 is the tip.
    for(let i=0;i<4;i++){
      const x=i*w/4;
      for(const [inset,colour] of [[0,'#3f2818'],[3,'#c89447'],[6,'#191413']]){
        c.beginPath();c.moveTo(x+inset,h);
        c.quadraticCurveTo(x+24,h-230,x+64,h-540+inset*12);
        c.quadraticCurveTo(x+104,h-230,x+128-inset,h);c.closePath();
        c.fillStyle=colour;c.fill()
      }
    }
  })
}
function powder(){
  return texture(256,256,(c,w,h)=>{
    const b=c.createImageData(w,h);
    let seed=970;
    for(let i=0;i<b.data.length;i+=4){
      seed=Math.imul(seed,1664525)+1013904223>>>0;
      const n=seed%85;b.data.set([27+n,92+n,105+n,255],i)
    }
    c.putImageData(b,0,0)
  })
}
export function makeCue(field){
  const group=new T.Group(),envMap=field.uniforms.roomMap.value;
  const mat=(color,roughness,metalness=0,map=null)=>new T.MeshStandardMaterial({
    color,roughness,metalness,map,envMap,envMapIntensity:metalness?1.8:.36
  });
  const grain=ashGrain(),ash=mat(0xfff7e9,.36,0,grain);
  const dust=powder(),chalk=mat(0xe4fcff,.95,0,dust);
  const bronze=mat(0xeabb6a,.235,.7),dark=mat(0x171514,.29),ivory=mat(0xf3ddba,.38);
  const leather=mat(0x48302a,.79),ebony=mat(0x201511,.24),edge=mat(0x77523b,.62);
  ash.bumpMap=grain;ash.bumpScale=.000025;chalk.emissive.setHex(0x0d363f);chalk.bumpMap=dust;chalk.bumpScale=.00005;
  function piece(start,end,front,back,material){
    const part=new T.Mesh(new T.CylinderGeometry(front,back,end-start,48),material);
    part.position.y=-(start+end)/2;group.add(part)
  }
  // Curved chalked leather dome. All radii fit the backend clearance envelope.
  const cap=new T.LatheGeometry([[0,0],[.001,-.000045],[.0024,-.00025],[.0039,-.00068],
      [.00472,-.00115],[.00504,-.0015],[.00504,-.00188]].reverse().map(([x,y])=>new T.Vector2(x,y)),56);
  group.add(new T.Mesh(cap,chalk));
  piece(.00188,.0046,.00504,.00516,leather);
  for(let i=0;i<4;i++)piece(.0021+.00057*i,.00221+.00057*i,.00513+i*.00002,.00516+i*.00002,edge);
  piece(.0046,.005,.00519,.00519,dark);
  piece(.005,.00536,.00519,.00524,bronze);
  piece(.00536,.0154,.00524,.00534,bronze);
  piece(.0154,.0157,.00534,.00534,edge);
  piece(.0157,.0165,.00534,.00536,bronze);
  piece(.0165,1.038,.00536,.01299,ash);
  piece(1.038,1.041,.013,.0131,dark);
  piece(1.041,1.046,.0131,.0132,bronze);
  piece(1.046,1.057,.0132,.0133,dark);
  piece(1.057,1.06,.0133,.0133,ivory);
  piece(1.06,1.384,.0133,.01494,ebony);
  piece(1.384,1.39,.015,.015,bronze);
  piece(1.39,1.4,.015,.015,dark);
  piece(1.4,1.404,.015,.015,ivory);
  piece(1.404,1.435,.015,.015,dark);
  piece(1.435,1.45,.01496,.0146,leather);
  return group
}
