import {layout,aim,pose,currentDrill,power,travel,wrap,clamp,bearing,distance,pullDistance,feedback,nextTarget} from './stroke.js';
import {tableView,shotAudio} from './view.js';

const $=id=>document.getElementById(id);
const audio=shotAudio(),panel=$('panel'),bar=$('power'),canvas=$('table');
const task='红球进中袋，母球停在金圈内';
const prefs={southpaw:false,sound:true,aid:true};
for(const key of Object.keys(prefs)){
  try{
    const v=localStorage.getItem('ds.play.'+key);
    if(v!==null)prefs[key]=v==='1';
  }catch{}
}
function preference(key,on){
  prefs[key]=on;
  try{localStorage.setItem('ds.play.'+key,on?'1':'0')}catch{}
  paintOptions();paint();
}
function paintOptions(){
  document.body.classList.toggle('southpaw',prefs.southpaw);
  $('aid').setAttribute('aria-pressed',String(prefs.aid));
  $('southpaw').checked=prefs.southpaw;$('sound').checked=prefs.sound;
}
paintOptions();

let view,state,last=null,angle=aim(layout),firstAngle=angle;
let phase='loading',active=false,gesture=null,amount=0,film=null;
let clearance=null,poseTimer,poseSerial=0,checking=false,polling=false;
let previous=0,lensTimer,readyToRetry=false;
const ready=()=>phase==='ready'&&active&&!panel.open;
const canStrike=()=>ready()&&clearance?.allowed&&nextTarget(state.balls);
const held=()=>gesture?.kind==='pull'||amount>0;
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
  $('controls').hidden=!active;
  $('launch').hidden=active||!state||phase==='error';
  $('start').disabled=busy;
  $('settings').disabled=$('help').disabled=busy||!!gesture;
  $('skip').hidden=!film;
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
  if(!view)return;
  if(film){
    const {result,time,back}=film;
    const balls=time<0?result.start:SnookerClient.positions(result,time);
    const offset=back-(back+14)*(1+Math.min(0,time)/film.send)**2;
    view.draw({balls,shot:result.action,offset,showCue:time<0,goal:!!result.start.red1});
    return;
  }
  const balls=active?state.balls:layout;
  const shot=pose(angle);
  if(clearance?.allowed)shot.elevation_deg=clearance.effective_deg;
  view.draw({balls,shot,offset:110*amount,showCue:!!nextTarget(balls),
    showGuide:prefs.aid&&!!nextTarget(balls),goal:!!balls.red1,focus:clearance?.ball});
}
function setAmount(value){
  hideLens();
  amount=clamp(value,0,1);
  bar.style.setProperty('--amount',amount*100+'%');
  $('powerLabel').textContent=amount?Math.max(1,Math.round(amount*100))+'%':'回拉';
  buttons();paint();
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
    const answer=await api('clearance',{version:state.version,action:pose(angle)});
    if(serial!==poseSerial||phase!=='ready')return;
    clearance=answer;
    if(!answer.allowed)say('球杆受阻，请调整方向','bad');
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

function adopt(data,preferred,text){
  release();
  if(panel.open&& !$('replace').hidden)panel.close();
  state=data.state;active=!!currentDrill(state);
  last=active&&data.last?.state?.version===state.version?data.last:null;
  if(last)previous=travel(last.action.drive,state.max_drive);
  phase='ready';
  angle=active?(preferred??aim(state.balls)):aim(layout);
  if(!active){firstAngle=angle;previous=0}
  $('shots').textContent=active?state.shots:0;
  $('points').textContent=active?state.scores[0]:0;
  $('intro').textContent=state.version===1?'点按球桌瞄准，向下回拉球杆，松手出杆':'当前为练习预览，原球局尚未更改';
  $('start').textContent=state.version===1?'开始练习':'新建练习';
  $('previous').hidden=!previous;
  $('previous').style.top=(previous*100)+'%';
  $('wheel').style.setProperty('--dial',(-angle*100)%40+'px');
  checkPose();setAmount(0);
  if(text)say(text);
  else if(last)say(feedback(last),last.points?'ok':'info');
  else say(hint(),state.balls.red1||!active?'target':'info');
}
function failure(error){
  phase='error';clearTimeout(poseTimer);poseSerial++;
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
      view=tableView(canvas,$('cloth'),$('loupe'),geometry);
      view.resize();
    }
    adopt(await api('state'),undefined,text);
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
      previous=0;firstAngle=aim(layout);adopt(data,undefined,'球局已变化，已同步最新球位');
    }
  }catch(e){
    if(phase==='ready'&&state.version===version)failure(e);
  }finally{polling=false}
}
async function change(cmd){
  if(phase!=='ready'||gesture||amount||panel.open)return;
  if(cmd==='undo'&&(!active||!state.shots||!state.can_undo))return;
  phase='saving';buttons();
  const version=state.version,reset=cmd==='reset';
  try{
    const data=await api(cmd,reset?{version,balls:layout,mode:'practice',cloth:'standard',cue_profile:'auto'}:{version});
    adopt(data,reset?firstAngle:last?.action?.azimuth_deg);
  }catch(e){recover(e)}
}

function finish(){
  if(!film)return;
  const {result,replay,frame}=film;
  cancelAnimationFrame(frame);film=null;
  if(replay){
    phase='ready';setAmount(0);say(feedback(result),result.points?'ok':'info');
  }else{
    adopt({state:result.state,last:result});
  }
  poll();
}
function playback(result,replay,u){
  hideLens();
  phase='playing';
  const send=95+55*u;
  film={result,replay,send,time:-send,back:110*u,frame:0};
  if(document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches){finish();return}
  buttons();say(replay?'上一杆回放':'击球中');
  const start=performance.now();
  let eventIndex=0,hit=false;
  function tick(now){
    const t=now-start-send;
    if(t>=result.duration){finish();return}
    film.time=Math.max(-send,t);
    if(t>=0&&!hit){
      hit=true;
      if(prefs.sound)audio.sound('cue',.4+u*.6);
      setAmount(0);
    }
    while(eventIndex<result.events.length&&result.events[eventIndex].time_ms<=t){
      const e=result.events[eventIndex++];
      if(prefs.sound&&!e.support&&t-e.time_ms<80)audio.sound(e.kind);
    }
    paint();film.frame=requestAnimationFrame(tick);
  }
  film.frame=requestAnimationFrame(tick);
}
async function shoot(){
  if(!canStrike()||!amount||gesture)return;
  const u=amount,action={...pose(angle),drive:power(u,state.max_drive)};
  const version=state.version;
  phase='saving';buttons();
  if(prefs.sound)audio.unlock();
  const wait=setTimeout(()=>say('正在确认这一杆…'),300);
  try{
    const result=await api('step',{version,action});
    if(!state.shots)firstAngle=angle;
    previous=u;
    playback(result,false,u);
  }catch(e){recover(e)}
  finally{clearTimeout(wait)}
}

// Pointer capture belongs to just one control, from down through up or cancel.
function release(){
  const g=gesture;gesture=null;
  if(g&&g.element.hasPointerCapture(g.id))g.element.releasePointerCapture(g.id);
}
function cancelInput(){
  if(phase!=='ready'||(!gesture&&!amount))return;
  const pulling=held();release();setAmount(0);
  if(pulling)say('已收杆，未击球');
}
function begin(e,kind){
  if(!ready()||gesture||!e.isPrimary||e.button!==0||amount)return;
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
  gesture={kind,element:el,id:e.pointerId,x:e.clientX,y:e.clientY,base:angle,version:state.version,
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
  g.moved=true;
  const fine=g.kind==='wheel'||e.shiftKey;
  const rate=fine ? .006 : g.touch ? .12 : .07;
  turn(g.base+x*rate,fine);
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
    if(point&&distance(point,state.balls.cue)>.035)turn(bearing(state.balls.cue,point));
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
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){cancelInput();return}
  if(!ready()||gesture||e.ctrlKey||e.altKey||e.metaKey)return;
  const k=e.key;
  if(k==='ArrowLeft'||k==='ArrowRight'){
    e.preventDefault();turn(angle+(k==='ArrowLeft'?-1:1)*(e.shiftKey ? .01:.05),true);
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
  if(document.hidden){cancelInput();finish()}
  else poll();
});

function dialog(name,title){
  hideLens();cancelInput();
  for(const id of ['how','options','replace'])$(id).hidden=id!==name;
  $('heading').textContent=title;
  panel.showModal();buttons();
}
$('help').onclick=()=>dialog('how','操作说明');
$('settings').onclick=()=>dialog('options','球桌设置');
$('close').onclick=$('keep').onclick=()=>panel.close();
panel.addEventListener('close',buttons);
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
$('skip').onclick=finish;
$('cancel').onclick=cancelInput;
$('left').onclick=()=>turn(angle-.05,true);
$('right').onclick=()=>turn(angle+.05,true);
$('aid').onclick=()=>{hideLens();preference('aid',!prefs.aid)};
$('sound').onchange=e=>preference('sound',e.target.checked);
$('southpaw').onchange=e=>preference('southpaw',e.target.checked);
$('recover').onclick=()=>readyToRetry?sync():location.reload();
$('replay').onclick=()=>{
  if(ready()&&!held()&&last){
    if(prefs.sound)audio.unlock();
    playback(last,true,previous);
  }
};
sync();
setInterval(poll,2600);
