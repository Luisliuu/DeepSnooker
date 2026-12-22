'use strict';
// UI geometry only. The server, saved shots and replays always use the resolved
// cue azimuth. Positive left_mm is measured perpendicular to that final line.
const CuePivot=(()=>{
  const modes={parallel:'平移',bridge:'固定手架',grip:'固定后手'};
  const radius=26.19375,crown=9.6,rad=Math.PI/180;
  // View only. Move the eye and focus together to the shaft centreline,
  // independent of the tip's curvature, stroke travel or ball deflection.
  // Offsets are in table coordinates (metres), with Z pointing up.
  function sight(shot,pose,followCue){
    const {azimuth_deg,elevation_deg}=shot;
    if(!followCue)return {azimuth_deg:azimuth_deg-(pose?.turnDeg||0),elevation_deg,dx:0,dy:0,dz:0};
    const yaw=azimuth_deg*rad,pitch=elevation_deg*rad;
    const left=shot.left_mm*.001,up=shot.up_mm*.001,forward=up*Math.sin(pitch);
    return {azimuth_deg,elevation_deg,
      dx:forward*Math.cos(yaw)-left*Math.sin(yaw),
      dy:forward*Math.sin(yaw)+left*Math.cos(yaw),
      dz:up*Math.cos(pitch)}
  }
  // Initial tangency, before squirt or cloth motion. x/y are local to the
  // final shaft. The dial looks along the pre-pivot line at the same pitch.
  function contact(shot,pose){
    const k=radius/(radius+(shot.tip_crown_mm||0));
    const x=shot.left_mm*k,y=shot.up_mm*k;
    const depth=Math.sqrt(radius**2-x*x-y*y);
    const e=shot.elevation_deg*rad,a=(pose?.turnDeg||0)*rad;
    const back=depth*Math.cos(e)-y*Math.sin(e);
    const height=depth*Math.sin(e)+y*Math.cos(e);
    // Reproject into the original cue-normal plane. Never feed that
    // projection back into the impulse, which is already in shaft space.
    return {localLeft:x,localUp:y,height,
      left:x*Math.cos(a)-back*Math.sin(a),
      up:y+Math.sin(e)*(back*(1-Math.cos(a))-x*Math.sin(a))}
  }
  function mark(ctx,point,scale){
    if(!point)return;
    ctx.beginPath();ctx.arc(-point.left*scale,-point.up*scale,19,0,2*Math.PI);
    ctx.strokeStyle='#fff';ctx.lineWidth=7;ctx.stroke();
    ctx.strokeStyle='#007d73';ctx.lineWidth=4;ctx.stroke()
  }
  const fmt=(n,pos,neg)=>Math.abs(n)<.005?'':(n>0?pos:neg)+Math.abs(n).toFixed(2);
  function describe(x,y){
    const parts=[fmt(x,'左','右'),fmt(y,'高','低')].filter(Boolean);
    return parts.length?parts.join(' ')+' mm':'正中'
  }
  function frame({mode,bridge,grip},left){
    if(mode==='parallel')return null;
    const fixedBridge=mode==='bridge',distance=fixedBridge?bridge:grip;
    const sine=left/distance;
    const span=Math.sqrt(distance**2-left**2);
    // Project the fixed point onto the rotated axis, then travel along it
    // towards the tip by the hand separation if the rear hand is fixed.
    return {
      mode,distance,
      turnDeg:Math.asin(sine)*180/Math.PI,
      fixedSpan:span,
      bridgeSpan:span-(fixedBridge?0:grip-bridge),
      handRight:(fixedBridge?1:-1)*(grip-bridge)*sine
    }
  }
  function mount(change){
    const $=id=>document.getElementById(id);
    const setup={mode:'parallel',bridge:220,grip:1200};
    $('pivotControls').innerHTML=`
      <div class="pivotModes" role="group" aria-label="加塞方式">
        <button type="button" id="pivotParallel">平移</button>
        <button type="button" id="pivotBridge">固定手架</button>
        <button type="button" id="pivotGrip">固定后手</button>
      </div>
      <div id="pivotAdjust" hidden>
        <label class="pivotMeasure" title="母球中心到固定支点的台面投影距离">
          <span id="pivotLabel"></span><input id="pivotDistance" type="number" step="1" inputmode="numeric"> mm
        </label>
        <div class="pivotMotion"><label for="handSlide" id="handMotion"></label><output id="pivotAngle"></output></div>
        <input id="handSlide" type="range" step="0.01" dir="ltr">
      </div>
      <div class="pivotReadout">
        <label title="按 9.6 mm 曲率半径计算球面初触，影响侧旋和挤压"><input type="checkbox" id="roundTip">弧面皮头</label>
        <div class="pivotPoints">
          <output id="impactPoint" aria-label="原瞄准视角下的球面击球点"></output>
          <output id="localPoint" aria-label="沿实打杆向看的球面击球点" hidden></output>
        </div>
      </div>`;
    const buttons={parallel:$('pivotParallel'),bridge:$('pivotBridge'),grip:$('pivotGrip')};
    const distance=$('pivotDistance'),slider=$('handSlide');
    $('roundTip').onchange=()=>change(shot=>{
      if($('roundTip').checked)shot.tip_crown_mm=crown;
      else delete shot.tip_crown_mm
    });
    for(const [mode,button] of Object.entries(buttons)){
      button.onclick=()=>{if(mode!==setup.mode)change(()=>{setup.mode=mode})}
    }
    distance.onchange=()=>{
      const n=distance.valueAsNumber;
      if(Number.isFinite(n)){
        change(()=>{setup[setup.mode]=Math.max(+distance.min,Math.min(+distance.max,Math.round(n)))})
      }
      distance.value=setup[setup.mode];
    };
    distance.onkeydown=e=>{if(e.key==='Enter')distance.blur()};
    slider.oninput=()=>{
      const left=(setup.mode==='bridge'?1:-1)*slider.valueAsNumber;
      change(shot=>{shot.left_mm=left})
    };
    function paint(shot,limit,p=frame(setup,shot.left_mm),allowed=true){
      const mode=p?.mode||'parallel';
      const hit=allowed?contact(shot,p):null;
      $('roundTip').checked=!!shot.tip_crown_mm;
      const output=$('impactPoint');
      const local=$('localPoint');
      local.hidden=!hit||!p?.turnDeg;
      local.textContent=local.hidden?'':'沿杆击点 '+describe(hit.localLeft,hit.localUp);
      output.textContent=hit?(local.hidden?'击点 ':'原线投影 ')+describe(hit.left,hit.up):'杆受阻';
      output.title=hit?'原瞄准视角下的球面投影。沿实打杆向看为'+describe(hit.localLeft,hit.localUp)+
        '，相对球心高度 '+hit.height.toFixed(2)+' mm':'请调整打点或杆向';
      for(const [key,button] of Object.entries(buttons))button.setAttribute('aria-pressed',String(key===mode));
      if($('pivotToggle'))$('pivotToggle').textContent=modes[mode]+(p?'':'加塞');
      $('pivotAdjust').hidden=!p;
      if(!p)return hit;
      const bridge=mode==='bridge',hand=bridge?'后手':'手架';
      $('pivotLabel').textContent=bridge?'球心至手架':'球心至后手';
      distance.min=bridge?80:600;distance.max=bridge?320:1400;
      if(document.activeElement!==distance)distance.value=p.distance;
      const max=Math.floor(Math.sqrt(Math.max(0,limit**2-shot.up_mm**2))*100)/100;
      slider.min=-max;slider.max=max;
      slider.value=bridge?shot.left_mm:-shot.left_mm;
      slider.style.setProperty('--v',(max?50+50*slider.value/max:50)+'%');
      const motion=p.handRight?hand+(p.handRight>0?'右移':'左移')+Math.abs(p.handRight).toFixed(1)+' mm':'左右移'+hand;
      $('handMotion').textContent=motion;
      slider.setAttribute('aria-valuetext',motion);
      $('pivotAngle').textContent=(p.turnDeg>0?'左转 ':p.turnDeg<0?'右转 ':'转角 ')+Math.abs(p.turnDeg).toFixed(2)+'°';
      return hit
    }
    function adjust(shot,mutate){
      // Keep the current centre aim through tip edits and mode switches.
      // Absolute actions loaded from the engine never go through this path.
      const turn=()=>frame(setup,shot.left_mm)?.turnDeg??0;
      const before=turn();
      mutate(shot);
      return turn()-before
    }
    function lock(disabled){
      for(const el of [...Object.values(buttons),slider,distance,$('roundTip')])el.disabled=disabled;
    }
    return {adjust,paint,lock,frame:shot=>frame(setup,shot.left_mm)}
  }
  return {frame,mount,contact,mark,sight}
})();
