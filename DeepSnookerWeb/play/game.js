// The lobby and player must agree on the initial lie, including retries.
import {aim,bearing,distance,names,guide,nextTarget} from './stroke.js';

export const drills={
  practice:{name:'自由练习',guide:'选择起手球，连续围彩。进桌后点左下角「手动摆球」可自定球形。',hint:'点选目标球，或点左下角「手动摆球」'},
  longpot:{name:'长台直线',guide:'沿直线将红球送入右侧底袋。试着打出定杆，让母球停在红球原位。',hint:'打进右侧底袋，母球定在原位'},
  lineup:{name:'十五红蛇彩',guide:'从黑球一端开始，一红一彩。母球尽量留在中线同一侧，避免撞散红球。',hint:'一红一彩，保持红球阵形'},
  pink_t:{name:'粉球 T 阵',guide:'从横排外侧向粉球推进，再处理纵排。用小范围走位衔接粉球和黑球。',hint:'由外向内，留出粉球线路'},
  around_black:{name:'五红围黑',guide:'每进一颗红球就衔接黑球。控制母球落在黑球两侧，争取五红五黑连得 40 分。',hint:'五红五黑，争取单杆 40 分'},
  cushions:{name:'六红贴库',guide:'沿两侧长库各摆三颗红球。先练顺库进袋，再把母球带回台内衔接彩球。',hint:'顺库进袋，母球回到台内'}
};
export function practiceRequest(key){
  if(!Object.hasOwn(drills,key))throw new Error('未知练习球形');
  return {mode:'practice',cloth:'standard',cue_profile:'auto',preset:key};
}
export function retryRequest(s){
  if(s.mode!=='practice')throw new Error('请在对战页新开比赛');
  return {mode:'practice',cloth:s.cloth,cue_profile:s.cue_profile,...(s.setup?{balls:s.setup}:{preset:s.preset})};
}
export const player=(s,i)=>s.me===-1?(s.hostIndex===i?'房主':'好友'):
  s.me!=null?(s.me===i?'你':'对手'):s.cpu==null?(i?'选手 B':'选手 A'):(i===s.cpu?'AI':'你');
export const computer=s=>s?.mode==='match'&&!s.done&&s.turn===s.cpu;
export const playing=s=>!!s&&!s.done&&!s.pending&&!s.tie_choice&&!computer(s);
export const aids=['full','simple','off'];
export function savedAid(){
  try{
    const mode=localStorage.getItem('ds.play.guide');
    if(aids.includes(mode))return mode;
    if(localStorage.getItem('ds.play.aid')==='0')return 'off';
  }catch{}
  return 'simple';
}
export function titleOf(s){
  if(s.me===-1)return '好友观战';
  if(s.me!=null)return '好友约战';
  if(s.mode==='match')return s.cpu==null?'同桌双人':'人机对战';
  return drills[s.preset]?.name||'自由练习';
}
export const nameOf=id=>names[id]||({red:'红球',color:'彩球',cue:'母球'})[id]||'目标球';
// Mirror rules.visibility.direct_target for the HUD. The server decides independently.
export function nominationAt(s,angle,table){
  if(s.mode!=='match'||s.done||s.pending||s.tie_choice||(!s.free_ball&&s.on!=='color'))return;
  if(s.nomination)return s.nomination;
  if(s.play_original)return s.on;
  if(angle==null||(!s.free_ball&&s.touching?.length))return null;
  const hit=a=>guide(s.balls,a,table,.0005).hit;
  const id=hit(angle);
  if(!id||hit(angle-.12)!==id||hit(angle+.12)!==id)return null;
  if(id.startsWith('red'))return s.free_ball&&s.on==='red'?'red':null;
  return id;
}
export function nominations(s){
  if(!s.free_ball&&s.on!=='color')return [];
  return Object.keys(s.balls).filter(id=>{
    if(id==='cue')return false;
    if(!s.free_ball||s.on==='red')return !id.startsWith('red');
    return s.on==='color'?id.startsWith('red'):id!==s.on;
  });
}
export function matchPrompt(s){
  const who=player(s,s.turn)+(s.cpu==null?' ':'');
  if(s.done)return (s.winner==null?'平局':player(s,s.winner)+' 获胜')+' · '+s.ending;
  if(s.tie_choice)return '平分争黑 · '+who+'选择开球方';
  if(s.pending)return s.pending.reason+' · '+who+'得 '+s.pending.penalty+' 分';
  if(s.miss_count>=2)return '警告 · 再次未先碰应击球将判负';
  const extra=s.in_hand?' · D 区手中球':s.free_ball?' · 自由球':s.touching?.length?' · 贴球':s.can_claim?' · 可确认获胜':'';
  return who+'应击'+nameOf(s.nomination||s.on)+extra;
}
export function practicePrompt(s){
  if(!nextTarget(s.balls))return s.shots?'已清台 · 可撤回上一杆或重新开始':'只剩母球 · 可点「手动摆球」添加目标球';
  if(s.preset==='custom')return '自由击球 · 可随时调整球位';
  return drills[s.preset]?.hint||drills.practice.hint;
}
export function initialAim(s,table){
  if(s.mode!=='match')return aim(s.balls);
  const b=s.balls,on=s.nomination||s.on;
  const ids=Object.keys(b).filter(k=>k!=='cue'&&(on==='red'?k.startsWith('red'):
    on==='color'?!k.startsWith('red'):k===on));
  ids.sort((a,c)=>distance(b.cue,b[a])-distance(b.cue,b[c]));
  const hit=ids.find(k=>guide(b,bearing(b.cue,b[k]),table).hit===k)||ids[0];
  return hit?bearing(b.cue,b[hit]):aim(b);
}
