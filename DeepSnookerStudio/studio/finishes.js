// Procedural figured wood, lacquer and hide. No external image downloads.
// All three finishes share collision geometry and change only the visible table.
import * as T from './vendor/three.js';

const looks={
  walnut:    [0x48241a,0x39211a,0x512b1e,0x966444,0xcda57f,0x875434,0xede9dc,.235],
  mahogany:  [0x69221d,0x481d1b,0x672620,0x974528,0xcaa075,0x804929,0xeee6d4,.22],
  graphite:  [0x262327,0x252422,0x383532,0x56483c,0xb2997d,0x694631,0xe3e2d7,.33]
};
export function finishes(texture,random){
  // A 1.6 m board. The growth rings move together, while rays cross the
  // grain and pores are aligned with the fibres. Channels store height,
  // grain density and the broad specular variation of the veneer.
  const burl=texture(2048,384,(c,w,h)=>{
    const image=c.createImageData(w,h),p=image.data;
    const rings=Float32Array.from({length:1024},()=>random());
    const seq=n=>{
      const a=Math.floor(n),f=n-a;
      return rings[a&1023]*(1-f)+rings[a+1&1023]*f
    };
    for(let x=0;x<w;x++){
      const u=2*Math.PI*x/w;
      const meander=.63*Math.sin(u)+.31*Math.sin(2*u)+.14*Math.sin(5*u)+.08*Math.cos(11*u);
      const ripples=.088*Math.sin(17*u+meander)+.032*Math.sin(21*u);
      const crotch=45*Math.exp(-((x-1220)**2)/156000);
      for(let y=0;y<h;y++){
        const n=4*(x+y*w);
        const t=y+7*Math.sin(u*3+y*.011)+8*meander+crotch*Math.sin(y*.008+2.06)+ripples;
        const ring=(.45+.55*Math.sin(t*.365+.57*Math.sin(t*.147)))**5;
        const rays=Math.sin(18*u+meander*2+t*.017)*.05+Math.sin(9*u+t*.041)*.045;
        const pore=seq(1.32*t)+random()*.11;
        p[n]=120+51*ring+44*pore;
        p[n+1]=151+59*rays-26*ring+27*(seq(t*.05)-.5)+23*(pore-.51);
        p[n+2]=125+42*rays+31*(seq(t*.19)-.5);p[n+3]=255
      }
    }
    c.putImageData(image,0,0);
    for(let j=0;j<6000;j++){
      c.fillStyle='rgba(42,48,32,'+(.024+.21*random())+')';
      c.fillRect(random()*w,random()*h,1+random()*12,random()*.74+.16)
    }
  });burl.colorSpace=T.NoColorSpace;
  function timber(grainEnd=false,vertical=false){
    const q=new T.MeshPhysicalMaterial({color:0xffffff,roughness:.34,clearcoat:.33,
      clearcoatRoughness:.29,map:burl,bumpMap:burl,bumpScale:.000035});
    q.userData={timber:true,grainEnd,vertical};return q
  }
  function finishShader(mat){
    const previous=mat.onBeforeCompile;
    const {grainEnd,vertical}=mat.userData;
    mat.customProgramCacheKey=()=>['wood',grainEnd,vertical].join('-');
    mat.onBeforeCompile=s=>{
      previous(s);
      s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
        vec2 uvWood=${vertical?'vMapUv.yx':grainEnd?'vMapUv.yx':'vMapUv'};
        vec3 board=texture2D(map,uvWood).rgb;
        float streak=texture2D(map,uvWood*vec2(1.72,3.82)+.48).g;
        float catseye=pow(abs(dot(normalize(vViewPosition),vec3(0.,1.,0.))),1.7);
        diffuseColor.rgb*=.85+2.31*(board.g-.52)+.65*(board.b-.5)+.2*catseye+.57*(streak-.52);
      `).replace('#include <opaque_fragment>',`
        vec3 v=normalize(roomPoint-cameraPosition);
        vec3 n=inverseTransformDirection(normal,viewMatrix);
        vec3 ray=reflect(v,n);
        vec2 reflection=roomPoint.xz+ray.xz*((1.34-roomPoint.y)/max(ray.y,.001));
        vec2 lampEdge=abs(reflection)-vec2(1.494,.44);
        float soft=1.-smoothstep(-.044,.137,max(lampEdge.x,lampEdge.y));
        float rim=.016+.20*pow(1.-abs(dot(n,v)),4.);
        float rect=soft*step(.08,ray.y)*smoothstep(-.09,.028,roomPoint.y);
        outgoingLight+=vec3(1.,.89,.76)*rect*rim*.62*(.7+.42*board.b);
        float panels=1.-smoothstep(.39,.56,min(abs(reflection.x),abs(abs(reflection.x)-1.05)));
        float seam=smoothstep(.002,.046,abs(reflection.y));
        outgoingLight+=vec3(1.,.94,.82)*rect*rim*panels*(.24+.73*seam);
        float bead=pow(max(0.,dot(ray,normalize(vec3(-.42,.58,.70)))),36.);
        outgoingLight+=vec3(.088,.062,.042)*bead;
        float glancing=pow(1.-abs(dot(n,v)),3.);
        vec3 shell=vec3(.158,.127,.105)*(.22+.78*max(0.,ray.y));
        outgoingLight+=shell*glancing*.51*smoothstep(-.04,.038,roomPoint.y);
        // The rubbed ends alongside the middle irons scatter the strip
        // reflection. Retain the veneer under an overhead highlight.
        float endGrain=(1.-smoothstep(.061,.23,abs(roomPoint.x)))*smoothstep(.03,.042,roomPoint.y);
        float specular=max(0.,outgoingLight.g-.056);
        outgoingLight/=1.+endGrain*specular*4.2;
        // The recessed timber bearer alongside a middle pocket is seen
        // through the hanging net at table level. Its outer face stays lit.
        float lining=(1.-smoothstep(.075,.112,abs(roomPoint.x)))
          *(1.-smoothstep(.012,.035,roomPoint.y))
          *(1.-smoothstep(.136,.155,abs(roomPoint.z)-.889));
        outgoingLight*=1.-.95*lining;
        #include <opaque_fragment>
      `)
    }
  }
  function palette(m){
    const [wood,end,skirt,inset,hide,welt,twine]=m;
    return name=>{
      const swatch=looks[name]||looks.walnut;
      m.forEach((mat,i)=>mat.color.setHex(swatch[i]));
      for(const mat of [wood,end,skirt,inset])mat.clearcoatRoughness=swatch[m.length];
      hide.roughness=.56;welt.roughness=.49;twine.roughness=.89
    }
  }
  return {timber,finishShader,palette}
}
