/* Private, filtered career view. All chart values come from the owner's replay index. */
export function drawProgress(host,rows,{make,t,action,en,percent,sn,start}){
  const count=k=>rows.reduce((a,g)=>a+(g.counts?.[k]||0),0);
  const history=rows.flatMap(g=>g.trend||[]).sort((a,b)=>b.at-a.at).slice(0,30).reverse();
  const root=make(host,'div','cp');
  const top=make(root,'div','cp-pair');
  const chart=make(top,'section','cp-history');
  const head=make(chart,'div','cr-row');
  make(head,'h3','',t('技术成长','Progress'));
  const select=make(head,'select');
  select.setAttribute('aria-label',t('曲线指标','Trend metric'));
  for(const [id,name] of [['pots',t('进球杆占比','Potting strokes')],['wins',t('胜率','Win rate')],
    ['high',sn?t('最高单杆','High break'):t('最多连进','Best run')]])make(select,'option','',name).value=id;
  const plot=make(chart,'div','cp-plot');
  const svg=(el,tag,attrs={},txt)=>{
    const a=document.createElementNS('http://www.w3.org/2000/svg',tag);
    Object.entries(attrs).forEach(([k,v])=>a.setAttribute(k,v));
    if(txt!==undefined)a.textContent=txt;
    el.append(a);return a;
  };
  const date=at=>new Date(at*1000).toLocaleDateString(en?'en-GB':'zh-CN',{month:'numeric',day:'numeric'});
  function render(){
    plot.replaceChildren();
    if(!history.length)return;
    const metric=select.value,windowSize=Math.min(5,history.length),points=[];
    for(let i=windowSize-1;i<history.length;i++){
      const slice=history.slice(i-windowSize+1,i+1);
      const total=k=>slice.reduce((n,d)=>n+Number(d[k]),0);
      const val=metric==='high'?Math.max(...slice.map(g=>g.high)):metric==='wins'?
        total('won')*100/windowSize:total('shots')?100*total('pots')/total('shots'):null;
      points.push({i,val,at:history[i].at});
    }
    const peak=metric==='high'?Math.max(2,Math.ceil(Math.max(...points.map(p=>p.val))/2)*2):100;
    const label=n=>n==null?'—':Number(n.toFixed(1))+(metric==='high'?'':'%');
    const cap=make(plot,'div','cp-cap');
    const value=make(cap,'b');
    const desc=make(cap,'span','cr-sub');
    const graph=svg(plot,'svg',{viewBox:'0 0 500 150',role:'img','aria-label':select.selectedOptions[0].textContent});
    const x=i=>points.length<2?262:48+i*438/(points.length-1);
    const y=n=>119-108*n/peak;
    for(const n of [0,peak/2,peak]){
      svg(graph,'line',{x1:48,x2:486,y1:y(n),y2:y(n),stroke:'#d5dcd1','stroke-dasharray':n?'4 4':'0'});
      svg(graph,'text',{x:37,y:y(n)+5,'text-anchor':'end'},label(n));
    }
    const noPath=points.length<2;
    let path='';
    points.forEach((p,i)=>{
      if(p.val===null)return;
      path+=(i&&points[i-1].val!==null?'L':'M')+x(i)+' '+y(p.val);
    });
    svg(graph,'path',{d:path,fill:'none',stroke:'#19604a','stroke-width':3,'stroke-linejoin':'round'});
    for(const i of noPath?[0]:[0,points.length-1])
      svg(graph,'text',{x:x(i),y:143,'text-anchor':noPath?'middle':i?'end':'start'},date(points[i].at));
    const dots=points.map((p,i)=>p.val===null?null:svg(graph,'circle',{cx:x(i),cy:y(p.val),r:3,fill:'#19604a'}));
    let index=points.length-1;
    function show(i){
      index=i;
      const p=points[i];
      value.textContent=label(p.val);
      desc.textContent=t('第 '+(p.i-windowSize+2)+'–'+(p.i+1)+' 局 · '+date(p.at),
        'Frames '+(p.i-windowSize+2)+'–'+(p.i+1)+' · '+date(p.at));
      dots.forEach((d,j)=>{
        if(!d)return;
        d.setAttribute('r',i===j?6:3);d.setAttribute('fill',i===j?'#aa752f':'#19604a');
      });
    }
    show(index);
    graph.tabIndex=0;
    graph.onpointermove=graph.onpointerdown=e=>{
      const r=graph.getBoundingClientRect();
      show(Math.max(0,Math.min(points.length-1,Math.round(((e.clientX-r.left)*500/r.width-48)*(points.length-1)/438))));
    };
    graph.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();show(Math.min(points.length-1,Math.max(0,index+(e.key==='ArrowLeft'?-1:1))));
    };
    make(plot,'p','cr-sub',t('最近 '+history.length+' 局，每点覆盖连续 '+windowSize+' 局。'+
        (noPath?'继续完赛后显示变化。':'点按查看各段表现。'),
        'Last '+history.length+' frames · '+windowSize+' per point. '+(noPath?'Play more to see a trend.':'Tap to inspect.')));
  }
  select.onchange=render;render();
  const side=make(top,'section','cp-position');
  make(side,'h3','',t('母球走位','Cue ball control'));
  const datum=(label,v)=>{
    const line=make(side,'div','cr-line');
    make(line,'span','',label);make(line,'strong','',v);
  };
  datum(t('可分析的衔接杆','Position samples'),count('leaves'));
  datum(t('下一球有直线机会','Direct option left'),percent(count('open'),count('leaves')));
  datum(t('下一杆继续进球','Next stroke potted'),percent(count('continued'),count('next')));
  datum(t('首碰后平均行程','Avg. travel after impact'),count('measured')?(count('mm')/count('measured')/1000).toFixed(2)+' m':'—');
  make(side,'p','cr-sub',t('进球后仍有出杆权才计入。下一杆实际出手 '+count('next')+' 次，母球轨迹完整 '+count('measured')+' 次。',
    'Only pots that kept the turn. '+count('next')+' follow-ups played, '+count('measured')+' complete paths.'));
  const bottom=make(root,'div','cp-pair');
  const issues=make(bottom,'section','cp-list');
  make(issues,'h3','',t('薄弱球型','Practice priorities'));
  const names={rail:t('贴库球','Rail shots'),long:t('长台球','Long shots'),cut:t('大角度切球','Thin cuts'),
    standard:t('常规球','Standard shots'),leave:t('进球后走位','Position play')};
  const drills={};
  for(const row of rows)for(const [key,d] of Object.entries(row.examples||{})){
    if(!drills[key]||drills[key].at<d.at)drills[key]={...d,mode:row.channel,preset:row.preset};
  }
  const metrics=['rail','long','cut','standard'].map(k=>({k,n:count(k),ok:count(k+'OK')}));
  const all=metrics.reduce((n,d)=>n+d.n,0),made=metrics.reduce((n,d)=>n+d.ok,0);
  const strong=d=>d.n>=5&&d.n-d.ok>=2&&all-d.n>=5&&d.ok/d.n+.1<=(made-d.ok)/(all-d.n);
  metrics.sort((a,b)=>Number(strong(b))-Number(strong(a))||(a.ok+2)/(a.n+4)-(b.ok+2)/(b.n+4));
  const priority=metrics.find(strong);
  make(issues,'p','cr-sub',priority?t('优先复练'+names[priority.k]+'。下表按进球杆 / 可识别直攻杆统计。',
    'Focus on '+names[priority.k].toLowerCase()+'. Pots / identified direct attempts.'):
    t('暂未识别出明显短板。下表为进球杆 / 可识别直攻杆。','No clear weakness yet. Pots / identified attempts.'));
  const right=make(bottom,'section','cp-drill');
  const tools=make(right,'div','cr-row');
  make(tools,'h3','',t('针对性练习','Targeted practice'));
  const chooser=make(tools,'select');
  chooser.setAttribute('aria-label',t('练习球型','Practice layout'));
  const preview=make(right,'div','cp-preview');
  const keys=metrics.map(x=>x.k).concat('leave').filter(k=>drills[k]);
  for(const k of keys)make(chooser,'option','',names[k]).value=k;
  chooser.hidden=!keys.length;
  for(const d of metrics){
    const line=make(issues,'div','cp-bar');
    make(line,'span','',names[d.k]);
    const bar=make(line,'span','cp-track');
    const fill=make(bar,'i',strong(d)?'cp-focus':'');
    fill.style.width=(d.n?100*d.ok/d.n:0)+'%';
    make(line,'span','',d.ok+' / '+d.n);
    make(line,'b','',percent(d.ok,d.n));
  }
  make(issues,'p','cr-sub',t('只依据回放中目标球的初始方向估算直攻。防守、传球和偶然落袋都可能影响结果。',
    'Direct attempts are inferred from initial object ball travel. Safeties and flukes can affect results.'));
  function showDrill(){
    preview.replaceChildren();
    const d=drills[chooser.value];
    if(!d){
      make(preview,'p','cr-sub',t('暂无可还原的失误。识别到直攻未进或走位受阻后，会在这里生成球形。','A missed direct attempt or blocked leave will unlock a drill.'));
      return;
    }
    const nine=d.preset==='heyball',w=nine?1.27:1.778,l=nine?2.54:3.569;
    const map=([a,b])=>[10+400*b/l,10+200*a/w];
    const pockets={LB:[0,0],RB:[w,0],LM:[0,l/2],RM:[w,l/2],LT:[0,l],RT:[w,l]};
    const graph=svg(preview,'svg',{viewBox:'0 0 420 220',role:'img','aria-label':names[chooser.value]});
    svg(graph,'rect',{width:420,height:220,rx:6,fill:'#134d3d'});
    svg(graph,'rect',{x:10,y:10,width:400,height:200,fill:'none',stroke:'#91b7a5','stroke-width':.6});
    for(const [k,p] of Object.entries(pockets)){
      const [cx,cy]=map(p);
      svg(graph,'circle',{cx,cy,r:7,fill:'#08261f',stroke:k===d.pocket?'#ffcf7f':'none','stroke-width':2});
    }
    const [x1,y1]=map(d.balls[d.target]),[x2,y2]=map(pockets[d.pocket]);
    svg(graph,'line',{x1,y1,x2,y2,stroke:'#f3da9e','stroke-dasharray':'4 4'});
    const colors={black:'#111',blue:'#3d77cc',pink:'#fe9db5',brown:'#845333',yellow:'#fed65b',green:'#06a96e','8':'#111'};
    const label=k=>k==='cue'?t('母球','Cue'):k.startsWith('red')?t('红球','red'):
      /^\d+$/.test(k)?t(k+' 号',k+' ball'):t({blue:'蓝球',pink:'粉球',black:'黑球',brown:'棕球',green:'绿球',yellow:'黄球'}[k],k);
    for(const [k,p] of Object.entries(d.balls)){
      const [cx,cy]=map(p);
      svg(graph,'circle',{cx,cy,r:nine?4.5:3.5,fill:k==='cue'?'#fff9e9':colors[k]||(/^\d+$/.test(k)?'#ffc44f':'#e03b32'),stroke:'#091e1a','stroke-width':.5});
      if(k===d.follow)svg(graph,'circle',{cx,cy,r:8,fill:'none',stroke:'#a7dcff'});
    }
    make(preview,'p','cp-goal',t('将'+label(d.target)+'打进标记袋口'+(d.follow?'，留位接'+label(d.follow):''),
      'Pot the '+label(d.target)+' in the marked pocket'+(d.follow?' and leave the '+label(d.follow):'')));
    make(preview,'p','cr-sub',date(d.at)+' · '+t('第 '+d.shot+' 杆','Shot '+d.shot)+' · '+d.distance.toFixed(2)+' m · '+d.cut+'°');
    const controls=make(preview,'div','cp-actions');
    const notice=make(preview,'p','cr-sub');
    notice.setAttribute('role','status');
    const go=action(controls,t('开始练习','Practise'),async()=>{
      if(go.disabled)return;
      go.disabled=true;chooser.disabled=true;notice.textContent='';
      try{await start(d);}catch(e){notice.textContent=e.message;}
      finally{go.disabled=false;chooser.disabled=false;}
    });
    if(d.id){
      const replay=make(controls,'a','',t('回看原杆','Original shot')+' ↗');
      replay.href='/replays#id='+d.id+(d.mode==='online'?'&duel=1':'')+'&shot='+d.shot;
    }
    if(nine)notice.textContent=t('此预览为长台，九尺球形会按台面比例换算。','This preview scales the nine-foot lie to a long table.');
  }
  chooser.onchange=showDrill;showDrill();
}
