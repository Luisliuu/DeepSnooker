// Shared by the select in Play, the Studio turntable and the lathe. Importing
// the catalogue alone must not load WebGL in a 2D game. Dimensions are in mm.
export const designs={
  ebony:{name:'黑檀通杆',code:'I',shaft:'ash',note:'白蜡木前节 · 四面黑檀插花 · 一体通杆'},
  olive:{name:'橄榄木',code:'II',shaft:'honey',note:'蜜色白蜡木 · 紫白紫镶线 · 黄铜接牙',
    joint:true,facing:'olive',lines:[0x622439,0xffe8b5,0x57203d]},
  rose:{name:'红花梨',code:'III',shaft:'maple',note:'虎纹枫木 · 红花梨四面插花 · 黄铜接牙',
    joint:true,facing:'rose',lines:[0xe5b772,0x20140f,0xffefcb]},
  snake:{name:'蛇纹木',code:'IV',shaft:'ash',note:'白蜡木 · 蛇纹木单面长插花 · 枫木宽镶线',
    facing:'snake',single:true,lines:[0xefcd8e,0x211416,0xf5d398],spacing:15},
  burl:{name:'黄金樟瘤',code:'V',shaft:'honey',note:'蜜色白蜡木 · 树瘤四面插花 · 酒红镶线',
    joint:true,facing:'burl',lines:[0xffdf9a,0x78252c,0x241210,0xe8b874],spacing:9},
  tulip:{name:'郁金香木',code:'VI',shaft:'maple',note:'虎纹枫木 · 郁金香木单面插花 · 黄铜接牙',
    joint:true,facing:'tulip',single:true,lines:[0x19433b,0xedc67e,0x27150f],spacing:14},
  macassar:{name:'条纹乌木',code:'VII',shaft:'smoked',note:'烟熏白蜡木 · 条纹乌木 · 银色金属箍与接牙',
    joint:true,silver:true,facing:'macassar',lines:[0xbcbfc0,0x19273b,0x4c8e92,0xe3e0ca],spacing:10},
  maple:{name:'枫木通杆',code:'VIII',shaft:'maple',note:'浅色虎纹枫木 · 黑檀长尖 · 双层枫木镶线',
    border:[0x663121,0xf8dea5]}
};

// A suggestion only. Changing the table never silently replaces a chosen cue.
const pairings={
  theatre:{walnut:'ebony',mahogany:'snake',graphite:'macassar'},
  club:{walnut:'burl',mahogany:'rose',graphite:'maple'},
  hall:{walnut:'olive',mahogany:'tulip',graphite:'macassar'}
};
export const matchingCue=({venue,finish})=>pairings[venue]?.[finish]??'ebony';

// Keep the names independent of the complete cue. A long ebony splice with
// maple veneers can just as well be ordered with an ash shaft and a joint.
export const shafts={
  ash:'原色白蜡木',honey:'蜜色白蜡木',smoked:'烟熏白蜡木',fine:'细剑白蜡木',
  maple:'虎纹枫木',birdseye:'鸟眼枫木'
};
export const butts={
  ebony:'四面黑檀',olive:'橄榄木',rose:'红花梨',snake:'蛇纹木',burl:'黄金樟瘤',
  tulip:'郁金香木',macassar:'条纹乌木',maple:'双线黑檀'
};
const valid=(items,k)=>typeof k==='string'&&Object.hasOwn(items,k);
export function cueParts(input){
  const opt=typeof input==='string'?{cueModel:input}:input;
  const base=valid(designs,opt.cueModel)?opt.cueModel:'ebony';
  const shaft=valid(shafts,opt.cueShaft)?opt.cueShaft:designs[base].shaft;
  const butt=valid(butts,opt.cueButt)?opt.cueButt:base;
  const joint=typeof opt.cueJoint==='boolean'?opt.cueJoint:!!designs[base].joint;
  const preset=designs[butt].shaft===shaft&&!!designs[butt].joint===joint?butt:null;
  return {shaft,butt,joint,preset,key:preset||[shaft,butt,Number(joint)].join('-')}
}

// Choosing a complete cue resets previous overrides. A partial director
// command, including an explicit false, leaves the other two parts intact.
export function configureCue(opt,patch){
  if(valid(designs,patch.cueModel)){
    opt.cueModel=patch.cueModel;
    delete opt.cueShaft;delete opt.cueButt;delete opt.cueJoint
  }
  if(valid(shafts,patch.cueShaft))opt.cueShaft=patch.cueShaft;
  if(valid(butts,patch.cueButt))opt.cueButt=patch.cueButt;
  if(typeof patch.cueJoint==='boolean')opt.cueJoint=patch.cueJoint
}
export function restoreCue(opt,prefix){
  try{
    const stored=JSON.parse(localStorage.getItem(prefix+'cueParts'));
    if(stored?.cueModel===opt.cueModel&&valid(designs,opt.cueModel))configureCue(opt,stored)
  }catch{}
}
export function saveCue(opt,prefix){
  const {cueModel,cueShaft,cueButt,cueJoint}=opt;
  try{
    localStorage.setItem(prefix+'cueModel',cueModel);
    localStorage.setItem(prefix+'cueParts',JSON.stringify({cueModel,cueShaft,cueButt,cueJoint}))
  }catch{}
}

// Shared controls for both clients. Keep the preview on the changed part.
export function cueControls(container,onChange){
  function field(label,key,items,detail){
    const wrap=document.createElement('label'),el=document.createElement('select');
    el.id=key;wrap.append(label,el);container.append(wrap);
    for(const [id,name] of Object.entries(items))el.add(new Option(name,id));
    el.onchange=()=>onChange({[key]:key==='cueJoint'?el.value==='true':el.value},detail);
    return el
  }
  const front=field('前节','cueShaft',shafts,'grain');
  const back=field('后把','cueButt',butts,'splice');
  const coupling=field('接牙','cueJoint',{false:'无 · 通杆',true:'有 · 分体'},'joint');
  return opt=>{
    const {shaft,butt,joint,preset}=cueParts(opt);
    front.value=shaft;back.value=butt;coupling.value=String(joint);
    const metal=designs[butt].silver?'银色':'黄铜';
    const note=preset?designs[preset].note:
      [shafts[shaft],butts[butt],joint?metal+'接牙':'一体通杆'].join(' · ');
    return {preset,note}
  }
}

// The web selector and Studio swatches use the same names and order.
export const cloths={
  classic:'经典绿呢',tournament:'赛事绿呢',emerald:'深翠短绒',vivid:'鲜绿台呢',
  pine:'松绿台呢',meadow:'草绿拉绒',brushed:'拉绒绿呢',teal:'蓝绿台呢'
};
