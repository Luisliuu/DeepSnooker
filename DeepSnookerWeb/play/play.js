import {mountQueue,returnToGame,recoveryPage} from './queue.js';
let matchmaking;
import {pose,centered,power,travel,backswing,wrap,clamp,bearing,distance,feedback} from './stroke.js';
import {aimingDrag,isAimTap,powerDrag,slideStroke,spinDrag,spinPreset,holdToNudge} from './input.js';
import {previewQueue,spread} from './guides.js';
import {aimingEngine} from './prediction.js';
import {computer,playing,nameOf,matchPrompt,practicePrompt,initialAim,retryRequest,nominationAt} from './game.js';
import {ballEditor} from './editor.js';
import {ruling} from './ruling.js';
import {musicPlayer} from './music.js';
import {shotAudio} from './sound.js';
import {reviewControls,lookAround} from './review.js';
import {playerViews} from './views.js';
import {ease} from './camera.js';
import {liveCue,mixCue} from './live.js';
import {poseTools} from './tools.js';
import {tableCoach} from './coach.js';
import {playerOptions} from './options.js';
import {matchAnnouncements} from './bulletin.js';
import {scoreboard} from './scoreboard.js';

const $=id=>document.getElementById(id);
const panel=$('panel'),bar=$('power'),canvas=$('table');
let geometry,cpuTimer,coach,match=false;
const online=!!document.documentElement.dataset.friend;
const watching=document.documentElement.dataset.friend==='watch';
let friend=null,retryTimer;
const reactions=document.documentElement.dataset.friend==='public'?quickReactions():null;
function quickReactions(){
  const texts=new Map([['hello','你好'],['nice','好球'],['thanks','谢谢'],['sorry','抱歉'],['gg','打得精彩'],
    ['clap','👏'],['thumb','👍'],['smile','🙂']]);
  const add=(parent,tag,text)=>{
    const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
  };
  const root=add(document.body,'aside','');root.id='quickReactions';
  const toggle=add(root,'button','☺');toggle.setAttribute('aria-label','快捷回应');
  toggle.setAttribute('aria-expanded','false');
  const tray=add(root,'div','');tray.hidden=true;tray.id='reactionTray';
  toggle.setAttribute('aria-controls',tray.id);
  const bubble=add(root,'output','');bubble.hidden=true;
  bubble.setAttribute('aria-live','polite');
  let latest=0,timer=0;
  function show(text){
    clearTimeout(timer);bubble.textContent=text;bubble.hidden=false;
    timer=setTimeout(()=>{bubble.hidden=true;bubble.textContent=''},3300);
  }
  function open(value){
    tray.hidden=!value;toggle.setAttribute('aria-expanded',String(value));
  }
  toggle.onclick=()=>open(tray.hidden);
  for(const [signal,label] of texts){
    const button=add(tray,'button',label);
    button.onclick=async()=>{
      if(toggle.disabled||!friend)return;
      open(false);toggle.disabled=true;
      try{
        await api('reaction',{frame:friend.frame,signal});
        show('我'+' · '+label);
      }catch(e){show(e.status===429?'请稍后再发送。':'回应未发送')}
      finally{setTimeout(()=>{toggle.disabled=false},4000)}
    };
  }
  for(const name of ['pointerdown','pointerup','pointermove','touchstart','touchmove','wheel','keyup','click'])
    root.addEventListener(name,e=>e.stopPropagation());
  root.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape'){open(false);toggle.focus()}};
  document.addEventListener('pointerdown',e=>{if(!root.contains(e.target))open(false)},true);
  return {receive(info){
    if(!info.listed||!Number.isSafeInteger(info.signal_id)||info.signal_id<=latest)return;
    latest=info.signal_id;
    if(texts.has(info.signal))show('对手'+' · '+texts.get(info.signal));
  }};
}
const owns=()=>!online||!watching&&!!state&&state.me===state.turn;
const canAim=()=>playing(state)&&owns();
const editable=()=>!online&&state?.mode==='practice';
const hasChoice=()=>match&&!watching&&!computer(state)&&(state.done||owns()&&(state.pending||state.tie_choice));

const setupOptions=new URLSearchParams(location.hash.slice(1));
const inLesson=setupOptions.has('lesson');
const {prefs,preference,openEquipment,closeEquipment,cycleMeter}=playerOptions({
  $,setupOptions,online,paint,mix:()=>audio.mix()
});
const music=musicPlayer([$('music'),$('musicSettings')]);
const audio=shotAudio(prefs,p=>view.soundPosition(p),r=>view.returnSounds(r));

let tip=centered(),firstTip=centered(),displayPose=null;
let view,state,last=null,angle=90,firstAngle;
let preStroke=0;
let phase='loading',gesture=null,amount=0,film=null;
let clearance=null,poseTimer,poseSerial=0,checking=false,polling=false;
let previous=0,previousDrive=0,lensTimer,readyToRetry=false,recoverySave=null;
const live=online?liveCue(packet=>api('aim',packet),()=>{if(phase==='ready')paint()}):null;
let stopAnnouncements;
const board=scoreboard({$,online,watching,owns,canAim});
const forecast=$('forecast'),map=$('routeMap');
const engine=aimingEngine(api);
const localAim=()=>engine.local&&state?.cloth!=='replay';
const predict=(kind,body,signal)=>engine.request(kind,body,state,geometry,signal);
const trials=previewQueue((body,signal)=>predict('preview',body,signal),paint,()=>localAim()?32:230);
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
  if(!aiming||prefs.guide!=='full'||!clearance?.allowed||nominationAt(state,angle,geometry)===null){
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
const held=()=>['pull','set','slide','preset'].includes(gesture?.kind)||amount>0;
const pivot=CuePivot.mount(changeTip),strokePivots=new WeakMap();
function changeTip(mutate,owner=null){
  if(!ready()||gesture!==owner||!canAim())return;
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
  const sliding=gesture?.kind==='slide';
  const offset=backswing(sliding?gesture.pull:amount,shot.elevation_deg)-preStroke;
  if(online&&canAim()&&phase==='ready'&&!document.hidden)live.offer(shot,offset);
  view.draw({balls,shot,scores:state.scores,turn:state.turn,rest:last,offset,showCue:canAim(),
    pivot:pivot.frame(shot),
    showGuide:sliding?false:aimMarks(),focus:prefs.guide==='off'?null:clearance?.ball,caught:state.caught});
}
// Centreline of the 40-unit quadratic bow. The input axis stays vertical.
const arcPosition=t=>(80*t*(1-t)-10)+'px';
function showTravel(u){
  bar.style.setProperty('--amount',u*100+'%');
  bar.style.setProperty('--bow-x',arcPosition(u));
}
function setAmount(value,redraw=true){
  hideLens();
  amount=clamp(value,0,1);
  showTravel(amount);
  const readout=$('powerLabel');
  if(!amount)readout.replaceChildren();
  else{
    const value=String(strength(amount));
    if(!readout.firstChild){
      const unit=document.createElement('span');unit.textContent='%';
      readout.append(value,unit);
    }else readout.firstChild.nodeValue=value;
  }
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
  if(match)board.target(state,nominationAt(state,angle,geometry));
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
      reactions?.receive(response.friend);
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
  else poseTimer=setTimeout(resolvePose,localAim()?8:45);
}
async function resolvePose(){
  if(checking||phase!=='ready'||!canAim())return;
  const serial=poseSerial;
  checking=true;
  try{
    const answer=await predict('clearance',{version:state.version,action:pose(angle,tip)});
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
      clearTimeout(poseTimer);poseTimer=setTimeout(resolvePose,localAim()?8:50);
    }
  }
}

function drawRuling(paused=false,required=false){
  ruling($('ruling'),state,decide,()=>panel.close(),paused,friend,roomAction,required);
}
function showRuling(paused=false,required=false){
  if(!ready()||!match||gesture)return;
  drawRuling(paused,required);
  dialog('ruling',state.done?'本局结果':watching?'观战席':paused?'比赛暂停':state.pending?'犯规判罚':'球局');
}
async function roomAction(cmd){
  if(!online||!panel.open||phase!=='ready'||watching&&cmd!=='leave')return;
  panel.close();phase='saving';buttons();
  try{
    if(cmd==='resume'){
      await api('leave',{version:state.version});
      try{await returnToGame()}
      catch(e){
        window.alert(e.message);
        location.replace(recoveryPage());
      }
      return;
    }
    const data=await api(cmd,{version:state.version});
    if(cmd==='leave')return location.replace('/match#friends');
    if(cmd==='again'&&data.friend.phase==='playing')return sync('双方已准备，开始新一局');
    if(data.state)adopt(data);
    else{friend=data.friend;phase='ready';buttons();board.turn(state,friend)}
    showRuling();
  }catch(e){recover(e)}
}
async function decide(choice){
  if(!panel.open||$('ruling').hidden||phase!=='ready'||!match||computer(state)||!owns())return;
  const version=state.version;
  panel.close();phase='saving';buttons();
  try{
    const data=await api('decision',{version,...choice});
    if(choice.decision==='nominate'){
      const strength=amount;
      adopt(data,angle,undefined,tip);
      setAmount(strength);
    }else{
      view.stop();view.glide(300);
      adopt(data);
    }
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
  $('previous').style.setProperty('--bow-x',arcPosition(previous));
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
  if(!online&&document.documentElement.dataset.web&&!inLesson&&
     (!match||state.cpu!==null)){
    matchmaking??=mountQueue({
      freeze(){
        if(phase!=='ready'||gesture||editor.open||tools.dragging)return null;
        clearTimeout(cpuTimer);cpuTimer=null;
        phase='saving';buttons();
        return state;
      },
      release(){
        if(phase==='saving'){phase='ready';buttons();checkPose(true)}
      }
    });
  }
  const stroke=data.last??(online&&state.shots?last:null);
  last=stroke?.action&&(online||stroke.state?.version===state.version)?stroke:null;
  board.update(state,friend);
  if(match&&!watching&&document.documentElement.dataset.web){
    stopAnnouncements??=matchAnnouncements(()=>ready()&&!gesture&&!amount&&!tools.dragging&&!state.done);
  }else if(stopAnnouncements){
    stopAnnouncements();
    stopAnnouncements=null;
  }
  if(last)previousDrive=last.action.drive;
  phase='ready';
  angle=preferred??address(state);
  if(match&&!computer(state))board.target(state,nominationAt(state,owns()?angle:data.motion?.[1]?.[0],geometry));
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
      if(!watching)engine.prepare(geometry);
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
      }else if(watching&&performance.now()-data.friend.received>5000){
        // Shader setup and the first draw can each block the UI. Refresh a
        // stale spectator seat between them before showing the first frame.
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
  if(!owns()&&playing(state)&&values)board.target(state,nominationAt(state,values[0],geometry));
  if(!owns()&&playing(state))live.accept([seq,values],{shot:pose(angle,tip),offset:0});
}
async function poll(){
  if(polling||phase!=='ready'||document.hidden||editor.open||!state)return;
  const version=state.version;
  polling=true;
  try{
    lastPoll=performance.now();
    const marker=online&&lastPoll-refreshed<3500?
      friend.peer+Number(friend.ready)+Number(friend.peerReady)+'.'+friend.viewers+
        (reactions?'.'+(friend.signal_id||0):''):'sync';
    const peer=online?'&peer='+marker+'&cue='+live.cursor:'';
    const data=await api('state?since='+version+peer);
    if(data&&state.version===version&&phase==='ready'&&!editor.open){
      if(online){
        if(!data.state){
          if(data.motion)receive(data.motion);
          if(data.friend){
            const changed=friend.peerReady!==data.friend.peerReady||friend.peer!==data.friend.peer;
            friend=data.friend;refreshed=performance.now();board.turn(state,friend);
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
    if(result.free_ball_used&&!result.foul&&!state.pending&&!state.done){
      say((location.pathname.startsWith('/en/')?'Free ball · ':'自由球 · ')+
          nameOf(result.free_ball_used)+' → '+nameOf(result.free_ball_on)+' · +'+result.points);
    }
  }
  poll();
}
function playback(result,replay,u,advance=0,latest=null){
  hideLens();tools.close();
  const from=latest&&live.pose;
  live?.stop();
  phase='playing';
  if(!replay&&(result.nominated_ball||result.free_ball_used)){
    board.target(state,result.nominated_ball||result.free_ball_used,true);
  }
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
  if(document.hidden){finish(true);return}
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
async function shoot(swing=null){
  if(!canStrike()||!amount||gesture)return;
  if(nominationAt(state,angle,geometry)===null){showRuling(false,true);return}
  const u=amount,action={...pose(angle,tip),drive:driveAt(u)};
  const version=state.version;
  phase='saving';buttons();
  if(prefs.sound)audio.unlock();
  // Take up a few millimetres of the stroke while the server is working.
  // Never reach contact, play sound or move a ball until step is confirmed.
  const released=performance.now();
  // In slide mode the rod has already reached the cue ball. Wait here for
  // the authoritative result instead of animating a second backswing.
  if(swing){
    preStroke=backswing(u,clearance.effective_deg);
    paint();
  }
  let frame;
  function takeUp(now){
    const t=(now-released)/155;
    preStroke=Math.min(10,backswing(u,clearance.effective_deg)*.15)*ease(t);
    paint();
    if(t<1)frame=requestAnimationFrame(takeUp);
  }
  if(!swing&&!matchMedia('(prefers-reduced-motion: reduce)').matches)frame=requestAnimationFrame(takeUp);
  const wait=setTimeout(()=>say('正在确认这一杆…'),300);
  try{
    live?.stop();
    const payload={version,action};
    if(!online&&match&&document.documentElement.dataset.web)payload._guide=prefs.guide;
    if(online)payload.pull=backswing(swing?swing.peak:u,clearance.effective_deg);
    await trials.beforeShot();
    const result=await api('step',payload);
    strokePivots.set(result,pivot.frame(result.action));
    if(!state.shots){firstAngle=angle;firstTip=tip}
    playback(result,false,u,swing?(result.pull??preStroke):preStroke);
  }catch(e){preStroke=0;recover(e)}
  finally{clearTimeout(wait);cancelAnimationFrame(frame);preStroke=0}
}

// Pointer capture belongs to just one control, from down through up or cancel.
function release(){
  const g=gesture;gesture=null;
  clearTimeout(g?.sightTimer);
  document.body.classList.remove('sighting');
  if(g?.key)delete document.body.dataset.mouseAction;
  if(g?.second!==undefined&&canvas.hasPointerCapture(g.second))canvas.releasePointerCapture(g.second);
  if(g?.element?.hasPointerCapture(g.id))g.element.releasePointerCapture(g.id);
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
    if(g.kind==='aim'||g.kind==='eye')view.height=g.height;
    if(g.kind==='spin')tip=g.tip;
    if(angle!==g.base||g.kind==='spin')turn(g.base);
  }
  setAmount(g.prepared);
  if(g.key)say(hint());
  else if(g.meter)say(g.prepared?'已恢复预设力度':'已收杆，未击球');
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
    drag:meter?null:aimingDrag({spatial:view.spatial,touch,allowPitch:touch||prefs.mousePitch,dial:kind==='wheel',width:canvas.clientWidth})};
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
  if(g.key){
    cancelInput();
    if(e.target===canvas||e.target.closest('#powerArea')){
      e.preventDefault();e.stopPropagation();
    }
    return;
  }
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
// Keyboard clutch: these gestures never share pointer capture with aiming,
// the power rail, camera orbit or the touch controls.
let mouseX=null,mouseY=null;
function applySpin(point,g=null){
  if(g)g.moved=true;
  if(tip.left_mm===point.left_mm&&tip.up_mm===point.up_mm)return;
  changeTip(next=>Object.assign(next,point),g);
}
function selectSpin(e,g=null){
  if(!ready()||!canAim()||tools.open||tools.dragging||document.hidden||document.querySelector('dialog[open]')||e.isComposing||
    e.target.closest('input,textarea,select,[contenteditable=true],dialog'))return false;
  const point=spinPreset(e.code,state.tip_radius_mm,e.shiftKey);
  if(!point)return false;
  e.preventDefault();
  if(!e.repeat){
    canvas.focus({preventScroll:true});
    applySpin(point,g);
    if(g){
      g.tipOrigin=tip;g.x=mouseX;g.y=mouseY;
    }
    say($('spin').textContent);
  }
  return true;
}
function startMouseAction(e,key){
  if(e.repeat||gesture||tools.open||tools.dragging||!ready()||!canAim()||
     document.hidden||document.querySelector('dialog[open]')||e.isComposing||
     e.target.closest('input,textarea,[contenteditable=true]'))return;
  if(key==='w'&&!view.spatial||key==='s'&&!canStrike())return;
  e.preventDefault();
  const focused=document.activeElement===$('face');
  tools.close();hideLens();canvas.focus({preventScroll:true});
  const kind=key==='e'?'spin':key==='w'?'eye':prefs.slideStroke?'slide':'preset';
  const span=clamp(canvas.clientHeight*.29,125,265);
  gesture={kind,key,x:mouseX,y:mouseY,base:angle,height:view.height,prepared:amount,
    version:state.version,span,moved:false,pull:0};
  document.body.dataset.mouseAction=kind;
  if(kind==='spin'){
    Object.assign(gesture,{tip,tipOrigin:tip,focused});
    say('移动鼠标调打点 · 松开 E 保留 · Esc 还原');
  }else if(kind==='slide'){
    gesture.sample=slideStroke(span,Number(prefs.slideSpeed));
    gesture.sample(0,e.timeStamp);
    hideForecast();
    if(prefs.sound)audio.unlock();
    say('向下回拉 · 上送过起点击球 · 松开 S 取消');
    showTravel(0);
    $('powerLabel').textContent='';
  }else if(kind==='preset')say('上下移动调力度 · 松开 S 保留 · 空格击球');
  else say('上下移动调视高 · 松开 W 保留');
  clearTimeout(noticeTimer);
  buttons();paint();
}
function followMouse(g,e){
  if(g.y==null)g.y=e.clientY;
  const dy=e.clientY-g.y;
  if(g.kind==='spin'){
    if(g.x==null)g.x=e.clientX;
    const dx=e.clientX-g.x;
    if(!g.moved&&Math.max(Math.abs(dx),Math.abs(dy))<=3)return;
    applySpin(spinDrag(g.tipOrigin,dx,dy,state.tip_radius_mm,g.span*.68),g);
    return;
  }
  if(g.kind==='slide'){
    const sample=g.sample(dy,e.timeStamp);
    if(!sample)return;
    if(sample.strength){
      if(!canStrike()){cancelInput();return}
      release();
      // Mouse speed selects a physical strength, independent of the rail curve.
      const drive=.05+sample.strength*(state.max_drive-.05);
      setAmount(travel(drive,state.max_drive,prefs.linear),false);
      shoot(sample);
      return;
    }
    if(sample.armed!==g.armed){
      g.armed=sample.armed;
      say(g.armed?'向上送过起点击球 · 松开 S 取消':'向下回拉 · 上送过起点击球 · 松开 S 取消');
      clearTimeout(noticeTimer);
    }
    g.pull=sample.pull;
    return;
  }
  if(!g.moved&&Math.abs(dy)<=3)return;
  g.moved=true;
  if(g.kind==='eye')view.height=g.height-dy*.12;
  else setAmount(g.prepared+dy/g.span);
}
document.addEventListener('pointermove',e=>{
  if(e.pointerType!=='mouse')return;
  mouseX=e.clientX;mouseY=e.clientY;
  const g=gesture;
  if(!g?.key)return;
  if(g.version!==state.version||!ready()||!canAim()||e.buttons||e.ctrlKey||e.altKey||e.metaKey||
     document.hidden||document.querySelector('dialog[open]')){cancelInput();return}
  const samples=g.sample&&e.getCoalescedEvents?.();
  for(const point of samples?.length?samples:[e]){
    if(gesture!==g)break;
    followMouse(g,point);
  }
  if(g.sample&&gesture===g){
    showTravel(g.pull);
    paint();
  }
},true);
document.addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse'){mouseX=e.clientX;mouseY=e.clientY}
},true);
function leaveTable(){
  mouseX=mouseY=null;
  if(gesture?.key)cancelInput();
}
document.documentElement.addEventListener('pointerleave',leaveTable);
window.addEventListener('blur',leaveTable);
window.addEventListener('keyup',e=>{
  const g=gesture;
  if(!g?.key||g.key!==e.key.toLowerCase())return;
  if(g.kind==='slide'||!ready()||g.version!==state.version||document.hidden){cancelInput();return}
  release();buttons();
  if(g.kind==='spin'){
    if(!g.moved&&!g.focused)$('face').focus({preventScroll:true});
    if(clearance&&!clearance.allowed)say('球杆受阻 · 请提高打点或换方向','bad');
    else if(g.moved)say($('spin').textContent);
    else say(hint());
    return;
  }
  if(g.kind==='preset'&&amount)say('已预设力度 · 空格击球 · Esc 取消');
  else say(hint());
},true);
document.addEventListener('keydown',e=>{
  if(gesture?.key){
    if(['Escape','Tab','Alt','Control','Meta'].includes(e.key))cancelInput();
    else if(gesture.kind==='spin'&&!e.ctrlKey&&!e.metaKey&&!e.altKey)selectSpin(e,gesture);
    if(e.key!=='Tab'&&!e.ctrlKey&&!e.metaKey&&!e.altKey)e.preventDefault();
    return;
  }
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
  const key=e.key.toLowerCase();
  if(key==='w'||key==='s'||key==='e'&&!tools.open){startMouseAction(e,key);return}
  if(key==='q'&&!gesture&&!tools.open&&!tools.dragging&&ready()&&canAim()&&!e.isComposing&&
    !e.target.closest('input,textarea,[contenteditable=true],dialog')&&!document.querySelector('dialog[open]')){
    e.preventDefault();
    if(!e.repeat)say(cycleMeter(e.shiftKey?-1:1));
    return;
  }
  if(!gesture&&selectSpin(e))return;
  if(key==='o'&&!e.repeat){walk(!view?.walking);return}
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
  closeEquipment();
  openHelp();
};
$('settings').onclick=()=>{
  const saved=!online&&SnookerClient.savedAt(state.version);
  $('saveStatus').hidden=online||state.done||state.version===1;
  $('saveStatus').textContent=saved?'已自动保存到本机 · '+new Date(saved).toLocaleString('zh-CN')+
    ' · '+state.shots+' 杆':'当前进度尚未在本机保存';
  dialog('options','球桌设置');
  openEquipment(view?.rack);
};
$('close').onclick=()=>panel.close();
panel.addEventListener('close',()=>{
  if(panel.open)return;
  closeEquipment();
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
$('strike').onclick=()=>shoot();
for(const key of ['slideStroke','mousePitch']){
  $(key).onchange=e=>preference(key,e.target.checked);
}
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
