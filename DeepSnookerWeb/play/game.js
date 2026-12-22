// The lobby and player must agree on the initial lie, including retries.
import {aim,bearing,distance,names,guide,nextTarget} from './stroke.js';

export const drills={
  practice:{name:'自由练习',guide:'自选目标连续击球。进入球桌后点「摆球」，可以任意移动、添加和移除目标球。',hint:'点选目标，或摆放自己的球形'},
  solo:{name:'只留母球',guide:'单独控制母球。观察不同打点、杆速和入射角对回弹的影响。',hint:'控制母球，观察碰库后的路线'},
  draw:{name:'低杆练习',guide:'瞄准红球中心，降低打点，观察碰撞后母球回拉的距离。',hint:'调低打点，观察母球回拉'},
  rail:{name:'贴库练习',guide:'母球贴近左库。调整打点，比较库边对球杆仰角的限制。',hint:'沿横向击打红球，注意杆尾高度'},
  line:{name:'红球排阵',guide:'沿台面中线依次打进红球，尽量为下一杆保留角度。',hint:'依次打进红球，保留下一杆角度'},
  pack:{name:'炸球练习',guide:'从红球堆的正面或侧翼切入。比较红球散开后留下的走位空间。',hint:'选择入射角，打散红球堆'},
  freeball:{name:'解球练习',guide:'蓝球挡住了直线路径。尝试借库让母球先碰到红球。',hint:'绕过蓝球，先碰到红球'},
  bridge:{name:'越球架杆',guide:'蓝球靠近杆身。比较抬杆或改变打点后球杆的可用空间。',hint:'越过后方蓝球，击打红球'},
  masse:{name:'扎杆练习',guide:'抬高杆尾，配合偏心打点，观察曲线能否绕过蓝球。',hint:'抬杆加塞，尝试弧线解球'},
  jump:{name:'跳球实验',guide:'观察母球离台、越球与落地。此项仅作物理实验，比赛仍执行跳球判罚。',hint:'抬高杆尾，观察母球腾空与落地'}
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
  if(!nextTarget(s.balls))return s.preset==='solo'||s.preset==='custom'?drills.solo.hint:'只剩母球 · 可重试';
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
