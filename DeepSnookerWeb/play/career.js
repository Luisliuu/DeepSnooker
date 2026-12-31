import {drawProgress} from './progress.js';
export function createCareer(root,t,query,en,startDrill){
  let epoch=0, data=[], sport='rack', channel='all', guide='all';
  const games={rack:t('斯诺克','Snooker'),pool:t('中式八球','Chinese 8-ball')};
  const aids={all:t('全部辅助线','All guides'),off:t('无辅助','No guide'),simple:t('简单辅助','Simple'),
    full:t('完整线路','Full path'),mixed:t('混合','Mixed'),unknown:t('未记录','Unrecorded')};
  const modes={all:t('全部对战','All matches'),ai:t('人机','vs AI'),online:t('联机','Online')};
  const types={all:t('全部中八','All formats'),eight:t('长台经典','Classic'),rush8:t('争袋速战','Rush'),heyball:t('九尺中八','9-foot')};
  let format='all';
  const make=(parent,tag,cls,value)=>{
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(value!==undefined)el.textContent=value;
    parent.append(el);
    return el;
  };
  const action=(parent,name,fn)=>{
    const b=make(parent,'button','',name);
    b.type='button'; b.onclick=fn;
    return b;
  };
  function select(parent,id,label,options,value,change){
    const el=make(parent,'select');
    el.id='cr-'+id;
    el.setAttribute('aria-label',label);
    for(const [v,txt] of Object.entries(options))make(el,'option','',txt).value=v;
    el.value=value;
    el.onchange=()=>{change(el.value);draw();};
    return el;
  }
  let grid,filters,fmt,content;
  function shell(){
    root.replaceChildren();
    const heading=make(root,'div','cr-row');
    make(heading,'h2','',t('生涯档案','Career')).id='careerTitle';
    grid=make(heading,'div','cr-tabs');
    for(const [key,label] of Object.entries(games)){
      const b=action(grid,label,()=>{sport=key;draw();});
      b.dataset.sport=key;
    }
    filters=make(heading,'div','cr-filters');
    fmt=select(filters,'format',t('中八赛制','8-ball format'),types,format,v=>format=v);
    select(filters,'channel',t('对战类型','Opponent'),modes,channel,v=>channel=v);
    select(filters,'guide',t('辅助线','Guide'),aids,guide,v=>guide=v);
    content=make(root,'div','cr-content');
    content.setAttribute('aria-live','polite');
  }
  function table(parent,bins){
    const peak=Math.max(0,...Object.values(bins)), n=Object.values(bins).reduce((a,b)=>a+b,0);
    const head=make(parent,'div','cr-row');
    make(head,'h3','',t('进球热力图','Pot locations'));
    make(head,'span','cr-sub',t(n+' 颗目标球',n+' object balls'));
    const box=make(parent,'div','cr-table');
    const canvas=make(box,'canvas');
    canvas.width=1200;canvas.height=620;
    const c=canvas.getContext('2d');
    const gradient=c.createLinearGradient(0,0,0,620);
    for(const [offset,color] of [[0,'#11483a'],[.48,'#19614a'],[1,'#104437']])gradient.addColorStop(offset,color);
    c.fillStyle=gradient;c.fillRect(0,0,1200,620);
    c.translate(20,20);
    c.strokeStyle='#f2f6d672';c.lineWidth=2;
    c.strokeRect(0,0,1160,580);
    const line=sport==='rack'?240:290;
    c.beginPath();c.moveTo(line,0);c.lineTo(line,580);
    if(sport==='rack'){c.moveTo(line,195);c.arc(line,290,95,-Math.PI/2,-Math.PI*1.5,true);}
    c.stroke();
    c.fillStyle='#eff0d89c';
    for(const [x,y] of sport==='rack'?[[240,195],[240,290],[240,385],[580,290],[870,290],[1055,290]]:[[870,290]]){
      c.beginPath();c.arc(x,y,4,0,7);c.fill();
    }
    // Interpolate counts only for colour. Text and hit-testing use exact bin totals.
    if(peak){
      const palette=[[23,89,69],[45,159,114],[163,205,103],[252,214,103],[255,146,68],[255,241,180]];
      const field=new Float32Array(290*145);
      let max=0,hot=0;
      for(const [key,count] of Object.entries(bins)){
        const col=key%20,row=Math.floor(key/20);
        if(count===peak)hot=+key;
        for(let y=row*14.5-31|0;y<(row+1)*14.5+31;y++)for(let x=col*14.5-31|0;x<(col+1)*14.5+31;x++){
          if(x<0||y<0||x>=290||y>=145)continue;
          const d=((x+.5)/14.5-col-.5)**2+((y+.5)/14.5-row-.5)**2;
          max=Math.max(max,field[y*290+x]+=Math.exp(-1.48*d)*count);
        }
      }
      const tiny=document.createElement('canvas');tiny.width=290;tiny.height=145;
      const ctx=tiny.getContext('2d'),img=ctx.createImageData(290,145);
      for(let i=0;i<field.length;i++){
        const a=4.999*Math.pow(field[i]/max,.64),j=Math.floor(a);
        for(let k=0;k<3;k++)img.data[i*4+k]=palette[j][k]*(1-a+j)+palette[j+1][k]*(a-j);
        img.data[i*4+3]=Math.min(232,a*185);
      }
      ctx.putImageData(img,0,0);c.drawImage(tiny,0,0,1160,580);
      for(const key of Object.keys(bins)){
        c.beginPath();c.arc(key%20*58+29,Math.floor(key/20)*58+29,3,0,7);
        c.fillStyle='#fff8d7b0';c.fill();
      }
      canvas.setAttribute('aria-label',t('进球起点，最密集区域有 '+peak+' 颗','Object ball origins, peak cell '+peak));
      const marker=make(box,'span','cr-marker');
      function point(i){
        marker.style.left=(20+(i%20)*58)/12+'%';
        marker.style.top=(20+Math.floor(i/20)*58)/6.2+'%';
        readout.textContent=t('第 '+(i%20+1)+' 列 · 第 '+(Math.floor(i/20)+1)+' 行　'+(bins[i]||0)+' 颗',
          'Col '+(i%20+1)+' · Row '+(Math.floor(i/20)+1)+'　'+(bins[i]||0)+' balls');
      }
      let current=hot;
      canvas.tabIndex=0;
      canvas.onkeydown=e=>{
        const d={ArrowLeft:-1,ArrowRight:1,ArrowDown:20,ArrowUp:-20}[e.key];
        if(!d)return;
        e.preventDefault();current=Math.min(199,Math.max(0,current+d));point(current);
      };
      canvas.onpointerdown=canvas.onpointermove=e=>{
        const rect=canvas.getBoundingClientRect();
        const index=(v,n)=>Math.max(0,Math.min(n-1,Math.floor((v-20)/58)));
        current=index((e.clientX-rect.left)*1200/rect.width,20)+20*index((e.clientY-rect.top)*620/rect.height,10);
        point(current);
      };
      const legend=make(parent,'div','cr-row cr-legend');
      const readout=make(legend,'span');
      readout.setAttribute('aria-live','polite');
      const scale=make(legend,'span','cr-scale','0');
      make(scale,'i');make(scale,'span','',peak);
      point(hot);
    }else{
      make(box,'span','cr-empty',t('暂无进球位置','No pot locations'));
    }
    for(const x of [0,580,1160])for(const y of [0,580]){
      c.beginPath();c.arc(x,y,x===580?18:23,0,7);c.fillStyle='#082a22';c.fill();
    }
    make(parent,'p','cr-sub',t('左侧为开球区。点按或移动查看进球前目标球所在区域。','Break end on the left. Tap or hover to inspect object ball origins.'));
  }
  function draw(){
    const sn=sport==='rack';
    for(const b of grid.children)b.setAttribute('aria-pressed',b.dataset.sport===sport);
    fmt.hidden=sn;
    content.replaceChildren();
    const selected=data.filter(d=>(sn?d.preset==='rack':d.preset!=='rack'&&(format==='all'||d.preset===format))&&
      (channel==='all'||d.channel===channel)&&(guide==='all'||d.guide===guide));
    const sum=k=>selected.reduce((n,d)=>n+d[k],0), count=sum('games'),wins=sum('wins'),shots=sum('shots');
    const percent=(n,den)=>den?(100*n/den).toFixed(1).replace(/\.0$/,'')+'%':'—';
    const stats=make(content,'div','cr-stats');
    const number=(key,name,value)=>{
      const el=make(stats,'div');make(el,'span','',name);
      make(el,'b','',value).dataset.metric=key;
    };
    number('games',t('完赛局数','Frames'),count);
    number('wins',t('胜 / 负','Won / Lost'),wins+' / '+(count-wins));
    number('rate',t('胜率','Win rate'),percent(wins,count));
    number('high',sn?t('最高单杆','High break'):t('单次上手最多进球','Best run'),count?Math.max(...selected.map(d=>d.high)):'—');
    if(!count){
      make(content,'p','cr-blank',root.querySelector('.cr-warning')?t('可用记录中没有符合条件的比赛。','No matches among the available records.'):data.length?t('该条件下没有完赛记录，试试其他筛选。','No completed matches with these filters.'):
        t('暂无完赛记录。完成人机或联机对战即可积累数据。','No results yet. Complete an AI or online match.'));
      return;
    }
    const body=make(content,'div','cr-body');
    const bins={};
    for(const row of selected)for(const [key,n] of Object.entries(row.map))bins[key]=(bins[key]||0)+n;
    table(make(body,'div','cr-chart'),bins);
    const side=make(body,'div','cr-side');
    const heading=make(side,'div','cr-row');
    make(heading,'h3','',t('技术表现','Shot analysis'));
    make(heading,'span','cr-sub',t(shots+' 次出杆',shots+' strokes'));
    const metric=(name,value)=>{
      const line=make(side,'div','cr-line');
      make(line,'span','',name);make(line,'strong','',value);
    };
    metric(t('有效进球','Credited balls'),sum('pots'));
    metric(t('进球杆占比','Potting strokes'),percent(sum('productive'),shots));
    metric(t('长台进球','Long pots'),sum('long'));
    if(sn){
      metric(t('局均击球得分','Points per frame'),(sum('points')/count).toFixed(1));
      metric(t('单杆 50+ / 100+','50+ / 100+ breaks'),sum('fifties')+' / '+sum('centuries'));
    }else metric(t('合法收黑','Winning 8-balls'),sum('black'));
    metric(t('犯规率','Foul rate'),percent(sum('fouls'),shots));
    metric(t('母球落袋或出台','Cue ball lost'),sum('scratch'));
    const version=epoch;
    drawProgress(content,selected,{make,t,action,en,percent,sn,
      start:d=>startDrill(d,()=>version===epoch&&body.isConnected)});
    const recent=make(content,'div','cr-recent');
    make(recent,'h3','',t('近期完赛','Recent frames'));
    const entries=selected.flatMap(d=>d.recent.map(r=>({...r,aid:d.guide,mode:d.channel,preset:d.preset})))
        .sort((a,b)=>b.at-a.at).slice(0,5);
    for(const item of entries){
      const row=make(recent,'div','cr-match');
      make(row,'b',item.won?'cr-win':'cr-loss',item.won?t('胜','W'):t('负','L'));
      const score=make(row,'span','cr-score',sn?item.score.join(' – '):types[item.preset]);
      if(item.ending){
        const who=item.won?t('对手','Opponent '):t('本人','You ');
        make(score,'small','',who+(item.ending==='concede'?t('认输','conceded'):t('掉线判负','disconnected')));
      }
      make(row,'span','cr-mode',modes[item.mode]+' · '+aids[item.aid]);
      make(row,'span','cr-date',new Date(item.at*1000).toLocaleDateString(en?'en-GB':'zh-CN',{month:'short',day:'numeric'}));
      if(item.id){
        const a=make(row,'a','',t('回放','Replay')+' ↗');
        a.href='/replays#id='+item.id+(item.mode==='online'?'&duel=1':'');
      }else make(row,'span','cr-sub',t('已过期','Expired'));
    }
  }
  async function open(){
    const id=++epoch;
    data=[];root.replaceChildren();
    make(root,'p','cr-sub',t('正在读取比赛记录…','Loading match records…'));
    const list=await Promise.allSettled(['ai','online'].map(async mode=>{
      let page;
      let partial=false;
      do{
        page=await query('career',{channel:mode});
        if(id!==epoch)return;
        if(!Array.isArray(page.groups))throw Error('Incompatible index');
        partial=partial||page.partial;
      }while(page.more);
      return {...page,partial};
    }));
    if(id!==epoch)return;
    shell();
    const failed=[];
    list.forEach((x,i)=>{
      if(x.status==='fulfilled')data.push(...x.value.groups);
      if(x.status==='rejected'||x.value.partial)failed.push(modes[i?'online':'ai']);
    });
    if(failed.length){
      const msg=make(root,'div','cr-warning');
      msg.setAttribute('role','status');
      make(msg,'span','',failed.join(' / ')+t(' 数据不完整，暂只显示可用记录。',' data incomplete. Showing available records only.'));
      action(msg,t('重试','Retry'),()=>open());
      root.insertBefore(msg,content);
    }
    if(failed.length<2||data.length)draw();
    else filters.hidden=grid.hidden=true;
    const help=make(root,'details');
    make(help,'summary','',t('统计口径与数据保留','How these figures are calculated'));
    for(const tip of [
      t('成长曲线按最近 30 局逐局滚动，进球杆占比按窗口内总出杆计算。只有确认下一杆本人继续击球时才计算衔接进球率。母球行程从首次碰球算到停止，取水平轨迹长度。','Rolling windows cover the last 30 frames. Potting rates use total strokes. Follow-up rates require another stroke by the same player. Travel measures horizontal cue path after contact.'),
      t('直线机会用假想球、两段无遮挡球路和不超过 75° 的切角筛查，不代表一定能进。直攻样本要求目标球初始运动与袋心方向相差不超过 5°。依次归为贴库（两球径内）、长台（半台及以上）、大角度（至少 35°）和常规。','Direct options use clear ghost-ball and object paths with a cut up to 75°. Attempts start within 5° of a pocket line. Categories in order are rail (two diameters), long (half table), thin cut (35°+) and standard.'),
      t('某类和其余类别各至少 5 杆、该类失误至少 2 杆且进球率低至少 10 个百分点，才列为优先复练。练习只保留母球、首碰球和可选衔接球，移除其余障碍。','A priority needs at least five attempts on each side, two misses and a rate at least 10 percentage points below the other groups. Drills keep only cue, target and optional follow-up ball.'),
      t('只统计从第一杆开始有记录、至少出杆一次且已分胜负的人机和联机比赛。练习、同屏和未完赛不计。','Only decided AI and online matches recorded from the first stroke count. Practice, local multiplayer and unfinished frames are excluded.'),
      t('按本人出杆统计。进球杆占比包含防守杆，不等于进攻成功率。长台按出杆前母球与进球相距至少半张台长计算。50+ 包含破百。','Rates include safety shots. A long pot starts at least half a table length from the cue ball. Centuries also count toward 50+.'),
      t('中八计合法开球进球、本组进球和合法收黑。热力图按台面比例分为 20 × 10 格，颜色相对当前筛选。','8-ball credits legal break pots, own-group balls and the winning 8. Map intensity is relative to the selected data on a 20 × 10 grid.'),
      t('联机采用房间设置，人机按本人各杆上报。切换模式为混合，缺少记录为未记录。仅汇总本浏览器最近 30 天的回放。','Online guides follow room settings. AI uses per-stroke client settings. Changed guides are mixed. Missing data is unrecorded. Only replays from this browser in the last 30 days count.')
    ]) make(help,'p','cr-sub',tip);
  }
  return {open,clear(){++epoch;data=[];sport='rack';channel=guide=format='all';root.replaceChildren();}};
}
