// Compare two actual builds against an identical set of authoritative shots.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createPredictor} from '../play/predictor.js';
const check=process.argv.at(-1)==='--check';
const files=process.argv.slice(3,check?-1:undefined);
if(!files.length)throw Error('Usage: node lite/compare.mjs cases.json [old.wasm] current.wasm [--check]');
const {rows,table,seeds}=JSON.parse(readFileSync(process.argv[2],'utf8'));
const accepted=rows.filter(r=>!r.error);
if(!accepted.length)throw Error('No accepted shots');
// n, median, nearest-rank P95, arithmetic mean, maximum.
function stats(a){
  if(!a.length)return null;
  a.sort((x,y)=>x-y);
  const p=q=>a[Math.ceil(a.length*q)-1];
  return [a.length,p(.5),p(.95),a.reduce((x,y)=>x+y)/a.length,a.at(-1)].map(x=>+x.toFixed(3));
}
const result={seeds,columns:['n','p50','p95','mean','max'],units:{time:'ms',distance:'mm'},rejected:rows.filter(r=>r.error),builds:[]};
for(const path of files){
  const bytes=readFileSync(path), predict=await createPredictor(bytes,table);
  const groups={},durations=[];
  for(const {case:{state,action}} of accepted.slice(0,10))predict('preview',state,action);
  for(const ref of accepted){
    const {state,action}=ref.case;
    const start=performance.now(),r=predict('preview',state,action);
    durations.push(performance.now()-start);
    if(!r)throw Error(`Unexpected fallback in ${ref.group} row ${rows.indexOf(ref)}`);
    const g=groups[ref.group]??={total:0,first:0,pots:0,offTable:0,potted:0,truncated:0,cue:[],object:[],all:[],multi:[]};
    g.total++;
    g.potted+=Number(Object.keys(ref.pots).length>0);
    g.offTable+=Number(ref.out.length===r.off_table.length&&ref.out.every(k=>r.off_table.includes(k)));
    g.first+=Number(r.first===ref.first);
    g.pots+=Number(Object.keys(r.pots).length===Object.keys(ref.pots).length&&
      Object.keys(ref.pots).every(k=>ref.pots[k]===r.pots[k]));
    for(const path of Object.values(r.paths)){
      if(path.length!==r.ticks.length||path.some(p=>!p.every(Number.isFinite)))throw Error('Invalid trajectory');
    }
    if(r.truncated){g.truncated++;continue}
    for(const [k,origin] of Object.entries(state.balls)){
      if(k in r.pots||k in ref.pots||ref.out.includes(k)||r.off_table.includes(k))continue;
      const a=r.paths[k]?.at(-1)??origin,b=ref.end[k]??origin;
      const mm=Math.hypot(a[0]-b[0],a[1]-b[1])*1000;
      if(k==='cue'){
        g.cue.push(mm);
        if(ref.rails>=2)g.multi.push(mm);
      }else{
        if(ref.first===k&&r.first===k)g.object.push(mm);
        if(r.paths[k]||b[0]!==origin[0]||b[1]!==origin[1])g.all.push(mm);
      }
    }
  }
  for(const g of Object.values(groups))for(const k of ['cue','object','all','multi'])g[k]=stats(g[k]);
  result.builds.push({sha256:createHash('sha256').update(bytes).digest('hex'),size:bytes.length,
    time:stats(durations),groups});
}
console.log(JSON.stringify(result));

// Optional gate for the documented synthetic regression sets. Compare the
// newest build only. Timing varies by host and is deliberately not gated.
if(check){
  if(result.rejected.length)throw Error('Rejected reference shots');
  for(const [group,g] of Object.entries(result.builds.at(-1).groups)){
    if(g.first!==g.total||g.pots!==g.total||g.offTable!==g.total||g.truncated)
      throw Error(`Prediction outcome mismatch in ${group}`);
    for(const metric of ['cue','object','all','multi']){
      const d=g[metric];
      if(d&&(d[2]>1||d[4]>10))throw Error(`${group} ${metric} outside regression bounds`);
    }
  }
}
