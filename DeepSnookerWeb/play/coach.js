import {tableFit} from './view.js';

const $=id=>document.getElementById(id);
const parts=[
 ['table','球桌画面','轻点目标球瞄准，横拖调方向。按住 W 上下移动鼠标调视高，触屏可竖拖。绕台或回放时拖动会移动镜头。'],
 ['roomHome','首页','点左上角标志回到首页。个人局可从原浏览器继续，离开好友赛不会暂停比赛。'],
 ['mode','全台 / 杆后','切换俯视和三维瞄准。按钮写的是下一种视角。电脑按 V。'],
 ['orbit','绕台观察','拖动画面只移动镜头，点台面换中心。再点杆后回到原瞄准方向。'],
 ['chooseDrill','练习球形','显示当前练习名称。点这里返回大厅换球形，确认替换前可以保留原局。'],
 ['drillScore','杆数与得分','左边累计出杆次数，右边累计练习得分。撤回会一起还原，重开会清零。'],
 ['detail','局势与分差','查看当前轮次、双方分差和台面剩余分。需要对手犯规才能追分时可以尝试做斯诺克。'],
 ['matchScore','比分与回合','两边是总分，亮色箭头指向出杆方。中间是当前单杆，下方显示分差与台面剩余分。'],
 ['shotClock','击球倒计时','最后 10 秒变色。查帮助、回放和处理选位都不会暂停联机时钟。'],
 ['audience','观战人数','当前只看球、不参与击球的人数。观战码和对战房间号分开。'],
 ['music','背景音乐','选择歌单、切换曲目或播放本机音乐。手机也可以从球桌设置进入。'],
 ['help','操作说明','从这里打开控件介绍、按关键词查操作，或在练习桌重看出杆教程。'],
 ['settings','球桌设置','换台呢、球杆和场景，调镜头、击球音量和左手模式。改外观前可以看预览。'],
 ['fullscreen','全屏','扩大球桌显示区域。再点一次或按 F 退出。某些手机浏览器会保留系统栏。'],
 ['face','母球打点盘','点按或拖动打点盘。电脑也可按住 E 移动鼠标，或按数字键选点，5 回中。红点是所选打点，青圈是皮头初触位置。'],
 ['centerTip','打点回中','清除高低杆与侧塞，回到中杆。抬杆角度需要在旁边的角度面板中调整。'],
 ['lift','杆尾仰角','点角度数字，拖杆尾抬高或放低。绿弧表示能通过的范围，点「完成」收起。'],
 ['pivotToggle','加塞方式','选择平移、固定手架或固定后手。刚开始用平移，改变打点时能保持原杆向。'],
 ['curve','力度曲线','点一下在线性和轻推之间切换。轻推档让小力度更容易控制。切换不会立刻击球。'],
 ['forecast','预演力度','完整模拟先用 20% 预演。等计算完成，点这个数字采用预演力度，再点「击球」出杆。'],
 ['powerLabel','当前力度','这是实际选取的力度百分比。点刻度、拖动游标或滚动力度尺可以更改。'],
 ['power','力度尺 · 点按预设','点普通刻度只设力度，越靠下越重。完整模拟会更新球路。看好线路，再点「击球」。'],
 ['routeMap','俯视小图','完整模拟下从上方看走位和停点。可以在球桌设置中关闭。'],
 ['grip','游标 · 松手出杆','未预设时从顶端按住往下拉，松手直接打。推回顶部或横移取消。已有预设时拖游标只改力度。'],
 ['strike','击球','确认方向、打点和预设力度后点一次。提交后等球停稳，练习中可以撤回。'],
 ['cancel','清空力度','取消预设，游标复位。现在可以回拉出杆，也能重新摆球。'],
 ['arrange','手动摆球','清空预设后打开俯视编辑器，拖球或添加球。「应用球形」会清分并替换起始球形。'],
 ['manage','球局与判罚','查看当前应击球、D 区选位、指定彩球、处理犯规或查看结果。观战时从这里退出。'],
 ['pauseGame','暂停','暂停个人对战并查看局面。在线比赛不会提供这个暂停按钮。'],
 ['resolve','比赛决定','查看待处理的判罚、选择争黑开球方或确认比赛结果。'],
 ['undo','撤回上一杆','只在练习中可用。球停稳后清除预设力度，再点这里回到出杆前。'],
 ['reset','重新开始','恢复本次练习的初始球形并清空得分。应用过手动摆球时，回到自定义的起始球位。'],
 ['fine','方向微调','左右拖底部短刻度，或按两端箭头微调方向。按住箭头可连续移动。'],
 ['aid','瞄准辅助','完整模拟看走位，简易扩散看分离方向，零辅助靠自己瞄准。好友局由房主统一设置。'],
 ['replay','上一杆回放','球停后点这里，可暂停、慢放、换机位。「退出回放」不会改变实际球位。'],
 ['homeView','全景','把观察中心移回整张球台。'],
 ['cornerView','角袋','重复点按，在四个角袋之间切换。'],
 ['middleView','中袋','依次近看两侧中袋的袋角。'],
 ['stickView','看杆','切换后把与整杆特写，检查当前球杆的拼接和外观。'],
 ['returnAim','返回杆后','结束观察，保留瞄准、杆法和预设力度。'],
 ['zoom','镜头远近','用加减号、滚轮或双指张合改变观察距离。'],
 ['seek','回放时间轴','拖动查看某一瞬间。短线标记碰撞，金点标记落袋。'],
 ['playPause','播放与暂停','点按或按空格暂停和继续，适合观察母球首碰后的旋转。'],
 ['restart','从头回放','重新播放上一杆，不会重置球局。'],
 ['nextEvent','下一事件','跳到下一次碰撞或进袋，方便逐次看球路。'],
 ['speed','播放速度','0.25× 和 0.5× 慢放，1× 正常，1.5× 加速。'],
 ['cameraPreset','回放机位','选择杆后、跟随、首碰、袋口、全景或自由镜头。也可以指定跟随某颗球。'],
 ['pinView','保存机位','记录本杆的镜头角度，稍后从机位列表调回。选中收藏后可删除。'],
 ['leave','退出回放','回到实际球局和回放前的视角。回放不会撤销已经提交的击球。']
];

function position(card,rect,others=[]){
  const pad=9,w=innerWidth,h=innerHeight;
  const {width,height}=card.getBoundingClientRect();
  const x=(w-width)/2,top=Math.min(h-height-pad,Math.max(pad,h<520?45:90));
  const bottom=Math.max(pad,h-height-(h<520?55:112));
  const xs=[x,...[116,72,pad].filter(v=>v<x).flatMap(v=>[v,w-width-v])];
  const ys=[top,bottom,(h-height)/2];
  const options=ys.flatMap(y=>xs.map(a=>[a,y]));
  const area=([a,b],box,m)=>Math.max(0,Math.min(a+width,box.right+m)-Math.max(a,box.left-m))*
    Math.max(0,Math.min(b+height,box.bottom+m)-Math.max(b,box.top-m));
  const cost=opt=>1000*area(opt,rect,7)+others.reduce((n,r)=>n+area(opt,r,3),0);
  const [left,y]=options.reduce((best,point)=>cost(point)<cost(best)?point:best);
  card.style.left=left+'px';card.style.top=y+'px';
}

function mapControls(){
  const panel=$('panel'),host=$('atlas');
  $('how').hidden=true;host.hidden=false;
  host.innerHTML='<div class="regions"></div><div class="lessonCard"><div><small></small><strong></strong><button data-end>退出</button></div><p aria-live="polite"></p><footer><button data-prev>上一项</button><button data-next>下一项</button></footer></div>';
  const card=host.lastElementChild,regions=host.firstElementChild;
  let active=0,items=[];
  function show(i){
    if(!items.length)return panel.close();
    active=(i+items.length)%items.length;
    const [id,title,desc]=items[active];
    for(const b of regions.children)b.setAttribute('aria-pressed',String(b.dataset.part===id));
    card.querySelector('small').textContent=(active+1)+' / '+items.length;
    card.querySelector('strong').textContent=title;
    card.querySelector('p').textContent=desc+(id==='power'&&!$('previous').hidden?' 尺边短线是上一杆的行程。':'');
    card.querySelector('[data-next]').textContent=active===items.length-1?'完成':'下一项';
    position(card,regions.children[active].getBoundingClientRect(),
      Array.from(regions.children,b=>b.getBoundingClientRect()));
  }
  function layout(){
    const selected=items[active]?.[0];
    regions.replaceChildren();
    items=parts.filter(([id])=>{
      const el=$(id),r=el.getBoundingClientRect();
      return r.width>3&&r.height>3&&getComputedStyle(el).visibility==='visible'&&r.bottom>0&&r.top<innerHeight;
    });
    items.forEach(([id,title],i)=>{
      const b=document.createElement('button'),r=$(id).getBoundingClientRect();
      b.type='button';b.dataset.part=id;b.setAttribute('aria-label',title);b.title=title;
      Object.assign(b.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
      if(id==='table'){
        Object.assign(b.style,{left:r.left+r.width/2-32+'px',top:r.top+r.height*.62-18+'px',width:'64px',height:'36px'});
        b.textContent='台面';
      }
      b.onclick=()=>show(i);regions.append(b);
    });
    show(Math.max(0,items.findIndex(([id])=>id===selected)));
  }
  const close=()=>panel.close();
  card.querySelector('[data-end]').onclick=close;
  card.querySelector('[data-prev]').onclick=()=>show(active-1);
  card.querySelector('[data-next]').onclick=()=>active===items.length-1?close():show(active+1);
  const tip=document.createElement('span');tip.className='inspectLabel';tip.textContent='点选金色框查看用途 · 不会执行操作';
  card.append(tip);
  panel.classList.add('mapping');panel.scrollTop=0;
  layout();card.querySelector('[data-end]').focus({preventScroll:true});
  const observer=new ResizeObserver(layout);
  observer.observe(document.body);
  panel.addEventListener('close',()=>{
    observer.disconnect();host.hidden=true;host.replaceChildren();panel.classList.remove('mapping');
  },{once:true});
}

// The two projections use the same overhead fit, including the portrait turn.
function pointBox(p){
  const r=$('table').getBoundingClientRect(),{scale,vertical}=tableFit(r.width,r.height);
  const [u,v]=SnookerBoard.at(p),a=u-SnookerBoard.AW/2,b=SnookerBoard.AH/2-v;
  const x=r.left+r.width/2+scale*(vertical?b:a),y=r.top+r.height/2+scale*(vertical?-a:b);
  const size=Math.max(32,scale*SnookerBoard.R*2+14);
  return new DOMRect(x-size/2,y-size/2,size,size);
}

export function tableCoach(read){
  const root=document.createElement('aside');
  root.id='coach';root.hidden=true;root.setAttribute('aria-label','跟练提示');
  root.innerHTML='<div class="spotlight"></div><div class="lessonCard"><div><small></small><strong></strong><button data-end>退出</button></div><p aria-live="polite"></p><footer><button data-map>认识球桌</button><button data-next>跳过这步</button></footer></div>';
  document.body.append(root);
  const card=root.lastElementChild,ring=root.firstElementChild,panel=$('panel');
  const path=['view','adjust','target','preset','clear','choose','fire','review','undo','cancelPull','pull','finish'];
  const spin=['tip','centre','openLift','raise','auto','done','graduate'];
  const look=['rear','orbit','cornerView','middleView','stickView','returnAim','seen'];
  for(const id of ['cornerView','middleView','stickView']){
    $(id).addEventListener('click',()=>{if(steps[index]===id&&read().walk)next()});
  }
  let steps=path,index=-1,initial,frame=0,request=false,wasPull=false,pulled=false;
  const close=()=>{index=-1;root.hidden=true;cancelAnimationFrame(frame);frame=0};
  const next=()=>{if(++index>=steps.length)close();else update()};
  const start=mode=>{
    const s=read();
    if(!s.practice||s.busy||s.walk)return;
    initial=s;steps=mode==='tip'?spin:mode==='view'?look:path;
    index=0;request=wasPull=pulled=false;
    panel.close();update();
  };
  function display(id,title,description,r=null){
    const q=r||$(id).getBoundingClientRect();
    Object.assign(ring.style,{left:(q.left-3)+'px',top:(q.top-3)+'px',width:(q.width+6)+'px',height:(q.height+6)+'px'});
    ring.hidden=!q.width||!q.height;
    ring.classList.toggle('round',id==='target'||id==='face');
    root.hidden=false;root.dataset.step=steps[index];root.dataset.focus=id;
    card.querySelector('small').textContent=(index+1)+' / '+steps.length;
    card.querySelector('strong').textContent=title;
    const t=card.querySelector('p');
    if(t.textContent!==description)t.textContent=description;
    card.querySelector('[data-next]').textContent=index===steps.length-1?'完成':'跳过这步';
    position(card,q);
  }
  function update(){
    if(index<0||frame)return;
    frame=requestAnimationFrame(render);
  }
  function render(){
    frame=0;
    const s=read(),step=steps[index];
    if(index<0)return;
    if(!s.practice||initial.preset!==s.preset){close();return}
    if(panel.open||s.busy||s.walk&&steps!==look||$('arranger').open||document.hidden){root.hidden=true;return}
    if(s.drag){
      if(s.pulling&&['cancelPull','pull'].includes(step)){
        const hint=step==='cancelPull'?
          (s.amount?'保持按住，推回顶部。现在松手会出杆。':'已推回顶部，可以松手。'):
          (s.amount?'松手将直接出杆。想取消就推回顶部。':'继续向下拉到约 20%。');
        display('grip',s.amount?'当前力度 '+s.percent:'已按住游标',hint);
      }
      return;
    }
    if(steps===look){
      if(s.failed){
        index=steps.length-1;
        return display('mode','当前为 2D 全台','本机无法载入三维画面。开启 WebGL 2 和图形加速后再试。2D 下仍可瞄准和击球。');
      }
      if(['cornerView','middleView','stickView'].includes(step)&&!s.walk){
        index=1;return update();
      }
    }
    const moved=s.shots>initial.shots;
    if(steps===path){
      if(s.lift||!$('pivotPanel').hidden)return display(s.lift?'done':'pivotDone','收起面板','点「完成」，继续练习出杆。');
      if(moved&&index<path.indexOf('review'))index=path.indexOf('review');
      if(moved&&['cancelPull','pull'].includes(step)){
        if(step==='pull'&&wasPull){next();return}
        return display('undo','已提交这一杆','点「撤回」后再试。从顶部游标起拉，推回原处再松手可取消。');
      }
      if(s.amount&&['undo','cancelPull','pull'].includes(steps[index])){
        return display('cancel','先清空预设','点 × 让游标回到顶部。有预设时，拖动游标只会调整力度。');
      }
    }
    switch(steps[index]){
      case 'rear':
        if(s.spatial)return next();
        return display('mode','回到杆后','点左上角「杆后」进入三维视角。全台适合看球形，杆后适合观察击球厚薄。');
      case 'orbit':
        if(s.walk)return next();
        if(!s.spatial){index=0;return update()}
        return display('orbit','进入绕台','点「绕台」。此后横拖环绕，竖拖升降，滚轮或双指缩放，不会改变瞄准方向。');
      case 'cornerView':return display(step,'观察角袋','横拖台面试着环绕，再点「角袋」看近景。重复点按可以换一个角袋。');
      case 'middleView':return display(step,'观察中袋','点「中袋」切换到袋口。观察时轻点台面还能改变环绕中心。');
      case 'stickView':return display(step,'看清整支球杆','点「看杆」查看后把，再点一次看整杆。球杆款式可在设置中更换。');
      case 'returnAim':
        if(!s.walk)return next();
        return display('returnAim','返回瞄准','点「返回杆后」。瞄准和预设力度会保留。');
      case 'seen':return display('settings','微调镜头距离','在设置里找到「杆后距离调节」。也可用双指张合或 Shift 加滚轮调远近。');
      case 'view':
        if(!s.spatial)return next();
        return display('mode','先看全台','点左上角「全台」，切到俯视。白球是母球，第一杆要把红球打进底袋。');
      case 'adjust':
        if(initial.angle!==s.angle)return next();
        return display('fine','试着微调方向','点一次底部箭头，或左右拖短刻度。直接横拖台面能更快转向。');
      case 'target':
        if(!s.red||s.guide==='off')return next();
        if(s.spatial)return display('mode','切回俯视','点「全台」，更容易看清要瞄的球。');
        if(request){request=false;return next()}
        return display('target','点红球，重新瞄准','轻点金圈内的红球。开着辅助时，方向会对准球心。',pointBox(s.red));
      case 'preset':{
        if(s.amount)return next();
        const r=$('track').getBoundingClientRect();
        return display('track','点刻度，只预设','点高亮处的普通刻度。松手不会击球。完整模拟会按新力度预览球路。',new DOMRect(r.left+r.width/2-20,r.top+r.height*.32-14,40,28));
      }
      case 'clear':
        if(!s.amount)return next();
        return display('cancel','预览后取消','已预设 '+s.percent+'。'+(s.guide==='full'?'白线是母球，金线是首碰球。':'切到完整模拟可看走位。')+'点 × 清空力度，不会击球。');
      case 'choose':
        if(s.amount)return next();
        if(s.guide==='full'&&!$('forecast').hidden)return display('forecast','采用预演力度','等线路出现，点尺顶的「20%」。它只会设定力度。');
        return display('power','预设一次力度','点普通刻度，靠下更重。先试 20% 左右。');
      case 'fire':
        if(!s.amount){index=path.indexOf('choose');return update()}
        return display('strike','确认后再打','点「击球」，按 '+s.percent+' 出杆。球停稳后再看回放。');
      case 'review':
        if(!moved||$('replay').hidden)return next();
        return display('replay','看上一杆','点「回放」，拖动时间轴或慢放。点「退出回放」后继续。');
      case 'undo':
        if(!moved||$('undo').hidden)return next();
        return display('undo','撤回上一杆','点左下角「撤回」，恢复刚才的球位和分数，再试另一种出杆。');
      case 'cancelPull':
        if(pulled){pulled=false;return next()}
        return display('grip','先练收杆','按住顶端游标下拉一点，保持按住，推回顶部再松手。直接松手会击球。');
      case 'pull':
        return display('grip','回拉，松手直接打','从游标向下拉到约 20%，松手就打。无需再点「击球」。');
      case 'tip':
        if(s.x!==initial.x||s.y!==initial.y)return next();
        return display('face','拖动打点盘','在白色圆盘上轻点或拖动，试一下偏下的位置。上高杆，下低杆，左右加塞。');
      case 'centre':
        if(!s.x&&!s.y)return next();
        return display('centerTip','恢复中杆','点打点盘下方的小准星，把红点移回正中心。');
      case 'openLift':
        if(s.lift)return next();
        return display('lift','打开抬杆面板','点打点盘下的角度数字。它显示的是避开库边和障碍球后的实际仰角。');
      case 'raise':
        if(!s.lift){index=2;return update()}
        if(s.elevation!==initial.elevation)return next();
        return display('angle','试着抬高杆尾','在弧线上拖动杆尾。绿弧是可用范围，白线是设定角度。');
      case 'auto':
        if(!s.lift||s.elevation===1.5)return next();
        return display('neutral','恢复默认仰角','点「自动」。若库边挡杆，系统仍会自动抬高球杆。');
      case 'done':
        if(!s.lift)return next();
        return display('done','收起面板','点「完成」，回到瞄准。');
      case 'graduate':return display('pivotToggle','继续试加塞','点这里可以换加塞方式。先用平移，观察偏离中心后的球路。');
      case 'finish':return display($('help').offsetWidth?'help':'settings','两种出杆方式','点刻度后确认，拉顶部游标后松手。问号和球桌设置中还能跟练打点或查看按钮用途。');
    }
  }
  $('mapTable').onclick=mapControls;
  $('teachStroke').onclick=()=>{request=false;start('stroke')};
  $('teachTip').onclick=()=>start('tip');
  $('teachView').onclick=()=>start('view');
  card.querySelector('[data-end]').onclick=close;
  card.querySelector('[data-next]').onclick=next;
  card.querySelector('[data-map]').onclick=()=>{$('help').click();$('mapTable').click()};
  window.addEventListener('resize',update);
  document.addEventListener('visibilitychange',update);
  document.addEventListener('pointerup',update);
  panel.addEventListener('close',update);
  $('arranger').addEventListener('close',update);
  return {start,update,close,
    target(hit){if(steps[index]==='target'&&hit){request=true;update()}},
    released(kind,charged,moved){
      if(index<0)return;
      wasPull=kind==='pull'&&charged;
      if(steps[index]==='cancelPull'&&kind==='pull'&&!charged&&moved)pulled=true;
      update();
    },
    replay(){if(steps[index]==='review')next()},
    help(){
      const s=read();
      $('teachView').hidden=$('teachTip').hidden=$('teachStroke').hidden=!s.practice||s.walk||s.busy;
      if(s.online&&!s.watching)$('lesson').textContent='联机限时不会暂停。查看说明后请及时返回球桌。';
      $('mapTable').hidden=false;
    }
  };
}
