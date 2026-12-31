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
  let drag=null;
  const pane=$('posePanel'),face=$('face'),angle=$('angle'),svg=$('arc');
  const pivotPane=$('pivotPanel'),pivotButton=$('pivotToggle');
  function release(){
    const d=drag;drag=null;
    face.classList.remove('adjusting','touching');
    if(d&&d.el.hasPointerCapture(d.id))d.el.releasePointerCapture(d.id);
  }
  function close(){
    release();
    if(document.activeElement===face)face.blur();
    if(pane.hidden&&pivotPane.hidden)return;
    pane.hidden=pivotPane.hidden=true;
    pivotButton.setAttribute('aria-expanded','false');
    $('lift').setAttribute('aria-expanded','false');
    refresh();
  }
  function toggle(){
    if(!enabled()||drag)return;
    if(!pane.hidden){close();return}
    close();
    pane.hidden=false;
    $('lift').setAttribute('aria-expanded','true');
    refresh();angle.focus({preventScroll:true});
  }
  function paint(clearance,tip=read(),hit){
    const s=state();
    if(!s)return;
    $('contact').style.setProperty('--x',(50-tip.left_mm*41/s.tip_radius_mm)+'%');
    $('contact').style.setProperty('--y',(50-tip.up_mm*41/s.tip_radius_mm)+'%');
    $('hitRing').hidden=!hit;
    if(hit){
      $('contact').style.setProperty('--hit-x',(50-hit.left*41/s.tip_radius_mm)+'%');
      $('contact').style.setProperty('--hit-y',(50-hit.up*41/s.tip_radius_mm)+'%');
    }
    const d=description(tip),requested=clearance?.requested_deg??tip.elevation_deg;
    const actual=clearance?.allowed?clearance.effective_deg:requested;
    face.title=$('spin').textContent=d+(hit&&(tip.tip_crown_mm||Math.abs(hit.left-tip.left_mm)>.005)?
      ' · '+$('impactPoint').textContent:'');
    $('degrees').textContent=actual.toFixed(1)+'°';
    $('lift').title='设定 '+requested.toFixed(1)+'°，实际 '+actual.toFixed(1)+'°';
    if(pane.hidden)return;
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
    let msg=clearance?.raised?'避开'+obstacle+' · 设定 '+requested.toFixed(1)+'°':'拖动杆尾调节仰角';
    if(clearance&&!clearance.allowed)msg='球杆受阻 · 请调整方向';
    $('toolNote').textContent=msg;
  }
  function update(e){
    if(!drag||drag.id!==e.pointerId||!enabled())return;
    if(drag.el===face){
      const box=$('disc').getBoundingClientRect(),scale=state().tip_radius_mm/(box.width*.41);
      const x=(box.left+box.width/2-e.clientX)*scale,y=(box.top+box.height/2-e.clientY)*scale;
      change(Math.hypot(x,y)<Math.max(.4,scale*(drag.touch?3:1.5))?tipAt(0,0,state().tip_radius_mm):tipAt(x,y,state().tip_radius_mm));
    }else{
      const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
      if(Math.hypot(162-p.x,116-p.y)>22)change({elevation_deg:angleAt(p.x,p.y,state().max_elevation_deg)});
    }
  }
  for(const el of [face,angle]){
    el.addEventListener('pointerdown',e=>{
      if(!enabled()||!e.isPrimary||drag||e.button!==0)return;
      const touch=e.pointerType!=='mouse';
      if(el===face){
        close();face.classList.add('adjusting');
        face.classList.toggle('touching',touch);
      }
      e.preventDefault();el.setPointerCapture(e.pointerId);
      drag={el,id:e.pointerId,touch};update(e);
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
    if(!enabled())return false;
    const k=e.key.toLowerCase();
    if(k==='e'||k==='r'){
      if(!e.repeat){
        if(k==='r')toggle();
        else if(document.activeElement===face)close();
        else{close();face.focus({preventScroll:true})}
      }
    }else if(pane.hidden&&document.activeElement!==face)return false;
    else if(k==='escape'||(k==='enter'&&!e.target.closest('button'))){close()}
    else if(k.startsWith('arrow')){
      const dx=Number(k==='arrowleft')-Number(k==='arrowright'),dy=Number(k==='arrowup')-Number(k==='arrowdown');
      const tip=read(),s=state(),step=e.shiftKey ? .1 : .5;
      if(pane.hidden)change(tipAt(tip.left_mm+dx*step,tip.up_mm+dy*step,s.tip_radius_mm));
      else change({elevation_deg:clamp(tip.elevation_deg+(dy-dx)*step,0,s.max_elevation_deg)});
    }else return false;
    e.preventDefault();return true;
  }
  $('neutral').onclick=()=>{if(enabled())change({elevation_deg:centered().elevation_deg})};
  $('centerTip').onclick=()=>{if(enabled()){close();change({left_mm:0,up_mm:0})}};
  $('done').onclick=close;
  $('lift').onclick=toggle;
  pivotButton.onclick=()=>{
    if(!enabled()||drag)return;
    if(!pivotPane.hidden){close();$('table').focus({preventScroll:true});return}
    close();
    pivotPane.hidden=false;
    pivotButton.setAttribute('aria-expanded','true');
    refresh();
  };
  $('pivotDone').onclick=()=>{close();$('table').focus({preventScroll:true})};
  return {paint,key,release,close,get open(){return !pane.hidden||!pivotPane.hidden},get dragging(){return !!drag}};
}
