'use strict';
(()=>{
  const symbols={
    box:'M3 7 12 2 21 7V17L12 22 3 17ZM3 7l9 5 9-5M12 12v10M7 5l9 5',
    top:'M3 5h18v14H3z M12 5v14M7 5v14M7 9a3 3 0 0 0 0 6',
    eye:'M2 12Q12 -2 22 12Q12 26 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    focus:'M3 8V3H8M16 3h5v5M21 16v5h-5M8 21H3v-5M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
    side:'M2 17h20M15 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M22 8l-5 2',
    club:'M3 19h18V5H3v14M3 5l5 4h8l5-4M8 9v6h8V9M3 19l5-4M21 19l-5-4',
    bridge:'M3 15L9 10L12 13L18 7L21 10M2 19H22M14 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    track:'M2 8h7M3 12h4M1 16h8M22 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0',
    bookmark:'M6 3H18V21L12 16 6 21ZM9 9H15M12 6V12',
    recall:'M6 3H18V21L12 16 6 21ZM9 9l2 2 4-4',
    clean:'M3 5h18v14H3zM7 16h4M16 8h2',
    full:'M3 9V3H9M15 3h6v6M21 15v6h-6M9 21H3v-6',
    video:'M3 6h12v12H3zM15 10l6-4v12l-6-4z',
    mouse:'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0zM12 3v6M5 10h14',
    start:'M5 5v14M19 5 9 12l10 7z',
    prev:'M5 5v14M18 6l-6 6 6 6',
    next:'M19 5v14M6 6l6 6-6 6',
    contact:'M12 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M22 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 3V5M12 19v2',
    aim:paths.aim,edit:'M6 2 3 5l3 3M3 5h9M2 12v9h9M18 22l3-3-3-3M21 19h-6M22 12V3h-6M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    shoot:'M1 17 14 10M2 19l12-8M23 8a3 3 0 1 1-6 0 3 3 0 1 1 6 0'
  };
  Object.assign(paths,symbols);
  for(const b of document.querySelectorAll('[data-glyph]')){
    b.insertAdjacentHTML('afterbegin',icon(b.dataset.glyph));
    if(b.title)b.setAttribute('aria-label',b.title)
  }
  const opt=art.options;
  try{opt.followCue=localStorage.getItem('ds.play.followCue')==='1'}catch{}
  const woods={walnut:'胡桃木',mahogany:'红木',graphite:'石墨灰'};
  const {cloths}=art;
  const venues={club:'英式会所',theatre:'克鲁斯堡风格',hall:'公共球房'};
  const tones={white:'亮白',ivory:'象牙白',cream:'奶油黄'},wear={new:'新球',used:'旧球'};
  const {rack}=art, choices={finish:woods,baize:cloths,venue:venues,cueModel:rack.designs,cueTone:tones,cueWear:wear};
  for(const [key,items] of Object.entries(choices))try{
    const stored=localStorage.getItem('ds-'+key);
    if(Object.hasOwn(items,stored))opt[key]=stored
  }catch{}
  rack.restoreCue(opt,'ds-');
  // Use the ordinary orbit camera so these views can be adjusted, saved
  // and exported exactly like a manually framed teaching shot.
  function detailCamera(key,at=playing?elapsed:Infinity){
    const scale=Math.max(1,1.65*art.canvas.height/art.canvas.width);
    const shot=source()||preview;
    const matches=code=>(key!=='centre'||code[1]==='M')&&(key!=='corner'||code[1]!=='M');
    const events=shot?.events.filter(e=>e.kind==='pot'&&matches(e.pocket))||[];
    const event=events.filter(e=>e.ms<=at).at(-1)||events[0];
    const caught=state?.caught?.filter(([,code])=>matches(code));
    const code=event?.pocket||caught?.at(-1)?.[1]||(key==='centre'?'RM':'RT');
    const c=art.chutes.get(code),side=Math.sign(c.z),end=Math.sign(c.x);
    const orbit=(x,z,targetY,azimuth,pitch,distance)=>{
      cancelInput();
      // These are room portraits. Keep the camera inside the set when
      // the production panel or a portrait screen narrows the canvas.
      const room=key==='house'||key==='reverse';
      distance=room?Math.min(8.14,distance*scale):distance*scale;
      Object.assign(opt,{camera:'orbit',lens:37,target:[z+.889,x+1.7845],targetY,azimuth,pitch,distance})
    };
    if(key==='lights')orbit(0,0,.41,-19,5,4.49);
    else if(key==='reverse'){
      if(opt.venue==='theatre')orbit(0,0,.125,68,18,6.15);
      else if(opt.venue==='hall')orbit(0,0,.16,-156,14,5.73);
      else orbit(0,0,.26,158,9,5.13)
    }else if(key==='house'){
      if(opt.venue==='theatre')orbit(0,0,.48,-89,5,7.28);
      else if(opt.venue==='hall')orbit(0,0,.282,-69,13,6.33);
      else orbit(0,0,.27,-62,8,5.32)
    }else if(key==='net'){
      const yaw=end?end*44:-15;
      orbit(c.baseX,c.baseZ,-.085,side>0?yaw:180-yaw,5,.41)
    }else if(key==='slide'){
      const n=(shot?.caught_start||state?.caught||[]).filter(pair=>pair[1]===code).length+events.filter(e=>e.pocket===code).length;
      const length=c.extent+c.extension(n);
      const yaw=end?end*35:15;
      orbit(c.baseX+c.sign*length*.43,c.baseZ,-.112,side>0?yaw:180-yaw,8,.15+length*1.31)
    }else if(end)orbit(1.79*end,.898*side,.014,-end*(side>0?134:46),41,.445);
    else orbit(0,.927*side,.014,side>0?164:16,41,.424)
  }
  $('tableFinish').onclick=()=>{
    $('tools').open=false;
    const buttons=(items,attr,selected)=>Object.entries(items).map(([id,item])=>
      '<button data-'+attr+'="'+id+'" aria-pressed="'+(id===selected)+'">'+
        (attr==='finish'||attr==='baize'?'<span></span>':'')+(item.name||item)+'</button>').join('');
    let part='splice',roll=0;
    show('球杆与球房','<div class="equipment">'+
      '<div class="cueModels">'+buttons(rack.designs,'model',opt.cueModel)+'</div>'+
      '<div id="cueBuilder"></div>'+
      '<div class="lightbox"><canvas id="cueDetail" width="1248" height="408" aria-label="球杆细节，拖动旋转"></canvas>'+
      '<span>拖动旋转 · 双击复位</span></div>'+
      '<div class="detailNav">'+buttons({whole:'全杆',grain:'前节',tip:'杆头',face:'击球面',joint:'接牙',splice:'插花',butt:'后把'},'part',part)+'</div>'+
      '<p id="timber"></p><button id="matchCue">按场景配杆 · '+rack.designs[rack.matchingCue(opt)].name+'</button>'+
      '<h3>球桌木饰</h3><div class="finishes">'+buttons(woods,'finish',opt.finish)+'</div>'+
      '<div class="ballOptions"><div><h3>母球颜色</h3><div class="rackOptions">'+buttons(tones,'tone',opt.cueTone)+'</div></div>'+
      '<div><h3>母球成色</h3><div class="rackOptions">'+buttons(wear,'wear',opt.cueWear)+'</div></div></div>'+
      '<h3>台呢外观</h3><div class="finishes cloths">'+buttons(cloths,'baize',opt.baize)+'</div>'+
      '<div class="rackOptions tableDetails"><button data-detail="corner">底袋近景</button>'+
      '<button data-detail="centre">中袋近景</button><button data-detail="net">袋网特写</button>'+
      '<button data-detail="slide">接球滑道</button><button data-detail="lights">顶灯全景</button></div>'+
      '<h3>球房</h3><div class="rackOptions">'+buttons(venues,'venue',opt.venue)+'</div>'+
      '<div class="rackOptions tableDetails"><button data-detail="house">'+
      ({theatre:'球员入口',hall:'吧台方向',club:'会所正景'})[opt.venue]+'</button><button data-detail="reverse">'+
      ({theatre:'看台全景',hall:'临窗卡座',club:'会所反向'})[opt.venue]+'</button></div></div>');
    const canvas=$('cueDetail');
    let frame=0,drag=null;
    const syncCue=rack.cueControls($('cueBuilder'),(patch,detail)=>{
      rack.configureCue(opt,patch);rack.saveCue(opt,'ds-');
      $('content').querySelector('[data-part="'+detail+'"]').click();repaint()
    });
    function draw(){
      frame=0;
      const {preset,note}=syncCue(opt);
      for(const b of $('content').querySelectorAll('[data-model]'))b.setAttribute('aria-pressed',b.dataset.model===preset);
      $('matchCue').disabled=preset===rack.matchingCue(opt);
      $('timber').textContent=note+' · 杆头 9.5 mm';
      rack.inspect(canvas,opt,part,roll)
    }
    function refresh(){
      if(!frame)frame=requestAnimationFrame(draw)
    }
    canvas.onpointerdown=e=>{
      if(e.button!==0)return;
      canvas.setPointerCapture(e.pointerId);drag={id:e.pointerId,y:e.clientY,x:e.clientX,roll}
    };
    canvas.onpointermove=e=>{
      if(drag?.id!==e.pointerId)return;
      roll=drag.roll+((e.clientY-drag.y)+(e.clientX-drag.x)*.4)*.032;refresh()
    };
    canvas.onlostpointercapture=()=>{drag=null};
    canvas.ondblclick=()=>{roll=0;refresh()};
    for(const item of $('content').querySelectorAll('button'))item.onclick=()=>{
      if(item.id==='matchCue'){
        $('content').querySelector('[data-model="'+rack.matchingCue(opt)+'"]').click();
        return
      }
      if(item.dataset.detail){
        $('dialog').close();detailCamera(item.dataset.detail);
        repaint();return
      }
      for(const peer of item.parentElement.children)peer.setAttribute('aria-pressed',peer===item);
      const {model,venue,finish,baize,tone,wear,part:section}=item.dataset;
      if(section){part=section;roll=0;refresh();return}
      if(model){
        rack.configureCue(opt,{cueModel:model});rack.saveCue(opt,'ds-');
        refresh();repaint();return
      }
      const values={venue,baize,finish,cueTone:tone,cueWear:wear};
      const key=Object.keys(values).find(k=>values[k]);
      opt[key]=values[key];
      try{localStorage.setItem('ds-'+key,opt[key])}catch{}
      if(!tone&&!wear)$('dialog').close();
      repaint()
    };
    $('dialog').addEventListener('close',()=>{cancelAnimationFrame(frame);rack.release()},{once:true});
    draw()
  };
  const cameras=Array.from(document.querySelectorAll('[data-cam]'));
  const viewLayers=['dots','trail','cueStick','stats','hand','followCue'];
  const layers=[...viewLayers,'guide','hold'];
  // Keep keyboard, director API and production controls on the same handlers.
  const mirrors=[];
  for(const source of [...cameras,...layers.map($)]){
    const button=document.createElement('button');
    button.textContent=source.dataset.cam?source.textContent:source.parentElement.textContent;
    button.onclick=()=>{source.click();sync()};
    $(source.dataset.cam?'angles':'overlays').append(button);
    mirrors.push([source,button])
  }
  for(const button of document.querySelectorAll('[data-copy]')){
    button.onclick=()=>$(button.dataset.copy).click()
  }
  let saved=null,capturing=false,navDrag=null,lastHeld=null,previousTime=-1;
  let activeClip=null,painted=null;
  const normalHint=$('viewHint').innerHTML;
  let previousRig=false;
  const cueRig=()=>opt.camera==='cue'&&!edit;
  const defaultRig={cueHeight:opt.cueHeight,cueDistance:opt.cueDistance};
  const resetRig=()=>Object.assign(opt,defaultRig);
  const rigDistance=value=>clamp(value,.29,1.60);
  const source=()=>playing||last;
  function sync(){
    if(previousRig!==cueRig()){
      previousRig=cueRig();
      $('viewHint').innerHTML=previousRig?'左键横拖瞄准 · 竖拖升降 · Shift 精调 · 滚轮推拉 · 双击复位':normalHint;
      table.style.cursor=previousRig?'move':'crosshair'
    }
    if(!previousRig){
      const hand=opt.camera==='bridge'&&art.bridge;
      if(hand)$('viewHint').textContent=(hand.deck?'库上手架':hand.height_mm>65?'高架手架':'开放式手架')+
        ' · 杆头至手架 '+hand.axial_mm+' mm · '+(hand.fallback?'建议加用架杆器':hand.supported+' 指支撑')+
        (hand.pivotFallback?' · 手架已避让':'');
      else if($('viewHint').innerHTML!==normalHint)$('viewHint').innerHTML=normalHint
    }
    for(const b of cameras){
      const active=opt.camera===b.dataset.cam;
      b.classList.toggle('active',active);b.setAttribute('aria-pressed',active)
    }
    $('cameraRecall').disabled=!saved;
    for(const k of viewLayers)$(k).checked=opt[k];
    if(!$('production').hidden){
      for(const [source,button] of mirrors){
        button.disabled=source.disabled;
        button.setAttribute('aria-pressed',source.dataset.cam?source.getAttribute('aria-pressed'):String(source.checked))
      }
      document.querySelector('[data-copy="cameraRecall"]').disabled=!saved
    }
    if(!state)return;
    $('az').disabled=blocked();$('az').value=shot.azimuth_deg;fill($('az'));
    $('context').hidden=!!playing;
    const clip=source();
    for(const k of ['impact','previous','next','startFrame'])$(k).disabled=!clip||busy||(!playing&&computerTurn())||auto;
    if(clip!==activeClip){
      activeClip=clip;
      $('ticks').innerHTML=(clip?.events||[]).filter(e=>!e.support).map(e=>
        '<i style="left:'+100*e.ms/Math.max(1,art.duration(clip))+'%;background:'+({contact:'#e8b276',pot:'#82c9a0',rail:'#8ea6bf'}[e.kind]||'#dfc4a2')+'"></i>').join('');
      if(clip)$('timeline').max=art.duration(clip);
    }
    document.body.classList.toggle('clip',!!clip&&!playing&&!computerTurn());
    if(!playing&&clip){$('timeline').value=0;fill($('timeline'))}
  }
  const basePaint=art.paint;
  art.paint=input=>{
    if(capturing)return;
    if(input.playing){
      const contact=input.playing.events.find(e=>e.kind==='contact'&&!e.support);
      if(previousTime>input.time||painted!==input.playing)lastHeld=null;
      if($('hold').checked&&contact&&input.time>=contact.ms&&lastHeld!==input.playing&&!paused){
        lastHeld=input.playing;elapsed=input.time=contact.ms;paused=true;buttons()
      }
      if(paused&&input.playing===painted&&input.time===previousTime&&
         table.width===Math.round(table.clientWidth*Math.min(devicePixelRatio,2))&&
         table.height===Math.round(table.clientHeight*Math.min(devicePixelRatio,2)))return;
      previousTime=input.time;painted=input.playing
    }else{painted=null;previousTime=-1;lastHeld=null}
    if(state){input.scores=state.scores;input.turn=state.turn}
    basePaint(input);sync()
  };
  function repaint(){painted=null;draw();sync()}
  function camera(name){
    if(name==='cue'&&opt.camera==='cue')resetRig();
    if(name==='cue'&&edit&&!blocked())toggleEdit(false);
    cancelInput();opt.camera=name;
    if(name==='orbit')Object.assign(opt,{lens:37,targetY:.016});
    if(name==='wide')Object.assign(opt,{azimuth:-21,pitch:37,distance:4.25,target:[.889,1.7845]});
    repaint()
  }
  cameras.forEach(b=>b.onclick=()=>camera(b.dataset.cam));
  function cameraSettings(){
    const {camera,azimuth,pitch,distance,target,lens,targetY,cueDistance,cueHeight,followCue}=opt;
    return {camera,azimuth,pitch,distance,target:[...target],lens,targetY,cueDistance,cueHeight,followCue}
  }
  try{
    const item=JSON.parse(localStorage.getItem('deep-studio-camera-1'));
    if(item&&Array.isArray(item.target)&&item.target.length===2&&[item.pitch,item.azimuth,item.distance,...item.target].every(Number.isFinite))saved={lens:37,targetY:.016,...item,followCue:item.followCue===true}
  }catch{}
  $('cameraSave').onclick=()=>{
    saved=cameraSettings();
    try{localStorage.setItem('deep-studio-camera-1',JSON.stringify(saved))}catch{}
    sync();toast('机位已保存 · 可在导出时用作起始镜头')
  };
  $('cameraRecall').onclick=()=>{if(saved){Object.assign(opt,{lens:37,targetY:.016},saved);repaint()}};
  $('az').oninput=()=>change(()=>shot.azimuth_deg=+$('az').value);
  function clean(value){document.body.classList.toggle('clean',value);requestAnimationFrame(repaint)}
  $('clean').onclick=()=>clean(true);$('restore').onclick=()=>clean(false);
  $('full').onclick=async()=>{
    try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
    catch{toast('此浏览器未允许全屏，可按 F11')}
  };
  for(const k of viewLayers)$(k).onchange=()=>{
    opt[k]=$(k).checked;
    if(k==='followCue')try{localStorage.setItem('ds.play.followCue',Number(opt[k]))}catch{}
    repaint()
  };
  function setFocus(point){
    art.orbit();opt.target=[clamp(point[0],0,1.778),clamp(point[1],0,3.569)];
    opt.distance=clamp(opt.distance,.4,1.26)
  }
  const stay=e=>{e.preventDefault();e.stopImmediatePropagation()};
  const here=()=>[...opt.target];
  const touches=new Map();
  function pinch(){
    const [a,b]=Array.from(touches.values());
    return a&&b?Math.max(1,Math.hypot(a.x-b.x,a.y-b.y)):0
  }
  // One captured gesture has one owner. A pointer location is projected on
  // the cloth only for a click. Orbit never feeds its projection back into aim.
  let tapTimer=0;
  function cancelInput(){
    if(navDrag?.rig)table.style.cursor='move';
    clearTimeout(tapTimer);navDrag=null;touches.clear();drag=null;hover=null
  }
  function anchor(d){
    return Object.assign(d,{angle:opt.azimuth,elevation:opt.pitch,dist:opt.distance,target:here(),pinch:pinch()})
  }
  function release(e){
    touches.delete(e.pointerId);
    const d=navDrag;
    if(!d)return;
    if(d.rig)table.style.cursor='move';
    if(touches.size&&e.pointerType==='touch'){
      const [id,p]=touches.entries().next().value;
      navDrag=anchor({id,...p,rig:d.rig,axis:'height',active:true,height:opt.cueHeight});
      if(d.rig)navDrag.dist=opt.cueDistance
    }else if(d.id===e.pointerId)navDrag=null
  }
  table.addEventListener('pointerdown',e=>{
    if(capturing||!state||e.button>2)return;
    clearTimeout(tapTimer);
    // Browser mouse gestures may intercept a right drag before the page sees it.
    // Reserve this button for a stationary delete in the layout editor.
    if(e.button===2){
      stay(e);
      if(edit&&!blocked()){
        table.setPointerCapture(e.pointerId);
        navDrag={id:e.pointerId,x:e.clientX,y:e.clientY,erase:true}
      }
      return
    }
    if(e.pointerType==='touch')touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(touches.size>2){stay(e);touches.delete(e.pointerId);return}
    const primary=e.button===0&&touches.size<2&&!blocked()&&!document.body.classList.contains('clean');
    if(!cueRig()&&primary&&!e.shiftKey&&!needsRuling()){
      const id=nearest(art.coords(e));
      if((edit&&(id||placement))||(handActive()&&id==='cue'))return
    }
    stay(e);table.setPointerCapture(e.pointerId);drag=null;hover=null;
    const d=navDrag={id:e.pointerId,x:e.clientX,y:e.clientY,pinch:pinch()};
    if(cueRig()){
      Object.assign(d,{rig:true,axis:primary?null:'height',angle:shot.azimuth_deg,
        height:opt.cueHeight,dist:opt.cueDistance,fine:e.shiftKey});
    }else{
      d.pan=e.shiftKey||e.button===1;
      d.tap=primary&&!d.pan&&!edit&&!needsRuling();
      if(touches.size===2){art.orbit();anchor(d);d.active=true;repaint()}
    }
  },true);
  table.addEventListener('pointermove',e=>{
    if(touches.has(e.pointerId))touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(!navDrag){if(cueRig())stay(e);return}
    stay(e);
    const d=navDrag,dx=e.clientX-d.x,dy=e.clientY-d.y;
    if(d.id!==e.pointerId&&!(touches.size===2&&touches.has(e.pointerId)))return;
    if(e.pointerType==='mouse'&&!e.buttons){release(e);return}
    if(d.erase){if(Math.hypot(dx,dy)>=3)d.active=true;return}
    if(d.rig){
      if(touches.size===2){opt.cueDistance=rigDistance(d.dist*d.pinch/pinch());repaint();return}
      // Pick one axis at the start and keep it until release. Bias diagonals
      // towards aiming, so a typical sideways stroke still has its old feel.
      if(!d.axis){
        if(Math.max(Math.abs(dx),Math.abs(dy))<3)return;
        if(d.fine&&Math.abs(dx)<3)return;
        d.axis=!d.fine&&Math.abs(dy)>1.5*Math.abs(dx)?'height':'aim';
        table.style.cursor=d.axis==='height'?'ns-resize':'ew-resize'
      }
      if(d.axis==='aim')change(()=>shot.azimuth_deg=d.angle-dx*(d.fine?.004:.042));
      else{opt.cueHeight=clamp(d.height-dy*.12,5,62);repaint()}
      return
    }
    if(!d.active&&Math.hypot(dx,dy)<3)return;
    if(!d.active){art.orbit();anchor(d);d.active=true}
    if(touches.size===2)opt.distance=clamp(d.dist*d.pinch/pinch(),.17,Math.max(12,d.dist));
    else if(d.pan){
      const a=d.angle*Math.PI/180,k=.66919*d.dist/table.clientHeight,h=dy*Math.sin(d.elevation*Math.PI/180);
      opt.target=[d.target[0]+(dx*Math.sin(a)-h*Math.cos(a))*k,d.target[1]-(dx*Math.cos(a)+h*Math.sin(a))*k]
        .map((v,i)=>clamp(v,Math.min(-.6,d.target[i]),Math.max([2.378,4.169][i],d.target[i])))
    }else{
      opt.azimuth=d.angle-dx*.21;opt.pitch=clamp(d.elevation+dy*.18,Math.min(1,d.elevation),89.999)
    }
    repaint()
  },true);
  table.addEventListener('pointerup',e=>{
    const d=navDrag;
    if(d){
      stay(e);
      const click=!d.active&&d.id===e.pointerId&&Math.hypot(e.clientX-d.x,e.clientY-d.y)<3;
      if(d.erase&&click&&edit&&!blocked())remove(nearest(art.coords(e)));
      if(d.tap&&click){
        const p=art.coords(e),id=nearest(p),version=state.version;
        if(inside(p)&&id!=='cue'){
          unlock();
          tapTimer=setTimeout(()=>{
            if(!blocked()&&!edit&&!cueRig()&&!needsRuling()&&state.version===version)aim(id?state.balls[id]:p)
          },235)
        }
      }
    }
    release(e)
  },true);
  table.addEventListener('pointercancel',e=>{if(navDrag)stay(e);release(e)},true);
  table.addEventListener('lostpointercapture',e=>{if(touches.has(e.pointerId)||navDrag?.id===e.pointerId)release(e)});
  window.addEventListener('blur',cancelInput);
  table.addEventListener('contextmenu',stay,true);
  table.addEventListener('wheel',e=>{
    stay(e);if(navDrag||capturing)return;
    if(cueRig()){
      opt.cueDistance=rigDistance(opt.cueDistance*Math.exp(clamp(e.deltaY,-200,200)*.0014));
      repaint();return
    }
    art.orbit();const p=art.coords(e),d=opt.distance;
    opt.distance=clamp(d*Math.exp(clamp(e.deltaY,-200,200)*.00125),.17,Math.max(12,d));
    const f=Math.max(0,1-opt.distance/d);
    if(p[0]>=0&&p[0]<=1.778&&p[1]>=0&&p[1]<=3.569)opt.target=opt.target.map((v,i)=>v+(p[i]-v)*f);
    repaint()
  },{passive:false});
  table.addEventListener('dblclick',e=>{
    if(cueRig()){stay(e);resetRig();repaint();return}
    if(!state||edit||drag?.moved)return;
    clearTimeout(tapTimer);setFocus(art.coords(e));repaint()
  });
  function seek(ms,play=false){
    if(!source()||auto||busy||(!playing&&computerTurn()))return;
    if(!playing)playback(last,true);
    elapsed=clamp(ms,0,art.duration(playing));
    paused=!play;lastHeld=play&&elapsed===0?null:playing;syncShotAudio();buttons();repaint()
  }
  function eventJump(dir){
    const r=source();if(!r)return;
    const t=playing?elapsed:dir<0?art.duration(r):0;
    const events=r.events.filter(e=>!e.support);
    const e=dir===0?events.find(e=>e.kind==='contact'):dir<0?
      events.reverse().find(e=>e.ms<t-.5):events.find(e=>e.ms>t+.5);
    if(!e){toast('没有对应的碰撞或落袋事件');return}
    seek(e.ms)
  }
  $('startFrame').onclick=()=>seek(0);
  $('impact').onclick=()=>eventJump(0);
  $('next').onclick=()=>eventJump(1);$('previous').onclick=()=>eventJump(-1);
  $('timeline').oninput=()=>seek(+$('timeline').value);
  window.addEventListener('keydown',e=>{
    if($('dialog').open||e.ctrlKey||e.metaKey||e.altKey||e.target.matches('input[type=number],select,textarea'))return;
    if(e.code==='KeyH'||(e.code==='Escape'&&document.body.classList.contains('clean'))){stay(e);clean(!document.body.classList.contains('clean'));return}
    if(e.code==='KeyF')$('full').click();
    if(/^[1-8]$/.test(e.key))camera(cameras[+e.key-1].dataset.cam);
    if(['[',']'].includes(e.key))eventJump(e.key==='['?-1:1);
    if(e.key===','||e.key==='.')seek(Math.max(0,elapsed)+(e.key===','?-1:1)*1000/60)
  },true);
  const normalEdit=$('edit').onclick;
  $('edit').onclick=()=>{if(cueRig())camera('top');normalEdit()};
  const originalHelp=$('help').onclick,originalAPI=$('api').onclick;
  $('help').onclick=()=>{
    originalHelp();
    const el=$('content');el.innerHTML=el.innerHTML.replace('点击台面或空白处拖动调整方向。','单击台面调整方向。').replace('自由击球时可直接拖动球摆位。双人计分请先切换到摆球。','先切换到摆球，再拖动球摆位。').replace('上方 0°，向右 90°。','俯视机位下向下 0°、向右 90°。').replace('金线是首段飞行，圆圈标出落台点。','使用侧视、跟随和慢放观察真实高度。');
    el.insertAdjacentHTML('afterbegin','<p><strong>教学镜头</strong>　数字 1 至 8 切换机位。7 看开放式手架，8 看球房全貌。在「工具 → 球杆与球房」切换场地，选择下方两个专用机位可从不同方向查看场景。可独立开关手架。空间不足时保留手部并提示需要辅助支撑。按 3 进入杆后机位，按住左键横拖瞄准、竖拖升降。勾选右下角「视角随杆」可随杆轴平移和转向，关闭后沿原瞄准线观察。拖动开始后方向锁定，松开可换方向。Shift 加左拖精调瞄准，滚轮推拉，双击复位。请用俯视摆球。其他机位单击瞄准，左键拖动环绕。请开启摆球模式移动球，Shift 拖动平移，双击聚焦，滚轮推拉。回放期间也可拖动镜头。触摸屏用两指缩放。H 切换净屏，F 切换全屏。</p><p><strong>拆解动作</strong>　勾选首碰暂停后击球。方括号键定位上一、下一事件，逗号和句号逐帧查看。导出时可选择上一杆或当前试杆，导出面板可选择是否保留击球音效。保存机位后可在首碰瞬间切到当前机位。</p><p><strong>落袋特写</strong>　在「球杆与球房」可单独选台呢和木饰。进球后选「接球滑道」，定位到绿色进袋标记，调到 0.1× 慢放可看清网兜和停球。</p>')
  };
  $('api').onclick=()=>{
    originalAPI();
    $('content').insertAdjacentHTML('afterbegin','<p>使用 POST /api/director 控制三维机位，发送当前球局版本号。切换镜头不改变球位。下面是与网页同步的指令示例。</p><pre>'+JSON.stringify({version:state.version,camera:'side',speed:.25,dots:true,trail:true,hold:true},null,2)+'</pre>')
  };
  let revision=0,fetching=false;
  async function receive(){
    if(!state||busy||!online||fetching||capturing||navDrag||$('dialog').open)return;
    fetching=true;
    try{
      const item=await api('director?since='+revision);
      const version=playing?.state?.version??state.version;
      if(!item||capturing||busy||navDrag||$('dialog').open)return;
      if(item.version>version){
        // A newer backend shot with a camera command may replace a paused clip.
        if(playing&&!auto&&!computerTurn())finish();
        await poll();return
      }
      revision=item.revision;
      if(item.version<version)return;
      const v=item.settings;
      for(const key in choices)if(v[key])opt[key]=v[key];
      rack.configureCue(opt,v);
      if(v.camera)camera(v.camera);
      if(['pocket','net','slide','lights','house','reverse'].includes(v.focus))detailCamera(v.focus,v.seek_ms);
      if(v.focus==='table')camera('wide');
      if(v.focus==='cue')setFocus(state.balls.cue);
      if(v.focus==='contact'){
        const clip=source(),event=clip?.events.find(e=>e.kind==='contact');
        if(event&&clip.paths.cue)setFocus(clip.paths.cue[clip.ticks.indexOf(event.ms)])
      }
      const keys=['azimuth','pitch','distance','target'];
      if(keys.some(k=>k in v)){
        art.orbit();for(const k of keys)if(k in v)opt[k]=v[k]
      }
      for(const k of layers)if(k in v){
        $(k).checked=v[k];
        if(k==='guide'){if(!playing)plan()}
        else if(k!=='hold')opt[k]=v[k]
      }
      if('speed' in v)$('speed').value=String(v.speed);
      if('clean' in v)clean(v.clean);
      if('seek_ms' in v||'play' in v)seek(v.seek_ms??(playing?elapsed:0),v.play===true);
      repaint()
    }catch(e){console.warn(e.message)}
    finally{fetching=false}
  }
  if(!webTable)setInterval(receive,330);
  $('export').onclick=async()=>{
    if(!state||busy||capturing)return;
    try{
      const {publish}=await import('./capture.js');
      publish({art,renderer:basePaint,trial:(action=shot)=>api('preview',{action}),show,toast,$,preview,last,playing,shot,state,elapsed,saved,cameraSettings,
        frameFor:record=>record===last?strokePivots.get(record):pivot.frame(record.action),
        freeze(v){capturing=v;if(v){if(playing)paused=true;syncShotAudio();stopAuto();clearTimeout(cpuTimer)}
          else{repaint();scheduleCPU()}}})
    }catch(e){toast(e.message)}
  };
  $('deskTabs').addEventListener('click',sync);
  $('collapse').addEventListener('click',sync);
  sync()
})();
