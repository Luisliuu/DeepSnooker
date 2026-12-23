import {pose,centered,power,travel,backswing,wrap,clamp,bearing,distance,feedback} from './stroke.js';
import {aimingDrag,isAimTap,powerDrag,holdToNudge} from './input.js';
import {previewQueue,spread} from './guides.js';
import {savedAid,aids,computer,playing,matchPrompt,practicePrompt,nameOf,titleOf,initialAim,player,retryRequest,drills} from './game.js';
import {ballEditor} from './editor.js';
import {ruling} from './ruling.js';
import {musicPlayer} from './music.js';
import {shotAudio} from './sound.js';
import {reviewControls,lookAround} from './review.js';
import {playerViews} from './views.js';
import {ease,cueTravel} from './camera.js';
import {clockDisplay,liveCue,mixCue} from './live.js';
import {poseTools} from './tools.js';
import {tableCoach} from './coach.js';
import {cueColour} from '../resin.js';
import {equipmentPreview} from '../equipment.js';
import {designs,matchingCue,cloths,configureCue,cueControls,restoreCue,saveCue} from '../catalogue.js';

const $=id=>document.getElementById(id);
const panel=$('panel'),bar=$('power'),canvas=$('table');
let geometry,cpuTimer,coach,match=false;
const online=!!document.documentElement.dataset.friend;
const watching=document.documentElement.dataset.friend==='watch';
let friend=null,retryTimer;
const owns=()=>!online||!watching&&!!state&&state.me===state.turn;
const canAim=()=>playing(state)&&owns();
const editable=()=>!online&&state?.mode==='practice';
const hasChoice=()=>match&&!watching&&!computer(state)&&(state.done||owns()&&(state.pending||state.tie_choice));
const prefs={overview:false,southpaw:false,sound:true,three:true,follow:true,followCue:false,linear:true,dots:false,showStick:false,depthEnabled:true};
for(const key of Object.keys(prefs)){
  try{
    const v=localStorage.getItem('ds.play.'+key);
    if(v!==null)prefs[key]=v==='1';
  }catch{}
}
const setupOptions=new URLSearchParams(location.hash.slice(1));
const fromSetup=setupOptions.get('guide');
const lessonMode=!online&&setupOptions.get('lesson');
prefs.guide=aids.includes(fromSetup)?fromSetup:savedAid();
for(const [id,spec] of Object.entries(designs))$('cueModel').add(new Option(spec.name,id));
for(const [id,name] of Object.entries(cloths))$('baize').add(new Option(name,id));
Object.assign($('cueDepth'),cueTravel);
for(const key of ['venue','baize','finish','cueModel','cueTone','cueWear','volume','dotSize','cueDepth']){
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
restoreCue(prefs,'ds.play.');
const custom=new Option('自选组合','');
custom.disabled=true;
let equipment=null;
const syncCue=cueControls($('cueBuilder'),chooseCue);
function chooseCue(patch,part='butt'){
  configureCue(prefs,patch);saveCue(prefs,'ds.play.');
  paintOptions();paint();equipment?.show(part)
}
const music=musicPlayer([$('music'),$('musicSettings')]);
const audio=shotAudio(prefs,p=>view.soundPosition(p),r=>view.returnSounds(r));
function preference(key,on){
  if(key==='cueModel')return chooseCue({cueModel:on});
  prefs[key]=on;
  // Switching to overhead for a lesson must not change the next regular game's camera.
  if(!(lessonMode&&key==='three')){
    try{localStorage.setItem('ds.play.'+key,typeof on==='boolean'?Number(on):on)}catch{}
  }
  audio.mix();paintOptions();paint();
  if(['baize','finish','cueTone','cueWear','venue'].includes(key))equipment?.show('cloth');
  else if(key==='dots'||key==='dotSize')equipment?.show();
}
function paintOptions(){
  const match=matchingCue(prefs),{preset,note}=syncCue(prefs);
  if(preset)custom.remove();
  else if(!custom.parentNode)$('cueModel').add(custom);
  $('cueModel').value=preset??'';
  $('cueNote').textContent=note;
  $('matchCue').textContent='按场景配杆 · '+designs[match].name;
  $('matchCue').disabled=match===preset;
  document.body.classList.toggle('southpaw',prefs.southpaw);
  $('aid').value=prefs.guide;
  $('curve').querySelector('span').textContent=prefs.linear?'线性':'轻推';
  $('curve').querySelector('use').setAttribute('href',prefs.linear?'#i-linear':'#i-curve');
  $('curve').setAttribute('aria-pressed',String(prefs.linear));
  $('curve').title=prefs.linear?'切至轻推力度':'切至线性力度';
  $('follow').checked=prefs.follow;$('overview').checked=prefs.overview;
  $('followCue').checked=$('pivotFollowCue').checked=prefs.followCue;
  $('dots').checked=prefs.dots;$('showStick').checked=prefs.showStick;
  $('dotControl').hidden=!prefs.dots;
  prefs.cueColour=cueColour(prefs);
  document.body.style.setProperty('--cue-resin',prefs.cueColour);
  $('dotValue').textContent=prefs.dotSize+' mm';
  $('dotSize').setAttribute('aria-valuetext',prefs.dotSize+' 毫米');
  $('dotPreview').style.setProperty('--mark',100*prefs.dotSize/52.3875+'%');
  const depth=prefs.cueDepth?(prefs.cueDepth>0?'前移 ':'后移 ')+Math.abs(prefs.cueDepth)+' cm':'默认';
  $('depthEnabled').checked=prefs.depthEnabled;
  $('cueDepth').disabled=$('depthReset').disabled=!prefs.depthEnabled;
  $('cueDepth').setAttribute('aria-valuetext',depth);
  $('depthText').textContent=prefs.depthEnabled?depth:'已锁定 · '+depth;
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
let previous=0,previousDrive=0,lensTimer,readyToRetry=false,recoverySave=null;
const live=online?liveCue(packet=>api('aim',packet),()=>{if(phase==='ready')paint()}):null;
const clock=online?clockDisplay($('shotClock')):null;
const forecast=$('forecast'),map=$('routeMap');
const trials=previewQueue(body=>api('preview',body),paint);
function hideForecast(){
  trials.clear();map.hidden=forecast.hidden=true;forecast.removeAttribute('data-state');
}
const defaultStrength=.2;
const driveAt=u=>power(u,state.max_drive,prefs.linear);
const strength=u=>u?Math.max(1,Math.round(100*(driveAt(u)-.05)/(state.max_drive-.05))):0;
const percent=u=>strength(u)+'%';
const reference=()=>travel(.05+defaultStrength*(state.max_drive-.05),state.max_drive,prefs.linear);
function aimMarks(){
  const aiming=phase==='ready'&&canAim()&&!view.walking&&!document.hidden;
  if(!aiming||prefs.guide!=='full'||!clearance?.allowed){
    hideForecast();
    return aiming&&prefs.guide==='simple'?spread(state.balls,angle,geometry):null;
  }
  const u=amount||reference();
  const job=trials.update({version:state.version,action:{...pose(angle,tip),drive:driveAt(u)}},geometry);
  forecast.hidden=false;forecast.dataset.state=job.status;
  forecast.disabled=!!gesture||job.status==='loading'||job.status==='ready'&&!!amount;
  forecast.textContent=job.status==='failed'?'重试':percent(u);
  forecast.title=job.status==='failed'?'重新试算':amount?'按当前力度试算':'点按采用 20% 预演力度';
  forecast.setAttribute('aria-label',forecast.title);
  map.hidden=!prefs.overview||!view.spatial||!job.marks;
  if(!map.hidden&&map.clientWidth)view.overview(map,job.marks,state.balls);
  return job.marks;
}
forecast.onclick=()=>{
  if(!ready()||gesture)return;
  if(forecast.dataset.state==='failed'){hideForecast();paint()}
  else if(!amount)setAmount(reference());
};
const editor=ballEditor(async(version,balls)=>{
  if(phase!=='ready'||!editable()||version!==state.version)return;
  phase='saving';buttons();
  try{
    const data=await api('reset',{version,balls,mode:'practice',cloth:state.cloth,cue_profile:state.cue_profile});
    previousDrive=0;
    view.stop();adopt(data,undefined,'已将当前摆球保存为初始球形');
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
  audio,music,allowSound:()=>prefs.sound});
const orbit=lookAround(canvas,{view:()=>view,enabled:()=>observing()&&!panel.open,
  changed:()=>{if(film?.replay)review.select()}});
const canStrike=()=>ready()&&canAim()&&clearance?.allowed&&!view.moving&&!tools.open;
const held=()=>['pull','set'].includes(gesture?.kind)||amount>0;
const pivot=CuePivot.mount(changeTip),strokePivots=new WeakMap();
function changeTip(mutate){
  if(!ready()||gesture||!canAim())return;
  const next={...tip};
  const shift=pivot.adjust(next,mutate);
  if(Math.abs(next.elevation_deg-tip.elevation_deg)>6&&!view.moving)view.glide(205);
  tip=next;
  turn(angle+shift);
}
const tools=poseTools({
  read:()=>tip,state:()=>state,enabled:()=>ready()&&!gesture&&canAim(),
  change(values){
    if(Object.keys(values).every(k=>tip[k]===values[k]))return;
    changeTip(next=>Object.assign(next,values));
  },
  refresh(){hideLens();buttons();paint()}
});
// Preserve spoken feedback, but don't leave a second copy of the
// turn or aim instructions over the player's sight line.
let noticeTimer;
function say(text,tone='info'){
  const label=$('message'),status=label.parentElement;
  if(label.textContent!==text)label.textContent=text;
  status.dataset.tone=tone;
  const idle=state&&text===hint()&&!computer(state)&&!state.pending&&!(state.miss_count>=2);
  status.classList.toggle('quiet',tone==='quiet'||!!idle);
  clearTimeout(noticeTimer);
  if(!idle&&tone!=='bad'&&phase==='ready'&&!computer(state)&&!(state?.miss_count>=2)){
    noticeTimer=setTimeout(()=>status.classList.add('quiet'),2300);
  }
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
  document.body.classList.toggle('waiting',!!state&&!canAim());
  $('controls').hidden=!state||replay||walking;
  $('transport').hidden=!replay;
  $('pinView').hidden=!replay||!view?.spatial;
  $('walkBar').hidden=!walking;
  $('stickView').hidden=!walking||!state||!canAim()||!state.balls.cue;
  $('zoom').hidden=!observing();
  $('orbit').hidden=!view?.spatial||replay;
  $('orbit').disabled=busy||!!gesture;
  $('orbit').textContent=walking?'杆后':'绕台';
  $('orbit').setAttribute('aria-pressed',String(walking));
  if(busy||walking||!canAim())hideForecast();
  document.body.classList.toggle('inStroke',!!film&&!replay);
  $('arrange').hidden=busy||walking||!editable();
  $('arrange').disabled=locked;
  $('chooseDrill').hidden=match;
  $('music').disabled=!!gesture;
  $('settings').disabled=busy||!!gesture;
  $('help').disabled=(busy&&!replay)||!!gesture;
  $('mode').disabled=((busy||!!gesture)&&!replay)||walking||!view||view.failed;
  const fixed=busy||!!gesture||!canAim();
  $('centerTip').disabled=$('lift').disabled=$('pivotToggle').disabled=fixed;
  pivot.lock(fixed);
  $('face').setAttribute('aria-disabled',String(fixed));
  $('face').tabIndex=fixed?-1:0;
  $('reset').hidden=match||!state?.shots;
  $('undo').hidden=match||!state?.shots||!state?.can_undo;
  $('replay').hidden=!last;
  $('manage').hidden=!match;
  $('pauseGame').hidden=!match||online;
  $('manage').disabled=$('pauseGame').disabled=busy||!!gesture;
  $('resolve').hidden=busy||walking||!hasChoice();
  $('resolve').textContent=state?.done?'本局结果':state?.tie_choice?'选择开球方':'处理判罚';
  $('skip').hidden=!film||replay;
  $('recover').hidden=phase!=='error';
  $('reset').disabled=locked;
  $('undo').disabled=locked||!state?.shots||!state?.can_undo;
  $('replay').disabled=busy||!!gesture||!last;
  $('aid').disabled=$('curve').disabled=busy||!!gesture;
  if(online)$('aid').disabled=true;
  $('left').disabled=$('right').disabled=$('wheel').disabled=busy||!canAim();
  bar.disabled=!canStrike()||!!gesture&&!['pull','set'].includes(gesture.kind);
  $('strike').disabled=!canStrike();
  $('strike').hidden=$('cancel').hidden=!amount||!!gesture||busy||walking;
  $('pullHint').hidden=!$('cancel').hidden;
  bar.classList.toggle('busy',held()||film!==null);
  coach?.update();
  scheduleCPU();
}
function paint(){
  if(!view||!state)return;
  if(film){
    const {result,time,back}=film;
    const balls=time<0?result.start:SnookerClient.positions(result,time);
    const t=film.preroll?ease((time+film.preroll+film.send)/film.preroll):1;
    const pose=film.from&&t<1?mixCue(film.from,{shot:result.action,offset:back},t):
      {shot:result.action,offset:back*t};
    const offset=pose.offset-(pose.offset+14)*clamp(1+time/film.send,0,1)**2;
    view.draw({result,time,balls,scores:state.scores,turn:state.turn,replay:film.replay,paused:film.paused,rest:film.replay?null:last,shot:pose.shot,offset,showCue:time<0,
      pivot:strokePivots.get(result),
      caught:result.caught_start});
    return;
  }
  const balls=state.balls;
  if(live?.pose&&!owns()&&playing(state)){
    view.draw({balls,...live.pose,scores:state.scores,turn:state.turn,rest:last,
      remote:true,showCue:true,showGuide:false,caught:state.caught});
    return;
  }
  const shot=pose(angle,tip);
  const preview=clearance||displayPose;
  if(preview?.allowed){
    // Keep the last known clearance while the next orientation is in flight.
    const next=preview.ranges_deg.find(([,hi])=>hi>=tip.elevation_deg);
    if(next)shot.elevation_deg=Math.max(next[0],tip.elevation_deg);
    if(clearance)shot.elevation_deg=clearance.effective_deg;
  }
  const point=pivot.paint(shot,state.tip_radius_mm,pivot.frame(shot),preview?.allowed!==false);
  tools.paint(clearance||preview&&{...preview,requested_deg:tip.elevation_deg,
    effective_deg:shot.elevation_deg,raised:shot.elevation_deg>tip.elevation_deg},tip,point);
  const offset=backswing(amount,shot.elevation_deg)-preStroke;
  if(online&&canAim()&&phase==='ready'&&!document.hidden)live.offer(shot,offset);
  view.draw({balls,shot,scores:state.scores,turn:state.turn,rest:last,offset,showCue:canAim(),
    pivot:pivot.frame(shot),
    showGuide:aimMarks(),focus:prefs.guide==='off'?null:clearance?.ball,caught:state.caught});
}
function setAmount(value,redraw=true){
  hideLens();
  amount=clamp(value,0,1);
  bar.style.setProperty('--amount',amount*100+'%');
  $('powerLabel').textContent=amount?percent(amount):'';
  bar.setAttribute('aria-description',amount?'预设力度 '+percent(amount):'尚未预设力度');
  buttons();if(redraw)paint();
}
function hideLens(){
  clearTimeout(lensTimer);$('loupe').hidden=true;
}
function turn(a,fine=false){
  if(!ready()||!canAim())return;
  hideLens();
  angle=wrap(a);
  $('wheel').style.setProperty('--dial',(-angle*100)%40+'px');
  say(hint(),state.balls.red1?'target':'info');
  checkPose();paint();
  if(fine&&prefs.guide==='simple'){
    view.magnify(state.balls,angle);
    lensTimer=setTimeout(hideLens,1450);
  }
}
async function api(path,data){
  const motion=path==='aim';
  const requested=performance.now();
  if(online&&path!=='table')path='friend/'+path;
  const abort=new AbortController();
  const timeout=setTimeout(()=>abort.abort(),motion?1200:path==='cpu'?90000:15000);
  try{
    const response=await SnookerClient.request(path,data,abort.signal);
    if(response?.friend){
      const now=performance.now();
      // Snapshot timestamps are taken before serialization and shader startup.
      // A stalled render must not extend the visible clock by several seconds.
      response.friend.received=data?now:requested+Math.min(100,(now-requested)/2);
    }
    return response;
  }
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
  $('lesson').textContent=match?'在左下角的球局菜单中进行 D 区选位、指定彩球或自由球。出现判罚时可选择自己打、让杆或复位重解。':
    (drills[state.preset]||drills.practice).guide+' 彩球进袋或飞出台面后自动回点。球停稳后，左下角可手动摆球、撤回或重开。';
  if(!match)return;
  for(const i of [0,1]){
    $('p'+i).textContent=player(state,i);
    $('s'+i).textContent=state.scores[i];
    $('s'+i).parentElement.classList.toggle('turn',!state.done&&state.turn===i);
  }
  $('run').textContent=state.break_score;
  const ball=state.nomination||state.on;
  const note=state.in_hand?'D 区':state.free_ball?'自由球':state.touching?.length?'贴球':state.can_claim?'可认胜':'';
  $('target').dataset.ball=ball?.startsWith('red')?'red':ball;
  $('onBall').textContent=canAim()?[nameOf(ball),note].filter(Boolean).join(' · '):'';
  $('manage').title=matchPrompt(state)+'，点按管理球局';
  $('manage').setAttribute('aria-label','球局，'+matchPrompt(state));
  const diff=Math.abs(state.scores[0]-state.scores[1]);
  $('margin').textContent=diff?'分差 '+diff:'平分';
  $('remaining').textContent='台面剩余 '+state.remaining;
  if(online)turnStatus();
  $('matchScore').setAttribute('aria-label',state.done?'比赛结束':player(state,state.turn)+'出杆');
}

function turnStatus(){
  const status=$('turnStatus');
  clock(friend);
  $('audience').hidden=!friend.watch;
  $('audience').textContent='观战 '+friend.viewers;
  status.hidden=false;
  if(watching){
    status.textContent=state.done?'本局结束':player(state,state.turn)+(state.pending||state.tie_choice?'选择中':'出杆');
    $('onBall').textContent='观战席';
    $('manage').setAttribute('aria-label','观战席与退出');
    $('lesson').textContent='观战席可观看双方运杆，切换全台、杆后或绕台观察。点左下角观战席可退出。';
    return;
  }
  status.textContent=state.done?(friend.peerReady?'对手邀请再战':friend.ready?'等待再战':'本局结束'):
    friend.peer==='away'?'对手暂时离线':
    state.pending||state.tie_choice?(owns()?'请你选择':'对手选择中'):owns()?'轮到你出杆':'对手出杆';
}
function drawRuling(paused=false){
  ruling($('ruling'),state,decide,()=>panel.close(),paused,friend,roomAction);
}
function showRuling(paused=false){
  if(!ready()||!match||gesture)return;
  drawRuling(paused);
  dialog('ruling',state.done?'本局结果':watching?'观战席':paused?'比赛暂停':state.pending?'犯规判罚':'球局');
}
async function roomAction(cmd){
  if(!online||!panel.open||phase!=='ready'||watching&&cmd!=='leave')return;
  panel.close();phase='saving';buttons();
  try{
    const data=await api(cmd,{version:state.version});
    if(cmd==='leave')return location.replace('/match#friends');
    if(cmd==='again'&&data.friend.phase==='playing')return sync('双方已准备，开始新一局');
    if(data.state)adopt(data);
    else{friend=data.friend;phase='ready';buttons();turnStatus()}
    showRuling();
  }catch(e){recover(e)}
}
async function decide(choice){
  if(!panel.open||$('ruling').hidden||phase!=='ready'||!match||computer(state)||!owns())return;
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
function address(s){
  // The unassisted camera starts along the table, never on a selected ball.
  return prefs.guide==='off'?90:initialAim(s,geometry);
}
function adopt(data,preferred,text,saved={...centered(),tip_crown_mm:tip.tip_crown_mm}){
  release();orbit.clear();
  if(view.walking&&(!online||data.friend.me===data.state.turn||data.state.done))view.stop();
  tools.close();tip=saved;displayPose=null;
  if(panel.open&&!$('ruling').hidden)panel.close();
  if(editor.open)editor.cancel();
  clearTimeout(cpuTimer);cpuTimer=null;
  state=data.state;
  if(online){
    friend=data.friend;
    state.me=friend.me;
    state.hostIndex=friend.hostIndex;
    live.reset(friend);
    prefs.guide=$('aid').value=friend.guide;
  }
  match=state.mode==='match';
  const stroke=data.last??(online&&state.shots?last:null);
  last=stroke?.action&&(online||stroke.state?.version===state.version)?stroke:null;
  setScoreboard();
  if(last)previousDrive=last.action.drive;
  phase='ready';
  angle=preferred??address(state);
  if(online&&data.motion&&!owns())live.accept(data.motion,null);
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
  live?.stop();
  phase='error';tools.close();view?.stop();orbit.clear();clearTimeout(poseTimer);poseSerial++;
  release();setAmount(0);
  readyToRetry=error.status!==410&&!!view;
  recoverySave=!online&&error.status===410?SnookerClient.saved():null;
  if(online){
    if(panel.open&&!$('ruling').hidden)panel.close();
    $('recover').textContent=readyToRetry?'重新同步':watching&&friend?'重新加入观战':'返回好友约战';
    say(error.status===410?(watching?'观战席已过期或房间已关闭':'好友房间已关闭'):
      error.status?error.message:'连接中断，正在重连…','bad');
    if(readyToRetry)setTimeoutRetry();
    return;
  }
  $('recover').textContent=recoverySave?'恢复本机存档':readyToRetry?'重新同步':'刷新页面';
  say(recoverySave?'球桌已断开，可恢复至第 '+recoverySave.shots+' 杆':
    error.status===410?'球局已过期':error.status?error.message:'连接中断，请同步球局','bad');
}
function setTimeoutRetry(){
  clearTimeout(retryTimer);
  retryTimer=setTimeout(()=>{if(phase==='error'&&!document.hidden)sync()},2500);
}
async function sync(text){
  clearTimeout(retryTimer);
  phase='loading';buttons();
  try{
    let snapshot;
    if(!view){
      const table=document.querySelector('meta[name="table"]');
      geometry=table?JSON.parse(table.content):await api('table');
      say('正在载入 3D 球桌…');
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
    const lesson=setupOptions.get('lesson');
    if(!online&&['stroke','map','tip','view'].includes(lesson)){
      setupOptions.delete('lesson');
      history.replaceState(null,'',location.pathname+location.search);
      if(editable()&&state.preset==='longpot'&&!state.shots){
        if(lesson==='map'){openHelp();$('mapTable').click()}
        else coach.start(lesson);
      }
    }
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
let lastPoll=0,refreshed=0;
function receive([seq,values]){
  if(!owns()&&playing(state))live.accept([seq,values],{shot:pose(angle,tip),offset:0});
}
async function poll(){
  if(polling||phase!=='ready'||document.hidden||editor.open||!state)return;
  const version=state.version;
  polling=true;
  try{
    lastPoll=performance.now();
    const marker=online&&lastPoll-refreshed<3500?
      friend.peer+Number(friend.ready)+Number(friend.peerReady)+'.'+friend.viewers:'sync';
    const peer=online?'&peer='+marker+'&cue='+live.cursor:'';
    const data=await api('state?since='+version+peer);
    if(data&&state.version===version&&phase==='ready'&&!editor.open){
      if(online){
        if(!data.state){
          if(data.motion)receive(data.motion);
          if(data.friend){
            const changed=friend.peerReady!==data.friend.peerReady||friend.peer!==data.friend.peer;
            friend=data.friend;refreshed=performance.now();turnStatus();
            if(changed&&panel.open&&!$('ruling').hidden&&state.done)drawRuling();
          }
          return;
        }
        const sameFrame=friend.frame===data.friend.frame;
        const stroke=data.last;
        release();orbit.clear();if(!view.walking)view.stop();
        if(sameFrame&&stroke?.action&&stroke.state.version>version){
          if(panel.open&&!$('ruling').hidden)panel.close();
          playback(stroke,false,travel(stroke.action.drive,state.max_drive,prefs.linear),0,data);
        }else{
          adopt(data);
          if(state.done&&!panel.open)showRuling();
        }
        return;
      }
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
    const restore=reset?firstTip:last?{left_mm:last.action.left_mm,up_mm:last.action.up_mm,tip_crown_mm:last.action.tip_crown_mm,
      elevation_deg:last.clearance.requested_deg}:centered();
    view.stop();
    view.glide(430);
    if(reset)previousDrive=0;
    adopt(data,reset?firstAngle:last?.action?.azimuth_deg,reset?'已恢复初始球形':'已撤回上一杆',restore);
  }catch(e){recover(e)}
}

function finish(skip=false){
  if(!film)return;
  music.focusShot(false);
  const {result,replay,frame,initial3D,prepared,latest}=film;
  cancelAnimationFrame(frame);orbit.clear();if(replay||skip)audio.stop();film=null;
  // If the user changed cameras during replay, restore the original one.
  if(replay&&initial3D!==view.spatial&&!view.failed)view.select(initial3D);
  if(!latest||!view.walking)view.settle(result,replay?angle:address(result.state),skip);
  if(replay){
    phase='ready';setAmount(prepared);say(hint(),state.pending?'bad':'info');
    if(!clearance)checkPose();
  }else{
    adopt(latest||{state:result.state,last:result,friend:result.friend});
  }
  poll();
}
function playback(result,replay,u,advance=0,latest=null){
  hideLens();tools.close();
  const from=latest&&live.pose;
  live?.stop();
  phase='playing';
  const send=95+55*u;
  const preroll=from?105:latest?230:(replay||match&&computer(state))&&view.spatial?390:0;
  if(preroll&&!from&&!view.walking)view.glide(Math.min(preroll,320));
  const back=(result.pull??backswing(u,result.action.elevation_deg))-advance;
  const f=film={result,replay,initial3D:view.spatial,prepared:replay?amount:0,send,preroll,time:-send-preroll,back,frame:0,
    paused:false,rate:1,lastTime:performance.now(),tick,latest,from};
  if(replay){
    coach.replay();
    const point=pivot.paint(result.action,state.tip_radius_mm,strokePivots.get(result)??null);
    tools.paint(result.clearance,result.action,point);
    review.open();
  }
  music.focusShot(true);
  audio.reset(result);
  if(document.hidden||(!replay&&matchMedia('(prefers-reduced-motion: reduce)').matches)){finish(true);return}
  buttons();say(replay?'上一杆回放':'击球中','quiet');
  function tick(now){
    if(film!==f||f.paused)return;
    const elapsed=Math.max(0,now-f.lastTime);
    f.lastTime=now;
    const cap=online&&!replay?(f.time<0?48:500):(f.time<0?32:80);
    let t=f.time+Math.min(elapsed,cap)*f.rate;
    if(f.time<0&&t>=0){
      t=0;setAmount(0,false);
    }
    f.time=Math.min(t,result.duration);
    if(prefs.sound)audio.tick(f.time,f.rate);
    if(t>=result.duration){
      if(!replay){audio.endRoll();finish();return}
      f.paused=true;
      music.focusShot(false);audio.endRoll();
      review.show();paint();return;
    }
    if(replay)review.show();
    paint();f.frame=requestAnimationFrame(tick);
  }
  f.frame=requestAnimationFrame(tick);
}
async function shoot(){
  if(!canStrike()||!amount||gesture)return;
  const u=amount,action={...pose(angle,tip),drive:driveAt(u)};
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
    live?.stop();
    const payload={version,action};
    if(online)payload.pull=backswing(u,clearance.effective_deg);
    await trials.beforeShot();
    const result=await api('step',payload);
    strokePivots.set(result,pivot.frame(result.action));
    if(!state.shots){firstAngle=angle;firstTip=tip}
    playback(result,false,u,preStroke);
  }catch(e){preStroke=0;recover(e)}
  finally{clearTimeout(wait);cancelAnimationFrame(frame);preStroke=0}
}

// Pointer capture belongs to just one control, from down through up or cancel.
function release(){
  const g=gesture;gesture=null;
  clearTimeout(g?.sightTimer);
  document.body.classList.remove('sighting');
  if(g?.second!==undefined&&canvas.hasPointerCapture(g.second))canvas.releasePointerCapture(g.second);
  if(g&&g.element.hasPointerCapture(g.id))g.element.releasePointerCapture(g.id);
}
// Interruption rolls back the gesture. Only a deliberate cancel clears a
// settled preset, so inspecting a shot or changing settings is reversible.
function cancelInput(){
  orbit.clear();tools.release();
  if(phase!=='ready'||!gesture)return;
  const g=gesture;
  release();
  if(g.kind==='pinch'){moveEye(g.depth);buttons();return}
  if(g.moved){
    if(g.kind==='aim')view.height=g.height;
    if(angle!==g.base)turn(g.base);
  }
  setAmount(g.prepared);
  if(g.meter)say(g.prepared?'已恢复预设力度':'已收杆，未击球');
}
function clearPower(){
  if(gesture){cancelInput();return}
  if(phase==='ready'&&amount){setAmount(0);say(hint())}
}
function begin(e,kind){
  if(!ready()||!canAim()||gesture||!e.isPrimary||e.button!==0||tools.dragging)return;
  if(kind!=='pull')tools.close();
  let meter;
  const touch=e.pointerType!=='mouse';
  if(kind==='pull'){
    if(!canStrike())return;
    hideLens();
    const track=$('track').getBoundingClientRect();
    meter=powerDrag({start:e.clientY,amount,touch,top:track.top,span:track.height,
      handle:$('grip').getBoundingClientRect().height});
    kind=meter.kind;
    if(prefs.sound)audio.unlock();
    say(kind==='set'?'点「击球」出杆 · 可继续调整瞄准和打点':'松手出杆 · 回推或横移取消','quiet');
  }
  e.preventDefault();
  const el=e.currentTarget;
  gesture={kind,element:el,id:e.pointerId,x:e.clientX,y:e.clientY,base:angle,height:view.height,version:state.version,
    touch,moved:false,prepared:amount,meter,started:e.timeStamp,
    drag:meter?null:aimingDrag({spatial:view.spatial,touch,dial:kind==='wheel',width:canvas.clientWidth})};
  el.setPointerCapture(e.pointerId);
  if(kind==='aim'&&view.spatial){
    const active=gesture;
    active.sightTimer=setTimeout(()=>{
      if(gesture!==active)return;
      active.inspecting=true;
      document.body.classList.add('sighting');
    },320);
  }
  if(kind==='set')move(e);
  buttons();
}
function moveEye(cm){
  if(!prefs.depthEnabled)return;
  const input=$('cueDepth');
  input.value=cm;
  if(Number(input.value)!==prefs.cueDepth)preference('cueDepth',Number(input.value));
}
$('depthEnabled').onchange=e=>preference('depthEnabled',e.target.checked);
$('depthReset').onclick=()=>moveEye(0);
function move(e){
  const g=gesture;
  if(g?.kind==='pinch'){
    if(e.pointerId!==g.id&&e.pointerId!==g.second)return;
    g.points.set(e.pointerId,[e.clientX,e.clientY]);
    const [[x,y],[u,v]]=g.points.values();
    moveEye(g.depth+52*Math.log(Math.max(1,Math.hypot(x-u,y-v))/g.span));
    return;
  }
  if(!g||g.id!==e.pointerId)return;
  g.lastX=e.clientX;g.lastY=e.clientY;
  const x=e.clientX-g.x,y=e.clientY-g.y;
  if(g.version!==state.version){cancelInput();return}
  if(g.meter){
    const u=g.meter.value(x,y);
    if(g.kind==='pull'&&u>0)g.pulled=true;
    if(u===null){cancelInput();return}
    if(u!==amount)setAmount(u);
    return;
  }
  const change=g.drag(x,y,e.shiftKey);
  if(!change)return;
  g.moved=true;
  if('pitch' in change)view.height=g.height+change.pitch;
  else if(change.degrees)turn(angle+change.degrees,change.fine);
}
function end(e){
  if(gesture?.kind==='pinch'&&[gesture.id,gesture.second].includes(e.pointerId)){
    release();buttons();return;
  }
  move(e);
  const g=gesture;
  if(!g||g.id!==e.pointerId)return;
  release();buttons();
  coach.released(g.kind,!!amount,g.pulled);
  if(g.kind==='set'){
    if(!amount)say(hint());
    paint();
  }else if(g.kind==='pull'){
    if(amount)shoot();else say('已收杆，未击球');
  }else if(isAimTap(g,e,view.spatial)){
    const point=view.point(e,state.balls);
    if(point&&distance(point,state.balls.cue)>.035){
      coach.target(state.balls.red1&&distance(point,state.balls.red1)<.001);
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
    if(gesture?.id===e.pointerId||gesture?.second===e.pointerId)cancelInput();
  });
  el.addEventListener('contextmenu',e=>e.preventDefault());
}
document.addEventListener('pointerdown',e=>{
  const g=gesture;
  if(!g||g.id===e.pointerId)return;
  if(g.kind==='aim'&&g.touch&&e.pointerType==='touch'&&e.target===canvas&&view.spatial&&prefs.depthEnabled){
    e.preventDefault();
    clearTimeout(g.sightTimer);
    document.body.classList.remove('sighting');
    // Transfer capture without treating either finger as a tap or a stroke.
    view.height=g.height;
    if(angle!==g.base)turn(g.base);
    const x=g.lastX??g.x,y=g.lastY??g.y;
    Object.assign(g,{kind:'pinch',second:e.pointerId,depth:prefs.cueDepth,
      span:Math.max(1,Math.hypot(x-e.clientX,y-e.clientY)),
      points:new Map([[g.id,[x,y]],[e.pointerId,[e.clientX,e.clientY]]])});
    canvas.setPointerCapture(e.pointerId);return;
  }
  cancelInput();
},true);
function walk(on){
  if(phase!=='ready'||gesture||!view?.spatial||panel.open||editor.open||tools.dragging)return;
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
  if(view?.walking||phase!=='ready'||gesture||panel.open||view.failed||tools.dragging)return;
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
// Shift rolls the eye forward or back. Power belongs to
// the rail, and both keyboard and wheel steps refer to visible percent.
function bumpPower(points){
  if(!canStrike()||gesture||tools.dragging)return;
  const next=clamp(strength(amount)+points,0,100);
  setAmount(next?travel(.05+next*.01*(state.max_drive-.05),state.max_drive,prefs.linear):0);
  say(amount?'回车出杆 · Esc 取消':hint(),'quiet');
}
let wheelResidue=0,wheelTime=0;
bar.addEventListener('wheel',e=>{
  if(e.ctrlKey||e.metaKey||!canStrike()||gesture||tools.dragging)return;
  e.preventDefault();
  if(e.timeStamp-wheelTime>180||e.deltaY*wheelResidue<0)wheelResidue=0;
  wheelTime=e.timeStamp;
  wheelResidue+=e.deltaMode?Math.sign(e.deltaY)*60:clamp(e.deltaY,-60,60);
  if(Math.abs(wheelResidue)<45)return;
  bumpPower(Math.sign(wheelResidue)*(e.shiftKey?5:1));
  wheelResidue=0;
},{passive:false});
canvas.addEventListener('wheel',e=>{
  if(e.ctrlKey||e.metaKey||!ready()||!view.spatial||gesture||tools.open||tools.dragging)return;
  e.preventDefault();
  if(e.shiftKey){
    if(!prefs.depthEnabled)return;
    view.glide(95);
    moveEye(prefs.cueDepth-clamp((e.deltaY||e.deltaX)*(e.deltaMode?25:1),-180,180)*.05);
    return;
  }
  view.height+=clamp(e.deltaY*(e.deltaMode?25:1),-180,180)*.025;
},{passive:false});
function nudge(dx){
  if(!ready()||!canAim()||gesture||tools.dragging)return;
  tools.close();turn(angle-dx,true);
}
document.addEventListener('keydown',e=>{
  if(panel.open||editor.open||e.ctrlKey||e.altKey||e.metaKey||e.target.closest('#coach'))return;
  if(e.key.toLowerCase()==='f'){if(!e.repeat)toggleScreen();return}
  if(e.target.closest('select')||e.key!=='Escape'&&e.target.closest('#pivotPanel,#pivotToggle'))return;
  if(e.key==='Escape'&&document.body.classList.contains('immersive')&&!gesture&&!amount&&!tools.open&&!view?.walking&&!film){syncScreen();return}
  if(review.key(e))return;
  if(e.key==='Escape'){
    e.preventDefault();
    if(view?.walking)walk(false);
    else if(tools.open||tools.dragging||document.activeElement===$('face'))tools.close();
    else clearPower();
    return;
  }
  if(e.key.toLowerCase()==='o'&&!e.repeat){walk(!view?.walking);return}
  if(gesture||tools.dragging)return;
  const k=e.key;
  if(k.toLowerCase()==='v'){if(!e.repeat)switchView();return}
  if(!ready()||!canAim()||tools.key(e))return;
  if(k==='ArrowLeft'||k==='ArrowRight'){
    e.preventDefault();nudge((k==='ArrowLeft'?-1:1)*(e.shiftKey ? .01:.05));
  }else if(k==='ArrowUp'||k==='ArrowDown'){
    e.preventDefault();
    if(!canStrike())return;
    canvas.focus({preventScroll:true});
    bumpPower((k==='ArrowDown'?1:-1)*(e.shiftKey?5:1));
  }else if((k==='Enter'||k===' ')&&amount&&!e.target.closest('a,button:not(#power):not(#strike)')){
    e.preventDefault();if(!e.repeat)shoot();
  }
});
function resize(){
  hideLens();if(gesture)cancelInput();view?.resize();paint();
}
new ResizeObserver(resize).observe(canvas);
window.addEventListener('resize',()=>{if(gesture)cancelInput()});
window.addEventListener('blur',cancelInput);
window.addEventListener('pagehide',cancelInput);
window.addEventListener('pageshow',e=>{if(e.persisted)poll()});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    cancelInput();hideForecast();prefs.audition=false;audio.stop();
    if(film?.replay)review.pause();else finish(true);
  }
  else if(online&&phase==='error'&&readyToRetry)sync();
  else{poll();paint()}
  scheduleCPU();
});

function dialog(name,title){
  hideLens();cancelInput();tools.close();
  for(const id of ['how','options','ruling'])$(id).hidden=id!==name;
  $('heading').textContent=title;
  if(!panel.open)panel.showModal();
  panel.scrollTop=0;buttons();
}
let handbookLoaded=false;
function openHelp(){
  if(film?.replay)review.pause();
  coach.help();
  dialog('how','操作说明');
  if(!handbookLoaded)import('./tutorial.js').then(({handbook})=>{
    if(handbookLoaded)return;
    handbook($('topics'),film?.replay?'replay':online?'friends':match?'match':'first');
    $('plainHelp').hidden=true;
    handbookLoaded=true;
  }).catch(()=>{$('plainHelp').hidden=false});
}
$('help').onclick=openHelp;
$('settingsHelp').onclick=()=>{
  equipment?.close();equipment=null;customize(false);
  openHelp();
};
$('matchCue').onclick=()=>chooseCue({cueModel:matchingCue(prefs)});
function customize(open){
  $('cueBuilder').hidden=$('cueNote').hidden=!open;
  $('inspectCue').setAttribute('aria-expanded',String(open));
  if(open)equipment?.show('butt')
}
$('inspectCue').onclick=()=>customize($('cueBuilder').hidden);
$('settings').onclick=()=>{
  const saved=!online&&SnookerClient.savedAt(state.version);
  $('saveStatus').hidden=online||state.done||state.version===1;
  $('saveStatus').textContent=saved?'已自动保存到本机 · '+new Date(saved).toLocaleString('zh-CN')+
    ' · '+state.shots+' 杆':'当前进度尚未在本机保存';
  dialog('options','球桌设置');
  equipment?.close();
  equipment=equipmentPreview($('cuePreview'),prefs,view?.rack);
};
$('close').onclick=()=>panel.close();
panel.addEventListener('close',()=>{
  if(panel.open)return;
  equipment?.close();equipment=null;customize(false);
  prefs.audition=false;audio.stop();buttons();
});
$('orbit').onclick=()=>walk(!view.walking);
$('returnAim').onclick=()=>walk(false);
$('homeView').onclick=()=>walk(true);
$('stickView').onclick=()=>{
  if(!view?.walking||!canAim()||!state.balls.cue)return;
  orbit.clear();say(view.visitCue()+' · 再次点按切换')
};
for(const id of ['cornerView','middleView'])$(id).onclick=()=>{
  if(!view?.walking)return;
  orbit.clear();
  say(view.visitPocket(id==='cornerView')+' · 再次点按切换');
};
$('overview').onchange=e=>preference('overview',e.target.checked);
$('showStick').onchange=e=>preference('showStick',e.target.checked);
$('dots').onchange=e=>preference('dots',e.target.checked);
$('audition').onclick=()=>{prefs.audition=true;audio.audition()};
$('reset').onclick=()=>change('reset');
$('undo').onclick=()=>change('undo');
$('skip').onclick=()=>finish(true);
$('mode').onclick=switchView;
function curve(linear){
  const drive=amount?driveAt(amount):0;
  if(drive)amount=travel(drive,state.max_drive,linear);
  preference('linear',linear);showPrevious();setAmount(amount);
}
$('linear').onchange=e=>curve(e.target.checked);
$('curve').onclick=()=>curve(!prefs.linear);
$('strike').onclick=shoot;
$('follow').onchange=e=>preference('follow',e.target.checked);
$('followCue').onchange=$('pivotFollowCue').onchange=e=>preference('followCue',e.target.checked);
$('cancel').onclick=clearPower;
holdToNudge($('left'),()=>nudge(-.05));
holdToNudge($('right'),()=>nudge(.05));
$('aid').onchange=e=>{
  if(online){e.target.value=prefs.guide;return}
  hideLens();preference('guide',e.target.value);e.target.blur();
};
$('sound').onchange=e=>{
  preference('sound',e.target.checked);
  if(prefs.sound)audio.unlock();else{prefs.audition=false;audio.stop()}
};
$('southpaw').onchange=e=>preference('southpaw',e.target.checked);
$('recover').onclick=async()=>{
  if(online&&!readyToRetry)return location.replace(watching&&friend?'/match#watch='+friend.watch:'/match#friends');
  if(!recoverySave)return readyToRetry?sync():location.reload();
  $('recover').disabled=true;
  try{
    await SnookerClient.restore(recoverySave);
    location.reload();
  }catch(e){
    say(e.message||'恢复失败，请重试','bad');
    recoverySave=SnookerClient.saved();
    $('recover').disabled=false;
    if(!recoverySave)$('recover').textContent='刷新页面';
  }
};
$('replay').onclick=()=>{
  if(ready()&&!gesture&&last){
    if(prefs.sound)audio.unlock();
    playback(last,true,previous);
  }
};
function screenElement(){return document.fullscreenElement||document.webkitFullscreenElement}
function syncScreen(fallback=false){
  const active=!!screenElement()||fallback;
  document.body.classList.toggle('immersive',fallback);
  const btn=$('fullscreen'),label=active?'退出全屏':'全屏';
  btn.querySelector('span').textContent=label;
  btn.title=label+' · F';btn.setAttribute('aria-label',label);
  btn.setAttribute('aria-pressed',String(active));
  btn.querySelector('use').setAttribute('href',active?'#i-exit':'#i-full');
  requestAnimationFrame(resize);
}
async function toggleScreen(){
  if(gesture)cancelInput();
  const root=document.documentElement;
  if(screenElement()){
    try{await (document.exitFullscreen||document.webkitExitFullscreen).call(document)}
    catch{say('请使用系统的退出全屏操作')}
    syncScreen();
  }else if(document.body.classList.contains('immersive'))syncScreen();
  else{
    const request=root.requestFullscreen||root.webkitRequestFullscreen;
    if(!request){syncScreen(true);return}
    try{await request.call(root);if(screenElement())syncScreen()}
    catch{syncScreen(true)}
  }
}
$('fullscreen').onclick=toggleScreen;
for(const ev of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(ev,()=>syncScreen());
coach=tableCoach(()=>({
  practice:editable(),preset:state?.preset,shots:state?.shots,red:state?.balls.red1,
  busy:phase!=='ready',walk:view?.walking,spatial:view?.spatial,drag:!!gesture||tools.dragging,
  pulling:gesture?.kind==='pull',
  angle,guide:prefs.guide,amount,percent:state?percent(amount):'',
  x:tip.left_mm,y:tip.up_mm,elevation:tip.elevation_deg,lift:!$('posePanel').hidden,
  online,watching,failed:view?.failed
}));
sync();
if(online)setInterval(()=>{
  if(!friend||phase!=='ready'||document.hidden)return;
  const interval=state.done||owns()||!playing(state)?520:live.moving?55:130;
  if(performance.now()-lastPoll>=interval)poll();
},34);
else setInterval(poll,2600);
if(online)setInterval(()=>{
  if(film&&!document.hidden)api('status').catch(()=>{});
},5000);
