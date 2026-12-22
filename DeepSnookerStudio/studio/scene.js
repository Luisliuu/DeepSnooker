import {porcelain,reflectionField} from './materials.js';
import {cueColour} from './resin.js';
import {cloths} from './catalogue.js';
import {collection} from './returns.js';
import {ballShadow,cueShadow} from './cloth.js';
import {cueRack} from './cues.js';
import * as T from './vendor/three.js';
import {openBridge} from './hand.js';
import {apexDepth} from './rig.js';
import {build,texture,L,W,R,V} from './interior.js';

const rad=Math.PI/180,clamp=T.MathUtils.clamp;
const world=(p,y=R)=>V(p[1]-L,y+(p[2]||0),p[0]-W);
const colors={pink:'#ff87ad',blue:'#1855be',red:'#e3101c',black:'#141514',yellow:'#ffd413',brown:'#9a451c',green:'#008647'};
// Orbit distance is stored as the framing equivalent at 37 degrees.
function showsHand(view){
  if(view.camera==='orbit')return view.distance<1.25&&view.pitch<68;
  return ['cue','close','bridge','side'].includes(view.camera)
}
const Y=V(0,1,0);
export function positions(r,ms){
  let l=0,h=r.ticks.length-1;
  while(h-l>1){const m=(h+l)>>1;if(r.ticks[m]<=ms)l=m;else h=m}
  const f=clamp((ms-r.ticks[l])/(r.ticks[h]-r.ticks[l]||1),0,1),b={...r.start};
  for(const [k,a] of Object.entries(r.paths))b[k]=a[l].map((v,i)=>v+(a[h][i]-v)*f);
  for(const e of r.events)if(e.ms<=ms&&(e.kind==='pot'||e.kind==='out'))delete b[e.ball];
  return {b,l,f}
}
const rotations=new WeakMap();
export function orientation(r,k,i,f){
  const a=r.omega?.[k];if(!a)return new T.Quaternion();
  if(!rotations.has(r))rotations.set(r,{});
  const cache=rotations.get(r);
  if(!cache[k]){
    const seq=[new T.Quaternion()],steps=[];
    for(let j=1;j<r.ticks.length;j++){
      const v=a[j-1],axis=V(v[1],v[2],v[0]),angle=axis.length()*(r.ticks[j]-r.ticks[j-1])/1000;
      axis.normalize();steps.push({axis,angle});
      seq.push(new T.Quaternion().setFromAxisAngle(axis,angle).multiply(seq[j-1]).normalize())
    }
    cache[k]={seq,steps}
  }
  const {seq,steps}=cache[k],step=steps[i];
  return step?new T.Quaternion().setFromAxisAngle(step.axis,step.angle*f).multiply(seq[i]):seq[i]
}
// Draw the readout in the WebGL frame. PNG and MP4 see exactly the same numbers.
function readout(renderer){
  const hud=new T.Scene(),lens=new T.OrthographicCamera(-1,1,1,-1,0,2);
  const map=texture(1440,168,()=>{}),c=map.image.getContext('2d');
  const strip=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map,transparent:true,depthTest:false,depthWrite:false}));
  hud.add(strip);
  return (clip,time,pose,w,h,film)=>{
    const p=pose.b.cue;
    if(!p)return;
    // Report the most recent physics sample. Never blend pre/post-impact velocities.
    const i=pose.l+Number(pose.f>=1);
    const v=clip.cue_velocity?.[i],omega=clip.omega?.cue?.[i]||[0,0,0];
    if(!v)return;
    const fields=[['时间', (time*.001).toFixed(3),'s'],['母球速度',Math.hypot(...v).toFixed(2),'m/s'],
      ['总转速',(Math.hypot(...omega)/(2*Math.PI)).toFixed(1),'转/秒'],['离台高度',Math.max(0,(p[2]||0)*1000).toFixed(1),'mm']];
    c.clearRect(0,0,1440,168);c.fillStyle='rgba(12,22,21,.84)';
    c.beginPath();c.roundRect(0,0,1440,168,21);c.fill();
    fields.forEach(([name,value,unit],i)=>{
      const x=44+352*i;
      c.fillStyle='#e5c28d';c.font='32px "Microsoft YaHei", sans-serif';c.fillText(name,x,56);
      c.fillStyle='#ffffff';c.font='bold 56px Consolas, monospace';c.fillText(value,x,128);
      const width=c.measureText(value).width;
      c.fillStyle='#dadfda';c.font='32px "Microsoft YaHei", sans-serif';c.fillText(unit,x+width+17,126)
    });
    map.needsUpdate=true;
    const width=Math.min(.93,Math.max(.4,525/(w/(film?1:devicePixelRatio))));
    const height=width*168/1440*w/h;
    strip.scale.set(width*2,height*2,1);
    strip.position.set(-.934+width,-1+height+(film?.105:Math.min(.56,142/renderer.domElement.clientHeight)),-1);
    renderer.autoClear=false;renderer.render(hud,lens);renderer.autoClear=true
  }
}
// Depth-of-field for close-ups and venue backgrounds. The radius depends on the
// actual depth buffer. The stitch line and the ball stay on a broad plane
// of focus, while distant seats and the far rail fall out of focus.
function cameraLens(renderer,spec){
  let target;
  const plane=new T.Scene(),lens=new T.OrthographicCamera(-1,1,1,-1,0,2);
  const uniforms={image:{value:null},depth:{value:null},aspect:{value:1},toWorld:{value:new T.Matrix4()},
    farFocus:{value:0},focus:{value:0},nearClip:{value:0},farClip:{value:0},aperture:{value:0}};
  const blur=new T.ShaderMaterial({uniforms,depthWrite:false,depthTest:false,
    vertexShader:`
      varying vec2 at;
      void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader:`
      varying vec2 at;
      uniform sampler2D image,depth;
      uniform mat4 toWorld;
      uniform float aspect,focus,farFocus,nearClip,farClip,aperture;
      float distanceAt(vec2 p){
        float z=texture2D(depth,p).x;
        return nearClip*farClip/(farClip-z*(farClip-nearClip));
      }
      void main(){
        float d=distanceAt(at);
        // The pocket target sits one radius above the bed. Keep both
        // the front of the ball and the fibres underneath it in focus.
        float macro=1.-smoothstep(.28,.69,focus);
        float defocus=max(0.,abs(d-focus-.003*macro)-mix(.050,.031,macro));
        float radius=aperture*min(.008,.024*defocus/d);
        // At the side of a wide view a front-row face can be closer to
        // the camera than the black. Resolve the horseshoe in world space.
        if(farFocus<0.){
          vec4 q=toWorld*vec4(at*2.-1.,texture2D(depth,at).r*2.-1.,1.);
          vec3 p=q.xyz/q.w;
          float bank=length(max(vec2(-p.x-2.96,abs(p.z)-1.49),vec2(0.)));
          float stands=smoothstep(2.02,2.64,bank)*smoothstep(-.09,.36,p.y);
          float wings=smoothstep(3.45,6.3,p.x);
          radius=max(radius,max(.0069*stands,.0029*wings));
        }else if(farFocus>0.)radius=max(radius,.0031*smoothstep(farFocus,farFocus+5.5,d));
        vec3 result=texture2D(image,at).rgb;
        if(radius>.00025){
          vec2 delta=vec2(1./aspect,1.)*radius;
          vec2 ray=vec2(1.,0.);
          float total=1.;
          for(int i=0;i<18;i++){
            ray=mat2(-.73737,.67549,-.67549,-.73737)*ray;
            vec2 q=at+delta*ray*sqrt((float(i)+.5)/18.);
            // A distant surface must not drag the sharp foreground into it.
            float weight=smoothstep(-.060,-.009,distanceAt(q)-d);
            result+=texture2D(image,q).rgb*weight;total+=weight;
          }
          result/=total;
        }
        gl_FragColor=vec4(result,1.);
        #include <colorspace_fragment>
      }
    `
  });
  plane.add(new T.Mesh(new T.PlaneGeometry(2,2),blur));
  return (scene,cam,view,w,h,options)=>{
    const {centre,dist}=view;
    const edge=centre&&options.camera==='orbit'&&dist<1.14?
      Math.min(...spec.pockets.map(([z,x])=>Math.hypot(centre.x-x,centre.z-z))):1;
    const macro=view.macro??(1-T.MathUtils.smoothstep(edge,.24,.47));
    const aperture=macro*(1-T.MathUtils.smoothstep(dist,.72,1.16));
    const audience=options.venue==='theatre'&&cam.position.y<2.45;
    const room=audience||!!centre&&options.venue==='hall'&&(['club','cue'].includes(options.camera)||
      (options.camera==='orbit'&&dist>3&&cam.position.y<2.5));
    uniforms.farFocus.value=audience?-1:room?cam.position.length()+2.08:0;
    if(!room&&aperture<.005){renderer.render(scene,cam);return}
    if(audience)uniforms.toWorld.value.multiplyMatrices(cam.matrixWorld,cam.projectionMatrixInverse);
    const samples=w*h>2200000?0:Math.min(4,renderer.capabilities.maxSamples);
    if(!target||target.samples!==samples){
      target?.dispose();
      target=new T.WebGLRenderTarget(w,h,{samples,depthTexture:new T.DepthTexture(w,h),
        colorSpace:T.SRGBColorSpace});
      uniforms.image.value=target.texture;uniforms.depth.value=target.depthTexture
    }
    target.setSize(w,h);
    uniforms.focus.value=dist;uniforms.aperture.value=aperture;
    uniforms.nearClip.value=cam.near;uniforms.farClip.value=cam.far;uniforms.aspect.value=cam.aspect;
    renderer.setRenderTarget(target);
    try{renderer.render(scene,cam)}finally{renderer.setRenderTarget(null)}
    renderer.render(plane,lens)
  }
}

export function makeStage(canvas,spec,asset,player=null){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,preserveDrawingBuffer:!player,powerPreference:'high-performance'});
  const scene=new T.Scene(),cam=new T.PerspectiveCamera(40,1,.003,28),ray=new T.Raycaster();
  scene.background=new T.Color(0x222521);scene.fog=new T.FogExp2(0x171613,.041);
  scene.add(new T.HemisphereLight(0xfff1db,0x90827a,1.48));
  const key=new T.DirectionalLight(0xfff3df,2.02);key.position.set(-1.4,5.7,1.5);scene.add(key);
  const rim=new T.DirectionalLight(0xffddaa,.78);rim.position.set(1,2,-4);scene.add(rim);
  const receivers=build(scene,spec),returns=collection(spec,L,W);
  let returnFrame;
  const field=reflectionField(renderer,scene,receivers);
  const showData=player?null:readout(renderer),render=cameraLens(renderer,spec);
  const rack=cueRack(renderer,field,tableSample),{cue}=rack;scene.add(cue);
  const bridge=player?null:openBridge(scene,spec,asset);
  // Tilt the markings away from the table axes. A head-on spin axis hides rolling.
  const markings=new T.Quaternion().setFromEuler(new T.Euler(.61,.74,.35));
  const sphere=new T.SphereGeometry(R,player?48:80,player?32:56),mat={},objects={},shadows={};
  // Use a smoother silhouette for the few balls large enough to see it.
  // Distant reds keep the lighter shared mesh, even on a phone.
  const closeSphere=new T.SphereGeometry(R,128,96);
  function chooseDetail(height,camera=cam){
    const reach=camera.isOrthographicCamera?0:.5*height*R/(90*Math.tan(.5*rad*camera.fov));
    for(const ball of Object.values(objects))if(ball.visible)
      ball.geometry=camera.position.distanceToSquared(ball.position)<reach*reach?closeSphere:sphere;
  }
  const flat=new T.PlaneGeometry(1,1);flat.rotateX(-Math.PI/2);
  const ring=new T.Mesh(new T.RingGeometry(.031,.033,64),new T.MeshBasicMaterial({color:0xffdf98,side:T.DoubleSide}));
  ring.rotation.x=-Math.PI/2;scene.add(ring);
  const stopRing=new T.Mesh(new T.RingGeometry(.025,.030,64),new T.MeshBasicMaterial({
    color:0xfff8da,transparent:true,opacity:.9,side:T.DoubleSide,depthWrite:false
  }));
  stopRing.visible=false;stopRing.rotation.x=-Math.PI/2;scene.add(stopRing);
  const shade=new T.Mesh(flat,cueShadow(spec,L,W));scene.add(shade);
  const D=new T.Mesh(new T.CircleGeometry(.2964,96,Math.PI/2,Math.PI),new T.MeshBasicMaterial({color:0xffdb76,transparent:true,opacity:.26,depthWrite:false}));
  D.position.set(.737-L,.0007,0);D.rotation.x=-Math.PI/2;scene.add(D);
  const options={baize:'classic',finish:'walnut',cueModel:'ebony',cueTone:'ivory',cueWear:'new',venue:'club',camera:'wide',cueDistance:.92,cueHeight:14,followCue:false,stats:false,trail:true,dots:false,cueStick:true,hand:false,azimuth:-21,pitch:37,distance:4.25,lens:37,targetY:.016,target:[W,L]};
  const color=id=>id==='cue'?cueColour(options):colors[id.startsWith('red')?'red':id]||'#ffffff';
  let activeVenue={},surfaceName='walnut',clothName='classic',venueName='club',last={},size=null,view=null,paths=null,motion=null;
  const drawGroup=new T.Group();scene.add(drawGroup);
  // Extra viewpoints share the bed, bank, timber, light colours and resin
  // with play. Keep the samples out of the collision state and live probes.
  function tableSample(){
    const still=new T.Scene(),lens=new T.PerspectiveCamera(28,1,.002,5);
    const lamps=scene.children.filter(o=>o.isLight);
    const lights=lamps.map(o=>o.clone());
    still.add(...lights,...receivers.sample.map(o=>o.clone()));
    const pair=new T.Group();still.add(pair);
    const sampleField={uniforms:{...field.uniforms,count:{value:0}}};
    const sampleShadow=ballShadow(spec,R);
    function sampleBall(id,x,z){
      const resin=porcelain(color(id),sampleField,spec,id==='cue');
      const ball=new T.Mesh(closeSphere,resin),shadow=new T.Mesh(flat,sampleShadow);
      ball.position.set(x,R,z);ball.quaternion.copy(markings);
      shadow.position.set(x,.0005,z);shadow.scale.set(.19,1,.19);
      pair.add(ball,shadow);
      return resin.uniforms
    }
    const white=sampleBall('cue',.443,-.792);
    sampleBall('red',.527,-.829);
    return (aspect,close,input)=>{
      lights.forEach((o,i)=>o.color.copy(lamps[i].color));
      pair.visible=close;
      white.pigment.value.set(cueColour(input));white.worn.value=input.cueWear==='used';
      white.spotRatio.value=input.dots?(input.dotSize??12.1)/(2000*R):0;
      lens.aspect=aspect;
      if(close){
        lens.position.set(.55,.222,-.65);lens.lookAt(.48,.023,-.822);
      }else{
        lens.position.set(.38,.26,.21);lens.lookAt(.38,0,.175);
      }
      lens.updateProjectionMatrix();
      renderer.render(still,lens)
    }
  }
  function updateGuide(r,live,ms){
    const stop=r?.paths.cue?.at(-1);
    stopRing.visible=!!stop&&!live&&!r.scratch&&!r.off_table?.includes('cue')&&
      !r.events.some(e=>e.ball==='cue'&&['pot','out'].includes(e.kind));
    if(stopRing.visible)stopRing.position.copy(world(stop,.003));
    if(r!==paths){
      for(const obj of [...drawGroup.children]){
        obj.geometry.dispose();obj.material.dispose();drawGroup.remove(obj)
      }
      paths=r;
      if(r){
        for(const [k,a] of Object.entries(r.paths)){
          const end=r.events.find(e=>e.ball===k&&['pot','out'].includes(e.kind))?.ms??Infinity;
          const tint=k==='cue'?0xfff6d7:0xffcc72;
          const points=[],times=[];
          for(let i=0;i<a.length;i++){
            if(r.ticks[i]>end)break;
            const p=world(a[i],.0026);
            if(points.length&&p.distanceToSquared(points.at(-1))<.00000005)continue;
            points.push(p);times.push(r.ticks[i])
          }
          if(points.length<2)continue;
          const v=[],length=[];let total=0;
          for(let j=1;j<points.length;j++){
            const a=points[j-1],b=points[j],delta=b.clone().sub(a);
            const side=delta.clone().cross(Y).normalize().multiplyScalar(k==='cue'?.0032:.0026);
            const edge=delta.clone().cross(side).normalize().multiplyScalar(Math.max(a.y,b.y)>.004?.00165:.0006);
            const next=total+delta.length();
            for(const dir of [side,edge])for(const [p,sign] of [[a,1],[a,-1],[b,1],[a,-1],[b,-1],[b,1]]){
              v.push(...p.clone().addScaledVector(dir,sign).toArray());length.push(p===a?total:next)
            }
            total=next
          }
          const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(v,3));g.setAttribute('arc',new T.Float32BufferAttribute(length,1));
          const line=new T.Mesh(g,new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,
            uniforms:{tint:{value:new T.Color(tint)},live:{value:0}},
            vertexShader:'attribute float arc; varying float dist; void main(){dist=arc; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
            fragmentShader:'varying float dist; uniform vec3 tint; uniform float live; void main(){if(live<.5 && fract(dist/.046)>.64)discard;gl_FragColor=vec4(tint,.78);\n#include <colorspace_fragment>\n}'}));
          line.userData.times=times;drawGroup.add(line)
        }
      }
    }
    for(const line of drawGroup.children){
      const times=line.userData.times;line.material.uniforms.live.value=live?1:0;
      let n=times.length-1;
      if(live)while(n>0&&times[n]>ms)n--;
      line.geometry.setDrawRange(0,12*n)
    }
  }
  // Clip seats between the lens and the table, but keep the entire
  // lower edge of the frame inside the carpet. The lower frustum ray
  // meets the floor at this view-space depth.
  function keepFloor(centre){
    if(venueName==='club'||cam.near<1)return;
    const dy=cam.position.y-centre.y,r=cam.position.distanceTo(centre);
    const down=(dy+Math.hypot(cam.position.x-centre.x,cam.position.z-centre.z)*Math.tan(cam.fov*.5*rad))/r;
    if(down>0)cam.near=Math.max(.003,Math.min(cam.near,(cam.position.y+.83)/down))
  }
  function camera(b,shot){
    const {camera:type}=options;
    // Resolve each saved camera independently during an exported transition.
    const followCue=options.followCue&&['cue','close','side','bridge'].includes(type);
    const sight=CuePivot.sight(shot,last.pivot,followCue);
    const a=sight.azimuth_deg*rad,dir=V(Math.sin(a),0,Math.cos(a));
    const origin=world(b.cue||last.playing?.start.cue||last.balls.cue||[W,L]),centre=world(options.target,options.targetY);
    origin.add(V(sight.dy,sight.dz,sight.dx));
    const c=cam.aspect,wide=type==='wide',top=type==='top';
    cam.up.set(0,1,0);cam.zoom=1;cam.fov=37;cam.near=.003;
    if(type==='club'){
      const stage=venueName==='theatre',hall=venueName==='hall';
      // Fit the short end of the table on narrow screens. Backing up
      // indefinitely would put the viewer beyond the walls of the room.
      const landscape=T.MathUtils.smoothstep(c,.57,1.38);
      centre.set(0,stage?.522:-.089,0);
      const distance=stage?T.MathUtils.lerp(8.14,6.96,landscape):
        hall?T.MathUtils.lerp(8.14,6.31,landscape):Math.max(4.58,7.16/c);
      const axis=stage?V(-.92,.082,.39):hall?V(-.835,.276,.476):V(-.382,.214,.899);
      if(hall)centre.set(-.078*landscape,.157,-.14*landscape);
      if(stage||hall)axis.lerp(V(-1,axis.y,0),1-landscape);
      cam.position.copy(centre).addScaledVector(axis.normalize(),distance);
      // The wide lens may be behind the near wall on narrow screens.
      // Clip foreground architecture while keeping all table corners in frame.
      cam.near=Math.max(.003,distance-(hall?2.39:2.55));cam.far=distance+18
    }else if(type==='bridge'){
      const side=dir.clone().cross(Y);
      centre.copy(origin).addScaledVector(dir,-.129).addScaledVector(side,-.026);
      centre.y+=.010+Math.min(.047,.099*Math.tan(shot.elevation_deg*rad));
      if(bridge.guide){
        const guide=V(...bridge.guide.anchor);
        centre.copy(origin).lerp(guide,.75).addScaledVector(side,.022);
        centre.y=Math.max(.033,centre.y-.013)
      }
      const zoom=Math.max(1,1.65/c);
      cam.position.copy(centre).addScaledVector(side,.41*zoom).addScaledVector(dir,.239*zoom);
      cam.position.y+=.337*zoom;cam.fov=32
    }else if(type==='cue'||type==='follow'||type==='side'||type==='close'){
      if(type==='cue'){
        const tilt=Math.min(79,options.cueHeight+Math.max(0,shot.elevation_deg-5))*rad;
        const distance=options.cueDistance*Math.cos(tilt);
        const look=distance*Math.min(.66,.134/Math.tan(tilt));
        centre.copy(origin).addScaledVector(dir,look);
        cam.position.copy(origin).addScaledVector(dir,-distance);
        cam.position.y+=distance*Math.tan(tilt);
        const offset=clamp((shot.elevation_deg-65)/13,0,1)*.12;
        cam.position.addScaledVector(dir.clone().cross(Y),offset);cam.fov=31
      }else if(type==='follow'){
        centre.copy(origin);cam.position.copy(origin).addScaledVector(dir,-.86);cam.position.y+=.77;cam.fov=46
      }else if(type==='side'){
        const jump=shot.elevation_deg>32;
        centre.copy(origin).addScaledVector(dir,jump?.43:.315);
        if(jump)centre.y+=.037;
        cam.position.copy(centre).addScaledVector(dir.clone().cross(Y),Math.max(1.04,(jump?2.04:1.6)/c));
        cam.position.y+=.13;cam.fov=30
      }else{
        centre.copy(origin).addScaledVector(dir,.066);cam.position.copy(centre).addScaledVector(dir,-.31).addScaledVector(dir.clone().cross(Y),.4);cam.position.y+=.17;cam.fov=26
      }
    }else{
      const yaw=(top?0:options.azimuth)*rad,el=(top?89.999:options.pitch)*rad;
      const axis=V(Math.sin(yaw)*Math.cos(el),Math.sin(el),Math.cos(yaw)*Math.cos(el));
      // Distance stores the equivalent framing at 37 degrees. Preserve the
      // original lens and focus plane when orbiting away from a preset.
      let dist=options.distance;
      if(type==='orbit'){
        const lens=options.lens;
        cam.fov=lens===6?37-31*T.MathUtils.smoothstep(options.pitch,43,89.999):lens;
        dist*=Math.tan(18.5*rad)/Math.tan(cam.fov*.5*rad)
      }
      if(wide||top){
        const up=V(-Math.sin(yaw)*Math.sin(el),Math.cos(el),-Math.cos(yaw)*Math.sin(el));
        const right=V(Math.cos(yaw),0,-Math.sin(yaw));
        const half=Math.tan(37*rad/2);
        dist=0;
        for(const x of [-L-.16,L+.16])for(const z of [-W-.16,W+.16]){
          const v=V(x,0,z);
          dist=Math.max(dist,v.dot(axis)+Math.max(Math.abs(v.dot(right))/(c*.91),Math.abs(v.dot(up))/.86)/half)
        }
        if(top){
          cam.fov=6;dist*=half/Math.tan(3*rad);cam.far=dist+15
        }
        centre.set(0,0,0);
        if(!top){centre.addScaledVector(up,-.14);centre.addScaledVector(right,-.14)}
      }
      cam.position.copy(centre).addScaledVector(axis,dist);
      cam.near=Math.max(.003,dist-2.59);
      if(top)cam.near=dist-.48
    }
    if(!top&&type!=='club')cam.far=Math.max(30,cam.position.distanceTo(centre)+16);
    if(type==='cue')cam.near=.05;
    scene.fog.density=.041*T.MathUtils.smoothstep(cam.fov,6,26);
    scene.userData.fixture.visible=cam.position.y<1.28;
    keepFloor(centre);
    cam.lookAt(centre);cam.updateProjectionMatrix();cam.updateMatrixWorld();
    view={centre,dist:cam.position.distanceTo(centre),fov:cam.fov,eye:cam.position.clone()}
  }
  function composition(b,shot){
    // Interpolate orbit angle and visible width so an overhead cut never dives through the slate.
    function pose(){
      const d=cam.position.clone().sub(view.centre);
      return {centre:view.centre,fov:cam.fov,width:view.dist*Math.tan(cam.fov*rad/2),
        pitch:Math.asin(clamp(d.y/view.dist,-1,1)),yaw:Math.atan2(d.x,d.z)}
    }
    if(!motion?.from){
      camera(b,shot);
      if(motion){cam.zoom=1+.22*motion.t;cam.updateProjectionMatrix()}
      return
    }
    const original={...options};
    Object.assign(options,motion.from);camera(b,shot);
    const a=pose();
    Object.assign(options,original);camera(b,shot);
    const z=pose(),t=motion.t,lerp=(u,v)=>u+(v-u)*t;
    const diff=z.yaw-a.yaw,yaw=a.yaw+Math.atan2(Math.sin(diff),Math.cos(diff))*t;
    const pitch=lerp(a.pitch,z.pitch);
    cam.fov=lerp(a.fov,z.fov);
    const dist=lerp(a.width,z.width)/Math.tan(cam.fov*rad/2),centre=a.centre.clone().lerp(z.centre,t);
    cam.position.copy(centre).addScaledVector(V(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)),dist);
    cam.near=Math.max(.003,dist-2.59);cam.far=dist+24;
    scene.fog.density=.041*clamp((9-dist)/3,0,1);
    scene.userData.fixture.visible=cam.position.y<1.28;
    keepFloor(centre);
    cam.lookAt(centre);cam.updateProjectionMatrix();cam.updateMatrixWorld();view={centre,dist}
  }
  function paint(input=last){
    if(!input.balls)return;
    last=input;
    rack.select(options);
    if(options.baize!==clothName||options.finish!==surfaceName||options.venue!==venueName){
      clothName=options.baize;scene.userData.baize(clothName,options.venue);
      surfaceName=options.finish;scene.userData.finish(surfaceName);
      venueName=options.venue;activeVenue=scene.userData.venue(venueName);
      const arena=venueName==='theatre',hall=venueName==='hall';
      key.color.setHex(arena?0xfffbf5:hall?0xffecd1:0xfff3df);
      rim.color.setHex(arena?0xadcbff:hall?0xc4d7ff:0xffddaa);
      scene.fog.color.setHex(arena?0x050915:hall?0x151618:0x171613);
      receivers.load();field.refresh()
    }
    activeVenue.scoreboard?.(input.scores,input.turn);
    const w=size?.[0]||Math.round(canvas.clientWidth*Math.min(devicePixelRatio,2));
    const h=size?.[1]||Math.round(canvas.clientHeight*Math.min(devicePixelRatio,2));
    if(w<1||h<1)return;
    if(canvas.width!==w||canvas.height!==h)renderer.setSize(w,h,false);
    cam.aspect=w/h;
    const {shot,preview,playing,time,ghost,pull,hideCue,highlight,inHand}=input;
    const pose=playing?positions(playing,time):null;
    const b={...(pose?.b||input.balls)};
    if(ghost)b[ghost.id]=ghost.p;
    activeVenue.relay?.(b,color);
    returnFrame=input.returnClip?returns.sample(input.returnClip,input.returnTime):returns.sample(playing,time,input.caught);
    receivers.load(returnFrame);
    const returned=returnFrame.poses;
    D.visible=!!inHand;
    for(const id in objects)objects[id].visible=shadows[id].visible=false;
    for(const [id,p] of Object.entries({...returned,...b})){
      const carried=!b[id];
      if(!objects[id]){
        const k=id.startsWith('red')?'red':id;
        mat[k]??=porcelain(color(id),field,spec,k==='cue');
        objects[id]=new T.Mesh(sphere,mat[k]);scene.add(objects[id]);shadows[id]=new T.Mesh(flat,ballShadow(spec,R));scene.add(shadows[id])
      }
      const ball=objects[id],shadow=shadows[id],h=p[2]||0;
      ball.visible=true;ball.quaternion.identity();
      if(carried)ball.position.fromArray(p);else ball.position.copy(world(p));
      if(id==='cue'){
        const u=ball.material.uniforms;
        u.pigment.value.set(color(id));
        u.worn.value=options.cueWear==='used';
        // Preserve Studio's original six markings when no player size is set.
        const mm=options.dotSize??12.1;
        u.spotRatio.value=options.dots?mm/(2000*R):0;
        if(playing)ball.quaternion.copy(orientation(playing,id,pose.l,pose.f));
        if(player&&input.restSpin)ball.quaternion.multiply(input.restSpin);
        ball.quaternion.multiply(markings)
      }
      if(carried){
        ball.rotateOnWorldAxis(V(0,0,1),p[3]);
        continue
      }
      shadow.visible=h>-.004&&h<.24;shadow.position.copy(world(p,.0005-h));
      const s=.19+Math.min(.31,Math.max(h,0)*2.3);
      shadow.scale.set(s,1,s);shadow.material.uniforms.lift.value=Math.max(0,h)
    }
    field.update(objects);
    const marked=ghost?.id||highlight||input.obstruction;
    ring.visible=!!(b[marked]&&!playing);
    if(ring.visible){ring.position.copy(world(b[marked],.001));ring.material.color.set(!ghost||ghost.valid?0xffe3a6:0xff5231)}

    // Keep the bridge planted briefly after impact. Stop before the first
    // interaction, so a returning ball never crosses a stationary cue.
    const start=playing?playing.start:b;
    const first=playing?.events.find(ev=>!ev.support&&['contact','rail','pot','out'].includes(ev.kind));
    const finish=!!playing&&time<Math.min(player?255:190,first?.ms??Infinity);
    cue.visible=shade.visible=(!playing&&!hideCue||finish)&&options.cueStick&&!!start.cue;
    const handView=motion?.from&&motion.t<.5?motion.from:options;
    bridge?.place(cue.visible&&options.hand&&showsHand(handView),start,shot,
      options.camera==='bridge'||motion?.from?.camera==='bridge',input.pivot?.bridgeSpan);
    if(cue.visible){
      const a=shot.azimuth_deg*rad,el=shot.elevation_deg*rad;
      const dir=V(Math.sin(a)*Math.cos(el),-Math.sin(el),Math.cos(a)*Math.cos(el));
      const left=V(Math.cos(a),0,-Math.sin(a)),up=dir.clone().cross(left);
      const x=shot.left_mm*.001,y=shot.up_mm*.001;
      // Keep a short elevated stroke inside its guide during video preparation.
      const stroke=clamp(((bridge?.status?.axial_mm??193)-26)/110,0,1);
      const gap=finish&&player?player.followThrough(input,b,first):
        finish ? .094*T.MathUtils.smoothstep(time,0,190) : .014+Math.min(pull||0,(pull||0)*stroke)*.001;
      cue.position.copy(world(start.cue)).addScaledVector(left,x).addScaledVector(up,y).addScaledVector(dir,-apexDepth(shot)*.001-gap);
      cue.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(left.negate(),dir,up));
      shade.position.copy(cue.position).addScaledVector(dir,-.725);shade.position.y=.0006;
      shade.scale.set(.24,1,1.64*Math.cos(el));shade.rotation.y=a;
      shade.material.uniforms.tipHeight.value=cue.position.y;
      shade.material.uniforms.slope.value=Math.sin(el);
    }

    if(player){
      const active=player.compose(scene,cam,input)??cam;
      chooseDetail(h,active);
      // Outside the arena, only pocket views request the depth pass.
      if(!active.isOrthographicCamera&&(input.framing.macro||options.venue==='theatre'))
        render(scene,active,input.framing,w,h,options);
      else renderer.render(scene,active);
      return
    }
    composition(playing&&options.camera!=='follow'?playing.start:b,shot);
    chooseDetail(h);
    updateGuide(playing?(options.trail?playing:null):preview,!!playing,time);
    render(scene,cam,view,w,h,options);
    if(options.stats&&playing)showData(playing,time,pose,w,h,!!size)
  }
  function coords(e,camera=cam){
    const rect=canvas.getBoundingClientRect();
    ray.setFromCamera({x:(e.clientX-rect.left)*2/rect.width-1,y:1-(e.clientY-rect.top)*2/rect.height},camera);
    const p=ray.ray.intersectPlane(new T.Plane(Y,-R),new T.Vector3());
    return p?[p.z+W,p.x+L]:[-20,-20]
  }
  function orbit(){
    if(options.camera==='orbit'||!view)return;
    const diff=cam.position.clone().sub(view.centre);
    options.camera='orbit';options.azimuth=Math.atan2(diff.x,diff.z)/rad;
    options.pitch=clamp(Math.atan2(diff.y,Math.hypot(diff.x,diff.z))/rad,.001,89.999);
    options.lens=cam.fov;options.targetY=view.centre.y;
    options.distance=view.dist*Math.tan(cam.fov*.5*rad)/Math.tan(18.5*rad);
    options.target=[view.centre.z+W,view.centre.x+L]
  }
  function soundPosition(p){
    if((!view&&!player)||!p)return {pan:0,attenuation:1};
    const v=world(p),d=v.distanceTo(cam.position);
    const x=v.project(cam).x;
    return {pan:Number.isFinite(x)?clamp(x*.68,-.85,.85):0,attenuation:clamp(1.13/(.98+.115*d),.62,1)};
  }
  return {soundPosition,returnSounds:returns.sounds,duration:returns.duration,chutes:returns.chutes,get returnFrame(){return returnFrame},canvasReady:true,canvas,rack,cloths,color,paint,coords,options,orbit,resize(v){size=v},set motion(v){motion=v},get bridge(){return bridge?.status},get current(){return last},get view(){return view}}
}
