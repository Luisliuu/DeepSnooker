'use strict';
// UI geometry only. The server, saved shots and replays always use the resolved
// cue azimuth. Positive left_mm is measured perpendicular to that final line.
const CuePivot=(()=>{
  const modes={parallel:'平移',bridge:'固定手架',grip:'固定后手'};
  function frame({mode,bridge,grip},left){
    if(mode==='parallel')return null;
    const fixedBridge=mode==='bridge',distance=fixedBridge?bridge:grip;
    const sine=left/distance;
    const span=Math.sqrt(distance**2-left**2);
    // Project the fixed point onto the rotated axis, then travel along it
    // towards the tip by the hand separation if the rear hand is fixed.
    return {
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
      </div>`;
    const buttons={parallel:$('pivotParallel'),bridge:$('pivotBridge'),grip:$('pivotGrip')};
    const distance=$('pivotDistance'),slider=$('handSlide');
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
    function paint(shot,limit){
      const {mode}=setup,p=frame(setup,shot.left_mm);
      for(const [key,button] of Object.entries(buttons))button.setAttribute('aria-pressed',String(key===mode));
      if($('pivotToggle'))$('pivotToggle').textContent=modes[mode]+(p?'':'加塞');
      $('pivotAdjust').hidden=!p;
      if(!p)return;
      const bridge=mode==='bridge',hand=bridge?'后手':'手架';
      $('pivotLabel').textContent=bridge?'球心至手架':'球心至后手';
      distance.min=bridge?80:600;distance.max=bridge?320:1400;
      if(document.activeElement!==distance)distance.value=setup[mode];
      const max=Math.floor(Math.sqrt(Math.max(0,limit**2-shot.up_mm**2))*100)/100;
      slider.min=-max;slider.max=max;
      slider.value=bridge?shot.left_mm:-shot.left_mm;
      slider.style.setProperty('--v',(max?50+50*slider.value/max:50)+'%');
      const motion=p.handRight?hand+(p.handRight>0?'右移':'左移')+Math.abs(p.handRight).toFixed(1)+' mm':'左右移'+hand;
      $('handMotion').textContent=motion;
      slider.setAttribute('aria-valuetext',motion);
      $('pivotAngle').textContent=(p.turnDeg>0?'左转 ':p.turnDeg<0?'右转 ':'转角 ')+Math.abs(p.turnDeg).toFixed(2)+'°';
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
      for(const el of [...Object.values(buttons),slider,distance])el.disabled=disabled;
    }
    return {adjust,paint,lock,frame:shot=>frame(setup,shot.left_mm)}
  }
  return {frame,mount}
})();
