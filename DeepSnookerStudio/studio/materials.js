// Materials viewed from the actual tabletop. World axes are X along the long rail, Y up.
import * as T from './vendor/three.js';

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
