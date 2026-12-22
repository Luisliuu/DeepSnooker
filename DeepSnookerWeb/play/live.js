// Cue poses are disposable. Only a confirmed step can start the ball animation.
import {clamp,wrap} from './stroke.js';
import {delta} from './camera.js';

export function mixCue(a,b,t){
  const from=a.shot,to=b.shot;
  const mix=key=>from[key]+(to[key]-from[key])*t;
  return {shot:{
    azimuth_deg:wrap(from.azimuth_deg+delta(from.azimuth_deg,to.azimuth_deg)*t),
    left_mm:mix('left_mm'),up_mm:mix('up_mm'),elevation_deg:mix('elevation_deg')
  },offset:a.offset+(b.offset-a.offset)*t};
}

function unpack([azimuth_deg,left_mm,up_mm,elevation_deg,offset]){
  return {shot:{azimuth_deg,left_mm,up_mm,elevation_deg},offset};
}

export function liveCue(send,redraw){
  let version,seq=0,last=null,pending=null,sending=0,next=0,timer=0;
  let pose=null,frame=0,settleTimer=0,received=0,cursor=0,open=true;

  function cancelBlend(){
    cancelAnimationFrame(frame);frame=0;
    clearTimeout(settleTimer);settleTimer=0;
  }

  function reset(info){
    clearTimeout(timer);timer=0;
    cancelBlend();
    version=info.version;seq=info.seq;cursor=0;
    pending=last=pose=null;received=next=0;open=true;
  }
  // Never build a FIFO behind a slow request. The final unacknowledged
  // movement replaces older samples, and a strike carries its own exact pull.
  async function flush(){
    timer=0;
    if(sending>=2||!pending)return;
    const wait=next-performance.now();
    if(wait>0){timer=setTimeout(flush,wait);return}
    const packet={version,seq:++seq,cue:pending};
    // One extra sample may pass a delayed response. The server ignores
    // older sequence numbers, so the cue can never move back in time.
    pending=null;sending++;next=performance.now()+65;
    try{
      const reply=await send(packet);
      if(reply?.busy&&open&&packet.version===version&&last===packet.cue){
        pending=last;next=performance.now()+100;
      }
    }catch(error){
      if(packet.version===version&&packet.cue===last){
        last=null;
        // A subsequent poll repairs the session. Never resubmit a shot.
        if(!error.status&&open){pending=packet.cue;next=performance.now()+300}
      }
    }finally{
      sending--;
      if(pending&&!timer)flush();
    }
  }
  function offer(shot,pull){
    open=true;
    const cue=[shot.azimuth_deg,shot.left_mm,shot.up_mm,shot.elevation_deg,pull]
      .map(x=>Math.round(x*1000)/1000);
    if(last&&last.every((x,i)=>x===cue[i]))return;
    pending=last=cue;
    if(!timer)flush();
  }
  function stop(){
    cancelBlend();
    clearTimeout(timer);timer=0;pending=null;open=false;
  }
  function accept([id,values],base){
    if(id<=cursor)return;
    const now=performance.now(),gap=now-received;
    const from=pose||base,to=unpack(values);
    const duration=clamp(gap,60,110);
    cursor=id;received=now;
    cancelBlend();
    if(!from||matchMedia('(prefers-reduced-motion: reduce)').matches){
      pose=to;redraw();return;
    }
    function tick(){
      const t=clamp((performance.now()-now+12)/duration,0,1);
      pose=t===1?to:mixCue(from,to,t);
      redraw();
      if(t<1)frame=requestAnimationFrame(tick);
      else clearTimeout(settleTimer);
    }
    // A saturated GPU can stall animation frames while network callbacks
    // keep running. Submit the endpoint once, never a backlog of old poses.
    settleTimer=setTimeout(()=>{
      cancelAnimationFrame(frame);frame=0;
      pose=to;
      if(!document.hidden)redraw();
    },duration+16);
    // Produce a visible sample on receipt, even if WebGL misses its next frame.
    tick();
  }
  return {reset,offer,accept,stop,get pose(){return pose},get cursor(){return cursor},
    get moving(){return performance.now()-received<700}};
}

export function clockDisplay(el){
  let deadline=0,limit=0,previous='',running=false;
  function refresh(){
    if(!limit||document.hidden)return;
    const remaining=clamp(Math.ceil((deadline-performance.now())/1000),0,limit);
    const text=String(Math.floor(remaining/60)).padStart(2,'0')+':'+String(remaining%60).padStart(2,'0');
    if(text===previous)return;
    el.textContent=previous=text;
    el.classList.toggle('urgent',remaining<=10);
  }
  setInterval(refresh,150);
  return info=>{
    limit=info.remainingMs==null?0:info.seconds;
    el.hidden=!limit;
    if(!limit){running=false;return}
    const next=(info.received??performance.now())+info.remainingMs;
    if(!running||Math.abs(next-deadline)>220)deadline=next;
    running=true;refresh();
  };
}
