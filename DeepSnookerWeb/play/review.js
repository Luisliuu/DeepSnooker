import {names,clamp} from './stroke.js';

const $=id=>document.getElementById(id);
export function reviewControls({view,film,render,close,audio,music,allowSound}){
  const menu=$('cameraPreset'),seek=$('seek');
  const saved=new Map(),pin=$('pinView');
  let lastResult=null,serial=0;
  function select(){
    const v=view();
    menu.disabled=!v.spatial;
    menu.value=v.subject?'ball:'+v.subject:v.preset;
    const current=saved.has(menu.value);
    pin.dataset.recall=String(current);
    pin.textContent=current?'删除机位':'保存机位';
    pin.disabled=!current&&saved.size>=8;
    pin.title=pin.disabled?'本杆可保存八个机位，选中已有机位即可删除':'仅保留本杆的相机位置';
  }
  function show(){
    const f=film();
    if(!f?.replay)return;
    $('playPause').textContent=f.paused?(f.time>=f.result.duration?'重播':'播放'):'暂停';
    seek.value=Math.round(f.time);
    $('now').textContent=(Math.max(0,f.time)/1000).toFixed(2);
    seek.setAttribute('aria-valuetext',$('now').textContent+' 秒');
  }
  function open(){
    const f=film();
    if(lastResult!==f.result){saved.clear();serial=0;lastResult=f.result}
    seek.min=Math.floor(f.time);seek.max=Math.ceil(f.result.duration);
    const marks=$('marks');
    marks.replaceChildren();
    for(const event of f.result.events){
      if(event.support||!['rail','pot','contact'].includes(event.kind))continue;
      const mark=document.createElement('i');
      mark.className=event.kind;
      mark.style.left=(event.time_ms-seek.min)*100/(seek.max-seek.min)+'%';
      marks.append(mark);
    }
    $('total').textContent=(f.result.duration/1000).toFixed(2);
    menu.querySelectorAll('optgroup').forEach(el=>el.remove());
    for(const [mode,event] of [['impact','contact'],['pocket','pot']]){
      const option=Array.from(menu.options).find(o=>o.value===mode);
      option.disabled=!f.result.events.some(e=>e.kind===event&&!e.support);
    }
    const group=document.createElement('optgroup');
    group.label='跟随指定球';
    for(const id of Object.keys(f.result.start)){
      group.append(new Option('跟随'+(id==='cue'?'母球':names[id]||id),'ball:'+id));
    }
    menu.append(group);savedOptions();
    f.rate=Number($('speed').value);
    select();show();
  }
  function savedOptions(){
    menu.querySelector('[data-bookmarks]')?.remove();
    if(!saved.size)return;
    const group=document.createElement('optgroup');
    group.label='本杆收藏';group.dataset.bookmarks='';
    for(const name of saved.keys())group.append(new Option('机位 '+name.slice(4),name));
    menu.prepend(group);
  }
  pin.onclick=()=>{
    const v=view();
    if(!film()?.replay||!v.spatial)return;
    if(saved.has(menu.value)){
      saved.delete(menu.value);
      v.replayCamera('free');
    }else if(saved.size<8){
      const frame=v.pin();
      if(!frame)return;
      const name='pin-'+(++serial);
      saved.set(name,frame);
      // Saving a frame should not interrupt a moving follow shot.
      if(v.preset==='free')v.recall(name,frame);
    }
    savedOptions();select();
    if(!saved.has(menu.value)){
      pin.textContent=saved.size?'保存机位 ('+saved.size+'/8)':'保存机位';
    }
  };
  function jump(ms,pause=true){
    const f=film();
    if(!f?.replay)return;
    f.time=clamp(ms,Number(seek.min),f.result.duration);
    f.paused=pause;f.lastTime=performance.now();
    cancelAnimationFrame(f.frame);
    music?.focusShot(!pause);audio.reset(f.result,f.time);
    if(!pause){
      if(allowSound())audio.unlock();
      f.frame=requestAnimationFrame(f.tick);
    }
    show();render();
  }
  function toggle(){
    const f=film();
    if(f?.replay)jump(f.time>=f.result.duration?Number(seek.min):f.time,!f.paused);
  }
  function key(e){
    const f=film();
    if(!f?.replay)return false;
    if(e.key==='Escape')close();
    else if(e.target.tagName==='SELECT')return true;
    else if(e.key===' '){if(!e.repeat)toggle()}
    else if(['ArrowLeft','ArrowRight'].includes(e.key))jump(f.time+(e.key==='ArrowRight'?1:-1)*(e.shiftKey?100:16));
    else return true;
    e.preventDefault();return true;
  }
  $('playPause').onclick=toggle;
  $('restart').onclick=()=>jump(Number(seek.min),false);
  $('leave').onclick=close;
  $('nextEvent').onclick=()=>{
    const f=film();
    if(!f?.replay)return;
    const event=f.result.events.find(e=>!e.support&&e.time_ms>f.time+1);
    jump(event?.time_ms??f.result.duration);
  };
  seek.oninput=()=>jump(Number(seek.value));
  $('speed').onchange=e=>{
    const f=film();
    if(!f?.replay)return;
    f.rate=Number(e.target.value);
    jump(f.time,f.paused);
  };
  menu.onchange=()=>{
    const [mode,id]=menu.value.split(':');
    if(saved.has(mode))view().recall(mode,saved.get(mode));
    else view().replayCamera(mode,id);
    select();
    menu.blur();
  };
  return {open,show,select,key,pause(){if(film()?.replay&&!film().paused)jump(film().time)}};
}

// Capture an entire orbit or pinch, independently of the stroke controls.
// Swallow remaining pointers after a finger leaves a pinch.
export function lookAround(canvas,{view,enabled,changed}){
  const pointers=new Map();
  let pair=0;
  const separation=()=>{
    const [a,b]=Array.from(pointers.values());
    return Math.hypot(a.x-b.x,a.y-b.y);
  };
  function clear(){
    const ids=[...pointers.keys()];pointers.clear();
    for(const id of ids)if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
  }
  function adjust(dx,dy,factor){
    if(!enabled())return;
    view().adjust(dx,dy,factor);changed();
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!enabled()||e.button!==0||pointers.size>=2)return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,moved:false});
    if(pointers.size===2){
      for(const p of pointers.values())p.moved=true;
      pair=separation();
    }
  });
  canvas.addEventListener('pointermove',e=>{
    const p=pointers.get(e.pointerId);
    if(!p||!enabled())return;
    const dx=e.clientX-p.x,dy=e.clientY-p.y;
    if(!p.moved&&Math.hypot(dx,dy)<(e.pointerType==='touch'?6:3))return;
    p.x=e.clientX;p.y=e.clientY;p.moved=true;
    if(pointers.size===2){
      const next=separation();
      if(pair>10&&next>10)adjust(0,0,pair/next);
      pair=next;
    }else{
      const sensitivity=clamp(245/canvas.clientWidth,.2,.62);
      adjust(-dx*sensitivity,-dy*.21,1);
    }
  });
  canvas.addEventListener('pointerup',e=>{
    const p=pointers.get(e.pointerId);
    if(!p)return;
    if(!p.moved&&enabled()){view().focus(e);changed()}
    clear();
  });
  for(const type of ['pointercancel','lostpointercapture'])canvas.addEventListener(type,e=>{
    if(pointers.has(e.pointerId))clear();
  });
  canvas.addEventListener('wheel',e=>{
    if(!enabled())return;
    e.preventDefault();
    adjust(0,0,Math.exp(clamp(e.deltaY*(e.deltaMode?20:1),-220,220)*.00155));
  },{passive:false});
  $('near').onclick=()=>adjust(0,0,.82);
  $('far').onclick=()=>adjust(0,0,1/.82);
  return {clear};
}
