// Simulate failed browser requests without any network or credentials.
const {spawnSync}=require('node:child_process');
const {EventEmitter}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
if(process.argv[2]==='fixture'){
  const page=new EventEmitter();
  require('./browser-diagnostics.cjs').watch(page);
  const req={
    url:()=> 'http://private.invalid/api/friend/step?room=secret#private',
    postDataJSON:()=>({version:9,nonce:'secret',message:'private'})
  };
  page.emit('request',req);
  page.emit('response',{request:()=>req,status:()=>503,
    json:async()=>({error:'本桌正在处理其他请求，请稍后重试。',token:'secret'})});
  for(let n=0;n<100;n++)page.emit('response',{
    request:()=>({url:()=> 'http://private.invalid/api/friend/state?since=8&token=secret'}),
    status:()=>204
  });
  page.emit('requestfailed',{url:()=> 'http://private.invalid/unlisted/secret'});
  process.exitCode=Number(process.argv[3]);
}else{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ds-log-check-'));
  const folder=path.join(tmp,'ds-browser-log');
  const run=code=>{
    const r=spawnSync(process.execPath,[__filename,'fixture',String(code)],{
      env:{...process.env,RUNNER_TEMP:tmp,DS_BROWSER_LOG:'1'},encoding:'utf8'
    });
    assert.equal(r.status,code,r.stderr);
  };
  try{
    run(0);
    assert.ok(!fs.existsSync(folder));
    run(1);
    const [file]=fs.readdirSync(folder);
    const raw=fs.readFileSync(path.join(folder,file),'utf8'),log=JSON.parse(raw);
    assert.doesNotMatch(raw,/private|secret|nonce|token|message|unlisted|room=/);
    assert.equal(log.errors[0].reason,'table-busy');
    assert.equal(log.errors[0].version,9);
    assert.equal(log.recent.length,80);
    assert.ok(log.recent.every(e=>e.poll&&e.version===8));
    console.log('PASS failure only, bounded history, safe fields and busy reason');
  }finally{
    if(fs.existsSync(folder)){
      for(const name of fs.readdirSync(folder))fs.unlinkSync(path.join(folder,name));
      fs.rmdirSync(folder);
    }
    fs.rmdirSync(tmp);
  }
}
