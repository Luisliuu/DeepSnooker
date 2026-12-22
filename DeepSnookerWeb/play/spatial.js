// Only the player's view loads this module. The scene, materials, shaft,
// pocket return and the spin integrator all come from Studio.
import * as T from '../vendor/three.js';
import {makeStage,orientation} from '../scene.js';
import {clamp} from './stroke.js';
import {followThrough} from './camera.js';
import {tableFit} from './view.js';

const rad=Math.PI/180;
export function createSpatial(canvas,table,prefs){
  const {width,length,radius}=table;
  const world=([x,y],h=radius)=>new T.Vector3(y-length/2,h,x-width/2);
  // One depth-tested mesh so the lines follow the cloth, pass behind
  // balls and rise with jumping tracks. No extra draw call per ball or tick.
  const marks=new T.Mesh(new T.BufferGeometry(),new T.MeshBasicMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,vertexColors:true,toneMapped:false
  }));
  marks.renderOrder=2;
  let painted=null,paintedWidth=0;
  function drawMarks(data,minWidth=0){
    marks.visible=!!data;
    if(!data||painted===data&&paintedWidth===minWidth)return;
    painted=data;paintedWidth=minWidth;
    const vertices=[],colours=[];
    function strip(points,ink,size,alpha,fan){
      size=Math.max(size,minWidth);
      const rgb=new T.Color(ink);
      function vertex(p,x,z,a){
        vertices.push(p[1]-length/2+x,.0015+Math.max(0,p[2]||0),p[0]-width/2+z);
        colours.push(rgb.r,rgb.g,rgb.b,a);
      }
      for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i],dx=b[0]-a[0],dy=b[1]-a[1],d=Math.hypot(dx,dy);
        if(d<1e-6)continue;
        const x=dx*size/(2*d),z=-dy*size/(2*d);
        const scale=fan?fan/size:1,fade=fan ? .04:alpha;
        vertex(a,x,z,alpha);vertex(a,-x,-z,alpha);vertex(b,-x*scale,-z*scale,fade);
        vertex(a,x,z,alpha);vertex(b,-x*scale,-z*scale,fade);vertex(b,x*scale,z*scale,fade);
      }
    }
    for(const m of data.lines)strip(m.points,m.ink,m.width,m.alpha,m.fan);
    for(const {p,r,ink,alpha} of data.rings){
      const points=Array.from({length:49},(_,i)=>{
        const a=i*Math.PI/24;
        return [p[0]+r*Math.cos(a),p[1]+r*Math.sin(a)];
      });
      strip(points,ink,.0026,alpha);
    }
    marks.geometry.dispose();
    const geo=marks.geometry=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(colours,4));
  }
  // The table lies on XZ. From the baulk end, world +X goes up the
  // table and world +Z is the player's right. Never reflect either axis.
  const top=new T.OrthographicCamera(-1,1,1,-1,3.2,8);
  top.position.set(0,4,0);
  let camera=null,scale=0;
  function compose(scene,cam,input){
    if(!camera)scene.add(marks);
    if(input.overhead){
      camera=top;
      scene.userData.fixture.visible=false;
      drawMarks(input.showGuide,.00125/scale);
      return top;
    }
    camera=cam;
    const {framing:f,showGuide}=input;
    const focus=world([f.x,f.y],radius+(f.z??0));
    const arm=f.dist*Math.cos(f.pitch*rad);
    cam.position.set(focus.x-arm*Math.sin(f.yaw*rad),focus.y+f.dist*Math.sin(f.pitch*rad),
      focus.z-arm*Math.cos(f.yaw*rad));
    cam.near=Math.max(.027,f.dist-2.55);cam.far=Math.max(26,f.dist+16);
    cam.fov=f.fov;cam.lookAt(focus);cam.updateProjectionMatrix();cam.updateMatrixWorld();
    scene.userData.fixture.visible=cam.position.y<1.26;
    drawMarks(showGuide);
  }
  const stage=makeStage(canvas,table,null,{compose,followThrough});
  Object.assign(stage.options,{camera:'cue',trail:false,hand:false});
  let density=1,slow=0;
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    const fit=tableFit(w,h);
    scale=fit.scale;
    if(!scale)return;
    top.right=w/(2000*scale);top.left=-top.right;
    top.top=h/(2000*scale);top.bottom=-top.top;
    if(fit.vertical)top.up.set(1,0,0);else top.up.set(0,0,-1);
    top.lookAt(0,0,0);
    top.updateProjectionMatrix();top.updateMatrixWorld();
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
    if(!scale)return;
    const before=performance.now();
    let restSpin=spin(frame.rest);
    if(frame.result){
      spin(frame.result,restSpin);
      restSpin=rotations.get(frame.result).base;
    }
    const {venue,cueModel,cueShaft,cueButt,cueJoint,baize,finish,dots,dotSize,cueTone,cueWear}=prefs;
    Object.assign(stage.options,{venue,cueModel,cueShaft,cueButt,cueJoint,baize,finish,dots,dotSize,cueTone,cueWear});
    stage.paint({...frame,restSpin,obstruction:frame.focus,hideCue:!frame.showCue,pull:frame.offset});
    if(performance.now()-before>32)slow++;else slow=Math.max(0,slow-1);
    if(slow>=5&&density>.64){density*=.8;slow=0;resize()}
  }
  function point(e,balls,observe=false){
    if(!camera||!scale)return null;
    const r=canvas.getBoundingClientRect();
    let pick=null,best=Infinity;
    for(const [id,p] of Object.entries(balls)){
      if(!observe&&(id==='cue'||prefs.guide==='off'))continue;
      const v=world(p),projected=v.clone().project(camera);
      if(Math.abs(projected.z)>1)continue;
      const px=r.left+r.width*(1+projected.x)/2,py=r.top+r.height*(1-projected.y)/2;
      const gap=Math.hypot(px-e.clientX,py-e.clientY);
      const size=camera===top?radius*1000*scale:
        radius*r.height/(2*Math.tan(camera.fov*rad/2)*v.distanceTo(camera.position));
      if(gap<Math.max(size,e.pointerType==='mouse'?6:15)&&gap<best){pick=p;best=gap}
    }
    if(pick)return pick;
    const [x,y]=stage.coords(e,camera);
    if(camera===top){
      const border=SnookerBoard.B/1000;
      return x>=-border&&x<=width+border&&y>=-border&&y<=length+border?[x,y]:null;
    }
    return x>=-.11&&x<=width+.11&&y>=-.11&&y<=length+.11?[clamp(x,0,width),clamp(y,0,length)]:null;
  }
  resize();
  return {draw,point,resize,rack:stage.rack,duration:stage.duration,returnSounds:stage.returnSounds,soundPosition:stage.soundPosition};
}
