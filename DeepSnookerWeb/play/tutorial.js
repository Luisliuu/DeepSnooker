import {samples} from './lesson-data.js';

// This handbook is shared by the public, seatless page and the in-game help.
// Chapter text is static. Search terms are never interpolated into markup.
const chapters=[
 ['first','第一杆','先打进一颗红球',[
   ['进入教程','在首页选「新手教程 → 第一杆跟练」，再点「开始跟练」。系统会准备长台直线和完整模拟。已有个人局时，可选「保留原局」放弃替换。'],
   ['看准三点','白色的是母球，出杆只打它。让母球、红球和右侧底袋在一条线上。这个练习开局已对准红球中心，第一杆可以先不动方向。'],
   ['预设，再出杆','保持打点盘居中。等试算完成，点力度尺上方的「20%」，出现「击球」后再点它。若拖动了方向，可切到「全台」点一下红球重新对准。'],
   ['看看母球停在哪','红球进袋得 1 分。点「回放」看母球碰红球后向前走了多远。退出回放，点「撤回上一杆」，只改力度再打。20% 是这套球形的起点，换球形后要重新判断。']
 ]],
 ['aim','瞄准与辅助','把目标球送向袋口',[
   ['点选与转向','轻点球或台面瞄准。横拖转方向，短拖细调，长拖转得更快。开着辅助时点目标球可对准球心。先切「全台」看路线，再切回「杆后」瞄准。'],
   ['切球怎么瞄','从袋口穿过目标球中心向后延伸，在目标球后方想象一颗紧贴它的母球。瞄准这颗假想球的中心，再根据实际线路修正。斜切时正对目标球中心通常会打厚。'],
   ['细调方向','左右拖动底部短刻度，或轻点两侧箭头，按住可以连续调整。电脑按住 Shift 横拖也能精调。简易扩散模式下微调会短暂放大瞄准处。'],
   ['完整模拟','白线跟随母球，金线跟随首碰球，浅蓝线跟随其他球，圈标记停点。未选力度时先按 20% 试算。改变打点、仰角或力度后等它重算。设置里可开俯视小图。'],
   ['简易扩散与零辅助','简易扩散只提示首碰后的大致方向，不保证进袋。零辅助关闭线路、球心吸附和放大镜。个人桌在下方切换，好友局由房主开局前统一选择。']
 ]],
 ['power','力度与出杆','预设力度或直接回拉',[
   ['稳妥的第一种打法','点侧边力度尺上的刻度，越靠下越重。拖动已预设的游标只会改力度。读准百分比，再点「击球」。点 × 可清空预设。'],
   ['键鼠出杆','按住 S 下拉鼠标预设力度，松键后按空格击球。在球桌设置开启「滑动出杆」后，按住 S 后拉，再向上送过起点，送得越快力度越大。提前松开 S 取消。'],
   ['回拉出杆','先清空预设。从最顶端的游标向下拉，看到需要的力度后松开就会击球。力度取决于拉开的距离。若从普通刻度按下，松开后仍需点「击球」。'],
   ['取消这次回拉','手指或鼠标保持按下，推回顶端，或大幅横移离开力度尺再松开。横移会恢复拖动前的预设。已提交的一杆无法中途收回。'],
   ['力度尺样式','在球桌设置中点选力度尺样式。电脑瞄准时按 Q 切换，按 Shift 加 Q 反向切换。切换不会改变预设力度、瞄准方向或打点。'],
   ['线性与轻推','点尺顶的「线性」或「轻推」切换。线性档的行程均匀，轻推档在前段留出更多空间控制小力球。切档会保留已选力度，侧边短线标出上一杆。'],
   ['精确到百分比','指针停在力度尺上滚动，或在瞄准时按方向键。向下加力，向上减力，通常每次 1%，按住 Shift 每次 5%。长台先试 20%，再每次只改一两格。']
 ]],
 ['spin','打点、加塞与抬杆','控制母球碰撞后的走位',[
   ['先找回中杆','侧边白色圆盘就是母球打点盘，直接点或拖即可改变杆头位置。盘下准星一键回中。练习直球时先让打点沿竖直中线移动。'],
   ['打点预设','按住 E 移动鼠标调整打点，松键保留，按 Esc 还原。数字键按小键盘方位选点，4 左塞、6 右塞、8 高杆、2 低杆、5 回中，四角为组合杆法。按住 Shift 再按数字可加大偏移。'],
   ['跟进、定杆与回拉','点上半部打高杆，母球更容易跟进。点下半部打低杆，若碰撞时还有后旋，母球可能回拉。距离越远，后旋越容易消耗。想定杆，可从略低于中心开始试。'],
   ['左右塞','点盘左侧打左塞，右侧打右塞。侧旋会影响出杆偏角、碰撞和碰库反弹。先打一颗中杆，再用同样的力度加一点塞，比较母球碰库后的路线。'],
   ['加塞方式','点盘下的「平移加塞」。平移保持杆向；固定手架时向右摆后手得到左塞；固定后手时向左移手架得到左塞。调支点距离可改变转角，回中撤销转角。'],
   ['红点与青圈','打点盘红点表示杆轴偏移，青圈表示考虑仰角后的球面初触位置。启用弧面皮头会改变初触位置。球桌设置中的「母球旋转标点」只用来观察球的转动。'],
   ['仰角和挡杆','点打点盘下的角度，拖杆尾抬高或放低，点「完成」。绿弧为可用范围，白线为设定角度。贴库或后方有球时会自动抬杆。仍受阻就改方向或打点，点「自动」恢复默认。'],
   ['弧线和跳球','先在自由练习试。抬高杆尾后加侧塞能产生明显弧线，用较大力度可能使母球离台。留意完整模拟和实际落点，比赛中跳过目标球可能被判犯规。']
 ]],
 ['view','视角与触控','分清瞄准和观察',[
   ['看全台','左上角按钮显示将要切换的视角。点「全台」看俯视图，点「杆后」返回。右上角全屏图标可扩大画面。杆后按住空白台面不动可暂时隐藏操作，松手恢复。'],
   ['手机和平板','单指横拖瞄准，竖拖调视线高度，一次手势只调一个方向。要换方向先松开再拖。杆后在台面双指张合调整远近。横屏有更宽的视野，竖屏也能直接摆球和回拉。'],
   ['电脑鼠标','左键拖动只调方向。按住 W 上下移动鼠标或用滚轮调视高。设置中可恢复左键竖拖调高度。按住 Shift 滚动调远近。指针放在力度尺上，滚轮会改力度。'],
   ['绕台找角度','在杆后点「绕台」。横拖环绕，竖拖升降，滚轮或双指缩放，点台面换观察中心。瞄准方向在此时锁定。点「返回杆后」保留方向、打点和预设力度。'],
   ['袋口和球杆特写','绕台时选「全景」「角袋」「中袋」，重复点按切换袋口。在可以出杆时点「看杆」，再次点按切换后把和整杆。'],
   ['距离与跟随','在「球桌设置」调节杆后距离，关闭开关锁定位置，重新打开后可复位。「瞄准时视角随杆」跟随杆轴，「击球后跟随球路」控制出杆之后的镜头。']
 ]],
 ['practice','练习与摆球','搭出想练的球形',[
   ['选一种练法','长台直线练准度，六红贴库练顺库球，五红围黑练黑球走位，粉球 T 阵和十五红蛇彩练连续得分。自由练习适合自己摆局。点上方球形名称可返回大厅换练习。'],
   ['打开摆球板','所有练习都能摆球。等球停稳，退出绕台或回放，点 × 清除预设力度，再点左下角「手动摆球」。对战和观战没有此按钮。'],
   ['移动、添加与移除','拖动球改变位置，也可先点球再点空位。点底部球种再点台面添加，选中目标球后点「移除」。球不能重叠或放在悬空处。同一彩球只能有一颗。'],
   ['做一套自己的直球练习','点「只留母球」，把白球移到左中袋与右中袋之间。加一颗黑球放在白球和右中袋之间。点「应用球形」后瞄黑球，比较高杆和低杆。'],
   ['保存前先确认','「还原」回到打开摆球板时的球位，「取消」不修改原局。「应用球形」会清分、清回放并设为新的起始球形。'],
   ['彩球回点','练习中进袋或飞出台面的彩球在停稳后回点。原点被占时优先找分值最高的空点。只被撞动的彩球保留停点。红球进袋后不会摆回。'],
   ['重复练一杆','「撤回上一杆」恢复击球前的球位和得分。「重新开始」恢复初始球形并清零。手机上显示「撤回」和「重开」。清台后也可以使用。']
 ]],
 ['replay','回放与机位','检查首碰、落袋和走位',[
   ['进入回放','球停稳后点「回放」查看上一杆。点暂停后拖时间轴，短线标记碰撞，金点标记落袋。「下一事件」可跳到下一次碰撞或落袋。'],
   ['看清关键瞬间','选择 0.25× 或 0.5× 慢放，1× 正常，1.5× 加速。选「首碰特写」看击球厚薄，选「袋口特写」看擦袋角。没有对应事件时该机位不可选。'],
   ['自由镜头','在三维回放里直接拖动进入自由镜头，滚轮或双指缩放。点球跟随，也可从机位菜单选母球或目标球。切到垂直俯视，能看清母球走位。'],
   ['保存与退出','点「保存机位」，在本杆收藏里调回，选中后可删除。最多保存 8 个。点「退出回放」回到实际球位。回放不会撤销击球，好友局的计时仍在继续。']
 ]],
 ['match','对战与计分','知道什么时候该打哪颗球',[
   ['人机或同桌双人','对战模式里先选对手。初次建议选「入门」和「我先开球」。同桌双人由选手 A 开球，两人共用一台设备，轮流控制。留在球桌页面等待 AI 出杆。'],
   ['读懂比分','亮色及箭头指向当前出杆方。两边是本局总分，中间是当前单杆得分。分差与台面剩余分可帮助判断还需不需要让对手犯规。左下角显示应击球。'],
   ['红球和彩球','先打红球，每颗 1 分。进红后选一颗彩球，打进后彩球回点，再打红球。最后一颗红球进袋后仍有一次选彩球机会。未得分通常换人。'],
   ['清彩顺序','接下来按黄 2、绿 3、棕 4、蓝 5、粉 6、黑 7 依次清台。正常打进的清台彩球留在袋中。末黑后平分时，按提示选择争黑开球方。'],
   ['D 区手中球','开球或母球落袋后，若显示 D 区手中球，点左下角「球局」。点绿色半圆内的空位，再点「确认母球位置」。图内用方向键微调，按住 Shift 更细。'],
   ['指定彩球与贴球','应击彩球时可在「球局」中先指定，也可按首碰判断。贴球时依提示打离，避免推杆。需要停下来查看局势时，个人对战可点暂停。']
 ]],
 ['foul','犯规与自由球','判罚后如何选择',[
   ['先看判罚原因','未碰应击球、首碰错误、误进球、母球落袋或球飞出台面都可能犯规。通常对方得 4 至 7 分。点「处理判罚」读清分数和选择。'],
   ['自己打或让杆','「自己打」接手当前球形。觉得局面难接，可点「让杆」，由刚才犯规的对手从当前球位继续打。两种选择都会保留已经判给你的分数。'],
   ['复位重解','系统自动判定 Miss。只有判了 Miss 才可恢复原球位让对方重打，罚分保留。出杆前或罚分后已超分，通常只能自己打或让对方从现位打。若原位可正面击中，复位后再漏击仍判 Miss。收到警告后原位再次漏击将输掉本局。'],
   ['什么是自由球','对方犯规后若你被做成斯诺克，裁判可能判自由球。选择自己打，再从「球局」指定一颗可选球代替应击球。也可以不用。自由球与 D 区摆母球是两件事。'],
   ['一分的黑球','例如应击红球时指定黑球为自由球，合法打进它按 1 分计，黑球回点，再击彩球。具体可选球与复核项以当时的「球局」菜单为准。']
 ]],
 ['friends','好友约战与观战','邀请、开球与重连',[
   ['创建房间','打开「对战模式 → 好友约战」。房主选择双方共用的辅助模式、每杆限时和是否允许观战，再点「创建房间」。限时可选 30、60、90 秒或不限时。'],
   ['邀请选手','复制邀请链接发给一名朋友，或给对方六位房间号。在同一站点、不同设备或独立浏览器加入。打开邀请链接后核对号码，点「加入房间」。双方都点「准备」后随机开球。'],
   ['邀请观众','允许观战时使用单独的观战码或观战链接。观众输入观战码点「观战」，能换视角看双方运杆，不能击球。离开时从左下角观战席退出。'],
   ['轮次与计时','看比分箭头和倒计时。对手瞄准时可观察杆法。最后 10 秒会变色，选位、查帮助或回放都不会暂停计时。超时可能被罚 4 至 7 分，判罚选择到时默认自己打。'],
   ['掉线与结束','短时断线请在原浏览器、原网址尽快重连。好友局不写入个人存档。需要结束时从「球局」选择「认输」并确认。双方都同意才会再来一局。']
 ]],
 ['gear','球桌、球杆与声音','按使用习惯调整球房',[
   ['换装与预览','点右上角「球桌设置」。可换场景、台框和台呢，切换母球颜色与新旧。选择球杆预设或「自由搭配」前肢、后把和接牙，切换预览检查整杆和细节。'],
   ['左手和标点','勾选「左手出杆」可换边操作。开启「母球旋转标点」并调整红点直径，有助于分辨滑行与滚动。外观选项不改变应击球和计分。'],
   ['音效与音乐','在设置里开关击球音效、调音量并点「试听」。点音符或「背景音乐」选内置歌单或设备上的音乐。个人文件留在本机，刷新后需重新选择。'],
   ['仿真分析','从首页进「仿真分析」打开 Studio，与个人球局共用球位。用「摆球」调整布局，切回「瞄准」设置力度、打点和仰角，查看预测线，再点「击球」。点「数据」查看回放参数。改局前先确认原进度。']
 ]],
 ['keys','键盘速查','电脑快捷键与精调',[
   ['普通瞄准','← / → 微调方向，每次 0.05°，按住 Shift 为 0.01°。↑ 减力、↓ 加力，Shift 加大步长。'],
   ['击球与取消','已预设力度且焦点在球桌时，Enter 或空格出杆。Esc 优先退出打开的工具或绕台，否则取消当前力度。下拉菜单和按钮获得焦点时，键盘会先操作该控件。'],
   ['打点预设','按住 E 移动鼠标调整打点，松键保留，按 Esc 还原。数字键按小键盘方位选点，4 左塞、6 右塞、8 高杆、2 低杆、5 回中，四角为组合杆法。按住 Shift 再按数字可加大偏移。'],
   ['打点与抬杆','E 进入打点，方向键每次 0.5 mm。R 打开抬杆，方向键每次 0.5°。按住 Shift 步长缩小为 0.1。Enter 结束调整，Esc 收起。'],
   ['镜头','V 切换全台与杆后，O 进入或退出绕台，F 切换全屏。台面滚轮调高度，Shift 加滚轮调远近，绕台时滚轮缩放。'],
   ['回放中','空格暂停或继续，← / → 前后移动约 16 毫秒，按住 Shift 移动 100 毫秒。Esc 退出回放。']
 ]],
 ['trouble','常见问题','找不到按钮或无法出杆',[
   ['点了力度怎么没打出去','点刻度只预设力度，再点「击球」。只想松手出杆时，先清空预设，从顶部游标开始下拉。'],
   ['为什么不能击球','先退出绕台、回放或摆球。确认轮到自己、没有待处理判罚，球已停稳，球杆未受阻。观战席不能出杆。若显示正在确认，等待同步，不要重复提交。'],
   ['摆球、撤回或回放不见了','先清除预设力度。手动摆球和撤回只在练习中可用，撤回、重开和回放需要已有击球记录。继续旧版本的局可能保留旧功能，打完后从大厅开新局。'],
   ['怎么继续上次的球局','使用同一设备、浏览器和网址，在对应模式选「继续」或「恢复」。新开局会替换进度，确认前可选「保留原局」。无痕窗口关闭、清除站点数据或切换域名可能无法恢复。'],
   ['一直重连或没有三维画面','先保持网络稳定并点「重新同步」。能看到全台时可先用 2D 继续。检查浏览器是否允许 Cookie、本地存储、WebGL 2 和图形加速。换浏览器可以排查显示问题，但不会自动带入旧局。']
 ]]
];

const two=n=>String(n).padStart(2,'0');
export function demo(root){
  // Match the actual overhead control view, with the black end to the right.
  root.innerHTML=`<div class="lessonIntro">
    <div><small>新手教程　/　实操入门</small><h1>打进第一颗红球</h1>
    <p>对准红球，点力度尺上的百分比，再点「击球」。先看一杆示范，或在真实球桌上跟着高亮提示练习。</p>
    <a href="/tutorial">上桌跟练　→</a></div>
    <section class="example" aria-label="长台直线力度示范">
    <svg viewBox="0 0 560 300" role="img" aria-label="俯视示范，白球从左上方推向红球，目标是右下角底袋。">
    <defs>
      <linearGradient id="rim" x2="0" y2="1"><stop stop-color="#714631"/><stop offset=".5" stop-color="#42271b"/><stop offset="1" stop-color="#372015"/></linearGradient>
      <radialGradient id="felt"><stop stop-color="#197451"/><stop offset=".82" stop-color="#0b6042"/><stop offset="1" stop-color="#095339"/></radialGradient>
      <radialGradient id="iv" cx=".36" cy=".27" r=".76"><stop stop-color="white"/><stop offset=".62" stop-color="#fff1cd"/><stop offset="1" stop-color="#ae997a"/></radialGradient>
      <radialGradient id="cherry" cx=".36" cy=".27" r=".76"><stop stop-color="#ffb09a"/><stop offset=".34" stop-color="#f53128"/><stop offset="1" stop-color="#730803"/></radialGradient>
    </defs>
    <rect x="1" y="1" width="558" height="298" rx="22" fill="url(#rim)" stroke="#cb9661"/>
    <rect x="12" y="12" width="536" height="276" rx="15" fill="#126141" stroke="#17462d" stroke-width="3"/>
    <rect x="20" y="20" width="520" height="260" rx="9" fill="url(#felt)" stroke="#033a28" stroke-width="3"/>
    <path d="M127 20V280M127 107a43 43 0 0 0 0 86" stroke="#cfedd394" fill="none"/>
    <g stroke="#d5a76a" stroke-width="3" fill="#081510">${[20,540,280].flatMap(x=>[20,280].map(y=>'<circle cx="'+x+'" cy="'+(x===280?(y<150?14:286):y)+'" r="11"/>')).join('')}</g>
    <path d="M135 77L403 211" stroke="#f5f1dc" stroke-dasharray="5 6" stroke-width="2"/>
    <path d="M403 211L540 280" stroke="#ffcf79" stroke-width="2" stroke-dasharray="5 6"/>
    <g font-size="16" fill="#fff6db"><text x="158" y="61">母球</text><text x="380" y="182">红球</text><text x="471" y="247">底袋</text></g>
    <g data-orb="cue"><circle r="9" cy="3" fill="#001a11ae"/><circle r="8" fill="url(#iv)"/></g>
    <g data-orb="red1"><circle r="9" cy="3" fill="#001a11ae"/><circle r="8" fill="url(#cherry)"/></g></svg>
    <div class="sampleBar"><button type="button" data-run>▶ 播放示范</button>${[12,20,28].map(v=>'<button type="button" data-power="'+v+'">'+v+'%</button>').join('')}</div>
    <p role="status"></p></section></div>`;
  const find=s=>root.querySelector(s),run=find('[data-run]'),caption=find('[role=status]');
  let timer=0,pressure;
  const balls=['cue','red1'].map(name=>find('[data-orb="'+name+'"]'));
  function draw(ms){
    const {frames}=samples[pressure];
    const i=frames.findIndex(row=>row[0]>=ms);
    const b=frames[i<0?frames.length-1:i],a=frames[Math.max(0,i-1)];
    const t=(ms-a[0])/Math.max(1,b[0]-a[0]);
    const coord=j=>a[j]+((b[j]??a[j])-a[j])*t;
    balls.forEach((ball,n)=>{
      const j=1+2*n;
      ball.style.display=b[j]===null&&ms>=b[0]||a[j]===null?'none':'';
      ball.setAttribute('transform','translate('+(20+coord(j+1)*520/3569)+' '+(20+coord(j)*260/1778)+')');
    });
  }
  function choose(value){
    cancelAnimationFrame(timer);pressure=value;draw(0);run.textContent='▶ 播放示范';
    caption.textContent='点选力度比较球路 · 引擎模拟，不占用球桌';
    for(const el of root.querySelectorAll('[data-power]'))el.setAttribute('aria-pressed',String(+el.dataset.power===value));
  }
  function play(){
    choose(pressure);run.textContent='↻ 重新播放';
    const start=performance.now(),end=samples[pressure].frames.at(-1)[0];
    const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
    function frame(now){
      if(!root.isConnected||root.closest('[hidden]'))return;
      const ms=still?end:Math.min(end,now-start);
      draw(ms);
      if(ms<end)timer=requestAnimationFrame(frame);
      else caption.textContent=pressure+'%　'+({12:'红球没到袋口。试着多加几格力度。',20:'红球进袋，母球留在台上。',28:'母球也跟着落袋了。试着减小力度。'})[pressure];
    }
    frame(start);
  }
  choose(20);run.onclick=play;
  for(const b of root.querySelectorAll('[data-power]'))b.onclick=()=>{pressure=+b.dataset.power;play()};
}

export function handbook(root,initial='first',publicPage=false){
  root.classList.add('bookUI');
  root.innerHTML=`<div class="bookGrid"><div class="directory">
    <input type="search" aria-label="搜索操作" placeholder="搜索操作，如摆球、力度">
    <div class="bookList" aria-label="操作主题"></div></div>
    <div class="readingPage" aria-live="polite"></div></div>`;
  const search=root.querySelector('input'),list=root.querySelector('.bookList'),page=root.querySelector('.readingPage');
  function render(id){
    const q=search.value.trim().toLowerCase();
    const matches=chapters.filter(([,name,title,rows])=>[name,title,...rows.flat()].some(s=>s.toLowerCase().includes(q)));
    const current=matches.find(c=>c[0]===id)||matches[0];
    list.replaceChildren();page.replaceChildren();
    if(!current){
      page.textContent='没有找到匹配的操作。试试「回拉」「打点」或「重连」。';
      const reset=document.createElement('button');reset.textContent='清空搜索';
      reset.onclick=()=>{search.value='';render(initial);search.focus()};page.append(reset);return;
    }
    for(const c of matches){
      const btn=document.createElement('button');
      btn.type='button';btn.dataset.chapter=c[0];btn.textContent=c[1];
      btn.setAttribute('aria-pressed',String(c===current));
      btn.onclick=()=>{
        if(publicPage)history.replaceState(null,'','#guide/'+c[0]);
        render(c[0]);
        const item=list.querySelector('[aria-pressed=true]');
        item.focus({preventScroll:true});
        if(publicPage||item.closest('dialog'))root.scrollIntoView({block:'start'});
      };
      list.append(btn);
      if(c===current)list.scrollLeft=btn.offsetLeft-10;
    }
    const [,name,title,rows]=current;
    const number=two(chapters.indexOf(current)+1);
    page.innerHTML='<small>'+number+'　/　'+name+'</small><h3>'+title+'</h3>';
    for(const [label,desc] of rows){
      if(q&&![name,title,label,desc].some(s=>s.toLowerCase().includes(q)))continue;
      const line=document.createElement('div');
      line.innerHTML='<h4>'+label+'</h4><p>'+desc+'</p>';page.append(line);
    }
    if(publicPage&&current[0]==='first')page.insertAdjacentHTML('beforeend','<a href="/tutorial">进入新手教程 →</a>');
  }
  search.oninput=()=>render(initial);
  render(initial);
}

const book=document.getElementById('book');
if(book){
  const article=document.querySelector('article'),old=document.title;
  function route(){
    const [key,id]=location.hash.slice(1).split('/');
    const open=key==='guide';
    book.hidden=!open;article.hidden=open;
    document.getElementById('openBook').hidden=open;
    document.getElementById('backDocs').hidden=!open;
    document.title=open?'新手教程 · DeepSnooker':old;
    if(open){
      book.innerHTML='<div class="shotDemo"></div><div class="bookChapters"></div>';
      demo(book.firstElementChild);handbook(book.lastElementChild,id,true);
      if(id)book.lastElementChild.scrollIntoView();
      else window.scrollTo(0,0);
    }
  }
  window.addEventListener('hashchange',route);route();
}
