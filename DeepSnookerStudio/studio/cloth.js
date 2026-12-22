// Dimensions and texture coordinates in metres. The long axis of the cloth is +X.
// All materials are local, repeatable and independent of the room's random stream.
import * as T from './vendor/three.js';
import {pocketContact} from './pockets.js';

// Full-bed, non-repeating pile direction. The fine tile resolves the fibres.
// Pack the finer variations into the same full-bed map. No world-space
// scrolling, per-frame random noise or extra material pass is needed.
function baize(texture,rand){
  const map=texture(1536,768,(c,w,h)=>{
    c.fillStyle='#808080';c.fillRect(0,0,w,h);
    for(const [n,l,r,k] of [[420,530,39,8],[1750,112,6,11],[7000,18,2,12]]){
      for(let i=0;i<n;i++){
        const x=(rand()*1.2-.1)*w,y=rand()*h;
        c.save();c.translate(x,y);c.rotate((rand()-.5)*.13);
        c.scale((.38+rand())*l,(.3+rand())*r);
        const g=c.createRadialGradient(0,0,0,0,0,1);
        const v=rand()<.49?'255,255,255':'0,0,0';
        g.addColorStop(0,'rgba('+v+','+k/100+')');g.addColorStop(1,'rgba('+v+',0)');
        c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore();
      }
    }
    // Pile compressed by replacing a colour or by repeated cueing. These
    // shallow marks are aligned to the real spots, never to screen space.
    for(const [x,y] of [[0,0],[.89225,0],[1.4605,0],[-1.0475,0],[-1.0475,.2964],[-1.0475,-.2964]]){
      for(let i=0;i<55;i++){
        const a=rand()*6.283,d=rand()**1.6*17;
        c.fillStyle=rand()<.6?'#fff2':'#0002';
        c.fillRect((.5+x/3.769)*w+Math.cos(a)*d,(.5+y/1.978)*h+Math.sin(a)*d,1+rand()*2,1);
      }
    }
    // R is the long brush lay. G describes density around 3 mm and B
    // represents slower variations across overlapping passes of the iron.
    // A private seed keeps both original fibre tiles exactly reproducible.
    const image=c.getImageData(0,0,w,h),pixels=image.data;
    const previous=new Float32Array(w),soft=new Float32Array(w);
    let seed=83721;
    for(let y=0;y<h;y++){
      let dense=0,wide=0;
      for(let x=0;x<w;x++){
        seed=Math.imul(seed,1664525)+1013904223>>>0;
        const noise=seed/4294967296-.5;
        dense=dense*.51+noise;
        wide=wide*.94+noise;
        const a=previous[x]=.35*previous[x]+dense;
        const b=soft[x]=.83*soft[x]+wide;
        const i=4*(y*w+x);
        pixels[i+1]=127.5+111*a;
        pixels[i+2]=127.5+22*b
      }
    }
    c.putImageData(image,0,0)
  });
  map.colorSpace=T.NoColorSpace;map.wrapS=map.wrapT=T.ClampToEdgeWrapping;
  return map
}

// Earlier cloth used a dyed bed map, not the lay/height channels of the
// newer fabric. Generate it only for the original pine and meadow looks.
function heritageMaps(texture){
  let seed=43109;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const bed=texture(3072,1536,(c,w,h)=>{
    const g=c.createRadialGradient(.52*w,h*.46,8,.50*w,h*.50,.55*w);
    g.addColorStop(0,'#208952');g.addColorStop(.63,'#137e4a');g.addColorStop(1,'#10673b');
    c.fillStyle=g;c.fillRect(0,0,w,h);
    const b=c.getImageData(0,0,w,h),d=b.data;
    for(let i=0;i<d.length;i+=4){
      const n=(rand()+rand()-1)*6;d[i]+=n;d[i+1]+=n;d[i+2]+=n
    }
    c.putImageData(b,0,0)
  });
  return {bed,nap:nap(texture,rand)}
}

function nap(texture,rand){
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
    // R retains the brushed strands. Pack a short, dense pile into the
    // two spare channels of this tile. The slope and height share the same
    // tufts, including across both seams. Mip filtering averages both.
    const image=c.getImageData(0,0,w,h),pixels=image.data;
    const tips=new Float32Array(w*h);
    for(let i=0;i<tips.length;i++)tips[i]=rand()-.5;
    for(let y=0;y<h;y++){
      const row=y*w,up=((y+h-1)%h)*w,down=((y+1)%h)*w;
      for(let x=0;x<w;x++){
        const i=row+x,l=(x+w-1)%w,r=(x+1)%w;
        const height=tips[i]+.53*(tips[row+l]+tips[row+r])+.34*(tips[up+x]+tips[down+x]);
        const slope=tips[up+x]-tips[down+x]+.46*(tips[row+l]-tips[row+r]);
        pixels[4*i+1]=127.5+131*height;
        pixels[4*i+2]=127.5+111*slope;
      }
    }
    c.putImageData(image,0,0);
  });
  cloth.colorSpace=T.NoColorSpace;
  return cloth
}

function wool(texture){
  let state=7521;
  const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
  // Comb the pile in short, slightly curved tufts. The two channels carry
  // individual fibres and the slower variation in density left by brushing.
  const tile=texture(768,768,(c,w,h)=>{
    const img=c.createImageData(w,h),data=img.data;
    for(let j=0;j<2;j++){
      c.fillStyle='#808080';c.fillRect(0,0,w,h);
      c.lineCap='round';
      for(let n=0;n<(j?11000:110000);n++){
        const x=rand()*w,y=rand()*h,len=j?14+rand()*58:2+rand()*8;
        const dy=(rand()-.5)*len*(j?.13:.82);
        c.lineWidth=j?.9+rand()*3.3:.38+rand()*.97;
        c.strokeStyle=rand()<.5?'#fff5':'#0005';
        const draw=(u,v)=>{
          c.beginPath();c.moveTo(u,v);c.quadraticCurveTo(u+len*.53,v+.4*dy+rand()-.5,u+len,v+dy);c.stroke()
        };
        draw(x,y);
        if(x+len+3>w)draw(x-w,y);
        if(y<8||y>h-8)draw(x,y+(y<8?h:-h))
      }
      const pixels=c.getImageData(0,0,w,h).data;
      for(let i=0;i<data.length;i+=4){
        data[i+j]=pixels[i];data[i+2]=255*rand();data[i+3]=255
      }
    }
    c.putImageData(img,0,0)
  });
  tile.colorSpace=T.NoColorSpace;
  return tile
}

// Bank shadows follow the same rail ends as the mesh. Only one quadrant
// is needed. The texture stores occlusion, never the colour or painted lines.
function occlusion(texture,spec,L,W){
  const ao=texture(2048,1024,(c,w,h)=>{
    c.fillStyle='black';c.fillRect(0,0,w,h);
    c.scale(w/(L+.12),h/(W+.12));
    const long=[...spec.end,...spec.corner.map(([a,d])=>[L-a,d]).reverse()];
    const short=spec.corner.map(([a,d])=>[W-a,d]).reverse();
    c.beginPath();
    for(const [x,d] of long)c.lineTo(x,W+d);
    c.lineTo(L+.15,W+.15);c.lineTo(0,W+.15);c.closePath();
    c.moveTo(L,-.1);
    for(const [z,d] of short)c.lineTo(L+d,z);
    c.lineTo(L+.15,W+.15);c.lineTo(L+.15,-.1);c.closePath();
    c.strokeStyle='#fff';c.fillStyle='#fff';c.lineJoin='round';
    for(let i=28;i>=1;i--){
      // Densely integrate a soft penumbra from the cover towards the bed.
      c.globalAlpha=.105*Math.exp(-i*.096);
      c.lineWidth=.0048*i;c.stroke()
    }
    c.globalAlpha=.67;c.fill();
    c.resetTransform();c.globalAlpha=1;
    c.filter='blur(4px)';c.drawImage(c.canvas,0,0)
  });
  ao.colorSpace=T.NoColorSpace;
  ao.wrapS=ao.wrapT=T.ClampToEdgeWrapping;
  return ao
}

const pile=`
  uniform sampler2D wool,napMap;
  uniform int clothType;
  const int SHORT_PILE=1, EMERALD=2, VIVID=3, PINE=4, MEADOW=5;
  vec3 fibres(vec2 uv, float grazing, float along){
    vec3 hair=texture2D(wool,uv*10.25).rgb-.5;
    vec3 tuft=texture2D(wool,uv*vec2(4.27,6.93)+.413).rgb-.5;
    vec2 comb=texture2D(wool,uv*vec2(.51,1.06)+.32).rg-.5;
    // Most of the grain should be visible at the cue, then resolve
    // into a low-contrast brushed nap across the far end of the bed.
    float footprint=max(length(dFdx(uv)),length(dFdy(uv)));
    float fine=1.-smoothstep(.0018,.009,footprint);
    float fluff=(1.10*hair.r+.37*hair.b+.72*tuft.r+.32*tuft.b)*(.35+.65*fine)
      +.14*tuft.g+.068*comb.g+.062*comb.r;
    float back=grazing*grazing*(.60-.34*along);
    if(clothType>=PINE){
      fluff=(.84*hair.r+.24*hair.b+.62*tuft.r+.18*tuft.b)*(.55+.45*fine)
        +.23*tuft.g+.18*comb.g+.095*comb.r;
      back=grazing*grazing*(.48-.26*along);
    }
    if(clothType==EMERALD){
      vec2 tip=texture2D(napMap,uv*vec2(15.4,18.7)).gb-.5;
      float closeUp=1.-smoothstep(.00019,.00145,footprint);
      float relief=.76*tip.x+(.29+.14*grazing)*tip.y;
      float level=.61*fluff+closeUp*relief;
      float lift=1.+level*inversesqrt(1.+3.7*level*level)+.026*along;
      return vec3(lift)+vec3(.12,.085,.045)*back*(1.+.4*hair.r);
    }
    if(clothType==SHORT_PILE){
      // One texel is about 0.10 mm at the nose. Use the same physical
      // scale for the slate, the rolled cushion and the inside of the jaw.
      vec2 tip=texture2D(napMap,uv*vec2(18.1,21.2)).gb-.5;
      // Keep only the brushed lay when individual tufts fall below a pixel.
      // Soft roll-off keeps the unlit tips from becoming black pinholes.
      float closeUp=1.-smoothstep(.00019,.00145,footprint);
      float relief=1.04*tip.x+(.50+.20*grazing)*tip.y;
      float level=.69*fluff+closeUp*relief;
      float lift=1.+level*inversesqrt(1.+2.75*level*level);
      // A narrow band of fibre ends returns a little of the lamp colour.
      // This light is directional and disappears in the distance with the pile.
      float velvet=closeUp*max(0.,tip.x+tip.y*along-.13);
      float tips=closeUp*max(0.,hair.r+.46*tuft.r+.15*tip.x-.10);
      return vec3(lift+.69*velvet)+vec3(1.48,1.04,.91)*tips
        +vec3(.17,.095,.075)*back*(1.+.5*hair.r+velvet);
    }
    vec3 glint=vec3(.20,.11,.064)*back*(1.+hair.r+.39*tuft.g);
    return vec3(1.+fluff+.039*along)+glint;
  }
`;

// Irradiance from the three ceiling panels. A proxy for each pair of
// diffusers combines the two cosine terms with inverse-square falloff.
// Shared by the cloth and the moving balls so the light stays in the room.
export const bedLight=`
  uniform vec3 diffuserTint;
  float panelLight(vec2 p){
    float cosine2=1./(1.+dot(p,p)/1.785);
    return cosine2*cosine2;
  }
  float lampField(vec2 p){
    vec2 offset=vec2(1.05,0.);
    return .70+.222*(panelLight(p)+panelLight(p-offset)+panelLight(p+offset));
  }
`;
export const mouths=`
  uniform vec3 cornerHole,sideHole;
  float jawShade(vec2 p){
    vec2 q=abs(p),u=q-cornerHole.xy;
    float across=q.x<.7?q.x:abs(u.x-u.y)*.7071;
    return smoothstep(.022,.056,across);
  }
  float lipDistance(vec2 p){
    vec2 q=abs(p);
    return min(length(q-cornerHole.xy)-cornerHole.z,length(q-sideHole.xy)-sideHole.z);
  }
`;
export function openings(spec){
  const hole=side=>{
    const [z,x,r]=spec.pockets.find(p=>side?!p[3]:p[3]);
    return {value:new T.Vector3(Math.abs(x),Math.abs(z),r)}
  };
  return {sideHole:hole(true),cornerHole:hole(false)}
}

export function cloth(texture,spec,L,W){
  let state=43109;
  const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
  const diffuserTint={value:new T.Color()},bedReflection={value:new T.Color()};
  const regular={bed:baize(texture,rand),nap:nap(texture,rand)};
  let heritage;
  const uniforms={diffuserTint,clothType:{value:1},baizeMap:{value:regular.bed},napMap:{value:regular.nap},wool:{value:wool(texture)},bankAO:{value:occlusion(texture,spec,L,W)},
    halfBed:{value:new T.Vector2(L,W)},...openings(spec)};
  const felt=new T.MeshBasicMaterial({name:'Napped cloth'});
  felt.onBeforeCompile=s=>{
    Object.assign(s.uniforms,uniforms);
    s.vertexShader='varying vec3 textile;\n'+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ntextile=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader=pile+mouths+bedLight+`
      uniform sampler2D bankAO,baizeMap;
      uniform vec2 halfBed;
      varying vec3 textile;
      vec3 heritageBed(vec2 metres,vec3 dye,vec3 fibre,float marks,float grazing,float along,float shoulder){
        bool pine=clothType==PINE;
        if(pine)dye*=texture2D(baizeMap,metres/(2.*halfBed+.2)+.5).rgb;
        float brush=texture2D(napMap,metres*vec2(2.91,4.17)+.17).r-.5;
        float sweep=texture2D(napMap,metres*vec2(.051,.212)+.41).r-.5;
        float lint=texture2D(napMap,metres*vec2(6.3,13.1)+vec2(.63,.12)).r-.5;
        vec2 tuft=texture2D(wool,metres*vec2(.83,1.71)+.27).rg-.5;
        float lay=.86-.32*along+.23*tuft.y+.09*sweep;
        float nap=pow(grazing,2.55)*lay;
        float grain=(.28*brush+.20*lint+.09*sweep+.16*tuft.x+.12*tuft.y)*(pine ? .92 : 1.11);
        vec3 pigment=mix(dye,vec3(.70,.75,.61),marks*.76);
        vec3 light=diffuserTint*lampField(metres);
        light*=1.-.08*smoothstep(-.14,-.005,shoulder);
        vec3 woolLight=pigment*(1.+grain)*mix(vec3(1.),fibre,pine ? .82 : 1.);
        vec3 sheen=mix(vec3(.023,.033,.030),dye*.22,.38);
        woolLight+=sheen*nap*(1.+.56*brush+.35*lint+.45*tuft.y);
        return woolLight*light;
      }
      // Filter the ink in screen space without broadening it at long range.
      float ink(float d,float width){
        float aa=max(.000045,.53*fwidth(d));
        return (1.-smoothstep(max(0.,width-aa),width+aa,abs(d)))*min(1.,1.36*width/aa);
      }
      float markings(vec2 p){
        vec2 d=vec2(p.x+halfBed.x-.737,abs(p.y));
        float line=ink(d.x,.00078);
        float arc=ink(length(d)-.2964,.00078)*step(d.x,0.);
        float spot=min(min(length(d),length(d-vec2(0.,.2964))),length(p));
        spot=min(spot,min(length(p-vec2(.5*halfBed.x,0.)),length(p-vec2(halfBed.x-.324,0.))));
        return max(max(line,arc),ink(spot,.00415));
      }
    `+s.fragmentShader.replace('#include <color_fragment>',`
      vec2 pos=textile.xz,edge=abs(pos)-halfBed;
      vec3 eye=normalize(cameraPosition-textile);
      vec3 fibre=fibres(pos,1.-abs(eye.y),eye.x);
      vec2 st=abs(pos)/(halfBed+.12);
      float shade=texture2D(bankAO,vec2(st.x,1.-st.y),1.).r;
      float dist=lipDistance(pos);
      float marks=markings(pos);
      // Preserve the shelf under the nose. Trim only what extends beyond the wood.
      if(dist<0. || edge.x+edge.y>.15 || max(edge.x,edge.y)>.103)discard;
      if(((edge.x>-.085&&edge.y>-.086)||abs(pos.x)<.086)&&max(edge.x,edge.y)>.043)discard;
      float part=smoothstep(0.,.009,dist);
      float under=1.-.74*shade;
      float throat=smoothstep(.0,.076,dist);
      // Fibre catches the strip light on the rounded shelf before
      // folding into shadow. The centre stays brighter than the jaws.
      float rim=1.-smoothstep(.0004,.006,abs(dist-.004));
      float shadow=under*(.68+.32*throat)*(.78+.22*part+.15*rim);
      // The covered foot meets the bed just behind the ball-contact line.
      // Use the straight runs only; bankAO follows the curved openings.
      float shoulder=max(edge.x,edge.y);
      float run=smoothstep(.10,.17,min(abs(pos.x),abs(edge.x-edge.y)));
      // A broad low-contrast penumbra joins the softer woven edge to
      // the contact strip. Let the jaw texture take over at the pockets.
      shadow*=1.-.12*run*exp(30.*min(0.,shoulder));
      shadow*=1.-.66*run*smoothstep(.005,.012,shoulder);
      shadow*=1.-.35*jawShade(pos)*(1.-smoothstep(.0,.042,dist));
      // Leave a narrow crescent of illuminated bed between the two
      // middle jaws. Let it fade before the cloth turns over the slate.
      float shelf=(1.-smoothstep(.016,.060,abs(pos.x)))
        *(1.-smoothstep(.007,.044,dist))*smoothstep(0.,.005,dist);
      shadow*=1.+.96*shelf;
      vec2 metres=vec2(pos.x,-pos.y);
      vec3 dye=diffuseColor.rgb;
      // Light rakes over the fibre ends looking back towards baulk. The
      // apparent hue changes most at a shallow angle across the far bed.
      float grazing=clamp(1.-abs(eye.y),0.,1.);
      if(clothType>=PINE){
        diffuseColor.rgb=heritageBed(metres,dye,fibre,marks,grazing,eye.x,shoulder)*shadow;
      }else{
        vec3 weave=texture2D(baizeMap,metres/(2.*halfBed+.2)+.5).rgb-.5;
        float lay=weave.r;
        vec3 strokes=texture2D(napMap,metres*vec2(2.4,3.2)+.17).rgb-.5;
        float brush=strokes.r;
        vec3 tuft=texture2D(wool,metres*vec2(1.34,1.68)+.27).rgb-.5;
        float footprint=max(length(dFdx(pos)),length(dFdy(pos)));
        float fine=1.-smoothstep(.0012,.006,footprint);
        float grain=(.16*brush+.095*tuft.r+.06*tuft.g+.12*tuft.b)*(.42+.58*fine);
        float nap=pow(grazing,2.65)*(.89-.23*eye.x+.44*lay+.15*tuft.g);
        // One diffuse field, shared by all dyes. Panel falloff and
        // edge occlusion remain fixed even when the camera is reversed.
        float edgeFade=smoothstep(.42,1.07,length(pos/halfBed*vec2(.74,.61)));
        float illumination=lampField(pos);
        vec3 light=diffuserTint*illumination*(1.-.173*edgeFade);
        light*=1.-.061*smoothstep(-.16,-.005,shoulder);
        bool fineWool=clothType==SHORT_PILE;
        if(clothType==EMERALD){
          light*=1.-.16*edgeFade-.18*smoothstep(-.22,.0,shoulder);
          shadow*=1.-.54*(1.-smoothstep(.0,.20,dist));
          grain*=.72;
        }else if(fineWool){
          // At a pocket both adjacent cushions screen the overhead panels.
          // Fade the fill over the shelf, keeping the inside lip in shadow.
          float recess=1.-smoothstep(.0,.20,dist);
          // The raised fibres scatter towards a low eye. The apparent
          // brightness depends on the nap direction as well as the light
          // path from the overhead diffusers. Keep their peaks off the nose.
          float rake=grazing*grazing*(.80-.38*eye.x);
          light*=.73+.925*(illumination-.70)+.054*rake;
          light*=1.-.065*edgeFade-.098*smoothstep(-.18,.0,shoulder);
          shadow*=1.-.61*recess;
          // At the player's eye height a pixel covers several hundred tips.
          // Carry the aggregate slope and density at that scale instead of
          // amplifying a subpixel noise texture. Crossfade on the bed itself.
          float bundles=smoothstep(.00021,.0012,footprint)*(1.-smoothstep(.004,.016,footprint));
          float combed=.35*strokes.g+.25*strokes.b*eye.x+.23*brush+.19*tuft.r;
          float tufts=weave.g*(.18+.097*rake+.087*bundles)+weave.b*(.072+.030*rake);
          grain=.72*grain+tufts+bundles*combed;
          lay*=.62;
          nap*=.79+.41*weave.b;
          // Small neutral highlights in the dyed wool. The footprint of
          // the light stays put as the viewer orbits the table.
          float facing=dot(eye,normalize(vec3(pos.x,1.33,pos.y)));
          float scatter=smoothstep(.58,1.,facing);
          dye+=vec3(.003,.005,.003)*scatter*(1.+.66*weave.g);
          dye*=.973+.043*eye.x*grazing;
        }
        float density=1.+grain+lay*(.22+.31*grazing);
        vec3 woolLight=dye*density*(clothType==VIVID ? mix(vec3(1.),fibre,.89) : fibre);
        // An unpigmented surface return sits on top of the dyed fibres.
        // Keep white marks bedded in the wool instead of floating over it.
        vec3 sheen=fineWool ? vec3(.004,.014,.006)+dye*.035 : vec3(.043,.037,.032)+dye*.094;
        if(clothType==EMERALD)sheen=vec3(.005,.012,.005)+dye*.039;
        if(clothType==VIVID)sheen=vec3(.022,.025,.013)+dye*.061;
        woolLight+=sheen*nap*(1.+.54*brush+.56*tuft.r+.61*tuft.b+.32*lay);
        float inkLoad=fineWool ? .45+.13*weave.g+.09*brush : .71;
        woolLight=mix(woolLight,vec3(.68,.74,.56)*density*fibre,marks*inkLoad);
        diffuseColor.rgb=woolLight*light*shadow;
      }
    `)
  };
  // The same ball positions supply the specular reflections and the contact
  // shadows on the fabric. The probe is rendered with no moving balls.
  const receivers={diffuserTint,bedReflection,bankAO:uniforms.bankAO,halfBed:uniforms.halfBed,
    centers:{value:Array.from({length:22},()=>new T.Vector3())},count:{value:0}};
  const bank=new T.MeshStandardMaterial({name:'Covered cushion',roughness:.93,side:T.DoubleSide});
  const facing=new T.MeshStandardMaterial({name:'Slate turn',roughness:.98,side:T.DoubleSide,color:0x195936});
  function cover(mat,previous){
    const turn=mat===facing;
    mat.customProgramCacheKey=()=>turn?'cloth-edge':'cloth-rail';
    mat.onBeforeCompile=s=>{
      previous(s);
      Object.assign(s.uniforms,uniforms);
      Object.assign(s.uniforms,{centers:receivers.centers,count:receivers.count});
      s.vertexShader='varying vec2 cutUv;\n'+s.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\ncutUv=uv;');
      s.fragmentShader=pile+mouths+bedLight+'varying vec2 cutUv;\n'+
        pocketContact+
        s.fragmentShader.replace('#include <opaque_fragment>',`
        vec3 eyeDir=normalize(cameraPosition-roomPoint);
        vec3 normalW=inverseTransformDirection(normal,viewMatrix);
        float grazing=clamp(1.-abs(dot(normalW,eyeDir)),0.,1.);
        float depth=lipDistance(roomPoint.xz);
        float tip=smoothstep(-.021,.042,depth);
        float height=roomPoint.y;
        float bounce=smoothstep(-.003,.04,height);
        vec3 nap=fibres(cutUv,grazing,eyeDir.x);
        outgoingLight=mix(outgoingLight,diffuseColor.rgb,.20);
        outgoingLight*=nap*(.51+.51*bounce)*(.77+.23*tip);
        outgoingLight+=diffuseColor.rgb*(.054+.106*grazing)*bounce;
        float occluded=localShade(roomPoint,normalW);
        outgoingLight*=occluded*diffuserTint*(.31+.69*lampField(roomPoint.xz));
        bool fineWool=clothType==SHORT_PILE;
        if(fineWool||clothType==EMERALD){
          float top=smoothstep(-.22,1.,normalW.y);
          float exposure=smoothstep(.0,.118,depth);
          outgoingLight*=fineWool ? (.24+.74*top)*(.34+.66*exposure) : (.48+.45*top)*(.42+.58*exposure);
        }
        ${turn?`
          float edgeLight=smoothstep(-.035,.0008,height);
          outgoingLight*=.15+1.36*edgeLight;
          outgoingLight+=diffuseColor.rgb*(.037+.27*edgeLight)*nap;
          float folded=texture2D(napMap,cutUv*vec2(2.7,.37)).r-.5;
          outgoingLight*=.84+.23*folded+.18*max(0.,normalW.y);
          outgoingLight*=1.-.83*jawShade(roomPoint.xz);
          // Avoid a uniformly bright outline around the side pockets.
          // A little green spill remains on the vertical cloth return.
          if(abs(roomPoint.x)<.14){
            float roll=smoothstep(-.025,.0,height);
            outgoingLight*=.36+.45*roll;
            outgoingLight+=diffuseColor.rgb*nap*roll*occluded*(.30-.22*max(0.,normalW.y));
          }
        `:`
          float recess=1.-smoothstep(-.032,.008,depth);
          float toe=1.-smoothstep(-.015,.028,height);
          outgoingLight*=1.-.65*recess*toe;
          outgoingLight*=1.-.31*recess*(1.-smoothstep(.01,.046,height));
          outgoingLight*=.16+.84*smoothstep(-.035,.003,height);
          // Metric distance around the section. The top lies between
          // the roll of the nose and the joint under the woodwork.
          float crown=smoothstep(.39,.97,normalW.y);
          float nose=1.-smoothstep(.0,.0036,abs(cutUv.y-.0058));
          float crease=smoothstep(.039,.049,cutUv.y);
          float floorLight=smoothstep(-.001,.008,height);
          vec3 grain=texture2D(napMap,cutUv*vec2(4.11,7.2)).rgb-.5;
          float lint=grain.r;
          float rim=.066+.112*crown+.114*nose;
          if(fineWool){
            // A pressed fold picks up a very thin light at the tangent.
            // The lower face is lit mostly by spill off the playing bed.
            float roll=smoothstep(.09,.85,normalW.y);
            float pileEdge=pow(grazing,3.)*smoothstep(.022,.038,height);
            lint+=.48*grain.g+.55*grain.b*normalW.y;
            rim=(.016+.14*crown+.12*nose*roll+.14*pileEdge)*occluded;
            outgoingLight*=.75+.25*roll;
          }
          outgoingLight+=diffuseColor.rgb*nap*rim*(.64+.36*tip)*bounce;
          outgoingLight*=(1.-.37*crease)*(.31+.69*floorLight)*(1.+.32*lint);
          // Light from the bed reaches the vertical roll at the two
          // middle jaws. Keep the cloth fold under the nose in shadow.
          if(abs(roomPoint.x)<.14){
            float end=1.-smoothstep(.055,.14,abs(roomPoint.x));
            float fall=smoothstep(-.006,.027,height)*(1.-crown);
            outgoingLight+=diffuseColor.rgb*nap*occluded*end*fall*(.21+.09*nose+.19*lint);
          }
        `}
        #include <opaque_fragment>
      `)
    }
  }
  // The look is independent of both the timber and the physical speed preset.
  function select(name,venue='club'){
    // Nearly neutral match lighting, a slightly warmer club and hall.
    diffuserTint.value.setRGB(...(venue==='theatre'?[.964,1.,1.055]:venue==='hall'?[1.055,.993,.907]:[1.026,1.,.966]));
    // Base, cushion nose, folded cloth, reflected dye, pile shader.
    const [base,nose,fold,bounce,kind=0]=({
      classic:[0x047914,0x097617,0x08460b,0x0b8118,1],
      tournament:[0x009a59,0x009657,0x004529,0x00a95b,1],
      emerald:[0x0b810e,0x0e7210,0x08460b,0x0b770d,2],
      vivid:[0x0d9517,0x0d8720,0x0e6022,0x158f20,3],
      pine:[0xffffff,0x1e7c4a,0x16643e,0x218951,4],
      meadow:[0x2b8749,0x277a41,0x195936,0x2b8749,5],
      brushed:[0x148b3a,0x167c34,0x105731,0x168837],
      teal:[0x236c79,0x20586a,0x173d4d,0x236c79]
    })[name];
    bedReflection.value.setHex(bounce);
    const maps=kind>=4?(heritage??=heritageMaps(texture)):regular;
    uniforms.baizeMap.value=maps.bed;uniforms.napMap.value=maps.nap;
    uniforms.clothType.value=kind;
    felt.color.setHex(base);bank.color.setHex(nose);facing.color.setHex(fold)
  }
  select('classic');
  return {felt,bank,facing,cover,receivers,select}
}

// The footprints of three broad panels spread away from the light at the
// rail. Only the local disk is drawn. Neither the net nor the air is a receiver.
export function ballShadow(spec,radius){
  return new T.ShaderMaterial({
    name:'Bed contact',transparent:true,depthWrite:false,
    uniforms:{...openings(spec),lift:{value:0},ballRadius:{value:radius}},
    vertexShader:`
      varying vec2 local,centre;
      void main(){
        vec4 p=modelMatrix*vec4(position,1.);
        centre=modelMatrix[3].xz;
        local=p.xz-centre;
        gl_Position=projectionMatrix*viewMatrix*p;
      }
    `,
    fragmentShader:mouths+`
      uniform float lift,ballRadius;
      varying vec2 local,centre;
      float panel(vec2 offset,vec2 width){
        vec2 q=offset/width;
        return 1.-smoothstep(.54,1.37,length(q));
      }
      void main(){
        if(lipDistance(centre+local)<0.)discard;
        // Three panels cast a wider penumbra along the length of the
        // table. Their projections move outwards towards the cushions.
        float airborne=smoothstep(0.,.045,lift);
        float h=lift+ballRadius;
        float scale=h/max(.82,1.336-h);
        vec2 shift=centre*mix(.44,.64,airborne)*scale;
        vec2 width=ballRadius*vec2(1.02,.94)+lift*vec2(.55,.44);
        vec2 offset=local-shift;
        vec2 span=vec2(mix(.65,.81,airborne)*scale,0.);
        float bias=clamp(centre.x*.14,-.22,.22);
        float area=.40*panel(offset,width)+(.30-bias)*panel(offset-span,width)+(.30+bias)*panel(offset+span,width);
        vec2 fillQ=(local-shift*.48)/(width*vec2(1.50,1.28));
        float fill=exp(-dot(fillQ,fillQ));
        // The dense part is attached to the point directly below the
        // sphere, not to any of the displaced light projections. Scale it
        // with the actual mesh radius and release it as the ball lifts.
        vec2 q=local/ballRadius;
        float d2=dot(q,q);
        float contact=exp(-d2*(.24+.87*d2));
        float ambient=1.-.96*contact/(1.+218.*lift);
        float transmitted=(1.-.86*area/(1.+18.*lift))*(1.-.23*fill/(1.+24.*lift));
        float footprint=1.-smoothstep(1.62*ballRadius+lift,2.32*ballRadius+lift,length(local));
        gl_FragColor=vec4(.00028,.0013,.00082,(1.-ambient*transmitted)*footprint*(1.-smoothstep(.11,.24,lift)));
        #include <colorspace_fragment>
      }
    `
  })
}

// Evaluate the penumbra along the shaft. A raised butt must not erase the
// shadow underneath the tip. The same pocket cutouts mask both receivers.
export function cueShadow(spec,L,W){
  return new T.ShaderMaterial({
    name:'Cue over bed',transparent:true,depthWrite:false,
    uniforms:{...openings(spec),halfBed:{value:new T.Vector2(L,W)},tipHeight:{value:0},slope:{value:0}},
    vertexShader:`
      varying vec2 local,bed;
      void main(){
        vec4 p=modelMatrix*vec4(position,1.);
        local=vec2(position.x*.24,.725-position.z*1.64);
        bed=p.xz;
        gl_Position=projectionMatrix*viewMatrix*p;
      }
    `,
    fragmentShader:mouths+`
      uniform vec2 halfBed;
      uniform float tipHeight,slope;
      varying vec2 local,bed;
      void main(){
        if(any(greaterThan(abs(bed),halfBed))||lipDistance(bed)<0.)discard;
        float d=local.y;
        float h=max(.003,tipHeight+slope*max(d,0.));
        float width=min(.06,.005+.006*d+h*.34);
        float x=local.x/width;
        float ends=smoothstep(-width,width,d)*(1.-smoothstep(1.45-width,1.45+width,d));
        float shade=(.29*exp(-x*x)+.12*exp(-.31*x*x))*ends/(1.+13.*h);
        shade*=1.-smoothstep(.09,.12,abs(local.x));
        gl_FragColor=vec4(.001,.005,.003,shade*(1.-smoothstep(.11,.30,h)));
        #include <colorspace_fragment>
      }
    `
  })
}
