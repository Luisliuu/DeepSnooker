import {layout,aim,pose,centered,currentDrill,power,travel,backswing,wrap,clamp,bearing,distance,pullDistance,feedback,nextTarget} from './stroke.js';
import {shotAudio} from './sound.js';
import {reviewControls,lookAround} from './review.js';
import {playerViews} from './views.js';
import {ease} from './camera.js';
import {poseTools} from './tools.js';

const $=id=>document.getElementById(id);
const panel=$('panel'),bar=$('power'),canvas=$('table');
const task='红球进中袋，母球停在金圈内';
const prefs={southpaw:false,sound:true,aid:true,three:true,follow:true,linear:false,dots:false,showStick:false};
for(const key of Object.keys(prefs)){
  try{
    const v=localStorage.getItem('ds.play.'+key);
    if(v!==null)prefs[key]=v==='1';
  }catch{}
}
for(const key of ['venue','baize','finish','cueModel','volume','dotSize']){
  const el=$(key),numeric=el.type==='range';
  try{
    const v=localStorage.getItem('ds.play.'+key);
    if(v!==null&&(numeric?Number.isFinite(+v):Array.from(el.options).some(o=>o.value===v)))el.value=v;
  }catch{}
  prefs[key]=numeric?Number(el.value):el.value;
  el.addEventListener(numeric?'input':'change',()=>{
    preference(key,numeric?Number(el.value):el.value);
  });
}
const audio=shotAudio(prefs,p=>view.soundPosition(p));
function preference(key,on){
  prefs[key]=on;
  try{localStorage.setItem('ds.play.'+key,typeof on==='boolean'?Number(on):on)}catch{}
  audio.mix();paintOptions();paint();
}
function paintOptions(){
  document.body.classList.toggle('southpaw',prefs.southpaw);
  $('aid').setAttribute('aria-pressed',String(prefs.aid));
  $('follow').checked=prefs.follow;
  $('dots').checked=prefs.dots;$('showStick').checked=prefs.showStick;
  $('dotControl').hidden=!prefs.dots;
  $('dotValue').textContent=prefs.dotSize+' mm';
  $('dotSize').setAttribute('aria-valuetext',prefs.dotSize+' 毫米');
  $('dotPreview').style.setProperty('--mark',100*prefs.dotSize/52.3875+'%');
  $('volume').disabled=$('audition').disabled=!prefs.sound;
  $('linear').checked=prefs.linear;
  $('calibration').textContent=prefs.linear?'力度随行程均匀增加，首杆建议回拉 12%。':'默认曲线便于轻推，首杆建议回拉 45%。';
  $('southpaw').checked=prefs.southpaw;$('sound').checked=prefs.sound;
}
paintOptions();

let tip=centered(),firstTip=centered(),displayPose=null;
let view,state,last=null,angle=aim(layout),firstAngle=angle;
let preStroke=0;
let phase='loading',active=false,gesture=null,amount=0,film=null;
let clearance=null,poseTimer,poseSerial=0,checking=false,polling=false;
let previous=0,previousDrive=0,lensTimer,readyToRetry=false;
const observing=()=>view?.walking||film?.replay&&view?.spatial;
const ready=()=>phase==='ready'&&active&&!panel.open&&!view.walking;
const review=reviewControls({view:()=>view,film:()=>film,render:paint,close:()=>finish(),
  audio,allowSound:()=>prefs.sound});
const orbit=lookAround(canvas,{view:()=>view,enabled:()=>observing()&&!panel.open,
  changed:()=>{if(film?.replay)review.select()}});
const canStrike=()=>ready()&&clearance?.allowed&&!view.moving&&!tools.open&&nextTarget(state.balls);
const held=()=>gesture?.kind==='pull'||amount>0;
const tools=poseTools({
  read:()=>tip,state:()=>state,enabled:()=>ready()&&!gesture&&!amount&&!!nextTarget(state.balls),
  change(values){
    if(Object.keys(values).every(k=>tip[k]===values[k]))return;
    if(Math.abs(values.elevation_deg-tip.elevation_deg)>6&&!view.moving)view.glide(205);
    tip={...tip,...values};
    say(hint(),state.balls.red1?'target':'info');
    checkPose();paint();
  },
  refresh(){hideLens();buttons();paint()}
});
function say(text,tone='info'){
  $('message').textContent=text;
  $('message').parentElement.dataset.tone=tone;
}
function hint(){
  if(!active)return task;
  return state.balls.red1?task:nextTarget(state.balls)?'自由击球 · 点选下一颗彩球':'已清台 · 可重试';
}
function buttons(){
  const busy=phase!=='ready',locked=busy||!!gesture||amount>0;
  const replay=!!film?.replay,walking=!!view?.walking;
  document.body.classList.toggle('reviewing',replay);
  document.body.classList.toggle('walking',walking);
  $('controls').hidden=!active||replay||walking;
  $('transport').hidden=!replay;
  $('pinView').hidden=!replay||!view?.spatial;
  $('walkBar').hidden=!walking;
  $('zoom').hidden=!observing();
  $('orbit').hidden=!view?.spatial||replay;
  $('orbit').disabled=locked;
  $('orbit').textContent=walking?'杆后':'绕台';
  $('orbit').setAttribute('aria-pressed',String(walking));
  $('watch').hidden=busy||!last||walking;
  $('watch').disabled=locked;
  $('launch').hidden=active||!state||phase==='error'||walking;
  $('start').disabled=busy;
  $('settings').disabled=$('help').disabled=busy||!!gesture;
  $('mode').disabled=(locked&&!replay)||walking||!view||view.failed;
  $('tip').disabled=$('lift').disabled=locked||!active||!nextTarget(state.balls);
  $('skip').hidden=!film||replay;
  $('recover').hidden=phase!=='error';
  $('reset').disabled=locked;
  $('undo').disabled=locked||!state?.shots||!state?.can_undo;
  $('replay').disabled=locked||!last;
  $('aid').disabled=locked;
  $('left').disabled=$('right').disabled=$('wheel').disabled=busy||!!amount||!active;
  bar.disabled=!canStrike()||!!gesture&&gesture.kind!=='pull';
  $('cancel').hidden=!amount||!!gesture||busy;
  $('pullHint').hidden=!$('cancel').hidden;
  bar.classList.toggle('busy',held()||film!==null);
}
function paint(){
  if(!view||!state)return;
  if(film){
    const {result,time,back}=film;
    const balls=time<0?result.start:SnookerClient.positions(result,time);
    const pull=film.preroll?back*ease((time+film.preroll+film.send)/film.preroll):back;
    const offset=pull-(pull+14)*clamp(1+time/film.send,0,1)**2;
    view.draw({result,time,balls,replay:film.replay,paused:film.paused,rest:film.replay?null:last,shot:result.action,offset,showCue:time<0,
      goal:!!result.start.red1,caught:result.caught_start});
    return;
  }
  const balls=active?state.balls:layout;
  const shot=pose(angle,tip);
  const preview=clearance||displayPose;
  if(preview?.allowed){
    // Keep the last known clearance while the next orientation is in flight.
    const next=preview.ranges_deg.find(([,hi])=>hi>=tip.elevation_deg);
    if(next)shot.elevation_deg=Math.max(next[0],tip.elevation_deg);
    if(clearance)shot.elevation_deg=clearance.effective_deg;
  }
  tools.paint(clearance||preview&&{...preview,requested_deg:tip.elevation_deg,
    effective_deg:shot.elevation_deg,raised:shot.elevation_deg>tip.elevation_deg});
  view.draw({balls,shot,rest:last,offset:backswing(amount,shot.elevation_deg)-preStroke,showCue:!!nextTarget(balls),
    showGuide:prefs.aid&&!!nextTarget(balls),goal:!!balls.red1,focus:clearance?.ball,caught:active?state.caught:[]});
}
function setAmount(value,redraw=true){
  hideLens();
  amount=clamp(value,0,1);
  bar.style.setProperty('--amount',amount*100+'%');
  $('powerLabel').textContent=amount?Math.max(1,Math.round(amount*100))+'%':'回拉';
  buttons();if(redraw)paint();
}
function hideLens(){
  clearTimeout(lensTimer);$('loupe').hidden=true;
}
function turn(a,fine=false){
  if(!ready()||held()||!nextTarget(state.balls))return;
  hideLens();
  angle=wrap(a);
  $('wheel').style.setProperty('--dial',(-angle*100)%40+'px');
  say(hint(),state.balls.red1?'target':'info');
  checkPose();paint();
  if(fine&&prefs.aid&&nextTarget(state.balls)){
    view.magnify(state.balls,angle);
    lensTimer=setTimeout(hideLens,1450);
  }
}
async function api(path,data){
  const abort=new AbortController();
  const timeout=setTimeout(()=>abort.abort(),15000);
  try{return await SnookerClient.request(path,data,abort.signal)}
  finally{clearTimeout(timeout)}
}

// Coalesce aim updates. A response for an older angle may never arm the cue.
function checkPose(){
  poseSerial++;clearance=null;clearTimeout(poseTimer);buttons();
  if(!active||phase!=='ready'||!nextTarget(state.balls))return;
  poseTimer=setTimeout(resolvePose,45);
}
async function resolvePose(){
  if(checking||phase!=='ready'||!active||!nextTarget(state.balls))return;
  const serial=poseSerial;
  checking=true;
  try{
    const answer=await api('clearance',{version:state.version,action:pose(angle,tip)});
    if(serial!==poseSerial||phase!=='ready')return;
    if(displayPose?.allowed&&answer.allowed&&!view.moving&&
       Math.abs(displayPose.effective_deg-answer.effective_deg)>3&&
       displayPose.requested_deg===answer.requested_deg)view.glide(170);
    clearance=displayPose=answer;
    if(!answer.allowed)say('球杆受阻 · 请提高打点或换方向','bad');
    buttons();paint();
  }catch(e){
    if(serial===poseSerial&&phase==='ready')recover(e);
  }finally{
    checking=false;
    if(serial!==poseSerial&&phase==='ready'&&active&&!clearance){
      clearTimeout(poseTimer);poseTimer=setTimeout(resolvePose,50);
    }
  }
}

function showPrevious(){
  previous=previousDrive?travel(previousDrive,state.max_drive,prefs.linear):0;
  $('previous').hidden=!previous;
  $('previous').style.top=(previous*100)+'%';
}
function adopt(data,preferred,text,saved=centered()){
  release();orbit.clear();if(view.walking)view.stop();tools.close();tip=saved;displayPose=null;
  if(panel.open&& !$('replace').hidden)panel.close();
  state=data.state;active=!!currentDrill(state);
  last=active&&data.last?.state?.version===state.version?data.last:null;
  if(last)previousDrive=last.action.drive;
  phase='ready';
  angle=active?(preferred??aim(state.balls)):aim(layout);
  if(!active){firstAngle=angle;firstTip=centered();previousDrive=0}
  $('shots').textContent=active?state.shots:0;
  $('points').textContent=active?state.scores[0]:0;
  $('intro').textContent=state.version===1?'点按球桌瞄准，向下回拉球杆，松手出杆':'当前为练习预览，原球局尚未更改';
  $('start').textContent=state.version===1?'开始练习':'新建练习';
  showPrevious();
  $('wheel').style.setProperty('--dial',(-angle*100)%40+'px');
  checkPose();setAmount(0);
  if(text)say(text);
  else if(last)say(feedback(last),last.points?'ok':'info');
  else say(hint(),state.balls.red1||!active?'target':'info');
}
function failure(error){
  phase='error';tools.close();view?.stop();orbit.clear();clearTimeout(poseTimer);poseSerial++;
  release();setAmount(0);
  readyToRetry=error.status!==410&&!!view;
  $('recover').textContent=readyToRetry?'重新同步':'刷新页面';
  say(error.status===410?'球局已过期':error.status?error.message:'连接中断，请同步球局','bad');
}
async function sync(text){
  phase='loading';buttons();
  try{
    if(!view){
      const geometry=await api('table');
      if(prefs.three)say('正在载入 3D 球桌…');
      view=await playerViews(canvas,geometry,prefs,()=>{
        if(view?.failed){cancelInput();if(film?.replay)review.select()}
        buttons();
      });
      if(view.failed)say('3D 暂不可用，切换到全台视角');
    }
    adopt(await api('state'),undefined,text||(view.failed?'3D 暂不可用 · 已切换至全台':undefined));
  }catch(e){failure(e)}
}
async function recover(error){
  if(phase==='error')return;
  release();clearTimeout(poseTimer);poseSerial++;
  // A failed POST may already have committed. Only the state read is repeated.
  if([410,429,503].includes(error.status)){failure(error);return}
  say('正在同步球局…');
  await sync(error.status===409?'球局已变化，已同步最新球位':
    error.status===400?error.message:'已同步当前球位，请核对上一杆');
}
async function poll(){
  if(polling||phase!=='ready'||document.hidden||!state)return;
  const version=state.version;
  polling=true;
  try{
    const data=await api('state?since='+version);
    if(data&&state.version===version&&phase==='ready'){
      previousDrive=0;firstAngle=aim(layout);firstTip=centered();view.stop();adopt(data,undefined,'球局已变化，已同步最新球位');
    }
  }catch(e){
    if(phase==='ready'&&state.version===version)failure(e);
  }finally{polling=false}
}
async function change(cmd){
  if(phase!=='ready'||gesture||amount||panel.open)return;
  if(cmd==='undo'&&(!active||!state.shots||!state.can_undo))return;
  tools.close();phase='saving';buttons();
  const version=state.version,reset=cmd==='reset';
  try{
    const data=await api(cmd,reset?{version,balls:layout,mode:'practice',cloth:'standard',cue_profile:'auto'}:{version});
    const restore=reset?firstTip:last?{left_mm:last.action.left_mm,up_mm:last.action.up_mm,
      elevation_deg:last.clearance.requested_deg}:centered();
    view.stop();
    if(active)view.glide(430);
    adopt(data,reset?firstAngle:last?.action?.azimuth_deg,undefined,restore);
  }catch(e){recover(e)}
}

function finish(skip=false){
  if(!film)return;
  const {result,replay,frame,initial3D}=film;
  cancelAnimationFrame(frame);orbit.clear();if(replay||skip)audio.stop();film=null;
  // If the user inspected a shot in 2D, return to the original address.
  if(replay&&initial3D!==view.spatial&&!view.failed)view.select(initial3D);
  view.settle(result,replay?angle:aim(result.state.balls),skip);
  if(replay){
    phase='ready';setAmount(0);say(feedback(result),result.points?'ok':'info');
    if(!clearance)checkPose();
  }else{
    adopt({state:result.state,last:result});
  }
  poll();
}
function playback(result,replay,u,advance=0){
  hideLens();tools.close();
  phase='playing';
  const send=95+55*u,preroll=replay&&view.spatial?390:0;
  if(preroll)view.glide(320);
  const back=backswing(u,result.action.elevation_deg)-advance;
  const f=film={result,replay,initial3D:view.spatial,send,preroll,time:-send-preroll,back,frame:0,
    paused:false,rate:1,lastTime:performance.now(),tick};
  if(replay){
    tools.paint(result.clearance,result.action);
    review.open();
  }
  audio.reset(result);
  if(document.hidden||(!replay&&matchMedia('(prefers-reduced-motion: reduce)').matches)){finish(true);return}
  buttons();say(replay?'上一杆回放':'击球中');
  function tick(now){
    if(film!==f||f.paused)return;
    const elapsed=Math.max(0,now-f.lastTime);
    f.lastTime=now;
    let t=f.time+Math.min(elapsed,f.time<0?32:80)*f.rate;
    if(f.time<0&&t>=0){
      t=0;setAmount(0,false);
    }
    f.time=Math.min(t,result.duration);
    if(prefs.sound)audio.tick(f.time,f.rate);
    if(t>=result.duration){
      if(!replay){audio.endRoll();finish();return}
      f.paused=true;
      audio.endRoll();
      review.show();paint();return;
    }
    if(replay)review.show();
    paint();f.frame=requestAnimationFrame(tick);
  }
  f.frame=requestAnimationFrame(tick);
}
async function shoot(){
  if(!canStrike()||!amount||gesture)return;
  const u=amount,action={...pose(angle,tip),drive:power(u,state.max_drive,prefs.linear)};
  const version=state.version;
  phase='saving';buttons();
  if(prefs.sound)audio.unlock();
  // Take up a few millimetres of the stroke while the server is working.
  // Never reach contact, play sound or move a ball until step is confirmed.
  const released=performance.now();
  let frame;
  function takeUp(now){
    const t=(now-released)/155;
    preStroke=Math.min(10,backswing(u,clearance.effective_deg)*.15)*ease(t);
    paint();
    if(t<1)frame=requestAnimationFrame(takeUp);
  }
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)frame=requestAnimationFrame(takeUp);
  const wait=setTimeout(()=>say('正在确认这一杆…'),300);
  try{
    const result=await api('step',{version,action});
    if(!state.shots){firstAngle=angle;firstTip=tip}
    playback(result,false,u,preStroke);
  }catch(e){preStroke=0;recover(e)}
  finally{clearTimeout(wait);cancelAnimationFrame(frame);preStroke=0}
}

// Pointer capture belongs to just one control, from down through up or cancel.
function release(){
  const g=gesture;gesture=null;
  if(g&&g.element.hasPointerCapture(g.id))g.element.releasePointerCapture(g.id);
}
function cancelInput(){
  orbit.clear();tools.release();
  if(phase!=='ready'||(!gesture&&!amount))return;
  const pulling=held();release();setAmount(0);
  if(pulling)say('已收杆，未击球');
}
function begin(e,kind){
  if(!ready()||gesture||!e.isPrimary||e.button!==0||amount||tools.dragging)return;
  if(kind!=='pull')tools.close();
  if(kind==='pull'){
    if(!canStrike())return;
    hideLens();
    const box=$('grip').getBoundingClientRect();
    if(e.clientY<box.top-9||e.clientY>box.bottom+9){
      say('请从金色杆把向下回拉');return;
    }
    if(prefs.sound)audio.unlock();
    say('松手出杆 · 回推或横移取消');
  }
  e.preventDefault();
  const el=e.currentTarget;
  gesture={kind,element:el,id:e.pointerId,x:e.clientX,y:e.clientY,base:angle,height:view.height,version:state.version,
           touch:e.pointerType!=='mouse',moved:false,span:$('track').getBoundingClientRect().height};
  el.setPointerCapture(e.pointerId);
  buttons();
}
function move(e){
  const g=gesture;
  if(!g||g.id!==e.pointerId)return;
  const x=e.clientX-g.x,y=e.clientY-g.y;
  if(g.version!==state.version){cancelInput();return}
  if(g.kind==='pull'){
    if(Math.abs(x)>(g.touch?62:52)){cancelInput();return}
    setAmount(pullDistance(y,g.span,g.touch));return;
  }
  if(!g.moved&&Math.hypot(x,y)<(g.touch?7:3))return;
  // Lock the dominant axis for the whole gesture. Looking over the cue
  // must never change its elevation or the line of aim.
  if(!g.moved)g.vertical=view.spatial&&g.kind==='aim'&&Math.abs(y)>Math.abs(x);
  g.moved=true;
  if(g.vertical){view.height=g.height-y*(g.touch ? .16 : .12);return}
  const fine=g.kind==='wheel'||e.shiftKey;
  const rate=view.spatial?(fine ? .003 : g.touch ? .055 : .028):(fine ? .006 : g.touch ? .12 : .07);
  turn(g.base+x*rate*(view.spatial?-1:1),fine);
}
function end(e){
  move(e);
  const g=gesture;
  if(!g||g.id!==e.pointerId)return;
  release();buttons();
  if(g.kind==='pull'){
    if(amount)shoot();else say('已收杆，未击球');
  }else if(!g.moved&&g.kind==='aim'){
    const point=view.point(e,state.balls);
    if(point&&distance(point,state.balls.cue)>.035&&nextTarget(state.balls)){
      view.glide(265,0,!view.moving);
      turn(bearing(state.balls.cue,point));
    }
  }
}
for(const [el,kind] of [[bar,'pull'],[canvas,'aim'],[$('wheel'),'wheel']]){
  el.addEventListener('pointerdown',e=>begin(e,kind));
  el.addEventListener('pointermove',move);
  el.addEventListener('pointerup',end);
  for(const type of ['pointercancel','lostpointercapture'])el.addEventListener(type,e=>{
    if(gesture?.id===e.pointerId)cancelInput();
  });
  el.addEventListener('contextmenu',e=>e.preventDefault());
}
document.addEventListener('pointerdown',e=>{
  if(gesture&&gesture.id!==e.pointerId)cancelInput();
},true);
function walk(on){
  if(phase!=='ready'||gesture||amount||!view?.spatial||panel.open||tools.dragging)return;
  tools.close();hideLens();orbit.clear();
  view.observe(on,angle);buttons();paint();
  if(on)say('绕台观察 · 瞄准已锁定');
  else say(hint(),state.balls.red1||!active?'target':'info');
}
async function switchView(){
  if(film?.replay&&view&&!view.failed){
    orbit.clear();
    $('mode').disabled=true;
    const prior=film;
    await view.select(!view.spatial);
    if(film===prior)review.select();
    else if(!view.failed)await view.select(prior.initial3D);
    buttons();paint();
    return;
  }
  if(view?.walking||phase!=='ready'||gesture||amount||panel.open||view.failed||tools.dragging)return;
  const to3d=!view.spatial;
  tools.close();hideLens();phase='switching';buttons();
  if(to3d)say('正在载入 3D 球桌…');
  await view.select(to3d);
  if(!view.failed)preference('three',to3d);
  phase='ready';buttons();paint();
  if(!clearance)checkPose();
  if(view.failed)say('3D 暂不可用 · 已切换至全台');
  else say(hint(),state.balls.red1||!active?'target':'info');
}
function nudge(dx){tools.close();turn(angle+dx*(view.spatial?-1:1),true)}
document.addEventListener('keydown',e=>{
  if(panel.open||e.ctrlKey||e.altKey||e.metaKey)return;
  if(review.key(e))return;
  if(e.key==='Escape'){if(view?.walking)walk(false);else{cancelInput();tools.close()}return}
  if(e.key.toLowerCase()==='o'&&!e.repeat){walk(!view?.walking);return}
  if(gesture||tools.dragging)return;
  const k=e.key;
  if(k.toLowerCase()==='v'){if(!e.repeat)switchView();return}
  if(!ready()||(!amount&&tools.key(e)))return;
  if(k==='ArrowLeft'||k==='ArrowRight'){
    e.preventDefault();nudge((k==='ArrowLeft'?-1:1)*(e.shiftKey ? .01:.05));
  }else if(k==='ArrowUp'||k==='ArrowDown'){
    e.preventDefault();
    if(!canStrike())return;
    setAmount(amount+(k==='ArrowDown'?1:-1)*(e.shiftKey ? .05:.01));
    say(amount?'回车出杆 · Esc 取消':hint());
  }else if((k==='Enter'||k===' ')&&amount&&e.target!==$('cancel')){
    e.preventDefault();if(!e.repeat)shoot();
  }
});
function resize(){
  hideLens();cancelInput();view?.resize();paint();
}
new ResizeObserver(resize).observe(canvas);
window.addEventListener('resize',cancelInput);
window.addEventListener('blur',cancelInput);
window.addEventListener('pagehide',cancelInput);
window.addEventListener('pageshow',e=>{if(e.persisted)poll()});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    cancelInput();prefs.audition=false;audio.stop();
    if(film?.replay)review.pause();else finish(true);
  }
  else poll();
});

function dialog(name,title){
  hideLens();cancelInput();tools.close();
  for(const id of ['how','options','replace'])$(id).hidden=id!==name;
  $('heading').textContent=title;
  panel.showModal();panel.scrollTop=0;buttons();
}
$('help').onclick=()=>dialog('how','操作说明');
$('settings').onclick=()=>dialog('options','球桌设置');
$('close').onclick=$('keep').onclick=()=>panel.close();
panel.addEventListener('close',()=>{
  prefs.audition=false;audio.stop();buttons();
});
$('orbit').onclick=()=>walk(!view.walking);
$('returnAim').onclick=()=>walk(false);
$('homeView').onclick=()=>walk(true);
for(const id of ['cornerView','middleView'])$(id).onclick=()=>{
  if(!view?.walking)return;
  orbit.clear();
  say(view.visitPocket(id==='cornerView')+' · 再次点按切换');
};
$('showStick').onchange=e=>preference('showStick',e.target.checked);
$('dots').onchange=e=>preference('dots',e.target.checked);
$('audition').onclick=()=>{prefs.audition=true;audio.audition()};
$('start').onclick=()=>{
  if(phase!=='ready'||active)return;
  if(state.version===1){change('reset');return}
  $('warning').textContent='当前'+(state.mode==='match'?'比赛':'练习')+'已击球 '+state.shots+
    ' 杆。开始新练习将替换当前球位、比分和回放，其他标签页也会同步。';
  dialog('replace','替换当前球局？');
};
$('confirm').onclick=()=>{panel.close();change('reset')};
$('reset').onclick=()=>change('reset');
$('undo').onclick=()=>change('undo');
$('skip').onclick=()=>finish(true);
$('mode').onclick=switchView;
$('linear').onchange=e=>{preference('linear',e.target.checked);showPrevious()};
$('follow').onchange=e=>preference('follow',e.target.checked);
$('cancel').onclick=cancelInput;
$('left').onclick=()=>nudge(-.05);
$('right').onclick=()=>nudge(.05);
$('aid').onclick=()=>{hideLens();preference('aid',!prefs.aid)};
$('sound').onchange=e=>{
  preference('sound',e.target.checked);
  if(prefs.sound)audio.unlock();else{prefs.audition=false;audio.stop()}
};
$('southpaw').onchange=e=>preference('southpaw',e.target.checked);
$('recover').onclick=()=>readyToRetry?sync():location.reload();
$('watch').onclick=$('replay').onclick=()=>{
  if(ready()&&!gesture&&!held()&&last){
    if(prefs.sound)audio.unlock();
    playback(last,true,previous);
  }
};
sync();
setInterval(poll,2600);
