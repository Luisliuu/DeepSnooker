// Launches an isolated editor with a temporary signing device and a fake website.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright');
const {spawn}=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
  const child=spawn(process.env.STUDIO_PYTHON||'python',['-B','-X','utf8',path.join(__dirname,'test_news.py'),'--fixture'],{stdio:['pipe','pipe','inherit']});
  let browser;
  try{
    const [url,remote,home]=JSON.parse(await new Promise((res,rej)=>{
      child.stdout.once('data',res);child.once('exit',()=>rej(Error('Fixture terminated')));
    }));
    browser=await chromium.launch({channel:'chrome',headless:true});
    const page=await browser.newPage({viewport:{width:1280,height:900}});
    const manager=await browser.newPage({viewport:{width:390,height:840}});
    const fail=[];
    for(const win of [page,manager]){
      win.on('pageerror',e=>fail.push(e.name));
      win.setDefaultTimeout(5400);
      win.on('dialog',d=>d.accept());
    }
    const click=(id,w=page)=>w.click('#'+id);
    const button=(w,text)=>w.getByRole('button',{name:text,exact:true}).first().click();
    const wait=(w,t)=>w.locator('#status').filter({hasText:t}).waitFor();
    const done=async(w)=>{await click('accept',w);await w.locator('#refresh:enabled').waitFor()};
    const original=fs.readFileSync(home);
    assert.equal((await manager.request.get(remote)).status(),401);
    await manager.context().addCookies([{name:'mock',value:'admin',url:remote}]);
    await page.goto(url);await wait(page,'已读取');
    await manager.goto(remote);await wait(manager,'已读取');
    await page.fill('#title','练习更新');await page.fill('#text','保留球局。\n</script><b>测试</b>');
    await click('ticker');await click('publish');await wait(page,'请设置');await click('hour');
    await page.click('#english summary');await page.fill('#titleEn','Practice');await page.fill('#textEn','Keep playing.');
    await click('en');assert.equal(await page.innerText('#bottom h3'),'Practice');
    await wait(page,'草稿已保存在本机');
    await page.reload();await wait(page,'已读取');assert.equal(await page.inputValue('#title'),'练习更新');
    await click('publish');await click('cancel');assert.deepEqual(fs.readFileSync(home),original);
    await click('publish');await done(page);
    await manager.fill('#title','好友赛');await manager.fill('#text','报名开始');await click('important',manager);
    await click('publish',manager);await done(manager);await wait(manager,'其他管理员');
    await click('refresh',manager);await wait(manager,'已读取');
    await click('publish',manager);await done(manager);
    await manager.locator('article').filter({hasText:'练习更新'}).getByText('置顶',{exact:true}).click();
    await done(manager);
    assert.equal(await manager.locator('article b').first().textContent(),'练习更新');
    const copy=fs.readFileSync(home,'utf8');
    for(const lang of ['zh','en']){
      const view=await browser.newPage();
      await view.route('**/*',route=>route.abort());
      await view.setContent(copy.replace('lang="zh-CN"','lang="'+lang+'"'),{waitUntil:'domcontentloaded'});
      const entries=view.locator('.maintenance strong');
      assert.equal(await entries.count(),2);
      assert.equal(await entries.first().innerText(),lang==='zh'?'置顶 · 练习更新':'Pinned · Practice');
      assert.equal(await view.locator('.maintenance b').count(),0);
      await view.evaluate(()=>{Date.now=()=>4200000000000;window.dispatchEvent(new Event('pageshow'))});
      assert.equal(await entries.count(),1);await view.close();
    }
    await click('refresh');await page.locator('article').filter({hasText:'好友赛'}).getByText('编辑',{exact:true}).click();
    await page.fill('#title','好友赛报名');await click('publish');await done(page);await click('reset');
    await page.fill('#title','维护提醒');await page.fill('#text','预约公告仅在指定时间展示。');await click('later');
    await click('publish');await done(page);await wait(page,'预约已保存');
    await button(page,'取消预约');await done(page);
    await button(page,'历史记录');await button(page,'复制重发');
    assert.equal(await page.inputValue('#start'),'');
    await button(page,'展示中');await click('reset');
    if(process.env.PREVIEW_FILE)await page.screenshot({path:process.env.PREVIEW_FILE,fullPage:true});
    await button(page,'撤下');await done(page);
    assert.equal(await page.locator('article').count(),1);
    await click('refresh',manager);await manager.locator('article').filter({hasText:'好友赛报名'}).waitFor();
    assert(await manager.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await click('reset',manager);
    const zh='第一段\n\n'+'这是一段模拟测试文案。'.repeat(150).slice(0,1062);
    const en='First line.\n'+'B'.repeat(1294);
    await manager.fill('#title','长公告检查');await manager.fill('#text',zh);
    await manager.click('#english summary');await manager.fill('#titleEn','Announcement');await manager.fill('#textEn',en);
    await click('pinned',manager);await click('publish',manager);await done(manager);
    const rich=fs.readFileSync(home,'utf8');
    for(const lang of ['zh','en']){
      for(const [width,height] of [[320,650],[390,844],[1366,768],[844,390]]){
        const view=await browser.newPage({viewport:{width,height}});
        await view.route('**/*',route=>route.abort());
        await view.setContent(rich.replace('lang="zh-CN"','lang="'+lang+'"'),{waitUntil:'domcontentloaded'});
        const mini=view.locator('.maintenance').first();
        assert((await mini.boundingBox()).height<146);
        assert((await mini.innerText()).length<180);
        assert(await view.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        const heightBefore=await view.evaluate(()=>document.documentElement.scrollHeight);
        await mini.getByRole('button',{name:lang==='zh'?/展开全文/:/Read more/}).click();
        const dialog=view.locator('dialog[open]');
        assert((await dialog.textContent()).includes(lang==='zh'?zh:en));
        assert(await dialog.evaluate(el=>el.offsetWidth<=innerWidth&&el.offsetHeight<innerHeight));
        assert.equal(heightBefore,await view.evaluate(()=>document.documentElement.scrollHeight));
        const scroll=dialog.locator('[tabindex="0"]');
        await scroll.evaluate(n=>n.scrollTop=n.scrollHeight);
        assert(await scroll.evaluate(n=>n.scrollTop>0&&n.scrollWidth<=n.clientWidth+1));
        await dialog.getByRole('button',{name:lang==='zh'?'收起':'Close'}).click();
        assert.equal(await view.locator('dialog[open]').count(),0);
        await view.close();
      }
    }
    const row=manager.locator('article').filter({hasText:'长公告检查'});
    await row.locator('summary').click();
    await row.locator('p').waitFor();
    assert(await row.getByText('撤下',{exact:true}).isVisible());
    assert(await row.getByText('删除',{exact:true}).isVisible());
    assert(await manager.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await row.getByText('撤下',{exact:true}).click();await done(manager);
    await button(manager,'历史记录');
    const old=manager.locator('article').filter({hasText:'长公告检查'}).first();
    await old.getByRole('button',{name:'删除'}).click();await click('cancel',manager);
    await old.getByRole('button',{name:'删除'}).click();await done(manager);
    assert.equal(await manager.locator('article').filter({hasText:'长公告检查'}).count(),0);
    await button(manager,'回收站');await button(manager,'恢复到历史');await done(manager);
    await button(manager,'展示中');assert.equal(await manager.locator('article').count(),1);
    console.log('PASS 8 bilingual long-form layouts, monitor withdrawal, cancel delete, trash and restore to history only');
    await manager.context().clearCookies();await click('refresh',manager);await wait(manager,'授权已过期');
    assert(await manager.isDisabled('#publish'));assert.deepEqual(fail,[]);
    console.log('PASS device and monitor, access control, concurrent edits, schedule/cancel, bilingual rendering, pin, copy, expiry, withdraw and logout');
  }finally{child.stdin.end('\n');if(browser)await browser.close()}
})().catch(err=>{console.error(String(err.stack).replace(/#[A-Za-z0-9_-]{25,}/g,'#...').slice(0,480));process.exitCode=1})
