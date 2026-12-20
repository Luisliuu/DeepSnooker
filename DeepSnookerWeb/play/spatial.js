// Only the player's view loads this module. The scene, materials, shaft,
// pocket return and the spin integrator all come from Studio.
import * as T from '../vendor/three.js';
import {makeStage,orientation} from '../scene.js';
import {clamp,guide,zone} from './stroke.js';
import {followThrough} from './camera.js';

const rad=Math.PI/180;
export function createSpatial(canvas,table,prefs){
  const {width,length,radius}=table;
  const world=([x,y],h=radius)=>new T.Vector3(y-length/2,h,x-width/2);
  const marks=new T.Group();
  function decal(geometry,colour,opacity){
    const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({
      color:colour,opacity,transparent:true,depthWrite:false,side:T.DoubleSide
    }));
    mesh.rotation.x=-Math.PI/2;marks.add(mesh);return mesh;
  }
  const target=decal(new T.RingGeometry(zone.radius-.004,zone.radius,96),0xffdc8b,.78);
  const pool=decal(new T.CircleGeometry(zone.radius,96),0xffdd88,.13);
  target.position.copy(world(zone.center,.0018));pool.position.copy(world(zone.center,.0012));
  const cueLine=decal(new T.PlaneGeometry(1,1),0xfffceb,.65);
  const redLine=decal(new T.PlaneGeometry(1,1),0xffd18e,.69);
  const ghost=decal(new T.RingGeometry(radius-.002,radius,64),0xfefbee,.85);
  function line(mesh,p,q){
    const a=world(p,.0022),b=world(q,.0022);
    mesh.position.lerpVectors(a,b,.5);
    mesh.scale.set(a.distanceTo(b),.003,1);
    mesh.rotation.set(-Math.PI/2,0,Math.atan2(a.z-b.z,b.x-a.x),'XYZ');
  }
  let camera=null;
  function compose(scene,cam,input){
    if(!camera){scene.add(marks);camera=cam}
    const {framing:f,balls,shot,showGuide,goal}=input;
    const focus=world([f.x,f.y]);
    const arm=f.dist*Math.cos(f.pitch*rad);
    cam.position.set(focus.x-arm*Math.sin(f.yaw*rad),focus.y+f.dist*Math.sin(f.pitch*rad),
      focus.z-arm*Math.cos(f.yaw*rad));
    cam.near=Math.max(.027,f.dist-2.55);cam.far=Math.max(26,f.dist+16);
    cam.fov=f.fov;cam.lookAt(focus);cam.updateProjectionMatrix();cam.updateMatrixWorld();
    scene.userData.fixture.visible=cam.position.y<1.26;
    target.visible=pool.visible=goal;
    cueLine.visible=!!showGuide;
    ghost.visible=redLine.visible=false;
    if(showGuide){
      const a=guide(balls,shot.azimuth_deg,table);
      line(cueLine,balls.cue,a.contact);
      if(a.hit){
        ghost.position.copy(world(a.contact,.002));
        ghost.visible=redLine.visible=true;
        line(redLine,balls[a.hit],a.exit);
      }
    }
  }
  const stage=makeStage(canvas,table,null,{compose,followThrough});
  Object.assign(stage.options,{camera:'cue',trail:false,hand:false});
  let density=1,slow=0;
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    const dpr=Math.min(window.devicePixelRatio||1,1.75,Math.sqrt(1600000/Math.max(1,w*h)))*density;
    stage.resize([Math.max(1,Math.round(w*dpr)),Math.max(1,Math.round(h*dpr))]);
  }
  // Carry the spin markings through the hand-off to the next address.
  // A replay uses the original start orientation, never its own end pose.
  const rotations=new WeakMap(),identity=new T.Quaternion();
  function spin(clip,base=identity){
    if(!clip)return identity;
    if(!rotations.has(clip)){
      const end=clip.scratch?identity:orientation(clip,'cue',clip.ticks.length-1,0).clone().multiply(base);
      rotations.set(clip,{base,end});
    }
    return rotations.get(clip).end;
  }
  function draw(frame){
    const before=performance.now();
    let restSpin=spin(frame.rest);
    if(frame.result){
      spin(frame.result,restSpin);
      restSpin=rotations.get(frame.result).base;
    }
    const {venue,cueModel,baize,finish,dots,dotSize}=prefs;
    Object.assign(stage.options,{venue,cueModel,baize,finish,dots,dotSize});
    stage.paint({...frame,restSpin,obstruction:frame.focus,hideCue:!frame.showCue,pull:frame.offset});
    if(performance.now()-before>32)slow++;else slow=Math.max(0,slow-1);
    if(slow>=5&&density>.64){density*=.8;slow=0;resize()}
  }
  function point(e,balls,observe=false){
    if(!camera)return null;
    const r=canvas.getBoundingClientRect();
    let pick=null,best=Infinity;
    for(const [id,p] of Object.entries(balls)){
      if(!observe&&id==='cue')continue;
      const v=world(p),projected=v.clone().project(camera);
      if(Math.abs(projected.z)>1)continue;
      const px=r.left+r.width*(1+projected.x)/2,py=r.top+r.height*(1-projected.y)/2;
      const gap=Math.hypot(px-e.clientX,py-e.clientY);
      const size=radius*r.height/(2*Math.tan(camera.fov*rad/2)*v.distanceTo(camera.position));
      if(gap<Math.max(size,e.pointerType==='mouse'?6:15)&&gap<best){pick=p;best=gap}
    }
    if(pick)return pick;
    const [x,y]=stage.coords(e);
    return x>=-.11&&x<=width+.11&&y>=-.11&&y<=length+.11?[clamp(x,0,width),clamp(y,0,length)]:null;
  }
  resize();
  function soundPosition(p){
    if(!camera||!p)return {pan:0,attenuation:1};
    const v=world(p),d=v.distanceTo(camera.position);
    return {pan:clamp(v.project(camera).x*.68,-.85,.85),attenuation:clamp(1.13/(.98+.115*d),.62,1)};
  }
  return {draw,point,resize,duration:stage.duration,soundPosition};
}
