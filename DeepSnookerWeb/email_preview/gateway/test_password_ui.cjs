// Test the account page without live credentials, mail or network traffic.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const assert=require('node:assert/strict');
const path=require('node:path');
async function exercise(browser,en,width){
  const p=await browser.newPage({viewport:{width,height:820}});
  p.setDefaultTimeout(5000);
  const calls=[],errors=[];
  const email='practice-session@example.test';
  let approved=false,acceptLogin=true;
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async r=>{
    const url=new URL(r.request().url());
    if(url.origin!=='https://account.test')return r.abort();
    if(url.pathname===lobby)return r.fulfill({contentType:'text/html',body:'<p>Lobby</p>'});
    const name=url.pathname.replace(/^\/account\/?/,'');
    const files={'':'login.html','ui.css':'login.css','ui.js':'login.js','balls.css':'balls.css'};
    if(files[name])return r.fulfill({path:path.join(__dirname,files[name])});
    if(r.request().method()!=='POST')return r.fulfill({status:204});
    calls.push(name);
    if(name==='login'&&acceptLogin)return r.fulfill({json:{hasPassword:true,player:{
      id:1,email,avatar:1,bio:'',nickname:'Guest test',scope:'isolated'
    }}});
    if(name==='login')return r.fulfill({status:401,json:{error:'邮箱或密码不正确。'}});
    if(name==='send')return r.fulfill({json:{pending:{email,remaining:300,resend:120}}});
    if(name==='verify'){
      approved=true;
      return r.fulfill({json:{approved:{email,reset:en}}});
    }
    if(name==='set-password'&&approved)
      return r.fulfill({status:400,json:{passwordIssue:'distinct',error:'至少用 4 个不同字符，大小写算同一个。'}});
    return r.fulfill({json:{}});
  });
  const lobby=(en?'/en':'')+'/match';
  const invite=lobby+'#room=123456';
  await p.goto('https://account.test/account?next='+encodeURIComponent(lobby)+'#room=123456');
  await p.waitForSelector('#register');
  assert.match(await p.innerText('#intro'),en?/return to your invitation/:/返回邀请页面/);
  assert.equal(await p.getAttribute('#resume','href'),invite);
  assert.equal(await p.locator('#guestLinks a').count(),2);
  assert.equal(await p.getAttribute('#guestPractice','href'),(en?'/en':'')+'/practice');
  assert.ok((await p.getAttribute('#lang','href')).endsWith('#room=123456'));
  await p.fill('#email',email);
  await p.fill('#password','example password');
  await p.click('#get');
  await p.waitForURL('https://account.test'+invite);
  acceptLogin=false;
  calls.length=0;
  await p.goto('https://account.test/account'+(en?'?lang=en':''));
  await p.waitForSelector('#register');
  await p.click('#ruleTitle');
  assert.match(await p.innerText('#earlyRules'),/8–128/);
  await p.fill('#email',email);
  await p.fill('#password','short');
  await p.click('#get');
  await p.waitForSelector('#error:visible');
  assert.ok(calls.includes('login'));
  await p.click(en?'#forgot':'#register');
  assert.ok(await p.isVisible('#earlyRules'));
  assert.match(await p.innerText('#earlyRules'),en?/4 distinct/:/4 个不同/);
  await p.click('#get');
  await p.fill('#code','123456');
  await p.click('#go');
  await p.waitForSelector('#newPassword');
  assert.equal(await p.textContent('#earlyRules'),await p.textContent('#rules'));
  const before=calls.length;
  await p.fill('#newPassword','🌕'.repeat(6)+'e\u0301');
  assert.match(await p.innerText('#pwCount'),/^7 /);
  assert.match(await p.innerText('#pwHint'),en?/1 more character/:/1 个字符/);
  await p.fill('#confirm','different');
  await p.click('#savePassword');
  await p.fill('#newPassword','松间明月照我窗前');
  assert.match(await p.innerText('#pwCount'),/^8 /);
  assert.equal(await p.textContent('#pwHint'),'');
  assert.equal(await p.getAttribute('#newPassword','aria-invalid'),'false');
  await p.fill('#newPassword','🌕'.repeat(129));
  assert.match(await p.innerText('#pwHint'),en?/Remove 1/:/超出 1/);
  await p.fill('#newPassword','abc'.repeat(5));
  await p.click('#savePassword');
  assert.match(await p.innerText('#error'),en?/do not match/:/不一致/);
  await p.fill('#confirm','abc'.repeat(5));
  assert.equal(calls.length,before);
  await p.click('#savePassword');
  await p.waitForSelector('#pwHint:visible');
  assert.match(await p.innerText('#pwHint'),en?/4 distinct/:/4 个不同/);
  assert.equal(await p.getAttribute('#newPassword','aria-invalid'),'true');
  await p.fill('#newPassword','');
  assert.ok(!await p.isVisible('#pwHint'));
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);
  await p.close();
  console.log('PASS',en?'English reset':'Chinese setup',width);
}
async function guestPractice(browser,en){
  const p=await browser.newPage({viewport:{width:320,height:650},hasTouch:true});
  p.setDefaultTimeout(5000);
  let guest=true;
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{
    const pathname=new URL(r.request().url()).pathname;
    if(pathname==='/online.js'||pathname==='/online.css')
      return r.fulfill({path:path.join(__dirname,'../../home',pathname.slice(1))});
    return r.fulfill({contentType:'text/html',body:'<!doctype html><html data-page="practice" '+
      (guest?'data-guest="1"':'data-owner="example"')+
      '><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/online.css">'+
      '<script src="/online.js" defer></script></head><body><button id="start">Start</button></body></html>'});
  });
  const practice=(en?'/en':'')+'/practice';
  const url='https://account.test'+practice;
  await p.goto(url);
  await p.waitForSelector('#guestPrompt[open]');
  assert.equal(await p.getAttribute('#guestSignIn','href'),'/account?next='+encodeURIComponent(practice));
  assert.match(await p.innerText('#guestPolicy'),en?/gradually/:/逐步收紧/);
  await p.tap('#guestContinue');
  await p.tap('#start');
  assert.ok(await p.isHidden('#guestPrompt'));
  await p.reload();
  assert.ok(await p.isVisible('#guestPrompt'));
  await p.goto(url+'?mode=tutorial');
  assert.equal(await p.locator('#guestPrompt').count(),0);
  guest=false;
  await p.goto(url);
  assert.equal(await p.locator('#guestPrompt').count(),0);
  assert.deepEqual(errors,[]);
  await p.close();
  console.log('PASS guest practice reminder, member and tutorial exemption',en?'en':'zh');
}
(async()=>{
  const browser=await chromium.launch({channel:process.env.STUDIO_BROWSER||'chrome',headless:true});
  try{
    for(const en of [false,true])await guestPractice(browser,en);
    for(const width of [320,390,1280])for(const en of [false,true])await exercise(browser,en,width);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
