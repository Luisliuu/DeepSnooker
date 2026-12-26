import {createPredictor} from './predictor.js';

async function load(table){
  const response=await fetch(new URL('./lite.wasm',import.meta.url),{credentials:'same-origin'});
  if(!response.ok)throw Error('Missing prediction module');
  return createPredictor(await response.arrayBuffer(),table);
}
let ready;
self.onmessage=async({data:{id,kind,state,action,table}})=>{
  try{
    ready??=load(table);
    const predict=await ready;
    if(kind==='prepare')return;
    self.postMessage({id,result:predict(kind,state,action)});
  }catch{
    self.postMessage({id,failed:true});
  }
};
