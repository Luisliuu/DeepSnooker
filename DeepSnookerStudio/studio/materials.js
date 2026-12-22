// Materials viewed from the actual tabletop. World axes are X along the long rail, Y up.
import * as T from './vendor/three.js';
import {openings,mouths,bedLight} from './cloth.js';

// Cache the static surroundings once. Nearby balls are reflected analytically per frame.
export function reflectionField(renderer,scene,{centers,count,diffuserTint,bedReflection,bankAO,halfBed}){
  const probe=new T.WebGLCubeRenderTarget(256,{generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
  const camera=new T.CubeCamera(.004,18,probe);
  camera.position.set(0,.055,0);
  scene.userData.fixture.visible=false;
  camera.update(renderer,scene);
  scene.userData.fixture.visible=true;
  const cueBall={value:new T.Vector4(0,0,0,0)};
  const tints=Array.from({length:22},()=>new T.Color());
  const uniforms={diffuserTint,bedReflection,bankAO,halfBed,roomMap:{value:probe.texture},centers,tints:{value:tints},count};
  return {uniforms,cueBall,refresh(){
    const hidden=[];
    // Keep moving objects out of the static reflection probe.
    for(const node of scene.children)if(node.visible&&node!==scene.userData.architecture&&!node.isLight){
      hidden.push(node);node.visible=false
    }
    const active=count.value;
    count.value=0;
    try{camera.update(renderer,scene)}finally{
      count.value=active;
      for(const node of hidden)node.visible=true
    }
  },update(objects){
    const cue=objects.cue;
    if(cue?.visible)cueBall.value.copy(cue.position).setW(cue.geometry.parameters.radius);
    else cueBall.value.w=0;
    let i=0;
    for(const obj of Object.values(objects)){
      if(!obj.visible)continue;
      centers.value[i].copy(obj.position);tints[i].copy(obj.material.uniforms.pigment.value);i++
    }
    uniforms.count.value=i
  }}
}

// Polished brass. The static cube contains the actual venue and cloth.
// The diffuser and the nearby white need parallax at the scale of a ferrule.
// The orthographic equipment viewer has its own strip lights and black flags.
export function polishedBrass(field,tooling){
  const brass=new T.MeshStandardMaterial({
    name:'Turned brass',color:0xffca6c,metalness:1,roughness:.25,roughnessMap:tooling
  });
  brass.onBeforeCompile=s=>{
    s.uniforms.roomMap=field.uniforms.roomMap;
    s.uniforms.cueBall=field.cueBall;
    s.vertexShader='varying vec3 metalPoint;\n'+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nmetalPoint=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader=`
      varying vec3 metalPoint;
      uniform samplerCube roomMap;
      uniform vec4 cueBall;

      vec3 lightTent(vec3 ray,float blur){
        // Tall side cards, a large overhead diffuser, and a narrow edge light.
        float width=.05+1.84*blur;
        float key=1.-smoothstep(.18-width,.18+width,abs(ray.y-.765));
        float edge=1.-smoothstep(.065-width*.54,.065+width*.54,abs(ray.y+.58));
        float card=1.-smoothstep(.01,.38,abs(ray.y-.03));
        float front=smoothstep(-.5,.45,ray.z);
        vec3 fill=mix(vec3(.038,.031,.026),vec3(.57,.52,.45),smoothstep(-1.,-.78,ray.y));
        fill+=vec3(.32,.31,.30)*card*(.22+.78*front);
        fill+=vec3(1.92,1.88,1.84)*key*(.10+.90*front)*(.9+.26*ray.x);
        fill+=vec3(1.4,1.35,1.24)*edge*(.32+.68*front);
        float rim=1.-smoothstep(.052,.19,abs(ray.y+.39));
        return fill+vec3(.12,.105,.097)*smoothstep(.3,.86,-ray.z)
          +vec3(1.25,1.22,1.16)*rim*smoothstep(.45,.92,-ray.z);
      }

      vec3 reflectedRoom(vec3 ray,float blur){
        vec3 env=textureCube(roomMap,ray,1.35).rgb;
        // The light panel is excluded from the room probe, as on the balls.
        vec2 uv=metalPoint.xz+ray.xz*max(.001,1.336-metalPoint.y)/max(.002,ray.y);
        float x=abs(uv.x);
        float d=max(min(x,abs(x-1.05))-.45,abs(uv.y)-.39);
        float softness=.067+1.65*blur+clamp(.42*fwidth(d),0.,.12);
        float lamp=(1.-smoothstep(-softness,softness,d))*step(.02,ray.y);
        vec3 incident=vec3(.053,.039,.025)+1.72*env;
        // Warm, broad scatter in the turned surface keeps the reflection
        // of the green bed distinct from a painted green strip.
        float down=clamp(-ray.y,0.,1.);
        vec3 bounce=vec3(1.,.90,.71)*(.084+.21*down)+.62*env;
        incident=mix(incident,bounce,smoothstep(.02,.45,down));
        float halo=.43*exp(-4.6*max(d,0.))*step(.02,ray.y);
        incident+=vec3(1.,.98,.94)*(2.09*lamp*(.72+.28*smoothstep(.0,.055,abs(uv.y)))+halo);
        // Finite sphere in front of the tip. The reflected white changes
        // size with backswing and picks up the same overhead light.
        vec3 delta=cueBall.xyz-metalPoint;
        float r=cueBall.w,along=dot(delta,ray);
        vec3 offset=along*ray-delta;
        float miss=length(offset);
        float spread=max(.0003,blur*max(0.,along));
        if(r>0.&&along>0.&&miss<r+spread){
          vec3 n=normalize(offset-ray*sqrt(max(0.,r*r-miss*miss)));
          float lit=max(0.,dot(n,normalize(vec3(-.36*cueBall.x,1.38,-.58*cueBall.z))));
          // Viewed nearly end-on the white fills most of the reflected
          // solid angle. Resolve the second bounce of its overhead glint.
          vec3 back=reflect(ray,n);
          // A lengthwise diffuser spans a wide angle along X and only
          // a narrow one across Z. A point light here loses the highlight
          // almost entirely when sighting along the cue.
          float upward=clamp(back.y,0.,1.);
          float gleam=pow(upward,13.)*exp(-5.*back.z*back.z);
          float shadow=smoothstep(-.92,.24,n.y);
          vec3 white=vec3(1.,.931,.76)*((.12+.86*lit*lit)*shadow+5.4*gleam);
          incident=mix(incident,white,1.-smoothstep(r-spread,r+spread,miss));
        }
        return incident;
      }
    `+s.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 viewDir=isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition);
      vec3 ray=inverseTransformDirection(reflect(-viewDir,normal),viewMatrix);
      float cosine=clamp(dot(normal,viewDir),0.,1.);
      // Average the grazing Fresnel term over the rough surface normals.
      float grazing=pow(1.-min(1.,cosine+.46*roughnessFactor),5.);
      vec3 reflectance=mix(diffuseColor.rgb,vec3(1.),grazing);
      float blur=roughnessFactor*roughnessFactor;
      vec3 reflectedLightField=isOrthographic?lightTent(ray,blur):reflectedRoom(ray,blur);
      float marks=texture2D(roughnessMap,vRoughnessMapUv).g;
      outgoingLight+=reflectance*reflectedLightField*(.61+.53*marks);
      // Keep the colour gradient in bright diffuser reflections.
      vec3 excess=max(outgoingLight-vec3(.72),vec3(0.));
      outgoingLight=min(outgoingLight,vec3(.72))+.28*(1.-exp(-excess/.28));
      #include <opaque_fragment>
    `)
  };
  return brass
}

// A resin sample in ball-local coordinates. R = fine abrasions, G = traces
// of chalk, B = patches of duller polish. Generated once for the white only.
function wornResin(){
  const tile=document.createElement('canvas'),size=768;
  tile.width=tile.height=size;
  const c=tile.getContext('2d');
  let seed=51993;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  c.fillStyle='#000';c.fillRect(0,0,size,size);
  c.globalCompositeOperation='lighter';c.lineCap='round';
  for(let i=0;i<95;i++){
    const x=random()*size,y=random()*size,r=6+random()*56;
    const fade=c.createRadialGradient(x,y,0,x,y,r);
    fade.addColorStop(0,'#0000ff6b');fade.addColorStop(1,'#0000ff00');
    c.fillStyle=fade;c.fillRect(x-r,y-r,r*2,r*2);
    c.save();c.translate(x,y);c.rotate(random()*Math.PI*2);
    for(let k=0;k<14;k++){
      const u=(random()-.5)*r,v=(random()-.5)*r,len=3+22*random();
      c.strokeStyle='#ff000072';c.lineWidth=.35+.83*random();
      c.beginPath();c.moveTo(u,v);
      c.quadraticCurveTo(u+len*.55,v+random()*2,u+len,v+(random()-.5)*7);c.stroke()
    }
    if(i%3===0){
      c.fillStyle='#00ff00af';
      for(let k=0;k<30;k++){
        const a=random()*6.283,d=random()**2*21;
        c.beginPath();c.arc(Math.cos(a)*d,Math.sin(a)*d*.64,.4+random()**3*2,0,Math.PI*2);c.fill()
      }
    }
    c.restore()
  }
  const map=new T.CanvasTexture(tile);
  map.colorSpace=T.NoColorSpace;
  return map
}

export function porcelain(pigment,field,spec,cue=false){
  return new T.ShaderMaterial({
    defines:cue?{CUE_RESIN:1}:{},
    uniforms:{...openings(spec),...field.uniforms,pigment:{value:new T.Color(pigment)},spotRatio:{value:0},
      ...(cue?{wearMap:{value:wornResin()},worn:{value:false}}:{})},
    vertexShader:`
      varying vec3 normalW,local,point;
      void main(){
        vec4 p=modelMatrix*vec4(position,1.);
        point=p.xyz;normalW=mat3(modelMatrix)*normal;local=normal;
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader:mouths+bedLight+`
      uniform vec3 bedReflection,pigment,centers[22],tints[22];
      uniform sampler2D bankAO;
      uniform vec2 halfBed;
      uniform int count;
      uniform float spotRatio;
      uniform samplerCube roomMap;
      varying vec3 normalW,local,point;
      #ifdef CUE_RESIN
      uniform bool worn;
      uniform sampler2D wearMap;
      vec3 polish(vec3 a){
        // Blend three tangent projections without a visible equator or poles.
        vec3 w=a*a;w*=w;w/=dot(w,vec3(1.));
        vec3 p=a*.46+.5;
        return w.x*texture2D(wearMap,p.yz).rgb+w.y*texture2D(wearMap,p.zx).rgb+
          w.z*texture2D(wearMap,p.xy).rgb;
      }
      #endif
      void main(){
        vec3 N=normalize(normalW),V=normalize(cameraPosition-point),H=reflect(-V,N);
        vec3 base=pigment;
        float age=0.,hairlines=0.;
        #ifdef CUE_RESIN
        if(spotRatio>0.){
          // Distance to the nearest of the three ball-local axes in radii.
          vec3 a=normalize(local);
          float d=sqrt(max(0.,1.-max(a.x*a.x,max(a.y*a.y,a.z*a.z))));
          float aa=max(.0002,.52*fwidth(d));
          float ink=1.-smoothstep(spotRatio-aa,spotRatio+aa,d);
          base=mix(base,vec3(.58,.003,.008),ink);
        }
        if(worn){
          vec3 wear=polish(normalize(local));
          age=.61+.39*wear.b;
          hairlines=wear.r;
          base*=1.-.08*wear.b-.13*hairlines;
          base=mix(base,vec3(.063,.191,.207),wear.g*.36);
        }
        #endif
        float ndv=clamp(dot(N,V),0.,1.);
        float fresnel=.043+.957*pow(1.-ndv,5.);
        float height=point.y-.026194*N.y;
        float lift=max(0.,height-.026194);
        float air=smoothstep(0.,.047,lift);
        float foot=mix(smoothstep(.0001,.014,point.y),1.,air);
        // Integrate the three diffuser pairs separately. At the end of
        // the table the lit cap turns towards the centre of the bed.
        vec3 toLight=vec3(-point.x,1.33-point.y,-point.z);
        vec3 span=vec3(1.05,0.,0.);
        vec3 incidence=vec3(dot(N,normalize(toLight-span)),dot(N,normalize(toLight)),dot(N,normalize(toLight+span)));
        vec3 strength=vec3(panelLight(point.xz+span.xz),panelLight(point.xz),panelLight(point.xz-span.xz));
        strength/=max(.001,dot(strength,vec3(1.)));
        float direct=dot(.5*(incidence+sqrt(incidence*incidence+.017)),strength);
        float room=.037+.11*smoothstep(-.32,.87,N.y);
        // Broad sky fill past the end diffusers. The covered rail screens
        // this on the lower side of a ball resting against the cushion.
        vec2 st=abs(point.xz)/(halfBed+.12);
        float rail=texture2D(bankAO,vec2(st.x,1.-st.y),1.).r;
        float sheltered=rail*(1.-smoothstep(.019,.052,point.y));
        room+=(.14+.13*min(base.r,base.b))*smoothstep(.46,1.8,length(point.xz))*smoothstep(-.09,.9,N.y);
        vec3 diffuse=base*(room+1.058*direct)*diffuserTint*(.29+.71*lampField(point.xz));
        // The bed fills the lower hemisphere with coloured light. Fade the
        // return at the shaded contact and at the open mouth of the pocket.
        float lip=lipDistance(point.xz);
        float floorView=.5*(1.-N.y)*smoothstep(.002,.018,point.y);
        float green=floorView*(.36+.64*smoothstep(-.015,.047,lip))/(1.+lift*4.);
        float reflectance=.21+.79*min(base.b,base.r);
        diffuse+=bedReflection*green*(.012+.90*base)*reflectance*(1.-smoothstep(.0,.34,direct));
        diffuse*=1.-.86*sheltered;
        // Parallax-correct the three ceiling softboxes at their actual height.
        vec2 uv=point.xz+H.xz*max(.001,1.336-point.y)/max(.002,H.y);
        float x=abs(uv.x);
        float panelX=min(x,abs(x-1.05));
        float panelZ=abs(abs(uv.y)-.2);
        float border=max(panelX-.445,panelZ-.187);
        vec2 aa=clamp(.51*fwidth(uv),vec2(.009),vec2(.24))+.049*age;
        vec2 pane=1.-smoothstep(-aa,aa,vec2(panelX-.445,panelZ-.187));
        float lamp=pane.x*pane.y*step(.02,H.y);
        float edge=smoothstep(-.01,.055,-border);
        float slats=abs(fract(uv.x*8.+.5)-.5);
        float detail=1.-smoothstep(.008,.044,aa.x);
        float lattice=(.38+.62*edge)*(1.-.40*detail*(1.-smoothstep(.012,.13,slats)));
        float strip=1.-smoothstep(.020,.122,abs(panelZ-.096));
        float haze=exp(-max(0.,border)*(6.-2.6*age))*step(.02,H.y);
        vec3 refl=textureCube(roomMap,H,.6+1.5*age).rgb*1.55+vec3(.012,.014,.016);
        refl+=diffuserTint*(lamp*lattice*(6.8+6.5*strip)*(1.-.34*age-.33*hairlines)
          +(.93+.78*age+2.6*hairlines)*haze);
        refl+=vec3(.35,.52,.43)*pow(max(0.,dot(H,normalize(vec3(-1.,.19,.24)))),48.);
        // The shiny lower hemisphere picks up the green playing surface.
        // Follow the reflected ray to the actual cutout. Pointing into
        // the net returns much less green than pointing back at the bed.
        vec2 hit=point.xz-H.xz*point.y/min(-.018,H.y);
        float clothReturn=smoothstep(-.009,.012,lipDistance(hit))*(1.-.8*sheltered);
        refl=mix(refl,bedReflection*(.31+.63*green)*clothReturn,1.-smoothstep(-.24,.018,H.y));
        // The apron cuts off the overhead panels. A softer side light and
        // reflected wire highlights take over as the ball leaves the net.
        // The lip progressively blocks green bounce and the reflection
        // of the ceiling, beginning on the underside before the centre drops.
        float inside=(1.-smoothstep(-.024,.034,lip))*smoothstep(-.158,-.096,height);
        float recess=inside*(1.-smoothstep(-.041,.041,point.y));
        float around=inside*(1.-smoothstep(-.027,.030,height));
        diffuse*=1.-recess*.70;
        refl*=1.-around*.72;
        refl=mix(refl,vec3(.025,.017,.011),inside*(1.-smoothstep(-.36,.20,H.y))*.94);
        float below=1.-smoothstep(-.064,.009,height);
        float outside=smoothstep(-.174,-.085,height);
        vec3 windowDir=normalize(vec3(-.57,.68,sign(point.z)));
        // Beneath the apron the light is a horizontal strip of room
        // between the timber and the floor. The overhead raft is hidden.
        vec3 railAxis=normalize(cross(windowDir,vec3(0.,1.,0.)));
        float stripX=dot(H,railAxis),stripY=dot(H,cross(railAxis,windowDir));
        float railGlint=(1.-smoothstep(.05,.12,abs(stripY)))*(1.-smoothstep(.19,.32,abs(stripX)));
        railGlint*=smoothstep(.5,.9,dot(H,windowDir))*(.45+.55*smoothstep(.008,.023,abs(stripX)));
        vec3 highlight=vec3(1.,.91,.78)*(1.86*railGlint+.31*pow(max(0.,dot(H,windowDir)),23.));
        float returnLight=.68-.41*outside;
        float onRail=1.-smoothstep(-.186,-.163,height);
        float polishMark=smoothstep(.91,.998,dot(normalize(local),normalize(vec3(.57,.29,.87))));
        // A faint polish mark rotates with the sphere, independently of
        // the fixed room highlights. The wires shadow two contact patches.
        base+=vec3(.042,.038,.029)*polishMark*onRail;
        float wireShade=smoothstep(.921,.999,dot(vec2(-N.y,abs(N.z)),vec2(.715,.699)));
        returnLight*=1.-.63*wireShade*onRail;
        float sideFill=.066+.61*max(0.,dot(N,windowDir))+.078*max(0.,N.z*sign(point.z));
        diffuse=mix(diffuse,base*sideFill*returnLight,below);
        vec3 under=vec3(.039,.028,.023)+highlight*(6.-3.*outside);
        under+=vec3(.19,.21,.24)*smoothstep(.92,.99,abs(H.x))*(1.-outside);
        under*=1.-.83*wireShade*onRail;
        refl=mix(refl,under,below);
        foot=mix(foot,.72+.28*smoothstep(-.92,-.48,N.y),below);
        float nearest=1.5,ao=1.;
        for(int i=0;i<22;i++){
          if(i>=count)break;
          vec3 d=centers[i]-point;
          float d2=dot(d,d),front=dot(H,d);
          if(d2<.00069)continue;
            if(d2<.013)ao*=1.-(.32+.38*onRail)*max(0.,dot(N,normalize(d)))*(.00069/d2);
          float offset=d2-front*front;
          if(front>0.&&front<nearest&&offset<.00069){
            nearest=front;
            vec3 reflectedNormal=normalize(H*(front-sqrt(max(0.,.000686-offset)))-d);
            vec3 tint=tints[i]*(.34+.86*max(0.,reflectedNormal.y));
              refl=mix(refl,tint*(2.2-1.58*onRail),1.-smoothstep(.00058,.00069,offset));
          }
        }
        vec3 radiance=diffuse*(1.-fresnel)*ao+refl*fresnel;
        radiance+=vec3(.043,.047,.045)*pow(1.-ndv,2.4)*(.45+.55*N.y);
        // A white sphere at the edge of the shelf loses its diffuse
        // skylight on the occluded side. Keep the rim reflection intact.
        float horizon=smoothstep(-.57,.50,N.y);
        radiance*=mix(.046,1.,foot)*mix(.68+.32*horizon,1.,max(air,below));
        radiance*=1.-.54*recess-.14*around;
        // Compress just the top of the highlights to keep the seams
        // between the six diffusers on the ivory cue ball.
        vec3 over=max(radiance-.78,vec3(0.));
        radiance=min(radiance,vec3(.78))+.22*(1.-exp(-over/.22));
        gl_FragColor=vec4(radiance,1.);
        #include <colorspace_fragment>
      }`
  })
}
