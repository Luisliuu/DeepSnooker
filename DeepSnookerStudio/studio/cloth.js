// Dimensions and texture coordinates in metres. The long axis of the cloth is +X.
// All materials are local, repeatable and independent of the room's random stream.
import * as T from './vendor/three.js';
import {pocketContact} from './pockets.js';

function baize(texture,rand){
  return texture(3072,1536,(c,w,h)=>{
    const g=c.createRadialGradient(.52*w,h*.46,8,.50*w,h*.50,.55*w);
    g.addColorStop(0,'#208952');g.addColorStop(.63,'#137e4a');g.addColorStop(1,'#10673b');
    c.fillStyle=g;c.fillRect(0,0,w,h);
    const b=c.getImageData(0,0,w,h),d=b.data;
    for(let i=0;i<d.length;i+=4){
      const n=(rand()+rand()-1)*6;d[i]+=n;d[i+1]+=n;d[i+2]+=n
    }
    c.putImageData(b,0,0);
  })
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
  uniform sampler2D wool;
  vec3 fibres(vec2 uv, float grazing, float along){
    vec3 hair=texture2D(wool,uv*10.25).rgb-.5;
    vec3 tuft=texture2D(wool,uv*vec2(4.27,6.93)+.413).rgb-.5;
    vec2 comb=texture2D(wool,uv*vec2(.51,1.06)+.32).rg-.5;
    // Most of the grain should be visible at the cue, then resolve
    // into a low-contrast brushed nap across the far end of the bed.
    float footprint=max(length(dFdx(uv)),length(dFdy(uv)));
    float fine=1.-smoothstep(.0018,.009,footprint);
    float fluff=(.84*hair.r+.24*hair.b+.62*tuft.r+.18*tuft.b)*(.55+.45*fine)
      +.23*tuft.g+.18*comb.g+.095*comb.r;
    float back=grazing*grazing*(.48-.26*along);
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
  const uniforms={diffuserTint,classic:{value:true},baizeMap:{value:baize(texture,rand)},napMap:{value:nap(texture,rand)},wool:{value:wool(texture)},bankAO:{value:occlusion(texture,spec,L,W)},
    halfBed:{value:new T.Vector2(L,W)},...openings(spec)};
  const felt=new T.MeshBasicMaterial({name:'Napped cloth'});
  felt.onBeforeCompile=s=>{
    Object.assign(s.uniforms,uniforms);
    s.vertexShader='varying vec3 textile;\n'+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ntextile=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader=pile+mouths+bedLight+`
      uniform sampler2D bankAO,baizeMap,napMap;
      uniform bool classic;
      uniform vec2 halfBed;
      varying vec3 textile;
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
      vec2 metres=vec2(pos.x,-pos.y);
      vec3 dye=diffuseColor.rgb;
      if(classic)dye*=texture2D(baizeMap,metres/(2.*halfBed+.2)+.5).rgb;
      // Brushing aligns the wool along the length of the bed. In grazing
      // light the pile catches a paler, less saturated return against the nap.
      float grazing=clamp(1.-abs(eye.y),0.,1.);
      float brush=texture2D(napMap,metres*vec2(2.91,4.17)+.17).r-.5;
      float sweep=texture2D(napMap,metres*vec2(.051,.212)+.41).r-.5;
      float lint=texture2D(napMap,metres*vec2(6.3,13.1)+vec2(.63,.12)).r-.5;
      vec2 tuft=texture2D(wool,metres*vec2(.83,1.71)+.27).rg-.5;
      float lay=.86-.32*eye.x+.23*tuft.y+.09*sweep;
      float nap=pow(grazing,2.55)*lay;
      float grain=(.28*brush+.20*lint+.09*sweep+.16*tuft.x+.12*tuft.y)*(classic ? .92 : 1.11);
      vec3 pigment=mix(dye,vec3(.70,.75,.61),marks*.76);
      vec3 light=diffuserTint*lampField(pos);
      light*=1.-.08*smoothstep(-.14,-.005,shoulder);
      vec3 woolLight=pigment*(1.+grain)*mix(vec3(1.),fibre,classic ? .82 : 1.);
      vec3 sheen=mix(vec3(.023,.033,.030),dye*.22,.38);
      woolLight+=sheen*nap*(1.+.56*brush+.35*lint+.45*tuft.y);
      diffuseColor.rgb=woolLight*light*shadow;
    `)
  };
  // The same ball positions supply the specular reflections and the contact
  // shadows on the fabric. The probe is rendered with no moving balls.
  const receivers={diffuserTint,bedReflection,centers:{value:Array.from({length:22},()=>new T.Vector3())},count:{value:0}};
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
      s.fragmentShader=pile+mouths+bedLight+'uniform sampler2D napMap; varying vec2 cutUv;\n'+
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
        outgoingLight*=localShade(roomPoint,normalW)*diffuserTint*(.31+.69*lampField(roomPoint.xz));
        ${turn?`
          float edgeLight=smoothstep(-.035,.0008,height);
          outgoingLight*=.15+1.36*edgeLight;
          outgoingLight+=diffuseColor.rgb*(.037+.27*edgeLight)*nap;
          float folded=texture2D(napMap,cutUv*vec2(2.7,.37)).r-.5;
          outgoingLight*=.84+.23*folded+.18*max(0.,normalW.y);
          outgoingLight*=1.-.83*jawShade(roomPoint.xz);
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
          float lint=texture2D(napMap,cutUv*vec2(4.11,7.2)).r-.5;
          outgoingLight+=diffuseColor.rgb*nap*(.066+.112*crown+.114*nose)*(.64+.36*tip)*bounce;
          outgoingLight*=(1.-.37*crease)*(.31+.69*floorLight)*(1.+.32*lint);
        `}
        #include <opaque_fragment>
      `)
    }
  }
  // The look is independent of both the timber and the physical speed preset.
  function select(name,venue='club'){
    // Nearly neutral match lighting, a slightly warmer club and hall.
    diffuserTint.value.setRGB(...(venue==='theatre'?[.964,1.,1.055]:venue==='hall'?[1.055,.993,.907]:[1.026,1.,.966]));
    const [base,nose,fold,bounce]=({
      classic:[0xffffff,0x1e7c4a,0x16643e,0x218951],
      brushed:[0x2b8749,0x277a41,0x195936,0x2b8749],
      teal:[0x236c79,0x20586a,0x173d4d,0x236c79]
    })[name];
    bedReflection.value.setHex(bounce);
    uniforms.classic.value=name==='classic';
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
        return exp(-dot(q,q));
      }
      void main(){
        if(lipDistance(centre+local)<0.)discard;
        // Three panels cast a wider penumbra along the length of the
        // table. Their projections move outwards towards the cushions.
        float airborne=smoothstep(0.,.045,lift);
        float h=lift+ballRadius;
        float scale=h/max(.82,1.336-h);
        vec2 shift=centre*mix(.22,.52,airborne)*scale;
        vec2 width=ballRadius*vec2(.83,.76)+lift*vec2(.55,.44);
        vec2 offset=local-shift;
        vec2 span=vec2(mix(.53,.81,airborne)*scale,0.);
        float area=.38*panel(offset,width)+.31*(panel(offset-span,width)+panel(offset+span,width));
        float fill=panel(local-shift*.48,width*vec2(1.52,1.38));
        // The dense part is attached to the point directly below the
        // sphere, not to any of the displaced light projections. Scale it
        // with the actual mesh radius and release it as the ball lifts.
        vec2 q=local/ballRadius;
        float d2=dot(q,q);
        float contact=exp(-d2*(.34+.80*d2));
        float ambient=1.-.96*contact/(1.+218.*lift);
        float transmitted=(1.-.82*area/(1.+18.*lift))*(1.-.235*fill/(1.+24.*lift));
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
