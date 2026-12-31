// Synthetic records only. Exercise the real monitor bundle with all traffic intercepted.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.env.INSIGHT_BUNDLE||__dirname;
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const link=process.env.MONITOR_LINK||path.join(__dirname,'../email_preview/gateway/monitor_link.js');
const csp="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'";
const day=20813,start=day*86400-28800,now=start+17400;
const players=[0,1,299,300,1799,1800,7199,7200,35999,36000,107999,108000,359999,360000,360001].map((play,i)=>({
  id:i+1,name:i===14?'<b>打球的球友</b>':'测试球友 '+i,play,today:i===5?90:0,
  created:i===0?start-100*86400:i===1?start:i===2?start-1:start-(15-i)*86400,
  email:'x***@'+(i<5?'Example.com':i===5?'EXAMPLE.COM':i<11?'test.org':
    i===11?'one.research-lab.example':i===12?'second.example':'rare.example'),
  live:i===2?[{mode:'practice',desk:'P-DEMO',shots:7}]:[]
}));
function history(friend){
  const days=[],slots=[];
  for(let k=8;k>=0;k--){
    const d=day-k,t=start-k*86400;
    days.push([d,k===1?100:30,k===1?120:6000,k===1?101:190,0,t,k?t+86399:now]);
    for(let q=0;q<(k?96:20);q++){
      if(k===1&&q===66)continue;
      const n=q===0?1:3,v=friend?1:k===1&&q===0?60:k===1&&q===1?4:0;
      slots.push([d,q,n,n*v,v,t+900*q]);
    }
  }
  return {at:now,days,slots,estimates:friend?{}:{[day-1]:{values:[24,3200,101],hits:false,until:start-1,online:{0:[10,10]}}}};
}
const live={updated:now,used:0,cached:0,capacity:40,free:40,inactive:90,idle:300,absent:90,uptime:600,events:[],tables:[],
  counts:{opened:0,expired:0,full:0,resumed:0,idle:0,absent:0}};
async function verify(browser,width){
  const p=await browser.newPage({viewport:{width,height:910},hasTouch:width<700});
  p.setDefaultTimeout(5000);
  const errors=[],calls={live:0,members:0,history:0};
  let state='ok';
  p.on('pageerror',e=>errors.push(String(e)));
  p.on('console',m=>{if(/security policy/i.test(m.text()))errors.push(m.text())});
  await p.clock.install({time:new Date(now*1000)});
  await p.clock.pauseAt(new Date((now+2)*1000));
  await p.route('**/*',route=>{
    const key=new URL(route.request().url()).pathname;
    switch(key){
      case '/monitor':return route.fulfill({body:read('index.html'),contentType:'text/html',headers:{'Content-Security-Policy':csp}});
      case '/monitor/ui.css':return route.fulfill({body:read('ui.css'),contentType:'text/css'});
      case '/monitor/ui.js':return route.fulfill({body:read('ui.js')+'\n;\n'+fs.readFileSync(link,'utf8'),contentType:'text/javascript'});
      case '/notices/board.css':return route.fulfill({body:read('board.css'),contentType:'text/css'});
      case '/notices/inbox.js':return route.fulfill({body:read('inbox.js'),contentType:'text/javascript'});
      case '/monitor/comments':return route.fulfill({json:{comments:[{kind:'idea',message:'测试建议',created:now}],next:null}});
      case '/home/mark.svg':return route.fulfill({body:'<svg xmlns="http://www.w3.org/2000/svg"/>',contentType:'image/svg+xml'});
      case '/monitor/data':
        calls.live++;
        if(state==='logout')return route.fulfill({status:401,json:{}});
        return route.fulfill({json:{...live,friend:{...live,capacity:8,free:8}}});
      case '/monitor/players/data':
        calls.members++;
        if(state==='denied')return route.fulfill({status:401,json:{}});
        return route.fulfill({json:{now:now+15*(calls.members-1),users:state==='empty'?[]:players}});
      case '/monitor/history':
        calls.history++;
        return route.fulfill({json:{...history(false),friend:history(true)}});
      default:errors.push('Unexpected '+key);return route.abort();
    }
  });
  const shot=async name=>{
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflow '+width);
    if(process.env.DASHBOARD_SHOTS&&[1280,390].includes(width))
      await p.screenshot({path:path.join(process.env.DASHBOARD_SHOTS,name+'-'+width+'.png'),fullPage:true});
  };
  const click=id=>p.locator('#'+id).dispatchEvent('click');
  await p.goto('http://127.0.0.1:39395/monitor');
  await p.waitForSelector('#livePlayers');
  assert.equal(await p.locator('#managePlayers').count(),1);
  assert.match(await p.innerText('#livePlayers'),/P-DEMO/);
  if(await p.locator('#open-inbox').count()){
    assert.equal(await p.locator('#monitorTabs > *:visible').count(),5);
    await click('open-inbox');await p.waitForSelector('#inbox-list p');
    assert.equal(await p.innerText('#inbox-list p'),'测试建议');
    await p.locator('#inbox [data-dismiss]').dispatchEvent('click');
    await p.waitForSelector('#inbox',{state:'hidden'});
  }
  await click('playerBtn');await p.waitForSelector('#memberCount');
  assert.equal(await p.innerText('#memberCount'),'15');
  assert.equal(await p.innerText('#memberActive'),'1 人');
  assert.equal(await p.innerText('#memberPlayed'),'14 人');
  assert.equal(await p.innerText('#newToday'),'今日新增 1 人');
  assert.equal(await p.innerText('#growthPoint'),'12/26 · 新增 1 · 累计 15');
  assert.match(await p.innerText('#growthTotal'),/新增 14 人 · 期初 1 人/);
  assert.deepEqual(await p.locator('.domainList b').allTextContents(),['6','5','4']);
  assert.deepEqual(await p.locator('.domainList span').allTextContents(),['example.com','test.org','其他']);
  assert.match(await p.locator('.ring').evaluate(el=>getComputedStyle(el).backgroundImage),/conic-gradient/);
  assert.deepEqual(await p.locator('.tier b').allTextContents(),['2','2','2','2','2','2','2','1']);
  assert.equal(await p.innerText('#memberMedian'),'06:00:00');
  assert.equal(await p.locator('.leader').count(),10);
  assert.equal(await p.locator('.leader span').first().innerText(),'<b>打球的球友</b>');
  assert.equal(await p.locator('.leader span b').count(),0);
  await shot('players');
  assert.equal(await p.innerText('#domainToggle'),'展开全部（5 种）');
  assert.equal(await p.locator('#domainRows').textContent(),'');
  await click('domainToggle');
  assert.equal(await p.getAttribute('#domainToggle','aria-expanded'),'true');
  assert.match(await p.innerText('#domainSummary'),/5 种后缀 · 15 个账号 · 仅 1 人使用的后缀有 2 种/);
  const counts=p.locator('#domainRows b');
  assert.deepEqual(await counts.allTextContents(),['1','1','2','5','6']);
  assert.deepEqual(await p.locator('#domainRows .domainGrid span:first-child').allTextContents(),
    ['one.research-lab.example','second.example','rare.example','test.org','example.com']);
  assert.deepEqual(await p.locator('#domainRows .domainGrid span:nth-child(3)').allTextContents(),['6.7%','6.7%','13.3%','33.3%','40.0%']);
  assert.doesNotMatch(await p.innerText('#domainRows'),/其他|@|\*\*\*/);
  await shot('suffix');
  await p.selectOption('#domainSort','desc');
  assert.deepEqual(await counts.allTextContents(),['6','5','2','1','1']);
  await click('domainToggle');
  assert.equal(await p.getAttribute('#domainToggle','aria-expanded'),'false');
  assert.equal(await counts.count(),0);
  await click('domainToggle');
  assert.deepEqual(await counts.allTextContents(),['6','5','2','1','1']);
  await p.selectOption('#rankPeriod','today');
  assert.equal(await p.locator('.leader').count(),1);
  assert.equal(await p.locator('.leader strong').innerText(),'00:01:30');
  await p.selectOption('#growthType','sum');await p.selectOption('#growthDays','7');
  assert.equal(await p.locator('#growthPlot circle').count(),7);
  await click('growthPrev');assert.match(await p.innerText('#growthPoint'),/12\/25 .*累计 14/);
  await p.selectOption('#growthDays','90');
  assert.deepEqual(calls,{live:1,members:1,history:0});
  await click('histBtn');await p.waitForSelector('#heat button');
  assert.equal(await p.locator('#heat button').count(),168);
  assert.match(await p.innerText('#heatTop'),/周五 00:00–01:00 · 平均 约 2.2 人/);
  assert.equal(await p.locator('#heat .projected').count(),1);
  assert.equal(await p.locator('#heat .hmempty').count(),19);
  await click('healthSummary');
  assert.match(await p.innerText('#healthSummary'),/1 天需核对/);
  const issue=await p.innerText('#healthBody');
  for(const part of ['峰值 60','人均仅 1.2 秒','人均仅 1.01 杆','首处 16:30','有估算'])assert.ok(issue.includes(part),issue);
  await shot('heat');
  await click('switchEstimates');assert.match(await p.innerText('#heatTop'),/平均 7.2 人/);
  assert.equal(await p.locator('#heat .projected').count(),0);
  await click('switchEstimates');await p.selectOption('#heatDays','30');
  assert.equal(await p.inputValue('#window'),'30');
  assert.match(await p.innerText('#heatTop'),/平均 约 1.1 人/);
  await p.selectOption('#window','90');assert.equal(await p.inputValue('#heatDays'),'90');
  await click('friendBtn');assert.match(await p.innerText('#healthSummary'),/1 天需核对/);
  assert.doesNotMatch(await p.innerText('#healthBody'),/峰值 60/);
  await click('playerBtn');await click('histBtn');await click('liveBtn');await click('playerBtn');
  assert.deepEqual(calls,{live:1,members:1,history:1});
  const advance=async()=>{
    const response=p.waitForResponse(r=>r.url().endsWith('/monitor/data'));
    await p.clock.runFor(5000);await response;
    // Use the selector engine under the real CSP. The page clock is paused
    // and the final 401 hides the button, but refresh still re-enables it.
    await p.locator('#retry:enabled').waitFor({state:'attached'});
  };
  await advance();await advance();
  assert.equal(calls.members,1);await advance();
  await p.getByText(/北京时间 04:50:15/).waitFor();
  assert.deepEqual(await counts.allTextContents(),['6','5','2','1','1']);
  state='empty';await advance();await advance();await advance();
  await p.getByText('暂无注册账号',{exact:true}).waitFor();
  assert.equal(calls.members,3);
  assert.equal(await p.isHidden('#domainToggle'),true);
  assert.equal(await p.isHidden('#domainDetail'),true);
  assert.equal(await p.locator('#domainRows').textContent(),'');
  assert.equal(await p.innerText('#memberMedian'),'—');
  state='denied';await advance();await advance();await advance();
  await p.getByText(/账号统计暂不可用/).waitFor();
  assert.equal(await p.innerText('#leaders'),'');
  assert.deepEqual(calls,{live:10,members:4,history:1});
  state='logout';await advance();await p.waitForSelector('#entry');
  for(const id of ['leaders','heat','livePlayers','healthBody','tiers','domains','domainRows','domainSummary','growthPlot'])
    assert.equal(await p.locator('#'+id).textContent(),'');
  assert.deepEqual(errors,[]);
  console.log('OK '+width+'px: all suffixes, sorting, time zones, rankings, health & heat, 45s cadence, clearing');
  await p.close();
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{for(const width of [1280,780,390,340])await verify(browser,width)}
  finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
