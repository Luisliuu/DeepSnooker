import {computer,player,matchPrompt,nameOf,nominations} from './game.js';

function node(root,tag,text){
  const e=document.createElement(tag);
  if(text)e.textContent=text;
  root.append(e);
  return e;
}
function choice(root,label,run,primary=false){
  const el=node(root,'button',label);
  el.classList.toggle('primary',primary);
  el.onclick=run;
  return el;
}
function group(root){const row=node(root,'div');row.className='row';return row}

// Coordinates in the diagram are millimetres, viewed from the baulk end.
// The referee receives table coordinates in metres and validates every move.
function placement(root,s,submit){
  node(root,'p','D 区手中球 · 点按绿区选位，或用方向键微调。');
  const ns='http://www.w3.org/2000/svg';
  function shape(tag,props){
    const el=document.createElementNS(ns,tag);
    for(const [k,v] of Object.entries(props))el.setAttribute(k,v);
    return el;
  }
  const diagram=shape('svg',{viewBox:'-335 -36 670 372',role:'group',tabindex:0,'aria-label':'D 区母球选位'});
  diagram.append(shape('path',{d:'M-296.4 0H296.4A296.4 296.4 0 0 1 -296.4 0Z',fill:'#105b39',stroke:'#d8e7d7','stroke-width':2}));
  const colors={cue:'#fffdf3',yellow:'#efc942',green:'#158454',brown:'#895029',blue:'#1d6ac7',pink:'#f48ea8',black:'#111'};
  let marker;
  for(const [id,[x,y]] of Object.entries(s.balls)){
    const ball=shape('circle',{cx:x*1000-889,cy:737-y*1000,r:26.19,fill:colors[id]||'#b91c29',stroke:'#11201b'});
    diagram.append(ball);
    if(id==='cue')marker=ball;
  }
  root.append(diagram);
  let position=s.balls.cue;
  const move=(x,y)=>{
    y=Math.max(0,y);
    const scale=Math.min(1,296.4/Math.max(1,Math.hypot(x,y)));
    x*=scale;y*=scale;
    position=[.889+x/1000,.737-y/1000];
    marker.setAttribute('cx',x);marker.setAttribute('cy',y);
  };
  diagram.onclick=e=>{
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(diagram.getScreenCTM().inverse());
    move(p.x,p.y);
  };
  diagram.onkeydown=e=>{
    const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowDown:[0,1],ArrowUp:[0,-1]}[e.key];
    if(!d)return;
    e.preventDefault();
    move(position[0]*1000-889+d[0]*(e.shiftKey?1:8),737-position[1]*1000+d[1]*(e.shiftKey?1:8));
  };
  choice(group(root),'确认母球位置',()=>submit({decision:'place',position}));
}

export function ruling(root,s,submit,close,paused,friend,control){
  root.replaceChildren();
  node(root,'strong',player(s,0)+'  '+s.scores[0]+'  ∶  '+s.scores[1]+'  '+player(s,1));
  node(root,'p',matchPrompt(s));
  node(root,'p','当前单杆 '+s.break_score+'　最高单杆 '+s.best+'　台面剩余 '+s.remaining+' 分');
  const p=s.pending;
  if(friend){
    const peer={online:'对手在线',away:'对手离线',left:'对手已离开'}[friend.peer];
    const label=friend.viewer?'观战码 '+friend.watch:'房间 '+friend.code;
    node(root,'p',label+'　·　第 '+friend.frame+' 局　·　'+(friend.viewer?'观战 '+friend.viewers+' 人':peer));
    if(friend.seconds)node(root,'p','每杆 '+friend.seconds+' 秒，超时按犯规计分。判罚选择超时将默认自己打。');
    if(friend.viewer){
      const links=group(root);
      choice(links,'返回球桌',close);
      choice(links,'退出观战',()=>control('leave'));
      return;
    }
  }
  if(!s.done&&!paused&&!computer(s)&&(!friend||friend.me===s.turn)){
    if(s.tie_choice){
      const row=group(root);
      for(const i of [0,1])choice(row,player(s,i)+'开球',()=>submit({decision:'choose_break',value:i}));
    }else if(p){
      function review(id,label,value){
        const box=node(node(root,'label',label),'input');
        box.type='checkbox';box.checked=value;
        box.onchange=()=>submit({decision:id,value:box.checked});
      }
      if(!p.count&&p.failed)review('miss','判为无意识救球（Miss）',p.miss);
      if(p.free_review)review('free','判自由球',s.free_ball);
      if(p.count)node(root,'p','再次复位重解将触发判负警告。');
      const row=group(root);
      choice(row,'自己打',()=>submit({decision:'accept'}),true);
      choice(row,'让杆',()=>submit({decision:'play_again'}));
      if(p.miss)choice(row,'复位重解',()=>submit({decision:'replace'}));
    }else{
      if(s.can_claim)choice(group(root),'确认本局获胜',()=>submit({decision:'claim'}));
      if(s.in_hand)placement(root,s,submit);
      if(s.on==='color'||s.free_ball){
        const en=location.pathname.startsWith('/en/');
        const select=node(node(root,'label',s.free_ball?(en?'Free ball (optional)':'自由球（可手动指定）'):'指定彩球'),'select');
        select.add(new Option(s.free_ball?(en?'Auto · first contact':'自动 · 按实际首碰'):'按首碰判断',''));
        for(const k of nominations(s))select.add(new Option(nameOf(k),k));
        select.value=s.nomination||'';
        select.onchange=()=>submit({decision:'nominate',ball:select.value||null});
        if(s.free_ball)node(root,'p',en?
          'Auto uses the first colour hit as the free ball. If you choose a ball, hit it first. It scores the value of the ball on.':
          '默认按首碰认定自由球。手动指定后须先碰指定球。自由球按原目标球分值计分。');
      }
      if(s.touching?.length)node(root,'p','贴球 · '+s.touching.map(nameOf).join('、')+'，请打离。');
    }
  }
  const links=group(root);
  if(friend){
    if(s.done){
      if(friend.peer!=='left'){
        if(friend.peerReady)node(root,'p','对手已邀请你再来一局。');
        const label=friend.ready?'等待对手同意':'再来一局';
        choice(links,label,()=>control('again'),true).disabled=friend.ready;
      }
      choice(links,'退出房间',()=>control('leave'));
    }else{
      choice(links,'返回球桌',close);
      choice(links,'认输',()=>{
        links.replaceChildren();
        choice(links,'取消',close);
        choice(links,'确认认输',()=>control('concede'),true);
      });
      if(friend.watch){
        node(root,'p','观战码　'+friend.watch+'　·　'+friend.viewers+' 人观战').className='watchCode';
        const link=location.origin+'/match#watch='+friend.watch;
        const copy=choice(group(root),'复制观战链接',async()=>{
          try{await navigator.clipboard.writeText(link);copy.textContent='观战链接已复制'}
          catch{
            const input=node(root,'input');
            input.type='text';input.readOnly=true;input.value=link;
            input.setAttribute('aria-label','观战链接');input.select();copy.hidden=true;
          }
        });
      }
    }
    return;
  }
  if(!s.done)choice(links,paused?'继续比赛':'返回球桌',close);
  node(links,'a',s.done?'再来一局':'对战设置').href='/match';
  node(links,'a','返回首页').href='/';
}
