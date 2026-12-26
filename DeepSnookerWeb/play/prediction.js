// This channel only handles disposable aiming results. It never receives a
// cookie value, a session identifier, the live room object or a shot command.
export function aimingEngine(remote){
  let worker,serial=0,disabled=false,warm=false;
  const jobs=new Map();
  function stop(){
    disabled=true;
    worker?.terminate();
    for(const finish of jobs.values())finish(null);
    jobs.clear();
  }
  function start(){
    worker=new Worker(new URL('./predict-worker.js',import.meta.url.replace(/\/en\/(?:lang-[a-f0-9]{12}\/)?static\//,'/static/')),{type:'module'});
    worker.onerror=e=>{e.preventDefault();stop()};
    worker.onmessageerror=stop;
    worker.onmessage=({data})=>{
      if(data.failed){stop();return}
      warm=true;
      jobs.get(data.id)?.(data.result);
    };
  }
  // Load the public table and WASM alongside the renderer. No room, pose
  // or server read is needed until the player is actually ready to aim.
  function prepare(table){
    if(disabled||worker)return;
    try{
      start();
      worker.postMessage({kind:'prepare',table});
    }catch{stop()}
  }
  // A long WebGL frame can stall the page while a worker reply is already
  // queued. Require several turns of the event loop before disabling WASM.
  // A responsive page still times out after 4 s cold or 1 s warm.
  function watch(){
    const interval=warm?250:1000;
    let remaining=4,timer=setTimeout(tick,interval);
    function tick(){
      if(--remaining)timer=setTimeout(tick,interval);
      else stop();
    }
    return ()=>clearTimeout(timer);
  }
  function local(kind,state,action,table,signal){
    return new Promise(resolve=>{
      const id=++serial,initial=!worker;
      try{
        if(initial)start();
        const unwatch=watch();
        const cancel=()=>jobs.get(id)?.(null);
        jobs.set(id,result=>{
          unwatch();
          signal?.removeEventListener('abort',cancel);
          jobs.delete(id);
          resolve(result);
        });
        signal?.addEventListener('abort',cancel,{once:true});
        const {balls,cloth,cue_profile}=state;
        worker.postMessage({id,kind,action,state:{balls,cloth,cue_profile},table:initial?table:null});
      }catch{stop();resolve(null)}
    });
  }
  return {
    prepare,
    get local(){return !disabled},
    async request(kind,body,state,table,signal){
      if(kind!=='preview'&&kind!=='clearance')throw Error('Invalid prediction');
      if(signal?.aborted||body.version!==state.version)throw Error('Stale prediction');
      if(!disabled&&state.cloth!=='replay'){
        const result=await local(kind,state,body.action,table,signal);
        if(signal?.aborted)throw Error('Cancelled prediction');
        if(result)return result;
      }
      return remote(kind,body);
    }
  };
}
