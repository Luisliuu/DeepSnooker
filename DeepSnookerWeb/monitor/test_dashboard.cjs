// Synthetic, anonymous snapshots only. No service, credentials or network required.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const now=Math.floor(Date.now()/1000),day=Math.floor((now+28800)/86400);
const table={shots:3,quiet:15,seen:2,busy:false,age:331,remaining:83};
const main={updated:now,used:3,free:29,capacity:32,cached:7,inactive:180,absent:90,idle:3600,uptime:4829,
 counts:{opened:74,expired:24,full:0,absent:11,idle:21,resumed:13},
 tables:['practice','local','ai'].map((mode,i)=>({...table,mode,slot:i+3})),
 events:[{slot:4,kind:'opened',ago:23}]};
const other={...main,capacity:8,free:5,cached:0,events:[{slot:2,kind:'opened',ago:2}],
 matchmaking:{day,queued:3,confirming:2,longest_ms:72000,waiting_ms:96000,
   days:[[day-7,2,40000],[day-1,3,60000],[day,1,200000]]},
 tables:['playing','waiting','finished'].map((phase,i)=>({...table,slot:i+1,phase,mode:'friend',
  players:i===1?1:2,connected:i===0?2:1,viewers:i===0?3:0,shots:i===1?0:4,
  frame:i===1?0:1,elapsed:i===1?0:190}))};
function stats(f){
 const s={at:now,days:[],slots:[],audience:[],frames:[]};
 for(let i=6;i>=0;i--){
   const d=day-i,t=d*86400-28800;
   s.days.push([d,f?13-i:58-i,3049,62,0,t,i===0?now:t+86399]);
   for(let j=0;j<96&&t+j*900<=now;j++){
     const n=(j%12+1),players=f?n:n+6;
     s.slots.push([d,j,10,players*6,players,t+j*900]);
     if(f)s.audience.push([d,j,10,12,4,26,8,17,5]);
   }
   if(f)s.frames.push([d,15,10,3291,1]);
 }
 const online=Object.fromEntries(Array.from({length:96},(_,q)=>[q,[f?27:50,q===88?(f?8:16):6]]));
 s.estimates={[day-1]:{values:[f?151:938,1008000,f?62:33650],hits:!f,until:day*86400-28801,online}};
 return s;
}
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const failures=[];
 try{
 for(const width of [1280,390,340]){
   let state='ok';
   const p=await browser.newPage({viewport:{width,height:width>600?850:844},hasTouch:width<600});
   require('../../tools/browser-diagnostics.cjs').watch(p);
   p.on('pageerror',e=>failures.push(String(e)));
   p.setDefaultTimeout(6000);
   await p.route('**/*',async route=>{
     const resource=new URL(route.request().url()).pathname.replace('/monitor','');
     if(['/data','/history'].includes(resource)){
       if(state==='logout')return route.fulfill({status:401,json:{}});
       const history=resource==='/history';
       return route.fulfill({json:{...(history?stats(false):main),friend:state==='bad'?null:history?stats(true):other}});
     }
     if(resource==='/home/mark.svg')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'});
     return route.fulfill({path:path.join(__dirname,resource||'index.html')});
   });
   const shot=async name=>{
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width+' '+name);
     if(process.env.DASHBOARD_SHOTS&&width>350)await p.screenshot({path:path.join(process.env.DASHBOARD_SHOTS,name+'-'+width+'.png'),fullPage:true});
   };
   await p.goto('http://127.0.0.1:39395/monitor');
   await p.waitForSelector('#friendRows tr');
   assert.equal(await p.innerText('#watchNow'),'3');
   assert.equal(await p.innerText('#playingNow'),'2');
   assert.equal(await p.innerText('#mqPeople'),'3 人');
   assert.equal(await p.innerText('#mqConfirm'),'含 2 人确认中');
   assert.equal(await p.innerText('#mqLongest'),'00:01:12');
   assert.equal(await p.innerText('#mqMean'),'平均 32.0 秒');
   assert.equal(await p.innerText('#mqPairs'),'1 次');
   assert.equal(await p.innerText('#mqAverage'),'1 分 40 秒');
   await p.selectOption('#matchPeriod','7');
   assert.equal(await p.innerText('#mqPairs'),'4 次');
   assert.equal(await p.innerText('#mqAverage'),'32.5 秒');
   await p.selectOption('#matchPeriod','30');
   assert.equal(await p.innerText('#mqAverage'),'25.0 秒');
   await p.selectOption('#matchPeriod','1');
   assert.equal(await p.locator('#friendMap span').count(),8);
   assert.equal(await p.locator('#map span').count(),32);
   assert.equal(await p.locator('#friendRows tr').nth(1).locator('td').nth(6).innerText(),'—');
   await shot('live');
   if(process.env.DASHBOARD_SHOTS)await p.locator('#matching').screenshot({
     path:path.join(process.env.DASHBOARD_SHOTS,'queue-'+width+'.png')
   });
   await p.click('#histBtn');await p.waitForSelector('#primaryBtn');
   assert.equal(await p.innerText('#people'),'58');
   await p.selectOption('#dayPick',String(day-1));
   assert.equal(await p.innerText('#people'),'约 938');
   assert.match(await p.innerText('#hours'),/约 280 时/);
   assert.match(await p.innerText('#hits'),/约 33650/);
   assert.match(await p.innerText('#dayInfo'),/估算/);
   assert.match(await p.innerText('#daily'),/约 938/);
   assert.equal(await p.innerText('#mean'),'约 5');
   assert.equal(await p.innerText('#peak'),'约 16');
   assert.match(await p.innerText('#when'),/22:00–22:15/);
   assert.match(await p.innerText('#point'),/均值 约 5 · 峰值 约 16/);
   await p.selectOption('#resolution','1');
   assert.match(await p.innerText('#point'),/22:00–22:15/);
   await p.selectOption('#trend','meanOnline');
   assert.match(await p.innerText('#dayInfo'),/平均在线（估算）5 人/);
   await p.selectOption('#trend','high');
   assert.match(await p.innerText('#dayInfo'),/在线峰值（估算）16 人/);
   assert.match(await p.innerText('#daily'),/22:00–22:15/);
   await shot('estimate');
   await p.click('#switchEstimates');
   assert.equal(await p.innerText('#people'),'57');
   assert.equal(await p.innerText('#mean'),'7.5');
   assert.equal(await p.innerText('#peak'),'18');
   assert.doesNotMatch(await p.innerText('#dayInfo'),/估算/);
   assert.doesNotMatch(await p.innerText('#hits'),/约/);
   await p.click('#switchEstimates');
   await p.click('#friendBtn');
   assert.equal(await p.innerText('#people'),'约 151');
   assert.equal(await p.innerText('#mean'),'约 2.7');
   assert.equal(await p.innerText('#peak'),'约 8');
   await p.selectOption('#hourKind','players');
   assert.doesNotMatch(await p.innerText('#point'),/约/);
   await p.selectOption('#hourKind','active');
   assert.doesNotMatch(await p.innerText('#hits'),/约/);
   await p.click('#today');
   assert.doesNotMatch(await p.innerText('#mean'),/约/);
   await p.click('#friendBtn');
   assert.equal(await p.innerText('#people'),'13');
   assert.equal(await p.innerText('#topWatch'),'5 人');
   await p.selectOption('#hourKind','viewers');await p.selectOption('#trend','gameTime');
   assert.equal(await p.locator('#byHour svg').count(),1);
   assert.equal(await p.locator('#roundRows tr').count(),7);
   await shot('history');
   await p.click('#primaryBtn');
   assert.equal(await p.innerText('#people'),'58');
   assert.ok(await p.isHidden('#matchStats'));
   await p.click('#liveBtn');state='bad';await p.click('#retry');
   await p.waitForSelector('#friendEmpty.warn');
   assert.equal(await p.innerText('#mqPeople'),'—');
   assert.equal(await p.innerText('#mqPairs'),'—');
   assert.equal(await p.locator('#rows tr').count(),3);
   state='logout';await p.click('#retry');
   await p.waitForSelector('#entry');
   assert.equal(await p.locator('#friendRows tr').count(),0);
   assert.equal(await p.locator('#daily tr').count(),0);
   await p.close();console.log('OK '+width+'px live, charts, degraded feed, logout');
 }
 assert.deepEqual(failures,[]);
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
