import {tableView} from './view.js';
import {rear,blend,ease,delta,planCamera,during} from './camera.js';
import {clamp} from './stroke.js';

const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
export async function playerViews(canvas,geometry,prefs,onChange){
  const $=id=>document.getElementById(id),gl=$('perspective');
  const flat=tableView(canvas,$('cloth'),$('loupe'),geometry);
  let stage,spatial=false,last=null,shown=null,transition=null,track=null,tail=null;
  let raf=0,height=12,failed=false;
  const aspect=()=>Math.max(.25,gl.clientWidth/Math.max(1,gl.clientHeight));
  function resize(){
    if(spatial)stage.resize();else flat.resize();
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
    $('mode').textContent=spatial?'全台':'杆后';
    $('mode').title=spatial?'切换到 2D 俯视图':'切换到 3D 杆后视角';
    canvas.setAttribute('aria-label',spatial?'杆后视角。横拖瞄准，竖拖改变观察高度。':'全台俯视。点选目标或横拖瞄准。');
    shown=transition=track=tail=null;
    resize();
  }
  async function select(value){
    if(value&&!stage&&!failed){
      try{
        const {createSpatial}=await import('./spatial.js');
        stage=createSpatial(gl,geometry);
      }catch(e){
        console.warn('无法创建杆后视图',e);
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
    if(input.result){
      // The replay clock already runs on requestAnimationFrame.
      cancelAnimationFrame(raf);raf=0;render(performance.now());
    }else request();
  }
  function request(){
    if(!raf)raf=requestAnimationFrame(now=>{raf=0;render(now)});
  }
  function render(now){
    if(!last)return;
    if(!spatial){flat.draw(last);return}
    const {result:r,time=0,shot}=last;
    const live=r&&time>=0;
    const frame={...last,playing:live?r:null,pull:last.offset};
    let goal=rear((r?.start||last.balls).cue,shot,height,aspect());
    if(r){
      tail=null;
      if(!track)track=planCamera(r,goal,aspect());
      if(prefs.follow&&!reduced())goal=during(track,time);
    }else if(tail){
      const elapsed=now-tail.start;
      if(elapsed<tail.remaining){
        frame.returnClip=tail.r;frame.returnTime=tail.r.duration+elapsed;
        request();
      }else tail=null;
    }
    if(transition){
      const t=clamp((now-transition.start)/transition.duration,0,1);
      const weight=ease(t);
      if(transition.pivot&&!r){
        const yaw=shot.azimuth_deg+delta(goal.yaw,transition.from.yaw)*(1-weight);
        goal=rear(last.balls.cue,{...shot,azimuth_deg:yaw},height,aspect());
      }else goal=blend(transition.from,goal,weight);
      if(transition.hide){
        frame.showCue=t>.77&&last.showCue;
        frame.showGuide=t>.9&&last.showGuide;
        frame.offset=last.offset+108*(1-ease((t-.77)/.23));
      }
      if(t===1){transition=null;onChange()}else if(!r)request();
    }
    shown=goal;
    try{stage.draw({...frame,framing:goal})}
    catch(e){console.warn('3D 渲染失败',e);fallback()}
  }
  function settle(result,nextAngle,skip){
    track=transition=tail=null;
    if(!spatial||skip||reduced()||!shown)return;
    const remaining=stage.duration(result)-result.duration;
    if(remaining>0)tail={r:result,remaining,start:performance.now()};
    glide(540+Math.abs(delta(shown.yaw,nextAngle))*3,215);
    if(transition)transition.hide=true;
  }
  await select(prefs.three);
  return {draw,resize,glide,settle,select,
    get spatial(){return spatial},get failed(){return failed},get moving(){return !!transition},
    get height(){return height},
    set height(value){height=clamp(value,6,54);request()},
    stop(){transition=track=tail=null},
    point(e,balls){return (spatial?stage:flat).point(e,balls)},
    magnify(balls,angle){if(!spatial)flat.magnify(balls,angle)}
  };
}
