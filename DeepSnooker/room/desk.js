'use strict';
// Both rooms use the same plan from Session. View changes never reset the table.
function createDesk(){
  const tabs=$('deskTabs').querySelectorAll('[data-desk]');
  let view='practice',previous='practice',scoring=null;
  let trial=null,loading=false,shown=null,caption='';
  function select(next){
    if(next==='review'&&view!=='review')previous=view;
    view=next;
    $('desk').setAttribute('data-view',next);
    for(const tab of tabs)tab.setAttribute('aria-pressed',String(tab.dataset.desk===next));
    $('inspector').hidden=next!=='review';
    if($('production'))$('production').hidden=next!=='film';
    $('desk').scrollTop=0;
    sync()
  }
  for(const tab of tabs)tab.onclick=()=>select(tab.dataset.desk);
  $('collapse').onclick=()=>select(previous);
  $('morePlan').onclick=()=>showPlan(shown);
  $('verdict').onclick=e=>{
    const button=e.target.closest('[data-route]');
    if(!button||!trial||blocked()||trial.version!==state.version||needsRuling())return;
    const route=trial.plan.alternatives[Number(button.dataset.route)];
    if(!route||route.decisions.length)return;
    if(edit)toggleEdit(false);
    $('guide').checked=true;
    change(()=>shot={...route.action});
    for(const b of $('verdict').querySelectorAll('[data-route]')){
      b.setAttribute('aria-pressed',String(b===button))
    }
    $('note').textContent='已按候选 '+(Number(button.dataset.route)+1)+' 瞄准 · 尚未击球'
  };
  $('matchBar').onclick=e=>{
    const task=e.target.closest('button')?.dataset.task;
    if(task==='review')return select('review');
    if(!task||$('mode').disabled)return;
    $('mode').value=task;
    $('mode').onchange()
  };
  $('inspect').onclick=async()=>{
    if(loading||!state||busy||playing||state.done||auto)return;
    if(state.mode==='practice'){
      select('practice');$('suggest').click();return
    }
    const version=state.version;
    loading=true;sync();
    try{
      const plan=await api('tactics',{});
      if(version===state.version&&!busy&&!playing)trial={version,plan}
    }catch(error){toast(error.message)}
    finally{loading=false;sync()}
  };
  function verdict(plan,title){
    if(shown===plan&&caption===title)return;
    shown=plan;caption=title;
    const target=$('verdict');
    $('morePlan').hidden=!plan;
    if(!plan){target.textContent=title;return}
    const c=plan.context,a=plan.action;
    const level=Array.from($('level').options).find(o=>o.value===plan.level)?.textContent;
    const result=plan.evaluation;
    const count=entry=>entry.scored+'/'+entry.samples;
    const metrics=a?[
      ['计划力度',format(a.drive,3)+' q'],['高低杆',format(a.up_mm,1)+' mm'],
      ['试打得分',count(result)],['综合评价',format(result.value)]
    ]:[];
    const seq=plan.sequence||[],rows=plan.alternatives;
    // Never apply a placement, nomination or referee decision while inspecting.
    const canAim=trial?.plan===plan&&!computerTurn()&&!needsRuling();
    const aim=(entry,i)=>canAim&&!entry.decisions.length?
      '<button data-route="'+i+'" title="用此参数瞄准并打开预测线，保留球位和比分">瞄准</button>':'';
    const failed=rows.reduce((n,x)=>n+x.samples-x.completed,0);
    const sequence=seq.map((s,i)=>'<li><b>0'+(i+1)+'</b>'+ballHTML(s.target)+nameOf(s.target)+
      '<span>'+pockets[s.pocket]+'</span></li>').join('');
    target.innerHTML='<small>'+title+' · '+level+'</small><h2>'+aiChoice(plan).replace(/^AI · /,'')+'</h2>'+
      '<p>'+(c.lead?((c.lead>0?'领先 ':'落后 ')+Math.abs(c.lead)+' 分'):'平分')+' · 台面 '+c.remaining+' 分</p>'+
      '<p>'+plan.reason+'</p>'+
      (a?'<dl>'+metrics.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')+'</dl>':'')+
      (seq.length?'<h3>理想走位 · 每杆重新规划</h3><ol>'+sequence+'</ol>':'')+
      (rows.length?'<h3>候选球路 · '+rows.length+' 种</h3><table><thead><tr><th>目标 / q</th><th>得分</th><th>犯规</th><th>评价</th></tr></thead><tbody>'+
        rows.map((x,i)=>'<tr><td>'+ballHTML(x.target)+nameOf(x.target)+aim(x,i)+'<small>'+(pockets[x.pocket]||'无指定袋')+' · '+x.action.drive.toFixed(3)+'</small></td>'+
        '<td>'+count(x)+'</td><td>'+x.fouls+'</td><td>'+x.value.toFixed(2)+'</td></tr>').join('')+
        '</tbody></table><p>得分为试打得分次数 / 试打次数。评价用于本次排序，两者均不代表胜率。'+
        (failed?'其中 '+failed+' 次未完成，已计入风险。':'')+'</p>':'')
  }
  function sync(){
    if(!state)return;
    if(scoring!==state.mode){
      scoring=state.mode;
      if(view==='play'||view==='practice')return select(scoring==='match'?'play':'practice')
    }
    if(trial&&(trial.version!==state.version||playing))trial=null;
    const match=state.mode==='match',bar=$('matchBar');
    bar.hidden=view!=='play';
    if(!bar.hidden){
      if(!match||state.cpu==null){
        bar.innerHTML='<span>新开人机对战</span><button data-task="human">我先</button><button data-task="computer">AI 先</button>'
      }else{
        bar.innerHTML='<button data-task="review"></button>';
        bar.querySelector('button').textContent=lastPlan?aiChoice(lastPlan)+'  ›':'查看 AI 分析  ›'
      }
      for(const button of bar.querySelectorAll('button'))button.disabled=button.dataset.task!=='review'&&$('mode').disabled
    }
    if(view!=='review')return;
    const inspect=$('inspect');
    inspect.disabled=loading||!online||busy||!!playing||auto||state.done||computerTurn()&&!cpuPaused;
    inspect.textContent=loading?'试算中…':match?'分析当前局面':'练习 · 推荐一杆';
    const plan=trial?.plan||lastPlan;
    const title=trial?'当前局面试算':playing?.plan?.strategy?'本杆决策':'上次 AI 决策';
    verdict(plan,plan?title:!match?'自由练习可直接推荐一杆。切换到双人计分或人机对战后，可比较候选球路。':
      state.done?'本局已结束。':computerTurn()&&!cpuPaused?'AI 正在选杆，出杆时显示候选与评价。':'试算当前方的选择，球位和比分保持不变。')
  }
  return {sync}
}
