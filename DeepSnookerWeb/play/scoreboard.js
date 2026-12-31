// Score and turn display. The polling loop can refresh the clock without rebuilding the table.
import {titleOf,matchPrompt,nameOf,player,drills} from './game.js';
import {clockDisplay} from './live.js';

export function scoreboard({$,online,watching,owns,canAim}){
  const clock=online?clockDisplay($('shotClock')):null;
  function update(state,friend){
    const match=state.mode==='match';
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
    const free=state.play_original?'原目标球':'自由球';
    const note=state.free_ball?free:state.in_hand?'D 区':state.touching?.length?'贴球':state.can_claim?'可认胜':'';
    $('target').dataset.ball=ball?.startsWith('red')?'red':ball;
    $('onBall').textContent=canAim()?[nameOf(ball),note].filter(Boolean).join(' · '):'';
    $('manage').title=matchPrompt(state)+'，点按管理球局';
    $('manage').setAttribute('aria-label','球局，'+matchPrompt(state));
    const diff=Math.abs(state.scores[0]-state.scores[1]);
    $('margin').textContent=diff?'分差 '+diff:'平分';
    $('remaining').textContent='台面剩余 '+(state.table_points??state.remaining);
    if(online)turn(state,friend);
    $('matchScore').setAttribute('aria-label',state.done?'比赛结束':player(state,state.turn)+'出杆');
  }

  function turn(state,friend){
    const status=$('turnStatus');
    clock(friend);
    $('audience').hidden=!friend.watch;
    $('audience').textContent='观战 '+friend.viewers;
    status.hidden=false;
    if(watching){
      status.textContent=state.done?'本局结束':player(state,state.turn)+(state.pending||state.tie_choice?'选择中':'出杆');
      if(state.pending||state.done||(!state.free_ball&&state.on!=='color'))$('onBall').textContent='观战席';
      $('manage').setAttribute('aria-label','观战席与退出');
      $('lesson').textContent='观战席可观看双方运杆，切换全台、杆后或绕台观察。点左下角观战席可退出。';
      return;
    }
    status.textContent=state.done?(friend.peerReady?'对手邀请再战':friend.ready?'等待再战':'本局结束'):
      friend.peer==='away'?'对手暂时离线':
      state.pending||state.tie_choice?(owns()?'请你选择':'对手选择中'):owns()?'轮到你出杆':'对手出杆';
  }
  function target(state,id,locked=false){
    if(id===undefined)return;
    const ball=id||state.on;
    const note=state.play_original?'原目标球':state.nomination||locked?'已指定':'自动';
    const text=id?nameOf(ball)+' · '+note:(state.free_ball?'指定自由球':'指定彩球');
    if($('onBall').textContent!==text)$('onBall').textContent=text;
    const key=ball.startsWith('red')?'red':ball;
    if($('target').dataset.ball!==key)$('target').dataset.ball=key;
    if(!watching)$('manage').setAttribute('aria-label','球局，'+text);
  }
  return {update,turn,target};
}
