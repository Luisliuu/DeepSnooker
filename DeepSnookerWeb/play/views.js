import {tableView} from './view.js';
import {rear,cueLevel,blend,ease,delta,planCamera,during,inspect,walk,pocketView,fixedView,position} from './camera.js';
import {clamp} from './stroke.js';

const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
// Start the nested scene imports in one round trip when entering the table.
// These hints do not execute modules. The normal import remains the fallback.
function preloadScene(){
  for(const name of ['vendor/three','scene','materials','returns','cloth','cues',
    'hand','interior','pockets','rig','finishes','venues','vendor/rounded',
    'vendor/merge','theatre','hall']){
    const link=document.createElement('link');
    link.rel='modulepreload';
    link.href=new URL('../'+name+'.js',import.meta.url);
    document.head.append(link);
  }
}
export async function playerViews(canvas,geometry,prefs,onChange){
  const $=id=>document.getElementById(id),gl=$('perspective');
  const flat=tableView(canvas,$('cloth'),$('loupe'),geometry,prefs);
  // spatial selects the rear/free camera and its controls. Both camera
  // modes use the same stage whenever WebGL is available.
  let stage,spatial=false,last=null,shown=null,transition=null,track=null,tail=null;
  let rig=null,subject=null,preset='follow',walking=false;
  let raf=0,height=cueLevel.normal,failed=false;
  const aspect=()=>Math.max(.25,gl.clientWidth/Math.max(1,gl.clientHeight));
  function resize(){
    if(stage)stage.resize();else flat.resize();
    if(track)track=null;
    if(last)request();
  }
  function fallback(){
    failed=true;stage=null;setMode(false);
    $('mode').title='3D 暂不可用，已切换为 2D';
    $('mode').textContent='2D 全台';
    $('glError').hidden=false;
    onChange();
  }
  function setMode(value){
    spatial=value&&!!stage;
    document.body.classList.toggle('spatial',spatial);
    document.body.classList.toggle('webgl',!!stage);
    $('mode').textContent=spatial?'全台':'杆后';
    $('mode').title=spatial?'切换到 3D 全台俯视图':'切换到 3D 杆后视角';
    canvas.setAttribute('aria-label',spatial?'杆后视角。横拖瞄准，按住 W 上下移动鼠标或用滚轮调高度，触屏竖拖。双指或按住 Shift 滚动调远近。':'全台俯视。点选目标或横拖瞄准。');
    shown=transition=track=tail=rig=subject=null;walking=false;preset='follow';
    resize();
  }
  async function select(value){
    if(!stage&&!failed){
      try{
        preloadScene();
        const {createSpatial}=await import('./spatial.js');
        stage=createSpatial(gl,geometry,prefs);
      }catch(e){
        console.warn('无法创建 3D 球桌',e);
        fallback();return;
      }
    }
    if(!failed)setMode(value);
  }
  gl.addEventListener('webglcontextlost',e=>{e.preventDefault();fallback()});
  function glide(duration=320,delay=0,pivot=false){
    if(!spatial||!shown||reduced())return;
    transition={from:shown,start:performance.now()+delay,duration,pivot};
    request();
  }
  function draw(input){
    last=input;
    if(input.result||input.remote){
      // Playback and live interpolation already schedule their own frames.
      cancelAnimationFrame(raf);raf=0;render(performance.now());
    }else request();
  }
  function request(){
    if(!raf)raf=requestAnimationFrame(now=>{raf=0;render(now)});
  }
  function render(now){
    if(!last)return;
    if(!stage){flat.draw(last);return}
    const {result:r,time=0,shot}=last;
    const live=r&&time>=0;
    const frame={...last,playing:live?r:null,pull:last.offset};
    if(!spatial){drawScene({...frame,overhead:true});return}
    const sight=CuePivot.sight(shot,last.pivot,prefs.followCue);
    let goal=rear((r?.start||last.balls).cue,sight,height,aspect(),prefs.cueDepth);
    if(r){
      tail=null;
      if(!track||track.clip!==r)track={clip:r,plan:planCamera(r,goal,aspect(),geometry)};
      if(last.replay&&preset!=='follow'){
        if(!rig&&preset!=='rear')goal=fixedView(preset,geometry,r,aspect());
      }else if(last.replay||prefs.follow&&!reduced())goal=during(track.plan,time);
    }else if(tail){
      const elapsed=now-tail.start;
      if(elapsed<tail.remaining){
        frame.returnClip=tail.r;frame.returnTime=tail.r.duration+elapsed;
        request();
      }else tail=null;
    }
    if(rig){
      goal=rig;
      if(r&&subject){
        const stop=r.events.find(e=>e.ball===subject&&(e.kind==='out'||e.kind==='pot'))?.ms??r.duration;
        const [x,y]=position(r,subject,Math.min(stop,Math.max(0,time)));
        goal={...rig,x,y};
      }
      if(!r){frame.showCue=(last.remote||!!rig.stick||!!prefs.showStick)&&last.showCue;frame.showGuide=false}
    }
    if(transition){
      const t=clamp((now-transition.start)/transition.duration,0,1);
      const weight=ease(t);
      if(transition.pivot&&!r){
        const yaw=shot.azimuth_deg+delta(goal.yaw,transition.from.yaw)*(1-weight);
        const moving=CuePivot.sight({...shot,azimuth_deg:yaw},last.pivot,prefs.followCue);
        goal=rear(last.balls.cue,moving,height,aspect(),prefs.cueDepth);
      }else goal=blend(transition.from,goal,weight);
      if(transition.hide){
        frame.showCue=t>.77&&last.showCue;
        frame.showGuide=t>.9&&last.showGuide;
        frame.offset=last.offset+108*(1-ease((t-.77)/.23));
      }
      if(t===1){transition=null;onChange()}else if(!r||last.paused)request();
    }
    shown=goal;
    drawScene({...frame,framing:goal});
  }
  function drawScene(frame){
    try{stage.draw(frame)}
    catch(e){console.warn('3D 渲染失败',e);fallback()}
  }
  function observe(on,angle){
    walking=on;
    rig=on?walk(geometry,angle,aspect()):null;
    subject=null;
    glide(on?680:660);
    if(!on&&transition)transition.hide=true;
    request();
  }
  function visitCue(){
    const whole=rig?.stick==='handle';
    const {centre,azimuth,pitch,distance}=stage.rack.sideView(aspect(),whole);
    subject=null;
    rig={x:centre.z+geometry.width/2,y:centre.x+geometry.length/2,z:centre.y-geometry.radius,
      yaw:azimuth+180,pitch,dist:distance,fov:37,stick:whole?'whole':'handle'};
    glide(520);request();
    return whole?'整杆侧视':'后把实景'
  }
  const nextPocket=[0,0];
  function visitPocket(corner){
    if(!walking)return;
    const mouths=geometry.pockets.filter(p=>!!p[3]===corner);
    const n=nextPocket[+corner]++%mouths.length;
    subject=null;
    rig=pocketView(geometry,mouths[n],aspect());
    glide(560);request();
    return (corner?'角袋':'中袋')+' '+(n+1)+' / '+mouths.length;
  }
  function pin(){return shown&&{...shown}}
  function recall(name,frame){
    if(!frame)return;
    preset=name;subject=null;rig={...frame};glide(400);request();
  }
  function replayCamera(mode,id=null){
    preset=mode;subject=id;rig=null;
    if(mode==='free')rig=shown||walk(geometry,90,aspect());
    if(mode==='ball')rig={...shown,dist:1.05,pitch:26,fov:42,macro:0};
    glide(380);request();
  }
  function adjust(dx,dy,factor=1){
    if(!shown)return;
    if(!subject)preset='free';
    if(!rig||transition)rig=shown;
    rig=inspect(rig,dx,dy,factor);
    transition=null;request();
  }
  function focus(e){
    const balls=last.balls;
    const p=stage.point(e,balls,true);
    if(!p)return;
    const id=Object.keys(balls).find(k=>balls[k]===p);
    if(last.replay&&id){replayCamera('ball',id);return}
    preset='free';subject=null;
    rig={...shown,x:p[0],y:p[1],macro:0};
    glide(315);request();
  }
  function resetRig(){
    rig=subject=null;preset='follow';walking=false;track=transition=tail=null;
  }
  function settle(result,nextAngle,skip){
    resetRig();
    if(!spatial||skip||reduced()||!shown)return;
    const remaining=stage.duration(result)-result.duration;
    if(remaining>0)tail={r:result,remaining,start:performance.now()};
    glide(540+Math.abs(delta(shown.yaw,nextAngle))*3,215);
    if(transition)transition.hide=true;
  }
  await select(prefs.three);
  return {draw,resize,glide,settle,overview:flat.overview,select,observe,visitPocket,visitCue,adjust,focus,replayCamera,pin,recall,
    get walking(){return walking},get preset(){return preset},get subject(){return subject},
    get rack(){return stage?.rack??null},
    returnSounds(r){return stage?.returnSounds(r)},
    soundPosition(p){
      if(!p)return {pan:0,attenuation:1};
      if(spatial)return stage.soundPosition(p);
      const pan=canvas.clientHeight>canvas.clientWidth?2*p[0]/geometry.width-1:2*p[1]/geometry.length-1;
      return {pan:clamp(pan*.68,-.85,.85),attenuation:1};
    },
    get spatial(){return spatial},get failed(){return failed},get moving(){return !!transition},
    get height(){return height},
    set height(value){height=clamp(value,cueLevel.min,cueLevel.max);request()},
    stop:resetRig,
    point(e,balls){return stage?stage.point(e,balls):flat.point(e,balls,prefs.guide!=='off')},
    magnify(balls,angle){if(!spatial)flat.magnify(balls,angle)}
  };
}
