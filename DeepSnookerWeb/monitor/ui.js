'use strict';
const $=id=>document.getElementById(id);
const text=(k,v)=>{$(k).textContent=String(v)};
const visible=(id,on)=>{$(id).hidden=!on};
const two=n=>String(n).padStart(2,'0');
const clock=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZone:'Asia/Shanghai'});
const at=n=>clock.format(n*1000);
const span=n=>n>=3600?Math.floor(n/3600)+' 时 '+Math.floor(n%3600/60)+' 分':n>=60?Math.floor(n/60)+' 分 '+two(n%60)+' 秒':n+' 秒';
const modes={practice:'练习',ai:'人机对战',local:'同桌双人',friend:'好友约战'};
const kind={opened:'入桌',idle:'无操作腾桌',absent:'失联腾桌',resumed:'恢复球局',expired:'暂存到期',reused:'替换最早暂存',full:'满桌请求'};
const cell=(tag,value,cls='')=>{const e=document.createElement(tag);e.textContent=value;e.className=cls;return e};
const duration=n=>[Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(two).join(':');
function seatRow(table,values){
  const labels=$(table).querySelectorAll('th'),tr=document.createElement('tr');
  values.forEach((value,i)=>{
    const td=cell('td','');td.dataset.name=labels[i].textContent;
    td.append(value);tr.append(td);
  });
  return tr;
}
function occupancy(id,num,cap){
  $(id).replaceChildren(String(num),cell('small','/ '+cap));
}
let ticking=[];
const seats={primary:0,friend:0};
function tick(){
  const now=performance.now();
  for(const {el,start,base} of ticking)el.textContent=duration(base+Math.min(8,Math.floor((now-start)/1000)));
}
setInterval(tick,1000);
function timerCell(seconds,live){
  const el=cell('span',duration(seconds));
  if(live)ticking.push({el,start:performance.now(),base:seconds});
  return el;
}
function friendRows(pool){
  const f=pool?.tables||[], phases={waiting:'等待中',playing:'比赛中',finished:'已结束'};
  const sum=(key,list=f)=>list.reduce((acc,t)=>acc+t[key],0);
  const playing=f.filter(t=>t.phase==='playing'),map=[],rows=[];
  const warning=pool===null;
  visible('friends',pool!==undefined);
  visible('friendPolicy',!!pool);
  visible('friendEmpty',!f.length);
  visible('friendList',!!f.length);
  text('friendEmpty',warning?'联机快照暂不可用，正在重试。':'暂无联机房间');
  $('friendEmpty').classList.toggle('warn',warning);
  if(pool){
    occupancy('fUsed',pool.used,pool.capacity);
    text('fLoad','比赛中 '+playing.length+' · 等待 '+f.filter(t=>t.phase==='waiting').length);
    text('playingNow',sum('connected',playing));
    text('allSeats','全部房间已入座 '+sum('players')+' 人');
    text('watchNow',sum('viewers'));
    text('watchRooms',f.filter(t=>t.viewers).length+' 个房间有观众');
    for(let i=1;i<=pool.capacity;i++){
      const t=f.find(x=>x.slot===i),name='L'+two(i);
      const tile=cell('span',name,t?t.phase:'free');
      tile.append(cell('small',t?phases[t.phase]:'空闲'));map.push(tile);
      if(!t)continue;
      const val=[name,cell('span',phases[t.phase],'phase '+t.phase),
        t.players+' / 2',t.connected,t.viewers,t.shots,
        t.phase==='waiting'?'—':timerCell(t.elapsed,t.phase==='playing'),timerCell(t.age,true)];
      const tr=seatRow('friendTable',val);
      if(t.connected<t.players)tr.children[3].classList.add('quiet');
      rows.push(tr);
    }
  }else{
    for(const id of ['fUsed','playingNow','watchNow'])text(id,'—');
    for(const id of ['fLoad','allSeats','watchRooms'])text(id,warning?'快照不可用':'未接入独立桌');
  }
  $('friendMap').replaceChildren(...map);$('friendRows').replaceChildren(...rows);
}
let queueData;
const waitTime=ms=>ms<60000?(ms/1000).toFixed(1)+' 秒':span(Math.floor(ms/1000));
function showQueue(q){
  queueData=q;
  const range=$('matchPeriod'),days=Number(range.value);
  range.disabled=!q?.days;
  const period=range.selectedOptions[0].textContent;
  text('mqPeople',q?q.queued+' 人':'—');
  text('mqConfirm',q?'含 '+q.confirming+' 人确认中':'暂无实时数据');
  if(!q?.queued)text('mqLongest','—');
  text('mqMean',q?.queued?'平均 '+waitTime(q.waiting_ms/q.queued):q?'当前无人排队':'');
  let count=0,sum=0;
  for(const [day,pairs,ms] of q?.days||[]){
    if(day>q.day-days){count+=pairs;sum+=ms}
  }
  text('mqPairs',q?.days?count+' 次':'—');
  text('mqTotal',q?.days?period+' · '+2*count+' 人次':'暂无统计数据');
  text('mqAverage',count?waitTime(sum/(count*2)):'—');
  text('mqSamples',count?'按成功入场人次计算':q?.days?'期间暂无成功匹配':'');
  text('mqHelp',q?'排队与等待为实时快照。按北京时间统计，双方确认开局计一次。耗时从各自入队算到开局，含倒计时。手动入座、再战和取消不计。':'未收到有效匹配快照，请等待下次更新。');
}
$('matchPeriod').onchange=()=>showQueue(queueData);
function render(d){
  ticking=[];
  const linked=Object.hasOwn(d,'friend');
  const mixed=d.tables.some(t=>t.mode==='friend');
  const main=mixed?d.tables.filter(t=>t.mode!=='friend'):d.tables;
  const matches=mixed?d.tables.filter(t=>t.mode==='friend'&&t.phase):[];
  const pool=linked?d.friend:mixed?{tables:matches,used:matches.length,capacity:d.capacity}:undefined;
  seats.primary=mixed?2*d.capacity:d.capacity;
  seats.friend=pool?pool.capacity*2:0;
  friendRows(pool);
  const queue=(linked?d.friend:d)?.matchmaking;
  showQueue(queue);
  if(queue?.queued)$('mqLongest').replaceChildren(timerCell(Math.floor(queue.longest_ms/1000),true));
  text('mainTitle',mixed?'共用桌位':'个人球桌');
  text('usedLabel',mixed?'共用桌占用':'个人桌占用');
  const c=d.counts;
  occupancy('used',d.used,d.capacity);
  for(const key of ['cached','free'])text(key,d[key]);
  text('total','共 '+d.capacity+' 桌');
  text('load','使用率 '+Math.round(100*d.used/d.capacity)+'%');
  text('released',c.absent+c.idle);
  text('reasons','无操作 '+c.idle+' · 失联 '+c.absent);
  text('policy','无操作 '+d.inactive+' 秒或失联 '+d.absent+' 秒后腾桌。个人桌暂存最多 '+Math.round(d.idle/60)+' 分钟，在桌时长从首次入桌算起。');
  const map=[],rows=[],bySlot=new Map(d.tables.map(t=>[t.slot,t]));
  for(let i=1;i<=d.capacity;i++){
    const t=bySlot.get(i);
    const group=!t?'free':t.busy?'busy':t.remaining<=30?'due':'playing';
    const tile=cell('span',two(i),group);
    tile.title=two(i)+' 号桌 · '+(!t?'可用':modes[t.mode]+' · '+t.shots+' 杆 · '+(t.busy?'处理中':span(t.remaining)+'后释放'));
    tile.setAttribute('aria-label',tile.title);
    map.push(tile);
    if(!t||t.mode==='friend')continue;
    const row=seatRow('table',['P'+two(i),modes[t.mode],t.shots,t.mode==='local'?2:1,timerCell(t.age,true),
      span(t.quiet),span(t.seen),t.busy?'处理中':span(t.remaining)]);
    if(group==='due')row.lastChild.className='warn';
    rows.push(row);
  }
  $('map').replaceChildren(...map);$('rows').replaceChildren(...rows);
  visible('table',!!rows.length);visible('empty',!rows.length);
  const practice=main.filter(t=>t.mode==='practice').length;
  text('modes','练习 '+practice+' · 对战 '+(main.length-practice));
  const events=[d,...(d.friend?[d.friend]:[])].flatMap((s,i)=>s.events.map(evt=>({
    stamp:s.updated-evt.ago,title:(i?'联机 ':'个人 ')+(evt.slot?two(evt.slot)+' · ':'')+
      (i&&evt.kind==='expired'?'房间释放':kind[evt.kind])})));
  $('history').replaceChildren(...events.sort((a,b)=>b.stamp-a.stamp).slice(0,24).map(evt=>{
    const li=document.createElement('li');
    li.append(cell('span',evt.title),cell('time',at(evt.stamp)));return li;
  }));
  visible('none',!events.length);
  text('counts','个人桌累计开桌 '+c.opened+' · 恢复 '+c.resumed+' · 满桌 '+c.full+
    (d.friend?'  /  联机累计开房 '+d.friend.counts.opened+' · 已释放 '+d.friend.counts.expired:''));
  text('uptime','个人服务运行 '+span(d.uptime)+(d.friend?' · 联机服务运行 '+span(d.friend.uptime):''));
  text('status',at(d.updated)+' 更新');$('status').className='live';
  trends.update();
  playerAnalytics.tick();
}
let timer,serial=0,polling=true,logged=false;
function conceal(){
  showQueue(null);
  trends.reset();playerAnalytics.clear();ticking=[];
  visible('report',false);
  for(const id of ['map','rows','history','friendRows','friendMap'])$(id).replaceChildren();
  for(const id of ['free','used','total','load','cached','released','reasons','counts','uptime','modes','policy','playingNow','watchNow','watchRooms','allSeats','fUsed','fLoad','friendEmpty'])text(id,'');
  $('status').className='';
}
function state(message=''){
  visible('entry',!polling);visible('out',logged);visible('retry',polling);
  text('notice',message);visible('notice',!!message);
  if(!polling||message){conceal();text('status',message?'暂停显示':'请登录')}
}
async function request(path,body){
  const control=new AbortController(),timeout=setTimeout(()=>control.abort(),8500);
  try{
    const options={cache:'no-store',credentials:'same-origin',mode:'same-origin',redirect:'error',signal:control.signal};
    if(body)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const res=await fetch('/monitor/'+path,options);
    return {status:res.status,data:res.ok?await res.json():null};
  }finally{clearTimeout(timeout)}
}
async function refresh(){
  clearTimeout(timer);
  if(!polling||document.hidden)return;
  const id=++serial;
  $('retry').disabled=true;
  try{
    const {status,data}=await request('data');
    if(id!==serial)return;
    if(status===401){
      text('error',logged?'登录已失效，请重新输入口令。':'');
      logged=polling=false;state();return;
    }
    if(status===503){logged=true;state('暂时没有有效快照，无法判断桌况。每 5 秒自动重试。');return}
    if(status!==200)throw Error();
    logged=true;state();render(data);
  }catch{
    if(id===serial)state('连接中断，无法确认当前桌况。每 5 秒自动重试。');
  }finally{
    if(id===serial){
      $('retry').disabled=false;
      if(polling&&!document.hidden)timer=setTimeout(refresh,5000);
    }
  }
}
function mask(){
  $('code').type='password';text('show','显示');
}
$('show').onclick=()=>{
  if($('code').type==='password'){$('code').type='text';text('show','隐藏')}else mask();
};
$('login').onsubmit=async e=>{
  e.preventDefault();
  if($('submit').disabled)return;
  $('submit').disabled=true;mask();text('error','');text('submit','正在验证…');
  try{
    const {status}=await request('login',{code:$('code').value,remember:$('remember').checked});
    $('code').value='';
    if(status!==200){
      text('error',status===429?'尝试次数过多，请稍后再试。':status===401?'口令有误，请重新输入。':'暂时无法登录，请稍后再试。');
      return;
    }
    logged=polling=true;state();text('status','正在连接');await refresh();
  }catch{text('error','连接失败，请检查网络后重试。')}
  finally{$('submit').disabled=false;text('submit','进入监控')}
};
$('out').onclick=async()=>{
  ++serial;clearTimeout(timer);polling=false;conceal();$('out').disabled=true;text('status','正在退出');
  try{
    const {status}=await request('logout',{});
    if(status!==200)throw Error();
    logged=false;state();text('error','');$('remember').checked=false;mask();
  }catch{
    text('notice','无法确认退出，请恢复网络后再次退出。');visible('notice',true);text('status','退出未完成');visible('retry',false);
  }finally{$('out').disabled=false}
};
$('retry').onclick=refresh;
function pause(){clearTimeout(timer);++serial;mask();conceal();if(polling)text('status','正在连接')}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();else refresh()});
window.addEventListener('pagehide',pause);
window.addEventListener('pageshow',e=>{if(e.persisted)refresh()});
// The dataset contains aggregate numbers only. Dates are UTC+8 day numbers.
const trends=(()=>{
 const dayName=n=>new Date(n*86400000).toISOString().slice(0,10);
 const short=n=>dayName(n).slice(5).replace('-','/');
 const quarter=i=>two(Math.floor(i/4))+':'+two(i%4*15);
 const duration=s=>s==null?'—':span(Math.round(s));
 const round=n=>n===0?'0':n<.01?'<0.01':String(+n.toFixed(2));
 const first=()=>({count:0,sum:0,max:0,when:0});
 const accumulate=(obj,n,sum,peak,stamp,estimatedQ=null)=>{
   if(!obj.count||peak>obj.max){obj.max=peak;obj.when=stamp;obj.peakQ=estimatedQ}
   if(estimatedQ!=null)obj.estimated=true;
   obj.count+=n;obj.sum+=sum;
 };
 const meanLabel=v=>v.count?(v.estimated?'约 ':'')+round(v.sum/v.count):'—';
 const peakLabel=v=>v.count?(v.peakQ!=null?'约 ':'')+v.max:'—';
 const peakTime=v=>!v.max?'—':v.peakQ==null?at(v.when):quarter(v.peakQ)+'–'+quarter(v.peakQ+1);
 let enabled=false,requestID=0,lastRead=0,snap=null,selected=null,dates=[],days=new Map(),point=null,focusDay=true;
 const has=el=>!$(el).hidden;
 const step=()=>Number($('resolution').value);
 const period=()=>Number($('window').value);
 const hourOf=t=>Math.floor((t+28800)%86400/900);
 const maxDay=()=>Math.floor((snap.at+28800)/86400);
 const dayList=()=>dates.filter(d=>d>maxDay()-period());
 let dataset=null,isFriend=false,inPlayers=false,heatChoice=null,gridPeriod=0;
 let showOriginal=false;
 const estimateBar=cell('div','','row historyTop');
 const estimateNote=cell('span','','sub');
 const switchBox=cell('div','','range'),switchData=cell('button','查看原始值');
 switchData.id='switchEstimates';
 switchData.type='button';
 switchData.onclick=()=>{showOriginal=!showOriginal;if(snap)ingest(snap)};
 switchBox.append(switchData);estimateBar.append(estimateNote,switchBox);
 estimateBar.hidden=true;
 $('analysis').prepend(estimateBar);
 const mark=v=>v?.projected?'约 ':'';
 function clearSeries(){
   snap=null;days.clear();dates=[];point=null;
   gridPeriod=0;heatChoice=null;
   for(const id of ['heat','heatPoint','heatTop','healthSummary','healthBody'])$(id).replaceChildren();
   $('health').open=false;
   estimateBar.hidden=true;estimateNote.textContent='';
   visible('analysis',false);
   for(const key of ['dayPick','daily','byHour','byDay','roundRows'])$(key).replaceChildren();
   for(const key of ['average','mean','hits','people','hours','denied','peak','when','point','dayInfo','coverage',
       'starts','abandoned','finishes','gameTime','topTables','topPlayers','topWatch','meanWatch'])text(key,'');
 }
 function setPool(friends){
   if(friends!==isFriend)heatChoice=null;
   isFriend=friends;point=null;
   const data=friends?dataset?.friend:dataset;
   visible('pools',!!dataset&&Object.hasOwn(dataset,'friend'));
   $('primaryBtn').setAttribute('aria-pressed',String(!friends));
   $('friendBtn').setAttribute('aria-pressed',String(friends));
   const extra=friends||(!dataset?.friend&&!!data?.audience?.length&&!Object.hasOwn(data,'friend'));
   for(const k of ['frameRecord','matchStats','hourKind'])visible(k,extra);
   visible('hourTitle',!extra);
   const choices={users:'玩家数',meanTime:'人均时长',high:'在线峰值',meanOnline:'平均在线'};
   if(extra)Object.assign(choices,{games:'完成对局',gameTime:'每局时长',viewers:'观战峰值',players:'在赛选手峰值'});
   else $('hourKind').value='active';
   const cur=$('trend').value;
   $('trend').replaceChildren(...Object.entries(choices).map(([key,value])=>{
     const o=cell('option',value);o.value=key;return o;
   }));
   $('trend').value=choices[cur]?cur:'users';
   if(!data?.days?.length){
     clearSeries();status('联机统计暂不可用，等待新的采样。',true);return;
   }
   visible('analysis',true);ingest(data);
 }
 $('primaryBtn').onclick=()=>setPool(false);
 $('friendBtn').onclick=()=>setPool(true);
 $('hourKind').onchange=()=>{point=null;if(snap)drawHour()};
 function ingest(data){
   snap=data;days.clear();gridPeriod=0;
   for(const [date,rawUsers,rawSeconds,rawHits,denied,from,to] of data.days){
     const estimate=data.estimates?.[date],projected=!!estimate&&!showOriginal;
     const [users,seconds,hits]=projected?estimate.values:[rawUsers,rawSeconds,rawHits];
     days.set(date,{...first(),date,users,seconds,hits,estimate,projected,denied,from,to,meanTime:users?seconds/users:null,slots:[],
       rawUsers,rawHits,rawSeconds,rawPeak:0,
       tables:{...first(),slots:[]},players:{...first(),slots:[]},viewers:{...first(),slots:[]},
       started:0,completed:0,abandoned:0,elapsed:0,gameTime:null});
   }
   for(const [d,q,n,sum,peak,stamp] of data.slots){
     const item=days.get(d);
     if(!item)continue;
     const adjusted=item.projected&&item.estimate.online?.[q];
     item.rawPeak=Math.max(item.rawPeak,peak);
     const values=adjusted?[n,...adjusted,0,q]:[n,sum,peak,stamp,null];
     item.slots.push([q,...values]);accumulate(item,...values);
   }
   for(const [d,started,completed,elapsed,abandoned] of data.frames||[]){
     const item=days.get(d);
     if(item)Object.assign(item,{started,completed,elapsed,abandoned,gameTime:completed?elapsed/completed:null});
   }
   for(const [d,q,n,ts,tp,ps,pp,vs,vp] of data.audience||[]){
     const item=days.get(d);
     if(!item)continue;
     for(const [key,total,peak] of [['tables',ts,tp],['players',ps,pp],['viewers',vs,vp]]){
       const group=item[key];group.slots.push([q,n,total,peak,0]);
       accumulate(group,n,total,peak,0);
     }
   }
   dates=Array.from(days.keys()).sort((a,b)=>a-b);
   if(focusDay||!days.has(selected))selected=maxDay();
   if(!days.has(selected))selected=dates[dates.length-1];
   if(selected<=maxDay()-period())$('window').value='90';
   const items=dates.slice().reverse().map(n=>{const o=cell('option',dayName(n)+(days.get(n).projected?' · 估算':''));o.value=n;return o});
   $('dayPick').replaceChildren(...items);
   draw();
 }
 function status(msg,problem=false){text('historyState',msg);$('historyState').classList.toggle('problem',problem)}
 async function sync(force=false){
   if(!enabled||!logged||!polling||document.hidden||(!force&&Date.now()-lastRead<29000))return;
   lastRead=Date.now();const id=++requestID;
   try{
     const r=await request('history');
     if(id!==requestID||!logged)return;
     if(r.status===401){logged=polling=false;state();return}
     if(r.status!==200||!r.data.days.length)throw Error();
     dataset=r.data;setPool(isFriend&&Object.hasOwn(dataset,'friend'));
   }catch{
     if(id!==requestID)return;
     status(snap?'统计更新中断，以下为 '+at(snap.at)+' 的历史快照。':'暂未收到统计数据。采集启动后自动更新。',true);
   }
 }
 function reset(){
   requestID++;dataset=null;lastRead=0;showOriginal=false;clearSeries();
   visible('archive',false);visible('monitorTabs',false);visible('pools',false);visible('playerView',false);
   status('正在读取统计…');
 }
 function view(history,players=false){
   enabled=history;inPlayers=players;
   const live=!history&&!players;
   visible('monitorTabs',true);visible('archive',history);visible('report',live);visible('playerView',players);
   $('liveBtn').setAttribute('aria-pressed',String(live));$('histBtn').setAttribute('aria-pressed',String(history));
   $('playerBtn').setAttribute('aria-pressed',String(players));
   visible('livePlayers',!players&&!!$('livePlayers').childElementCount);
   if(enabled)sync();
 }
 function chart(id,vals,labels,chosen,choose,yFormat,curve=false){
   const box=$(id),w=Math.max(234,box.clientWidth),h=box.clientHeight||170;
   const create=(tag,attrs,content)=>{
     const e=document.createElementNS('http://www.w3.org/2000/svg',tag);
     for(const [key,v] of Object.entries(attrs))e.setAttribute(key,v);
     if(content!=null)e.textContent=content;return e;
   };
   const g=create('svg',{viewBox:'0 0 '+w+' '+h,'aria-hidden':'true'});
   const add=(tag,attrs,value)=>g.append(create(tag,attrs,value));
   const actualMax=Math.max(1,...vals.map(v=>v?.top??v?.y??0));
   const unit=actualMax<=4?1:Math.ceil(actualMax/4);
   const max=unit*4,start=36,bottom=h-24,top=14,width=w-start-8,col=width/vals.length;
   const y=v=>bottom-(bottom-top)*v/max;
   const stride=Math.max(1,Math.ceil(vals.length/Math.max(4,Math.floor(width/48))));
   for(let j=0;j<=4;j++){
     const yy=y(j*unit);
     add('line',{x1:start,y1:yy,x2:w-8,y2:yy,stroke:'#dfe6dd','stroke-dasharray':j?'3 3':'0'});
     add('text',{x:start-6,y:yy+4,'text-anchor':'end'},yFormat(j*unit));
   }
   let last=null;
   vals.forEach((v,i)=>{
     const x=start+i*col,m=x+col/2,bar=Math.max(1,Math.min(36,col*.64));
     if(i===chosen||!v)add('rect',{x,y:top,width:Math.max(1,col-.7),height:bottom-top,fill:i===chosen?'#d9eadc':'#ebece6',opacity:i===chosen?1:.6});
     if(v&&curve){
       if(last)add('line',{x1:last.x,y1:last.y,x2:m,y2:y(v.y),stroke:'#196d50','stroke-width':2});
       if(i===chosen||col>12)add('circle',{cx:m,cy:y(v.y),r:i===chosen?4:2.5,fill:i===chosen?'#b37a26':'#196d50'});
       last={x:m,y:y(v.y)};
     }else if(v){
       const rectH=Math.max(1.5,bottom-y(v.y));
       add('rect',{x:m-bar/2,y:bottom-rectH,width:bar,height:rectH,rx:Math.min(3,bar/4,rectH/2),fill:v.estimated?(i===chosen?'#89551b':'#bd8639'):(i===chosen?'#08503c':'#278063')});
       if(v.top!=null){
         if(last)add('line',{x1:last.x,y1:last.y,x2:m,y2:y(v.top),stroke:'#bb8027','stroke-width':1.4});
         add('circle',{cx:m,cy:y(v.top),r:Math.min(3.4,.35*col),fill:'#b37a26'});
         last={x:m,y:y(v.top)};
       }else if(vals.length===7&&col>=34)add('text',{x:m,y:y(v.y)-5,'text-anchor':'middle'},yFormat(v.y));
     }else last=null;
     if(i%stride===0&&m<w-13)add('text',{x:m,y:h-5,'text-anchor':'middle'},labels[i]);
   });
   box.replaceChildren(g);
   const hit=e=>{
     const r=box.getBoundingClientRect(),i=Math.floor(((e.clientX-r.left)*w/r.width-start)/col);
     if(i>=0&&i<vals.length&&chosen!==i)choose(i);
   };
   box.onclick=hit;
   if(id==='byHour')box.onpointermove=e=>{if(e.pointerType==='mouse')hit(e)};
   box.onkeydown=e=>{
     if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
       e.preventDefault();choose(Math.min(vals.length-1,Math.max(0,chosen+(e.key==='ArrowLeft'?-1:1))));
     }
   };
 }
 function drawHealth(){
   // Always check original observations, including when estimates are displayed.
   const cap=isFriend?seats.friend:seats.primary,issues=[];
   const start=Math.max(dates[0],maxDay()-period()+1);
   let adjusted=0;
   for(let d=start;d<=maxDay();d++){
     const v=days.get(d),notes=[];
     if(!v){issues.push([d,['整日没有采样']]);continue}
     if(v.estimate)adjusted++;
     const {rawUsers:n,rawSeconds:s,rawPeak:p,rawHits:h}=v;
     if(p>n)notes.push('在线峰值 '+p+' 超过当日玩家 '+n+' 人');
     if(cap&&p>cap)notes.push('峰值 '+p+' 超过当前 '+cap+' 个座位');
     if(n>h)notes.push('玩家数超过击球数');
     if(n>=20){
       const baseline=[];
       for(let i=d-7;i<d;i++){
         const r=days.get(i);
         if(r&&!r.estimate&&r.rawUsers>=20&&r.rawSeconds/r.rawUsers>=10)baseline.push(r.rawSeconds/r.rawUsers);
       }
       if(s/n<10)notes.push('人均仅 '+round(s/n)+' 秒');
       else if(baseline.length>=3&&s/n<median(baseline)*.2)notes.push('人均时长低于近 7 天中位数的 20%');
       if(h>=n&&h/n<1.25)notes.push('人均仅 '+round(h/n)+' 杆');
     }
     const present=new Set(v.slots.map(row=>row[0]));
     const firstQ=d===dates[0]?hourOf(v.from):0;
     // The current 15-minute interval can still be awaiting its first sample.
     const endQ=d===maxDay()?hourOf(snap.at):96;
     let missing=0,firstGap;
     for(let q=firstQ;q<endQ;q++)if(!present.has(q)){firstGap??=q;missing++}
     if(missing)notes.push('缺 '+missing+' 个时段，首处 '+quarter(firstGap));
     if(notes.length)issues.push([d,notes]);
   }
   $('health').classList.toggle('flagged',!!issues.length);
   text('healthSummary','数据检查 · 近 '+period()+' 天 · '+(issues.length?issues.length+' 天需核对':'未发现异常')+
     (adjusted?' · '+adjusted+' 天有估算':''));
   $('healthBody').replaceChildren(...issues.reverse().map(([d,notes])=>{
     const row=cell('div',''),v=days.get(d);
     const label=cell(v?'button':'span',short(d)+(v?.estimate?' · 有估算':''));
     if(v)label.onclick=()=>{select(d);$('archive').scrollIntoView({block:'start'})};
     row.append(label,cell('span',notes.join(' · ')));return row;
   }));
 }
 function drawHeat(){
   const names=Array.from('一二三四五六日'),grid=$('heat');
   const bins=Array.from({length:168},first),buttons=[];
   for(const d of dayList()){
     const start=((d+3)%7)*24; // Jan 1, 1970 was a Thursday.
     for(const [q,n,sum,peak,stamp,est] of days.get(d).slots)
       accumulate(bins[start+Math.floor(q/4)],n,sum,peak,stamp,est);
   }
   let best=null,max=-1;
   bins.forEach((bin,i)=>{
     if(bin.count&&bin.sum/bin.count>max){max=bin.sum/bin.count;best=i}
   });
   const label=i=>'周'+names[Math.floor(i/24)]+' '+two(i%24)+':00–'+two(i%24+1)+':00';
   const describe=i=>label(i)+' · '+(bins[i].count?'平均 '+meanLabel(bins[i])+' 人':'无采样');
   text('heatTop',best==null?'暂无在线采样':max>0?'最活跃时段　'+describe(best):'已采样时段均为 0 人');
   const hasFocus=grid.contains(document.activeElement);
   const header=cell('span','');
   const headers=Array.from({length:24},(_,i)=>cell('span',two(i),'hmHour'));
   const rows=names.map(v=>cell('span','周'+v,'hmDay'));
   function choose(i,focus=false){
     const prev=buttons[heatChoice];
     if(prev){prev.tabIndex=-1;prev.setAttribute('aria-pressed','false')}
     heatChoice=i;
     buttons[i].tabIndex=0;buttons[i].setAttribute('aria-pressed','true');
     if(focus)buttons[i].focus();
     text('heatPoint',describe(i)+(bins[i].count?' · '+bins[i].count+' 次采样':''));
   }
   const parts=[header,...headers];
   bins.forEach((v,i)=>{
     if(i%24===0)parts.push(rows[i/24]);
     const level=!v.count?'empty':!v.sum?0:Math.min(4,Math.ceil(4*v.sum/v.count/max));
     const b=cell('button','','hm'+level+(v.estimated?' projected':''));
     b.title=describe(i)+(v.estimated?'（含估算）':'');b.setAttribute('aria-label',b.title);
     b.tabIndex=-1;b.onclick=()=>choose(i);
     b.onkeydown=e=>{
       const portrait=matchMedia('(max-width:780px)').matches;
       const [dx,dy]=portrait?[24,1]:[1,24];
       const delta={ArrowLeft:-dx,ArrowRight:dx,ArrowDown:dy,ArrowUp:-dy}[e.key];
       if(!delta)return;
       e.preventDefault();
       if(i+delta>=0&&i+delta<168&&(Math.abs(delta)!==1||Math.floor(i/24)===Math.floor((i+delta)/24)))choose(i+delta,true);
     };
     buttons.push(b);parts.push(b);
   });
   grid.replaceChildren(...parts);choose(heatChoice??best??0,hasFocus);
 }
 function drawHour(){
   const item=days.get(selected),size=step(),metric=$('hourKind').value;
   if(!item)return;
   const data=metric==='active'?item:item[metric];
   text('avgLegend',({active:'平均在线',tables:'平均桌数',viewers:'平均观战',players:'平均在赛'})[metric]);
   const slots=Array.from({length:96/size},first);
   for(const [q,...values] of data.slots)accumulate(slots[Math.floor(q/size)],...values);
   if(point==null){
     const peak=slots.findIndex(v=>v.count&&v.max===data.max);
     point=data.max&&peak>=0?peak:Math.floor(hourOf(item.to)/size);
   }
   point=Math.min(slots.length-1,Math.max(0,point));
   chart('byHour',slots.map(v=>v.count?{y:v.sum/v.count,top:v.max,estimated:v.estimated}:null),
     slots.map((_,i)=>quarter(i*size).slice(0,2)+'时'),point,i=>{point=i;drawHour()},String);
   const v=slots[point],a=quarter(size*point),b=quarter(size*(point+1));
   text('point',a+'–'+b+' · '+(v.count?'均值 '+meanLabel(v)+' · 峰值 '+peakLabel(v):'未采样'));
   $('prevQ').disabled=point===0;$('nextQ').disabled=point===slots.length-1;
 }
 function select(d){
   if(!days.has(d))return;
   if(d<=maxDay()-period())$('window').value='90';
   selected=d;focusDay=d===maxDay();point=null;draw();
 }
 function drawDay(){
   const seq=Array.from({length:period()},(_,i)=>maxDay()-period()+1+i),metric=$('trend').value;
   const minutes=['meanTime','gameTime'].includes(metric);
   const fmt=minutes?n=>String(+n.toFixed(1)):metric==='meanOnline'?round:String;
   const vals=seq.map(d=>{
     const v=days.get(d);if(!v||!v.count)return null;
     if(minutes)return v[metric]==null?null:{y:v[metric]/60,estimated:metric==='meanTime'&&v.projected};
     if(metric==='games')return v.tables.count?{y:v.completed}:null;
     if(metric==='players'||metric==='viewers')return v[metric].count?{y:v[metric].max}:null;
     if(metric==='meanOnline')return {y:v.sum/v.count,estimated:v.estimated};
     if(metric==='high')return {y:v.max,estimated:v.peakQ!=null};
     return {y:v.users,estimated:v.projected};
   });
   chart('byDay',vals,seq.map(short),seq.indexOf(selected),i=>select(seq[i]),fmt);
   const u=days.get(selected),index=dayList().indexOf(selected);
   text('compare',(minutes?'单位为分钟':metric==='games'?'单位为局':'单位为人')+
     (vals.some(v=>v?.estimated)?' · 金色为估算':'')+' · 点击柱形切换日期');
   const value=vals[seq.indexOf(selected)];
   text('dayInfo',short(selected)+' · '+$('trend').selectedOptions[0].textContent+(value?.estimated?'（估算）':' ')+
     (!value?'—':minutes?duration(value.y*60):(metric==='meanOnline'?round(value.y):value.y)+(metric==='games'?' 局':' 人')));
   $('prevD').disabled=index<=0;$('nextD').disabled=index<0||index===dayList().length-1;
 }
 function draw(){
   if(!snap||!days.has(selected)||!enabled)return;
   const u=days.get(selected);
   $('dayPick').value=String(selected);$('today').disabled=selected===maxDay();
   status('北京时 '+at(snap.at)+' 更新 · '+(selected===maxDay()?'今日已采集 ':'采集区间 ')+at(u.from)+' – '+at(u.to)+' · 每 30 秒刷新');
   estimateBar.hidden=!dayList().some(d=>days.get(d)?.estimate);
   switchData.textContent=showOriginal?'查看估算值':'查看原始值';
   const cutoff=u.estimate?.until;
   const scope=u.estimate?.hits?'人数、时长与杆数':'人数与时长';
   estimateNote.textContent=showOriginal?'原始记录 · 异常日期存在重复计数或汇总缺失。':
     u.projected?'估算 · '+scope+(cutoff<u.to?'按 '+at(cutoff)+' 前的估算加后续增量。':'根据相邻日期与分时采样推算。')+
       (u.estimated?'金色柱表示含估算的时段，估算峰值按 15 分钟定位。':'在线采样保留原值，可能偏高。'):
     '部分日期含估算值，已在明细中标注。';
   text('people',mark(u)+u.users);text('hits','成功击球 '+(u.estimate?.hits?mark(u):'')+u.hits+' 杆');
   text('average',mark(u)+duration(u.meanTime));text('hours','合计 '+mark(u)+span(u.seconds));
   text('peak',peakLabel(u));text('when',u.max?(u.peakQ==null?'首次峰值 ':'峰值时段 ')+peakTime(u):'暂无在线玩家');
   text('mean',meanLabel(u));text('denied','计算繁忙 '+u.denied+' 次');
   const total=(v,k)=>v[k].count?v[k].max:'—';
   const tally=(v,k)=>v.tables.count?v[k]:'—';
   const timed=(v,time)=>v.tables.count?duration(time):'—';
   text('starts',tally(u,'started'));text('abandoned','中止 '+tally(u,'abandoned')+' 局');
   text('finishes',tally(u,'completed'));text('gameTime','每局平均 '+timed(u,u.gameTime));
   text('topTables',total(u,'tables')+' 桌');text('topPlayers','在赛峰值 '+total(u,'players')+' 人');
   text('topWatch',total(u,'viewers')+' 人');
   text('meanWatch','平均观战 '+(u.viewers.count?round(u.viewers.sum/u.viewers.count):'—')+' 人');
   $('roundRows').replaceChildren(...dayList().reverse().map(d=>{
     const v=days.get(d),a=cell('button',short(d));
     a.onclick=()=>{select(d);$('archive').scrollIntoView({block:'start'})};
     const row=seatRow('rounds',[a,tally(v,'started'),tally(v,'completed'),timed(v,v.gameTime),
       timed(v,v.elapsed),total(v,'tables'),total(v,'players'),total(v,'viewers')]);
     if(selected===d)row.className='chosen';return row;
   }));
   drawHour();drawDay();
   if(gridPeriod!==period()){
     if(gridPeriod)heatChoice=null;
     gridPeriod=period();$('heatDays').value=String(period());
     drawHealth();drawHeat();
   }
   const names=Array.from(document.querySelectorAll('#records th'),n=>n.textContent);
   $('daily').replaceChildren(...dayList().reverse().map(d=>{
     const row=cell('tr','',selected===d?'chosen':''),v=days.get(d),a=cell('button',short(d));
     a.onclick=()=>{select(d);$('archive').scrollIntoView({block:'start'})};
     if(v.estimate)a.textContent+=v.projected?' 估算':' 原始';
     const values=['',mark(v)+v.users,mark(v)+duration(v.meanTime),meanLabel(v),peakLabel(v),peakTime(v),(v.estimate?.hits?mark(v):'')+v.hits,v.denied];
     values.forEach((value,i)=>{const td=cell('td',value);td.dataset.name=names[i];if(!i)td.append(a);row.append(td)});
     return row;
   }));
   text('coverage','自 '+dayName(dates[0])+' 起 · 有样本 '+dayList().length+' 天');
 }
 $('histBtn').onclick=()=>{view(true);draw()};
 $('liveBtn').onclick=()=>view(false);
 $('playerBtn').onclick=()=>{view(false,true);playerAnalytics.draw()};
 $('resolution').onchange=()=>{point=null;drawHour()};
 $('window').onchange=()=>{if(snap)select(selected<=maxDay()-period()?maxDay():selected)};
 $('heatDays').onchange=()=>{$('window').value=$('heatDays').value;$('window').onchange()};
 $('trend').onchange=drawDay;$('dayPick').onchange=()=>select(Number($('dayPick').value));
 $('prevD').onclick=()=>select(dayList()[dayList().indexOf(selected)-1]);
 $('nextD').onclick=()=>select(dayList()[dayList().indexOf(selected)+1]);
 $('prevQ').onclick=()=>{point--;drawHour()};$('nextQ').onclick=()=>{point++;drawHour()};
 $('today').onclick=()=>select(maxDay());
 $('retry').addEventListener('click',()=>{lastRead=0});
 let redraw;
 window.addEventListener('resize',()=>{clearTimeout(redraw);redraw=setTimeout(()=>{
   if(enabled&&has('analysis'))draw();
   if(inPlayers)playerAnalytics.draw();
 },100)});
 return {reset,chart,update:()=>view(enabled,inPlayers)};
})();

function median(values){
  if(!values.length)return null;
  const a=values.slice().sort((x,y)=>x-y),i=Math.floor(a.length/2);
  return (a[i]+a[a.length-1-i])/2;
}

// Account gateways opt in via monitor_link.js. Standalone monitors never poll accounts.
const playerAnalytics=(()=>{
  const dayAt=t=>Math.floor((t+28800)/86400);
  const short=d=>new Date(d*86400000).toISOString().slice(5,10).replace('-','/');
  const colors=['#12664e','#c49342','#527398','#80b7a0','#9a685e','#616988','#c8cfc6'];
  const tierNames=['路过看看','初次上手','斯诺克爱好者','常驻球友','球房常客','重度玩家','百小时传奇'];
  const bounds=[300,1800,7200,36000,108000,360000,Infinity];
  const labels=['不足 5 分','5–30 分','30 分–2 时','2–10 时','10–30 时','30–100 时','100 时以上'];
  let attached=false,revision=0,pending=false,last=-Infinity,snapshot=null,choice=null;
  function enable(){
    attached=true;visible('playerBtn',true);visible('managePlayers',true);
  }
  function clear(message='正在读取账号统计…'){
    revision++;pending=false;last=-Infinity;snapshot=null;choice=null;
    closeDomains();
    visible('livePlayers',false);visible('playerContent',false);
    for(const id of ['livePlayers','domains','tiers','leaders','growthTotal','growthPlot','growthPoint',
      'memberCount','newToday','memberActive','memberPlayed','noPlay','memberMedian'])$(id).replaceChildren();
    $('growthPlot').onclick=$('growthPlot').onkeydown=null;
    $('growthPrev').onclick=$('growthNext').onclick=null;
    text('playerStatus',message);
  }
  function summarize(data){
    const today=dayAt(data.now),domains=new Map(),registrations=new Map(),tiers=bounds.map(()=>0);
    const players=[],active=[];
    for(const u of data.users){
      const suffix=String(u.email).split('@')[1]?.trim().toLowerCase();
      const d=dayAt(u.created);
      registrations.set(d,(registrations.get(d)||0)+1);
      const key=suffix&&/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(suffix)?suffix:'未识别';
      domains.set(key,(domains.get(key)||0)+1);
      if(u.play>0){
        tiers[bounds.findIndex(n=>u.play<n)]++;
        players.push({id:u.id,name:u.name,play:u.play,today:u.today});
      }
      for(const t of u.live){
        const mode=t.mode==='watch'?'观战':modes[t.mode];
        active.push(t.desk+' · '+mode+'　#'+u.id+' '+u.name+'　'+u.email+(t.shots==null?'':'　'+t.shots+' 杆'));
      }
    }
    const total=data.users.length;
    const all=[...domains].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
    const top=all.filter(([name,n])=>n>=5&&name!=='未识别').slice(0,6);
    const rest=total-top.reduce((sum,[,n])=>sum+n,0);
    if(rest)top.push(['其他',rest]);
    return {total,today,top,all,tiers,players,registrations,active,now:data.now};
  }
  function showLive(){
    const list=snapshot.active,link=cell('a','用户管理 →');
    link.href='/monitor/players';
    const head=cell('div','','row');
    head.append(cell('h2','活跃球友 · '+list.length),link);
    const rows=cell('div','','memberRows');
    rows.append(...list.sort().map(v=>cell('p',v)));
    $('livePlayers').replaceChildren(head,rows);
    visible('livePlayers',$('playerView').hidden);
  }
  async function tick(){
    if(!attached||pending||document.hidden||!logged||!polling||performance.now()-last<15000)return;
    const id=++revision;
    pending=true;last=performance.now();
    try{
      const {status,data}=await request('players/data');
      if(id!==revision||document.hidden||!polling)return;
      if(status!==200||!Array.isArray(data.users))throw Error();
      snapshot=summarize(data);showLive();draw();
    }catch{
      if(id===revision){clear('账号统计暂不可用，将自动重试。');last=performance.now()}
    }finally{if(id===revision)pending=false}
  }
  function closeDomains(){
    visible('domainToggle',false);visible('domainDetail',false);
    $('domainToggle').setAttribute('aria-expanded','false');
    $('domainSort').value='asc';text('domainToggle','展开全部');
    $('domainRows').replaceChildren();text('domainSummary','');
  }
  function drawDomains(){
    const open=!$('domainDetail').hidden,list=$('domainRows');
    const {total,all}=snapshot;
    $('domainToggle').setAttribute('aria-expanded',String(open));
    text('domainToggle',open?'收起明细':'展开全部（'+all.length+' 种）');
    if(!open){list.replaceChildren();text('domainSummary','');return}
    const single=all.filter(([,count])=>count===1).length;
    text('domainSummary',all.length+' 种后缀 · '+total+' 个账号 · 仅 1 人使用的后缀有 '+single+' 种');
    const rows=$('domainSort').value==='asc'?
      all.slice().sort((a,b)=>a[1]-b[1]||a[0].localeCompare(b[0])):all;
    const scroll=list.scrollTop;
    list.replaceChildren(...rows.map(([name,count])=>{
      const row=cell('div','','domainGrid'),share=count*100/total;
      const pct=share<.05?'<0.1%':share.toFixed(1)+'%';
      row.append(cell('span',name),cell('b',count),cell('span',pct));
      const bar=cell('i','');bar.style.width=share+'%';row.append(bar);
      return row;
    }));
    list.scrollTop=scroll;
  }
  $('domainToggle').onclick=()=>{
    if(!snapshot)return;
    $('domainDetail').hidden=!$('domainDetail').hidden;
    $('domainRows').scrollTop=0;drawDomains();
    if(!$('domainDetail').hidden)$('domainDetail').scrollIntoView({block:'nearest'});
  };
  $('domainSort').onchange=()=>{if(snapshot){$('domainRows').scrollTop=0;drawDomains()}};
  function domains(){
    const {total,top}=snapshot,box=$('domains');
    if(!total){closeDomains();box.replaceChildren(cell('p','暂无注册账号','blank'));return}
    visible('domainToggle',true);drawDomains();
    const ring=cell('div','','ring'),legend=cell('div','','domainList');
    const center=cell('div','');
    center.append(cell('strong',total),cell('small','个账号'));ring.append(center);
    const stops=[];let offset=0;
    top.forEach(([name,count],i)=>{
      const frac=count*100/total,color=name==='其他'?colors[6]:colors[i];
      stops.push(color+' '+offset+'% '+(offset+frac)+'%');offset+=frac;
      const row=cell('div',''),dot=cell('i',''),label=cell('span',name);
      label.title=name;dot.style.backgroundColor=color;
      row.append(dot,label,cell('b',count),cell('small',frac.toFixed(1)+'%'));legend.append(row);
    });
    ring.style.backgroundImage='conic-gradient('+stops.join(',')+')';box.replaceChildren(ring,legend);
  }
  function growth(){
    if(!snapshot||$('playerView').hidden)return;
    const {today,registrations,total}=snapshot,n=Number($('growthDays').value);
    const seq=Array.from({length:n},(_,i)=>today-n+i+1);
    const added=seq.map(d=>registrations.get(d)||0);
    const delta=added.reduce((a,b)=>a+b,0);
    let running=total-delta;
    const sums=added.map(v=>running+=v);
    const index=choice!=null&&seq.includes(choice)?seq.indexOf(choice):n-1;
    text('growthTotal','期间新增 '+delta+' 人 · 期初 '+(total-delta)+' 人');
    const values=$('growthType').value==='delta'?added:sums;
    trends.chart('growthPlot',values.map(y=>({y})),seq.map(short),index,i=>{choice=seq[i];growth()},String,values===sums);
    text('growthPoint',short(seq[index])+' · 新增 '+added[index]+' · 累计 '+sums[index]);
    $('growthPrev').disabled=!index;$('growthNext').disabled=index===n-1;
    $('growthPrev').onclick=()=>{choice=seq[index-1];growth()};
    $('growthNext').onclick=()=>{choice=seq[index+1];growth()};
  }
  function ranks(){
    if(!snapshot||$('playerView').hidden)return;
    const key=$('rankPeriod').value;
    const list=snapshot.players.filter(p=>p[key]>0).sort((a,b)=>b[key]-a[key]||a.id-b.id).slice(0,10);
    const rows=list.map((p,i)=>{
      const row=cell('div','','leader'),name=cell('span',p.name);name.title=p.name;
      row.append(cell('b',two(i+1)),name,cell('small','#'+p.id),cell('strong',duration(p[key])));
      return row;
    });
    $('leaders').replaceChildren(...(rows.length?rows:[cell('p','暂无有效打球时长','blank')]));
  }
  function draw(){
    if(!snapshot||$('playerView').hidden)return;
    const {today,total,players,tiers,registrations}=snapshot;
    visible('playerContent',true);
    text('playerStatus','北京时间 '+at(snapshot.now)+' · 约 15 秒刷新');
    text('memberCount',total);text('newToday','今日新增 '+(registrations.get(today)||0)+' 人');
    text('memberActive',players.filter(p=>p.today>0).length+' 人');
    text('memberPlayed',players.length+' 人');text('noPlay','暂无时长 '+(total-players.length)+' 人');
    text('memberMedian',players.length?duration(Math.round(median(players.map(p=>p.play)))):'—');
    const max=Math.max(1,...tiers,total-players.length);
    $('tiers').replaceChildren(...[...tiers,total-players.length].map((num,i)=>{
      const row=cell('div','','tier'),bar=cell('div',''),fill=cell('i','');
      fill.style.width=100*num/max+'%';bar.append(fill);
      row.append(cell('span',tierNames[i]||'暂无打球记录'),cell('small',labels[i]||'0 秒'),bar,cell('b',num));
      return row;
    }));
    domains();growth();ranks();
  }
  $('growthType').onchange=growth;
  $('growthDays').onchange=()=>{choice=null;growth()};
  $('rankPeriod').onchange=ranks;
  return {enable,clear,tick,draw};
})();

refresh();
