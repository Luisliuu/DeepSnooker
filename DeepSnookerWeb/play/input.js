import {clamp,pullDistance} from './stroke.js';

// Use the two pointer timestamps. A slow WebGL frame between handlers must
// not turn a quick tap into a long press.
export function isAimTap(gesture,up,spatial){
  if(gesture.kind!=='aim'||gesture.moved||gesture.inspecting)return false;
  const duration=up.timeStamp-gesture.started;
  return duration>=0&&duration<=(spatial?320:480);
}

// A gesture has one job. After the drag threshold, commit to a single
// axis. Subtract the threshold so the first visible movement is small.
export function aimingDrag({spatial,touch,dial=false,width}){
  const dead=dial?(touch?3:1):(touch?7:3);
  const reach=clamp(790/width,.9,1.9);
  const gain=spatial?(touch ? .075*reach:.042):(touch ? .13*reach:.078);
  const ramp=touch?50:65;
  const trim=value=>Math.sign(value)*Math.max(0,Math.abs(value)-dead);
  const normal=x=>gain*(x-.76*Math.sign(x)*ramp*(1-Math.exp(-Math.abs(x)/ramp)));
  let axis=null,previous=0;
  return (dx,dy,shift=false)=>{
    if(!axis){
      const x=Math.abs(dx),y=Math.abs(dy);
      if(Math.max(x,y)<=dead)return null;
      if(spatial&&!dial&&Math.abs(x-y)<dead*.6&&Math.max(x,y)<dead*2)return null;
      axis=spatial&&!dial&&y>x?'height':'aim';
    }
    if(axis==='height')return {pitch:-trim(dy)*(touch ? .16:.12)};
    const x=trim(dx),fine=shift||dial;
    // Integrate just the new interval, including on Shift down and up.
    // Identical endpoints give the same turn regardless of event rate.
    const delta=fine?(x-previous)*(spatial ? .003:.006):normal(x)-normal(previous);
    previous=x;
    return {degrees:-delta,fine};
  };
}

// The resting handle is the ONLY surface that fires on release. Grabbing
// an already set handle retains its offset instead of jumping to the finger.
export function powerDrag({start,amount,touch,top,span,handle}){
  span=Math.max(1,span);
  const offset=start-(top+amount*span);
  const onHandle=Math.abs(offset)<=Math.min(handle/2+4,span*.2);
  const pull=onHandle&&!amount;
  const value=(dx,dy)=>{
    if(Math.abs(dx)>(touch?62:52))return null;
    if(pull)return pullDistance(dy,span,touch);
    return clamp(onHandle?amount+dy/span:(start+dy-top)/span,0,1);
  };
  return {kind:pull?'pull':'set',value};
}

// Native click still supports keyboard and assistive input. A long press
// consumes the synthetic click on release, so no extra step is applied.
export function holdToNudge(button,nudge){
  let timer,pointer,repeated=false;
  function stop(){
    clearTimeout(timer);pointer=null;
  }
  function tick(){
    if(pointer==null||button.disabled||!button.hasPointerCapture(pointer)){stop();return}
    repeated=true;nudge();timer=setTimeout(tick,85);
  }
  button.addEventListener('pointerdown',e=>{
    if(e.button!==0||!e.isPrimary||pointer!=null)return;
    pointer=e.pointerId;repeated=false;
    button.setPointerCapture(pointer);
    timer=setTimeout(tick,330);
  });
  button.addEventListener('pointermove',e=>{
    if(e.pointerId!==pointer)return;
    const r=button.getBoundingClientRect();
    if(e.clientX<r.left-8||e.clientX>r.right+8||e.clientY<r.top-8||e.clientY>r.bottom+8){
      repeated=true;stop();
    }
  });
  for(const type of ['pointerup','lostpointercapture','pointercancel'])button.addEventListener(type,stop);
  window.addEventListener('blur',stop);
  button.addEventListener('contextmenu',e=>e.preventDefault());
  button.addEventListener('click',e=>{
    if(!repeated||!e.detail)nudge();
    repeated=false;
  });
}
