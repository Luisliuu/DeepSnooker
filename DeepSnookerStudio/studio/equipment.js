// Kept free of WebGL imports so settings also work on the flat player.
import {cloths,cueParts,designs,shafts,butts} from './catalogue.js';
import {cueColour} from './resin.js';

const labels={whole:'全杆',tip:'杆头',face:'击球面',grain:'前节',joint:'接牙',splice:'插花',butt:'后把',end:'尾标'};
const regions={whole:[0,1],tip:[.94,1],face:[.94,1],grain:[.64,.81],
  joint:[.24,.32],splice:[.12,.29],butt:[.024,.36],end:[.015,.085]};

// The board renderer has no 3D materials. Give it an explicitly labelled
// illustration of the combination and use its actual 2D cloth and resin.
function diagram(canvas,profile,opt,part,range){
  const {width:w,height:h}=canvas,c=canvas.getContext('2d');
  const {build,sphere}=SnookerBoard,table=build(.35,opt.baize);
  const {shaft,butt,joint}=cueParts(opt);
  const spec=designs[butt];
  const front={ash:'#e0c191',fine:'#edd1a7',honey:'#ce9c5e',smoked:'#ad7953',maple:'#e9c9a4',birdseye:'#d3b890'};
  const back={rose:'#933f2d',burl:'#ad6436',olive:'#b19253',tulip:'#ad552c',snake:'#854025',macassar:'#634534'};
  function stick(g,width,height,section){
    const [a,b]=section==='survey'?range:regions[section],scale=width/(b-a);
    g.save();g.translate(-a*scale,height/2);g.scale(scale,scale);
    g.beginPath();g.moveTo(.03,-.010);g.lineTo(.97,-.003);g.lineTo(.97,.003);g.lineTo(.03,.010);g.closePath();g.clip();
    g.fillStyle=front[shaft];g.fillRect(0,-.02,1,.04);
    g.fillStyle='#211a16';g.beginPath();g.moveTo(0,-.02);g.lineTo(.31,-.012);g.lineTo(.42,0);g.lineTo(.31,.012);g.lineTo(0,.02);g.fill();
    if(back[butt]){
      g.fillStyle=back[butt];g.beginPath();g.moveTo(.052,0);g.lineTo(.145,-.008);g.lineTo(.279,0);g.lineTo(.145,.008);g.fill()
    }
    g.fillStyle=spec.silver?'#d9dce0':'#e1b97c';
    if(joint)g.fillRect(.293,-.02,.007,.04);
    g.fillRect(.96,-.005,.007,.01);g.fillRect(.053,-.003,.019,.006);
    g.fillStyle='#527895';g.fillRect(.967,-.004,.004,.008);
    g.restore()
  }
  c.drawImage(table,table.width*.28,table.height*.2,table.width*.44,table.height*.086,0,0,w,h);
  if(part==='survey'){
    c.save();stick(c,w,h/2,'whole');c.translate(0,h/2);stick(c,w,h/2,part);c.restore();return
  }
  const g=profile.getContext('2d');g.clearRect(0,0,profile.width,profile.height);
  stick(g,profile.width,profile.height,'whole');
  if(part==='cloth'){
    sphere(c,w*.36,h*.59,h*.19,cueColour(opt));sphere(c,w*.61,h*.38,h*.19,'#cf1b22')
  }else stick(c,w,h,part)
}

// Keep the complete shaft in view while the second row scans a detail.
// Both rows share the same axial rotation. On phones the tip points up.
function fullLength(root,opt,rack,initial,initialRoll){
  const dialog=document.createElement('dialog'),{shaft,butt,joint}=cueParts(opt);
  dialog.id='cueShowroom';dialog.setAttribute('aria-labelledby','fullCueTitle');
  dialog.innerHTML=`<div class="fullHeader">
    <div><strong id="fullCueTitle">整杆预览</strong><span>1450 mm</span>
      <div class="fullNote">${shafts[shaft]} · ${butts[butt]} · ${joint?'分体':'通杆'}</div>
    </div>
    <button type="button" class="fullClose" aria-label="关闭整杆预览">×</button></div>
    <div class="fullSpace"><div class="fullFrame">
      <canvas id="fullCue" width="1728" height="704" aria-label="整杆及同步放大细节"></canvas>
      <div class="scanArea" role="slider" tabindex="0" aria-label="查看球杆位置" aria-valuemin="0" aria-valuemax="1450"><i></i></div>
    </div></div>
    <div class="fullFooter"><span>${rack?'滑动选位 · 拖动特写旋转':'沿整杆滑动选位 · 2D 示意'}</span>
      <div class="magnification" role="group" aria-label="局部放大倍数">
        <button type="button">3×</button><button type="button">6×</button><button type="button">9×</button>
      </div>
    </div>`;
  // A sibling dialog prevents form, sticky and sizing rules from leaking in.
  document.body.append(dialog);
  const canvas=dialog.querySelector('canvas'),space=dialog.querySelector('.fullSpace');
  const stage=dialog.querySelector('.fullFrame'),scan=dialog.querySelector('.scanArea'),marker=scan.querySelector('i');
  const magnifiers=dialog.querySelectorAll('.magnification button');
  let portrait=false,drag=null,frame=0,roll=initialRoll,station=initial,zoom=initial===1260?3:6;
  function resize(){
    const {clientWidth:w,clientHeight:h}=space;
    portrait=w<h;
    const length=Math.min(portrait?h:w,(portrait?w:h)*canvas.width/canvas.height);
    stage.style.width=length+'px';
    stage.classList.toggle('upright',portrait);
    scan.setAttribute('aria-orientation',portrait?'vertical':'horizontal')
  }
  function request(){
    if(frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      if(!dialog.open)return;
      const span=1540/zoom,edge=span/2-15;
      const centre=Math.min(1450-edge,Math.max(edge,station));
      const start=.5+(725-centre)/1540-.5/zoom;
      marker.style.left=start*100+'%';marker.style.width=100/zoom+'%';
      scan.setAttribute('aria-valuenow',Math.round(station));
      scan.setAttribute('aria-valuetext','距皮头 '+Math.round(station)+' 毫米');
      for(const b of magnifiers)b.setAttribute('aria-pressed',parseInt(b.textContent)===zoom);
      if(rack)rack.inspect(canvas,opt,'survey',roll,null,[centre,span]);
      else diagram(canvas,null,opt,'survey',[start,start+1/zoom]);
      canvas.dataset.station=Math.round(station);canvas.dataset.zoom=zoom
    })
  }
  function seek(mm){station=Math.max(0,Math.min(1450,mm));request()}
  function move(e){
    if(drag?.id!==e.pointerId)return;
    if(drag.scan){
      const box=scan.getBoundingClientRect();
      const u=portrait?(box.bottom-e.clientY)/box.height:(e.clientX-box.left)/box.width;
      seek(1495-u*1540)
    }else if(rack){
      roll=drag.roll+((e.clientY-drag.y)+.7*(e.clientX-drag.x))*.027;request()
    }
  }
  stage.onpointerdown=e=>{
    if(drag||e.button!==0)return;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,roll,scan:scan.contains(e.target)};
    stage.setPointerCapture(e.pointerId);move(e)
  };
  stage.onpointermove=move;
  stage.onlostpointercapture=()=>{drag=null};
  stage.ondblclick=()=>{roll=0;request()};
  scan.onkeydown=e=>{
    const delta={ArrowUp:-1,ArrowRight:-1,ArrowLeft:1,ArrowDown:1}[e.key];
    if(delta)seek(station+delta*(e.shiftKey?5:40));
    else if(e.key==='Home'||e.key==='End')seek(e.key==='Home'?0:1450);
    else return;
    e.preventDefault();e.stopPropagation()
  };
  for(const b of magnifiers)b.onclick=()=>{zoom=parseInt(b.textContent);request()};
  dialog.querySelector('.fullClose').onclick=()=>dialog.close();
  const observer=new ResizeObserver(resize);
  dialog.onclose=()=>{
    cancelAnimationFrame(frame);observer.disconnect();dialog.remove();
    if(root.isConnected)root.querySelector('.openCue')?.focus({preventScroll:true})
  };
  dialog.showModal();observer.observe(space);resize();request();
  return dialog
}

export function equipmentPreview(root,opt,rack){
  const detail=rack?'拖动旋转 · 双击复位':'2D 示意';
  root.innerHTML=`<div class="sample">
    <canvas id="cueDetail" width="1080" height="412" aria-label="球杆与台呢预览"></canvas>
    <button type="button" class="openCue" aria-haspopup="dialog"><svg aria-hidden="true" viewBox="0 0 18 18"><path d="M2 7V2h5M11 2h5v5M16 11v5h-5M7 16H2v-5"/></svg>整杆预览</button>
    <span class="sampleHint">${detail}</span>
    <button type="button" class="sampleCloth" data-part="cloth"></button>
  </div>
  <div class="cueStrip" title="点按全杆上的位置查看细节">
    <canvas id="cueProfile" width="1080" height="80" aria-label="完整球杆侧视图"></canvas><i></i>
  </div>
  <div class="partNav" role="group" aria-label="查看球杆部位">${Object.entries(labels).map(([key,label])=>
    '<button type="button" data-part="'+key+'">'+label+'</button>').join('')}</div>`;
  const canvas=root.querySelector('#cueDetail'),profile=root.querySelector('#cueProfile');
  const strip=root.querySelector('.cueStrip'),windowMark=strip.querySelector('i');
  const cloth=root.querySelector('[data-part=cloth]'),hint=root.querySelector('.sampleHint');
  let full=null;
  let frame=0,part='butt',roll=0,drag=null,previous=part;
  root.querySelector('.openCue').onclick=()=>{
    if(full?.open)return;
    const station={tip:0,face:0,grain:402,joint:1041,splice:1156,end:1450}[part]??1260;
    full=fullLength(root,opt,rack,station,roll)
  };
  function render(){
    frame=0;
    if(!root.isConnected||!root.closest('dialog[open]'))return;
    if(rack)rack.inspect(canvas,opt,part,roll,profile);
    else diagram(canvas,profile,opt,part);
    canvas.dataset.view=part;canvas.dataset.cloth=opt.baize;
  }
  function request(){
    if(!frame)frame=requestAnimationFrame(render)
  }
  function show(next=part){
    if(next!==part){roll=0;drag=null}
    part=next;
    if(part!=='cloth')previous=part;
    cloth.textContent=cloths[opt.baize];
    cloth.title=part==='cloth'?'返回球杆细节':'查看台呢近景';
    cloth.setAttribute('aria-label',cloth.title+' · '+cloth.textContent);
    hint.textContent=part==='cloth'?(rack?'台呢近景':'2D 台呢'):detail;
    for(const b of root.querySelectorAll('[data-part]'))b.setAttribute('aria-pressed',b.dataset.part===part);
    canvas.setAttribute('aria-label',part==='cloth'?cloth.textContent+'台面近景':labels[part]+' · '+detail);
    root.dataset.focus=part;
    const [start,end]=regions[part]||[0,0];
    windowMark.style.left=start*100+'%';windowMark.style.width=(end-start)*100+'%';
    windowMark.hidden=part==='cloth';
    request()
  }
  for(const b of root.querySelectorAll('[data-part]'))b.onclick=()=>{
    show(b===cloth&&part==='cloth'?previous:b.dataset.part)
  };
  strip.onclick=e=>{
    const r=strip.getBoundingClientRect(),x=(e.clientX-r.left)/r.width;
    show(x<.087?'end':x<.22?'splice':x<.26?'butt':x<.33?'joint':x<.91?'grain':'tip')
  };
  canvas.onpointerdown=e=>{
    if(!rack||part==='cloth'||drag||e.button!==0)return;
    canvas.setPointerCapture(e.pointerId);drag={id:e.pointerId,x:e.clientX,y:e.clientY,roll}
  };
  canvas.onpointermove=e=>{
    if(e.pointerId!==drag?.id)return;
    roll=drag.roll+((e.clientY-drag.y)+.42*(e.clientX-drag.x))*.036;request()
  };
  canvas.onlostpointercapture=()=>{drag=null};
  canvas.ondblclick=()=>{roll=0;request()};
  show();
  return {show,close(){
    if(full?.open)full.close();
    cancelAnimationFrame(frame);drag=null;rack?.release();root.replaceChildren()
  }}
}
