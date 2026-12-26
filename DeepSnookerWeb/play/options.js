// Preferences and equipment own the controls and persistence, never the live table.
import {aids,savedAid} from './game.js';
import {cueTravel} from './camera.js';
import {cueColour} from '../resin.js';
import {equipmentPreview} from '../equipment.js';
import {designs,matchingCue,cloths,configureCue,cueControls,restoreCue,saveCue} from '../catalogue.js';

export function playerOptions({$,setupOptions,online,paint,mix}){
  const prefs={overview:false,southpaw:false,sound:true,three:true,follow:true,followCue:false,linear:true,dots:false,showStick:false,depthEnabled:true};
  for(const key of Object.keys(prefs)){
    try{
      const v=localStorage.getItem('ds.play.'+key);
      if(v!==null)prefs[key]=v==='1';
    }catch{}
  }
  const fromSetup=setupOptions.get('guide');
  const lessonMode=!online&&setupOptions.get('lesson');
  prefs.guide=aids.includes(fromSetup)?fromSetup:savedAid();
  for(const [id,spec] of Object.entries(designs))$('cueModel').add(new Option(spec.name,id));
  for(const [id,name] of Object.entries(cloths))$('baize').add(new Option(name,id));
  Object.assign($('cueDepth'),cueTravel);
  for(const key of ['venue','baize','finish','cueModel','cueTone','cueWear','volume','dotSize','cueDepth']){
    const el=$(key),numeric=el.type==='range';
    try{
      const v=localStorage.getItem('ds.play.'+key);
      if(v!==null&&(numeric?Number.isFinite(+v):Array.from(el.options).some(o=>o.value===v)))el.value=v;
    }catch{}
    prefs[key]=numeric?Number(el.value):el.value;
    el.addEventListener(numeric?'input':'change',()=>{
      preference(key,numeric?Number(el.value):el.value);
    });
  }
  restoreCue(prefs,'ds.play.');
  const custom=new Option('自选组合','');
  custom.disabled=true;
  let equipment=null;
  const syncCue=cueControls($('cueBuilder'),chooseCue);
  function chooseCue(patch,part='butt'){
    configureCue(prefs,patch);saveCue(prefs,'ds.play.');
    paintOptions();paint();equipment?.show(part)
  }
  function preference(key,on){
    if(key==='cueModel')return chooseCue({cueModel:on});
    prefs[key]=on;
    // Switching to overhead for a lesson must not change the next regular game's camera.
    if(!(lessonMode&&key==='three')){
      try{localStorage.setItem('ds.play.'+key,typeof on==='boolean'?Number(on):on)}catch{}
    }
    mix();paintOptions();paint();
    if(['baize','finish','cueTone','cueWear','venue'].includes(key))equipment?.show('cloth');
    else if(key==='dots'||key==='dotSize')equipment?.show();
  }
  function paintOptions(){
    const match=matchingCue(prefs),{preset,note}=syncCue(prefs);
    if(preset)custom.remove();
    else if(!custom.parentNode)$('cueModel').add(custom);
    $('cueModel').value=preset??'';
    $('cueNote').textContent=note;
    $('matchCue').textContent='按场景配杆 · '+designs[match].name;
    $('matchCue').disabled=match===preset;
    document.body.classList.toggle('southpaw',prefs.southpaw);
    $('aid').value=prefs.guide;
    $('curve').querySelector('span').textContent=prefs.linear?'线性':'轻推';
    $('curve').querySelector('use').setAttribute('href',prefs.linear?'#i-linear':'#i-curve');
    $('curve').setAttribute('aria-pressed',String(prefs.linear));
    $('curve').title=prefs.linear?'切至轻推力度':'切至线性力度';
    $('follow').checked=prefs.follow;$('overview').checked=prefs.overview;
    $('followCue').checked=$('pivotFollowCue').checked=prefs.followCue;
    $('dots').checked=prefs.dots;$('showStick').checked=prefs.showStick;
    $('dotControl').hidden=!prefs.dots;
    prefs.cueColour=cueColour(prefs);
    document.body.style.setProperty('--cue-resin',prefs.cueColour);
    $('dotValue').textContent=prefs.dotSize+' mm';
    $('dotSize').setAttribute('aria-valuetext',prefs.dotSize+' 毫米');
    $('dotPreview').style.setProperty('--mark',100*prefs.dotSize/52.3875+'%');
    const depth=prefs.cueDepth?(prefs.cueDepth>0?'前移 ':'后移 ')+Math.abs(prefs.cueDepth)+' cm':'默认';
    $('depthEnabled').checked=prefs.depthEnabled;
    $('cueDepth').disabled=$('depthReset').disabled=!prefs.depthEnabled;
    $('cueDepth').setAttribute('aria-valuetext',depth);
    $('depthText').textContent=prefs.depthEnabled?depth:'已锁定 · '+depth;
    $('volume').disabled=$('audition').disabled=!prefs.sound;
    $('linear').checked=prefs.linear;
    $('calibration').textContent=prefs.linear?'力度随回拉行程均匀增加。':'前段方便轻推，后段逐渐加力。';
    $('southpaw').checked=prefs.southpaw;$('sound').checked=prefs.sound;
  }
  paintOptions();
  $('matchCue').onclick=()=>chooseCue({cueModel:matchingCue(prefs)});
  function customize(open){
    $('cueBuilder').hidden=$('cueNote').hidden=!open;
    $('inspectCue').setAttribute('aria-expanded',String(open));
    if(open)equipment?.show('butt')
  }
  $('inspectCue').onclick=()=>customize($('cueBuilder').hidden);
  function openEquipment(rack){
    equipment?.close();
    equipment=equipmentPreview($('cuePreview'),prefs,rack);
  }
  function closeEquipment(){
    equipment?.close();equipment=null;customize(false);
  }
  return {prefs,preference,openEquipment,closeEquipment};
}
