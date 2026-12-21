import {pose,centered,power,travel,backswing,wrap,clamp,bearing,distance,pullDistance,feedback} from './stroke.js';
import {computer,playing,matchPrompt,practicePrompt,titleOf,initialAim,player,retryRequest,drills} from './game.js';
import {ballEditor} from './editor.js';
import {ruling} from './ruling.js';
import {shotAudio} from './sound.js';
import {reviewControls,lookAround} from './review.js';
import {playerViews} from './views.js';
import {ease} from './camera.js';
import {poseTools} from './tools.js';

const $=id=>document.getElementById(id);
const panel=$('panel'),bar=$('power'),canvas=$('table');
let geometry,cpuTimer,match=false;
const canAim=()=>playing(state);
const editable=()=>!match&&!!state&&['practice','custom','solo'].includes(state.preset);
const hasChoice=()=>match&&!computer(state)&&(state.pending||state.tie_choice||state.done);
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
  $('calibration').textContent=prefs.linear?'力度随回拉行程均匀增加。':'前段方便轻推，后段逐渐加力。';
  $('southpaw').checked=prefs.southpaw;$('sound').checked=prefs.sound;
}
paintOptions();

let tip=centered(),firstTip=centered(),displayPose=null;
let view,state,last=null,angle=90,firstAngle;
let preStroke=0;
let phase='loading',gesture=null,amount=0,film=null;
let clearance=null,poseTimer,poseSerial=0,checking=false,polling=false;
let previous=0,previousDrive=0,lensTimer,readyToRetry=false;
const editor=ballEditor(async(version,balls)=>{
  if(phase!=='ready'||!editable()||version!==state.version)return;
  phase='saving';buttons();
  try{
    const data=await api('reset',{version,balls,mode:'practice',cloth:state.cloth,cue_profile:state.cue_profile});
    previousDrive=0;
    view.stop();adopt(data,undefined,'球形已应用 · 可重试这一布局');
  }catch(e){
    if(e.status===400){phase='ready';buttons();throw e}
    editor.cancel();recover(e);
  }
});
$('arrange').onclick=()=>{
  if(!ready()||held()||gesture||!editable())return;
  tools.close();hideLens();
  editor.openFor(state,geometry);
};
const observing=()=>view?.walking||film?.replay&&view?.spatial;
const ready=()=>phase==='ready'&&!!state&&!panel.open&&!editor.open&&!view.walking;
const review=reviewControls({view:()=>view,film:()=>film,render:paint,close:()=>finish(),
  audio,allowSound:()=>prefs.sound});
const orbit=lookAround(canvas,{view:()=>view,enabled:()=>observing()&&!panel.open,
  changed:()=>{if(film?.replay)review.select()}});
const canStrike=()=>ready()&&canAim()&&clearance?.allowed&&!view.moving&&!tools.open;
const held=()=>gesture?.kind==='pull'||amount>0;
const tools=poseTools({
  read:()=>tip,state:()=>state,enabled:()=>ready()&&!gesture&&!amount&&canAim(),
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
  if(computer(state))return state.pending?'AI 正在选择判罚':'轮到 AI';
  return match?matchPrompt(state):practicePrompt(state);
}
function buttons(){
  const busy=phase!=='ready',locked=busy||!!gesture||amount>0;
  const replay=!!film?.replay,walking=!!view?.walking;
  document.body.classList.toggle('reviewing',replay);
  document.body.classList.toggle('walking',walking);
  $('controls').hidden=!state||replay||walking;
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
  $('arrange').hidden=busy||walking||!editable();
  $('arrange').disabled=locked;
  $('chooseDrill').hidden=busy||walking||match;
  $('settings').disabled=$('help').disabled=busy||!!gesture;
  $('mode').disabled=(locked&&!replay)||walking||!view||view.failed;
  $('tip').disabled=$('lift').disabled=locked||!canAim();
  $('undo').hidden=$('reset').hidden=match;
  $('manage').hidden=$('pauseGame').hidden=!match;
  $('manage').disabled=$('pauseGame').disabled=locked;
  $('resolve').hidden=busy||walking||!hasChoice();
  $('resolve').textContent=state?.done?'本局结果':state?.tie_choice?'选择开球方':'处理判罚';
  $('skip').hidden=!film||replay;
  $('recover').hidden=phase!=='error';
  $('reset').disabled=locked;
  $('undo').disabled=locked||!state?.shots||!state?.can_undo;
  $('replay').disabled=locked||!last;
  $('aid').disabled=locked;
  $('left').disabled=$('right').disabled=$('wheel').disabled=busy||!!amount||!canAim();
  bar.disabled=!canStrike()||!!gesture&&gesture.kind!=='pull';
  $('cancel').hidden=!amount||!!gesture||busy;
  $('pullHint').hidden=!$('cancel').hidden;
  bar.classList.toggle('busy',held()||film!==null);
  scheduleCPU();
}
function paint(){
  if(!view||!state)return;
  if(film){
    const {result,time,back}=film;
    const balls=time<0?result.start:SnookerClient.positions(result,time);
    const pull=film.preroll?back*ease((time+film.preroll+film.send)/film.preroll):back;
    const offset=pull-(pull+14)*clamp(1+time/film.send,0,1)**2;
    view.draw({result,time,balls,replay:film.replay,paused:film.paused,rest:film.replay?null:last,shot:result.action,offset,showCue:time<0,
      caught:result.caught_start});
    return;
  }
  const balls=state.balls;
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
  view.draw({balls,shot,rest:last,offset:backswing(amount,shot.elevation_deg)-preStroke,showCue:canAim(),
    showGuide:prefs.aid&&canAim(),focus:clearance?.ball,caught:state.caught});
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
  if(!ready()||held()||!canAim())return;
  hideLens();
  angle=wrap(a);
  $('wheel').style.setProperty('--dial',(-angle*100)%40+'px');
  say(hint(),state.balls.red1?'target':'info');
  checkPose();paint();
  if(fine&&prefs.aid){
    view.magnify(state.balls,angle);
    lensTimer=setTimeout(hideLens,1450);
  }
}
async function api(path,data){
  const abort=new AbortController();
  const timeout=setTimeout(()=>abort.abort(),path==='cpu'?90000:15000);
  try{return await SnookerClient.request(path,data,abort.signal)}
  finally{clearTimeout(timeout)}
}

// Coalesce aim updates. A response for an older angle may never arm the cue.
function checkPose(immediate=false){
  poseSerial++;clearance=null;clearTimeout(poseTimer);buttons();
  if(phase!=='ready'||!canAim())return;
  if(immediate)resolvePose();
  else poseTimer=setTimeout(resolvePose,45);
}
async function resolvePose(){
  if(checking||phase!=='ready'||!canAim())return;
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
    if(serial!==poseSerial&&phase==='ready'&&canAim()&&!clearance){
      clearTimeout(poseTimer);poseTimer=setTimeout(resolvePose,50);
    }
  }
}

function setScoreboard(){
  document.body.classList.toggle('competing',match);
  const title=titleOf(state);
  $('tableTitle').textContent=title;
  document.title=title+' · DeepSnooker';
  $('drillScore').hidden=match;
  $('matchScore').hidden=!match;
  $('lesson').textContent=match?'在「球局」中进行 D 区选位、指定彩球或自由球。出现判罚时可选择自己打、让杆或复位重解。':
    (drills[state.preset]||drills.practice).guide;
  if(!match)return;
  for(const i of [0,1]){
    $('p'+i).textContent=state.cpu===null?(i?'B':'A'):player(state,i);
    $('s'+i).textContent=state.scores[i];
    $('s'+i).parentElement.classList.toggle('turn',!state.done&&state.turn===i);
  }
  $('run').textContent=state.break_score;
}

function showRuling(paused=false){
  if(!ready()||!match||gesture||held())return;
  ruling($('ruling'),state,decide,()=>panel.close(),paused);
  dialog('ruling',state.done?'本局结果':paused?'比赛暂停':state.pending?'犯规判罚':'球局');
}
async function decide(choice){
  if(!panel.open||$('ruling').hidden||phase!=='ready'||!match||computer(state))return;
  const version=state.version;
  panel.close();phase='saving';buttons();
  try{
    const data=await api('decision',{version,...choice});
    view.stop();view.glide(300);
    adopt(data);
    if(choice.decision==='miss'||choice.decision==='free')showRuling();
  }catch(e){recover(e)}
}
$('resolve').onclick=$('manage').onclick=()=>showRuling();
$('pauseGame').onclick=()=>showRuling(true);

// At most one CPU operation per observed turn. In particular, browsing the
// lobby or leaving a tab hidden must not silently advance a game.
function scheduleCPU(){
  if(!match||!ready()||!computer(state)||document.hidden){
    clearTimeout(cpuTimer);cpuTimer=null;
    return;
  }
  if(cpuTimer)return;
  const version=state.version;
  cpuTimer=setTimeout(async()=>{
    cpuTimer=null;
    if(!ready()||state.version!==version||!computer(state)||document.hidden)return;
    phase='saving';buttons();say('AI 正在选杆…');
    try{
      const result=await api('cpu',{version});
      if(!result.action){adopt({state:result.state});return}
      const u=travel(result.action.drive,state.max_drive,prefs.linear);
      view.glide(280);
      playback(result,false,u);
    }catch(e){
      if(e.status===409)recover(e);
      else failure(e);
    }
  },1150);
}

function showPrevious(){
  previous=previousDrive?travel(previousDrive,state.max_drive,prefs.linear):0;
  $('previous').hidden=!previous;
  $('previous').style.top=(previous*100)+'%';
}
function adopt(data,preferred,text,saved=centered()){
  release();orbit.clear();if(view.walking)view.stop();tools.close();tip=saved;displayPose=null;
  if(panel.open&&!$('ruling').hidden)panel.close();
  if(editor.open)editor.cancel();
  clearTimeout(cpuTimer);cpuTimer=null;
  state=data.state;
  match=state.mode==='match';
  last=data.last?.action&&data.last.state?.version===state.version?data.last:null;
  setScoreboard();
  if(last)previousDrive=last.action.drive;
  phase='ready';
  angle=preferred??initialAim(state,geometry);
  if(!state.shots){firstAngle=angle;firstTip=saved}
  if(match&&!last)previousDrive=0;
  $('shots').textContent=state.shots;
  $('points').textContent=state.scores[0];
  showPrevious();
  $('wheel').style.setProperty('--dial',(-angle*100)%40+'px');
  // A newly adopted state has a definite aim. Send the check before the
  // first WebGL draw instead of queuing it behind shader compilation.
  checkPose(true);setAmount(0);
  if(text)say(text);
  else if(match)say(hint(),state.pending?'bad':'info');
  else if(last)say(feedback(last),last.points?'ok':'info');
  else say(hint(),state.balls.red1?'target':'info');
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
    let snapshot;
    if(!view){
      const table=document.querySelector('meta[name="table"]');
      geometry=table?JSON.parse(table.content):await api('table');
      if(prefs.three)say('正在载入 3D 球桌…');
      // Keep the initialized renderer even if the parallel read times out.
      // A fresh state read is safe. The start, reset and shot writes are not.
      const first=api('state').then(data=>({data}),error=>({error}));
      view=await playerViews(canvas,geometry,prefs,()=>{
        if(view?.failed){cancelInput();if(film?.replay)review.select()}
        buttons();
      });
      const {data,error}=await first;
      if(error){
        if(error.name!=='AbortError'&&error.name!=='TypeError'&&![502,504].includes(error.status))throw error;
        say('连接不稳，正在重新读取球局…');
        snapshot=await api('state');
      }else snapshot=data;
      if(view.failed)say('3D 暂不可用，切换到全台视角');
    }else snapshot=await api('state');
    adopt(snapshot,undefined,text||(view.failed?'3D 暂不可用 · 已切换至全台':undefined));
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
  if(polling||phase!=='ready'||document.hidden||editor.open||!state)return;
  const version=state.version;
  polling=true;
  try{
    const data=await api('state?since='+version);
    if(data&&state.version===version&&phase==='ready'&&!editor.open){
      previousDrive=0;firstAngle=undefined;firstTip=centered();view.stop();adopt(data,undefined,'球局已变化，已同步最新球位');
    }
  }catch(e){
    if(phase==='ready'&&!editor.open&&state.version===version)failure(e);
  }finally{polling=false}
}
async function change(cmd){
  if(phase!=='ready'||gesture||amount||panel.open||editor.open||match)return;
  if(cmd==='undo'&&(!state.shots||!state.can_undo))return;
  tools.close();phase='saving';buttons();
  const version=state.version,reset=cmd==='reset';
  try{
    const data=await api(cmd,reset?{version,...retryRequest(state)}:{version});
    const restore=reset?firstTip:last?{left_mm:last.action.left_mm,up_mm:last.action.up_mm,
      elevation_deg:last.clearance.requested_deg}:centered();
    view.stop();
    view.glide(430);
    adopt(data,reset?firstAngle:last?.action?.azimuth_deg,undefined,restore);
  }catch(e){recover(e)}
}

function finish(skip=false){
  if(!film)return;
  const {result,replay,frame,initial3D}=film;
  cancelAnimationFrame(frame);orbit.clear();if(replay||skip)audio.stop();film=null;
  // If the user inspected a shot in 2D, return to the original address.
  if(replay&&initial3D!==view.spatial&&!view.failed)view.select(initial3D);
  view.settle(result,replay?angle:initialAim(result.state,geometry),skip);
  if(replay){
    phase='ready';setAmount(0);say(match?hint():feedback(result),result.points?'ok':'info');
    if(!clearance)checkPose();
  }else{
    adopt({state:result.state,last:result});
  }
  poll();
}
function playback(result,replay,u,advance=0){
  hideLens();tools.close();
  phase='playing';
  const send=95+55*u,preroll=(replay||match&&computer(state))&&view.spatial?390:0;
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
  if(!ready()||!canAim()||gesture||!e.isPrimary||e.button!==0||amount||tools.dragging)return;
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
    if(point&&distance(point,state.balls.cue)>.035){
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
  if(phase!=='ready'||gesture||amount||!view?.spatial||panel.open||editor.open||tools.dragging)return;
  tools.close();hideLens();orbit.clear();
  view.observe(on,angle);buttons();paint();
  if(on)say('绕台观察 · 瞄准已锁定');
  else say(hint(),state.balls.red1?'target':'info');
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
  else say(hint(),state.balls.red1?'target':'info');
}
function nudge(dx){tools.close();turn(angle+dx*(view.spatial?-1:1),true)}
document.addEventListener('keydown',e=>{
  if(panel.open||editor.open||e.ctrlKey||e.altKey||e.metaKey)return;
  if(review.key(e))return;
  if(e.key==='Escape'){if(view?.walking)walk(false);else{cancelInput();tools.close()}return}
  if(e.key.toLowerCase()==='o'&&!e.repeat){walk(!view?.walking);return}
  if(gesture||tools.dragging)return;
  const k=e.key;
  if(k.toLowerCase()==='v'){if(!e.repeat)switchView();return}
  if(!ready()||!canAim()||(!amount&&tools.key(e)))return;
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
  scheduleCPU();
});

function dialog(name,title){
  hideLens();cancelInput();tools.close();
  for(const id of ['how','options','ruling'])$(id).hidden=id!==name;
  $('heading').textContent=title;
  panel.showModal();panel.scrollTop=0;buttons();
}
$('help').onclick=()=>dialog('how','操作说明');
$('settings').onclick=()=>dialog('options','球桌设置');
$('close').onclick=()=>panel.close();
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
