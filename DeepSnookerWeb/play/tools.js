import {angleAt,tipAt,centered,clamp,names} from './stroke.js';

const $=id=>document.getElementById(id);
function arc(lo,hi){
  const at=a=>[162-119*Math.cos(a*Math.PI/180),116-119*Math.sin(a*Math.PI/180)].join(' ');
  return 'M'+at(lo)+'A119 119 0 0 1 '+at(hi);
}
function description(tip){
  const {left_mm:x,up_mm:y}=tip;
  const label=(v,a,b)=>Math.abs(v)<.05?'':(v>0?a:b)+' '+Math.abs(v).toFixed(1);
  const parts=[label(x,'左','右'),label(y,'高','低')].filter(Boolean);
  return parts.length?parts.join(' · ')+' mm':'中杆 · 无侧旋';
}

export function poseTools({read,state,change,enabled,refresh}){
  let mode=null,drag=null;
  const pane=$('posePanel'),face=$('face'),angle=$('angle'),svg=$('arc');
  function release(){
    const d=drag;drag=null;
    if(d&&d.el.hasPointerCapture(d.id))d.el.releasePointerCapture(d.id);
  }
  function close(){
    release();
    if(!mode)return;
    mode=null;pane.hidden=true;
    for(const id of ['tip','lift'])$(id).setAttribute('aria-expanded','false');
    refresh();
  }
  function toggle(next){
    if(!enabled()||drag)return;
    if(mode===next){close();return}
    mode=next;
    const spin=mode==='tip';
    pane.hidden=false;face.hidden=!spin;angle.hidden=spin;
    $('toolTitle').textContent=spin?'母球打点':'球杆仰角';
    $('neutral').textContent=spin?'回中':'自动';
    for(const id of ['tip','lift'])$(id).setAttribute('aria-expanded',String(id===next));
    refresh();
    (spin?face:angle).focus({preventScroll:true});
  }
  function paint(clearance,tip=read()){
    const s=state();
    if(!s)return;
    for(const el of [$('disc'),$('miniBall')]){
      const radius=el===$('disc')?41:36;
      el.style.setProperty('--x',(50-tip.left_mm*radius/s.tip_radius_mm)+'%');
      el.style.setProperty('--y',(50-tip.up_mm*radius/s.tip_radius_mm)+'%');
    }
    const d=description(tip),requested=clearance?.requested_deg??tip.elevation_deg;
    const actual=clearance?.allowed?clearance.effective_deg:requested;
    $('tip').title=d;
    $('degrees').textContent=actual.toFixed(1)+'°';
    $('lift').title='设定 '+requested.toFixed(1)+'°，实际 '+actual.toFixed(1)+'°';
    if(!mode)return;
    let msg=d;
    if(mode==='lift'){
      const limit=s.max_elevation_deg;
      $('blocked').setAttribute('d',arc(0,limit));
      $('allowed').setAttribute('d',(clearance?.ranges_deg??[]).map(pair=>arc(...pair)).join(' '));
      $('shaft').setAttribute('transform','rotate('+actual+' 162 116)');
      $('asked').setAttribute('transform','rotate('+requested+' 162 116)');
      $('angleValue').textContent=actual.toFixed(1)+'°';
      angle.setAttribute('aria-valuemax',limit);
      angle.setAttribute('aria-valuenow',requested);
      angle.setAttribute('aria-valuetext',$('lift').title);
      const obstacle=clearance?.ball?(names[clearance.ball]||'障碍球'):'库边';
      msg=clearance?.raised?'避开'+obstacle+' · 设定 '+requested.toFixed(1)+'°':'拖动杆尾调节仰角';
    }
    if(clearance&&!clearance.allowed)msg='球杆受阻 · 请调整方向';
    $('toolNote').textContent=msg;
  }
  function update(e){
    if(!drag||drag.id!==e.pointerId||!enabled())return;
    if(mode==='tip'){
      const box=$('disc').getBoundingClientRect(),scale=state().tip_radius_mm/(box.width*.41);
      const x=(box.left+box.width/2-e.clientX)*scale,y=(box.top+box.height/2-e.clientY)*scale;
      change(Math.hypot(x,y)<.4?tipAt(0,0,state().tip_radius_mm):tipAt(x,y,state().tip_radius_mm));
    }else{
      const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
      if(Math.hypot(162-p.x,116-p.y)>22)change({elevation_deg:angleAt(p.x,p.y,state().max_elevation_deg)});
    }
  }
  for(const el of [face,angle]){
    el.addEventListener('pointerdown',e=>{
      if(!enabled()||!e.isPrimary||drag||e.button!==0)return;
      e.preventDefault();el.setPointerCapture(e.pointerId);
      drag={el,id:e.pointerId};update(e);
    });
    el.addEventListener('pointermove',update);
    el.addEventListener('pointerup',e=>{if(drag?.id===e.pointerId){update(e);release()}});
    for(const type of ['pointercancel','lostpointercapture'])el.addEventListener(type,e=>{
      if(drag?.id===e.pointerId)release();
    });
    el.addEventListener('contextmenu',e=>e.preventDefault());
  }
  document.addEventListener('pointerdown',e=>{if(drag&&e.pointerId!==drag.id)release()},true);
  function key(e){
    const k=e.key.toLowerCase();
    if(k==='e'||k==='r'){
      if(!e.repeat)toggle(k==='e'?'tip':'lift');
    }else if(!mode)return false;
    else if(k==='escape'||(k==='enter'&&!e.target.closest('button'))){close()}
    else if(k.startsWith('arrow')){
      const dx=Number(k==='arrowleft')-Number(k==='arrowright'),dy=Number(k==='arrowup')-Number(k==='arrowdown');
      const tip=read(),s=state(),step=e.shiftKey ? .1 : .5;
      if(mode==='tip')change(tipAt(tip.left_mm+dx*step,tip.up_mm+dy*step,s.tip_radius_mm));
      else change({elevation_deg:clamp(tip.elevation_deg+(dy-dx)*step,0,s.max_elevation_deg)});
    }else return false;
    e.preventDefault();return true;
  }
  $('neutral').onclick=()=>{
    if(enabled())change(mode==='tip'?{left_mm:0,up_mm:0}:{elevation_deg:centered().elevation_deg});
  };
  $('done').onclick=close;
  $('tip').onclick=()=>toggle('tip');
  $('lift').onclick=()=>toggle('lift');
  return {paint,key,release,close,get open(){return !!mode},get dragging(){return !!drag}};
}
