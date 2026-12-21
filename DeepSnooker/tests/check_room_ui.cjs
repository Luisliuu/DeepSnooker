// Small DOM/Canvas doubles exercise the real startup scripts without a network or browser.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=process.argv[2]||path.join(__dirname,'..','room');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const noop=()=>{};
const state={version:1,preset:'practice',mode:'practice',cloth:'standard',shots:0,turn:0,on:'any',
  balls:{cue:[.45,1.6],red1:[1,1.6]},scores:[0,0],best:0,break_score:0};
async function start(opts={}){
  const metrics={frames:0,rounded:0,arcs:0,errors:[]};
  const gradient=()=>({addColorStop:noop});
  function canvas(){
    if(opts.noCanvas)return null;
    return new Proxy({
      getTransform:()=>({a:1}),drawImage(){if(opts.paintError)throw new Error('paint blocked');metrics.frames++},
      roundRect:opts.legacy?undefined:()=>metrics.rounded++,arcTo(){metrics.arcs++},
      createRadialGradient:gradient,createLinearGradient:gradient,
      getImageData(){
        if(opts.privacy)throw new Error('Pixel reads are blocked');
        return {data:new Uint8ClampedArray(8)}
      }
    },{get:(target,key)=>key in target?target[key]:noop});
  }
  function element(){
    return {clientWidth:900,style:{setProperty:noop},classList:{toggle:noop,remove:noop},hidden:true,open:false,
      textContent:'',insertAdjacentHTML:noop,removeAttribute:noop,setAttribute:noop,addEventListener:noop,
      getContext:canvas,showModal(){this.open=true},querySelectorAll:()=>[]};
  }
  const el=Object.fromEntries([...read('index.html').matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],element()]));
  const context=vm.createContext({document:{getElementById:id=>el[id],querySelectorAll:()=>[],
      createElement:element,addEventListener:noop},window:{devicePixelRatio:1,addEventListener:noop},
    location:{protocol:'http:',host:'127.0.0.1:8765'},ResizeObserver:class{observe(){}},
    setInterval:noop,setTimeout:noop,clearTimeout:noop,clearInterval:noop,cancelAnimationFrame:noop,
    console:{warn:noop,error:(...args)=>metrics.errors.push(args.join(' '))},
    async fetch(url){
      assert.ok(url.startsWith('/api/state'));
      if(opts.offline)throw new Error('offline');
      if(opts.blocked)return {status:403,ok:false,json:async()=>{throw new Error('no body')}};
      return {status:url.includes('?since=')?204:200,ok:true,json:async()=>({state,last:null})};
    }});
  if(opts.legacy)vm.runInContext('Array.prototype.at=undefined',context);
  for(const name of ['client.js','board.js','table.js','desk.js','room.js'])vm.runInContext(read(name),context,{filename:name});
  await new Promise(resolve=>setImmediate(resolve));
  return {el,metrics,showLine:()=>vm.runInContext(`
    lastPlan={level:'precise',position_model:'position_v1',strategy:'attack',decisions:[],
      sequence:[{target:'red15',pocket:'LT',action:{drive:1},cue:[.68,3.10]}],alternatives:[],
      reason:'test',context:{lead:0,remaining:147}};
    $('analysis').onclick()`,context),showMaster:()=>vm.runInContext(`
    lastPlan={model:'pot_v1',strategy:'attack',decisions:[],alternatives:[],
      reason:'test',context:{lead:0,remaining:7}};
    $('analysis').onclick()`,context),poll:()=>vm.runInContext('poll()',context)};
}
(async()=>{
  // Headers can arrive before the body stream is aborted. Keep non-2xx
  // responses and malformed JSON distinct from transport interruptions.
  for(const [status,error] of [[200,new DOMException('timeout','AbortError')],
      [200,new TypeError('stream closed')],[200,new SyntaxError('bad JSON')],
      [410,new TypeError('stream closed')]]){
    const calls=[];
    const client=vm.runInNewContext(read('client.js')+'\nSnookerClient',{
      document:{},async fetch(url,options){
        calls.push([url,options.method||'GET']);
        return {status,ok:status===200,json:async()=>{throw error}};
      }
    });
    const interrupted=status===200&&error.name!=='SyntaxError';
    const check=e=>interrupted ? e===error : e.status===status;
    await assert.rejects(client.request('state'),check);
    await assert.rejects(client.request('step',{version:1}),check);
    assert.deepEqual(calls,[['/api/state','GET'],['/api/step','POST']]);
  }
  for(const opts of [{},{legacy:true},{privacy:true}]){
    const {el,metrics}=await start(opts);
    console.log(JSON.stringify(opts),el.status.textContent,'frames',metrics.frames);
    assert.ok(metrics.frames>0);
    assert.equal(el.shoot.disabled,false);
    assert.equal(el.problem.hidden,true);
    if(opts.legacy)assert.ok(metrics.arcs>0);
  }
  assert.ok(read('index.html').includes('value="master"'));
  const master=await start({});
  master.showMaster();
  assert.ok(master.el.dialog.open);
  assert.match(master.el.content.innerHTML,/大师.*13/);
  assert.ok(read('index.html').includes('value="century"'));
  assert.ok(read('index.html').includes('value="precise"'));
  const line=await start({});
  line.showLine();
  assert.match(line.el.content.innerHTML,/精控连杆.*预计球路.*红球 15.*0.68/);
  const opts={offline:true};
  const app=await start(opts);
  assert.match(app.el.status.textContent,/重连/);
  assert.equal(app.el.shoot.disabled,true);
  opts.offline=false;
  await app.poll();
  assert.equal(app.el.shoot.disabled,false);
  assert.ok(app.metrics.frames>0);
  const denied=await start({blocked:true});
  assert.match(denied.el.problemDetail.textContent,/403/);
  for(const options of [{noCanvas:true},{paintError:true}]){
    const missing=await start(options);
    await missing.poll();
    assert.match(missing.el.status.textContent,/绘制/);
    assert.equal(missing.el.problem.hidden,false);
    assert.equal(missing.el.shoot.disabled,true);
  }
  console.log('Rendering, blocked requests, disconnect and recovery passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
