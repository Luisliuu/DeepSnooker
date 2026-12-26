// Public, read-only announcements live in the first 2 KiB of the unlocalised
// home page. No session, game polling response or HTML renderer is involved.
const seenKey='ds.match.bulletin';
const marker='<script type="application/json" id="ds-bulletin">';

export function parseBulletin(prefix,now=Date.now()){
  const pos=prefix.indexOf(marker),end=prefix.indexOf('</script>',pos+marker.length);
  if(pos<0||end<0)return null;
  try{
    const item=JSON.parse(prefix.slice(pos+marker.length,end));
    if(typeof item?.id!=='string'||!/^[\w.-]{1,64}$/.test(item.id)||
       !Number.isSafeInteger(item.until)||item.until<=now||
       ![item.zh,item.en].every(s=>typeof s==='string'&&s.trim()&&s.length<=360))return null;
    return item;
  }catch{return null}
}

function display(item,done){
  const en=document.documentElement.lang.startsWith('en');
  const bar=document.createElement('aside'),label=document.createElement('strong');
  const track=document.createElement('div'),message=document.createElement('span');
  const close=document.createElement('button');
  bar.id='matchBulletin';
  label.textContent=en?'News':'公告';
  message.textContent=en?item.en:item.zh;
  track.setAttribute('role','status');
  track.setAttribute('aria-atomic','true');
  track.append(message);
  close.type='button';
  close.setAttribute('aria-label',en?'Dismiss announcement':'关闭公告');
  close.textContent='×';
  bar.append(label,track,close);
  document.body.append(bar);
  let motion,closed=false;
  const size=new ResizeObserver(()=>{if(!closed)document.body.style.setProperty('--bulletin-space',bar.offsetHeight+'px')});
  size.observe(bar);
  function finish(){
    if(closed)return;
    closed=true;
    size.disconnect();
    document.removeEventListener('visibilitychange',pause);
    motion?.cancel();
    bar.remove();
    document.body.style.removeProperty('--bulletin-space');
    done();
  }
  close.addEventListener('pointerdown',e=>e.stopPropagation());
  close.addEventListener('keydown',e=>e.stopPropagation());
  close.addEventListener('click',finish);
  // A short dwell makes the beginning readable even on a narrow display.
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  function pause(){
    if(document.hidden)motion?.pause();
    else if(motion?.playState==='paused')motion.play();
  }
  document.addEventListener('visibilitychange',pause);
  const width=message.offsetWidth;
  const duration=Math.min(48000,Math.max(11000,(width+38)*1000/47));
  if(!reduced){
    motion=message.animate([{transform:'translateX(0)'},{transform:'translateX(-100%)'}],
      {delay:2200,duration,easing:'linear',fill:'forwards'});
    motion.onfinish=finish;
  }else{
    bar.classList.add('still');
    motion=message.animate([{},{}],{duration:Math.max(18000,duration)});
    motion.onfinish=finish;
  }
  return finish;
}

// Start only on a match, never in practice, tutorials or the spectator view.
export function matchAnnouncements(canShow){
  let timer,request,lastTag,pending,seen,dismiss,stopped=false;
  const visible=()=>!stopped&&!document.hidden&&document.body.classList.contains('competing');
  function shown(id){
    if(seen===id)return true;
    try{return localStorage.getItem(seenKey)===id}catch{return false}
  }
  function plan(ms){
    clearTimeout(timer);
    if(visible())timer=setTimeout(check,ms);
  }
  async function check(){
    if(!visible())return;
    if(request)return plan(1500);
    if(!pending){
      const controller=request=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),5000);
      try{
        const headers={Range:'bytes=0-2047'};
        if(lastTag)headers['If-None-Match']=lastTag;
        const res=await fetch('/',{headers,signal:controller.signal,cache:'no-store',
          mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
        if(res.status===206||res.status===200){
          const reader=res.body.getReader(),buf=new Uint8Array(2048);
          let length=0;
          try{
            while(length<buf.length){
              const {done,value}=await reader.read();
              if(done)break;
              const part=value.subarray(0,buf.length-length);
              buf.set(part,length);
              length+=part.length;
            }
          }finally{reader.cancel().catch(()=>{})}
          pending=parseBulletin(new TextDecoder().decode(buf.subarray(0,length)));
          lastTag=res.headers.get('etag');
        }
      }catch{/* An offline notice board must never affect the table. */}
      finally{clearTimeout(timeout);request=null}
    }
    if(!visible())return;
    if(pending&&!shown(pending.id)&&pending.until>Date.now()){
      if(dismiss||!canShow())return plan(1500);
      const item=pending;
      dismiss=display(item,()=>{dismiss=null});
      seen=item.id;
      try{localStorage.setItem(seenKey,seen)}catch{}
    }
    pending=null;
    plan(60000+Math.random()*6000);
  }
  function wake(){
    clearTimeout(timer);
    if(!visible()){request?.abort();return}
    plan(1200);
  }
  document.addEventListener('visibilitychange',wake);
  window.addEventListener('pageshow',wake);
  function hide(){clearTimeout(timer);request?.abort()}
  window.addEventListener('pagehide',hide);
  wake();
  return ()=>{stopped=true;hide();dismiss?.();
    window.removeEventListener('pagehide',hide);
    document.removeEventListener('visibilitychange',wake);
    window.removeEventListener('pageshow',wake)};
}
