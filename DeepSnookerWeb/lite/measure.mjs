// Test the actual shipped bytes and the same JS marshalling as the Web Worker.
import {readFileSync} from 'node:fs';
import {createPredictor} from '../play/predictor.js';

const {table,shots,poses}=JSON.parse(readFileSync(0,'utf8'));
const bytes=readFileSync(new URL('../play/lite.wasm',import.meta.url));
const start=performance.now(),predict=await createPredictor(bytes,table);
const init=performance.now()-start;
function evaluate(kind,cases,repeats){
  const results=[],ms=[];
  for(let i=0;i<32;i++){
    const {state,action}=cases[i%cases.length];
    predict(kind,state,action);
  }
  for(let i=0;i<repeats;i++)for(const {state,action} of cases){
    const t=performance.now(),result=predict(kind,state,action);
    ms.push(performance.now()-t);
    if(!result)throw Error('Unexpected server fallback in local benchmark');
    if(!i)results.push(result);
  }
  return {results,ms};
}
process.stdout.write(JSON.stringify({init,size:bytes.length,
  shots:evaluate('preview',shots,8),poses:evaluate('clearance',poses,3)}));
