// Run with node test_friends.cjs --live. Observe the input to the actual
// view renderer in the browser without adding instrumentation to the game.
const assert=require('node:assert/strict');

module.exports=async function({pc,phone,viewer,url,shot,armed,call,byName,portrait,landscape}){
  const pages=[pc,phone,viewer];
  for(const p of pages){
    if(p!==viewer)await p.addInitScript(()=>localStorage.setItem('ds.play.three','0'));
    await p.route('**/play/views.js',async route=>{
      const response=await route.fetch();
      const source=await response.text();
      assert.ok(source.includes('function draw(input){'));
      await route.fulfill({response,body:source.replace('function draw(input){',`function draw(input){
        const log=window.draws??=[];
        log.push({remote:!!input.remote,cue:input.showCue,az:input.shot.azimuth_deg,left:input.shot.left_mm,
          up:input.shot.up_mm,lift:input.shot.elevation_deg,offset:input.offset,t:input.time,at:Date.now()});
        if(log.length>2000)log.shift();
      `)});
    });
  }
  await pc.goto(url+'/match#friends');
  await pc.waitForSelector('#createRoom:visible');
  assert.equal(await pc.locator('#seconds').inputValue(),'60');
  await pc.selectOption('#seconds','90');
  await shot(pc,'live-setup');
  await pc.locator('#createRoom').click();
  await pc.waitForSelector('#watchNumber:not(:empty)');
  const code=await pc.innerText('#roomNumber'),watch=await pc.innerText('#watchNumber');
  assert.match(watch,/^[1-9]\d{5}$/);assert.notEqual(watch,code);
  await shot(pc,'live-room');
  await pc.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:url});
  await pc.bringToFront();await pc.locator('#copyWatch').click();
  const link=await pc.evaluate(()=>navigator.clipboard.readText());
  assert.equal(link,url+'/match#watch='+watch);
  await viewer.goto(link);
  await viewer.waitForSelector('#watchRoom:visible');
  assert.ok(await viewer.locator('#joinRoom').isHidden());
  await viewer.locator('#watchRoom').tap();
  await viewer.waitForSelector('#readyRoom:disabled');
  assert.equal(await viewer.innerText('#seatMe'),'你 · 观众');
  await shot(viewer,'watch-lobby');
  await phone.goto(url+'/match#room='+code);await phone.locator('#joinRoom').tap();
  await phone.locator('#readyRoom').tap();
  await pc.waitForFunction(()=>document.querySelector('#theirReady').textContent==='已准备');
  await viewer.setViewportSize(landscape);
  await pc.locator('#readyRoom').click();
  await Promise.all(pages.map(async p=>{
    await p.waitForURL(url+'/duel');
    await p.waitForSelector('#shotClock:visible');
    // Restore the browser's normal HTTP path before measuring live input.
    await p.unroute('**/play/views.js');
    await p.waitForFunction(()=>document.querySelector('#audience').textContent==='观战 1');
  }));
  assert.ok(await viewer.locator('body.spatial').count());
  assert.ok(await viewer.locator('#power').isDisabled());
  const role=(await call(pc,'state')).friend.me;
  const actor=role===0?pc:phone,peer=role===0?phone:pc;
  await armed(actor);
  const observers=[peer,viewer];
  await viewer.waitForTimeout(650);
  const clocks=await Promise.all(pages.map(p=>p.innerText('#shotClock')));
  const readClock=t=>t.split(':').reduce((total,s)=>total*60+Number(s),0);
  assert.ok(Math.max(...clocks.map(readClock))-Math.min(...clocks.map(readClock))<=1,JSON.stringify(clocks));
  await Promise.all(observers.map(p=>p.waitForFunction(()=>window.draws.some(d=>d.remote&&d.cue))));
  console.log('OK linked 3 seats, read-only spectator lobby, timers',clocks);
  const first=await peer.evaluate(()=>window.draws.at(-1));
  const initial=(await call(actor,'state')).state;
  const board=await actor.locator('#table').boundingBox();
  const x=board.x+board.width/2,y=board.y+board.height/2;
  await actor.mouse.move(x,y);await actor.mouse.down();
  for(const dx of [9,25,42,62,86,100]){
    await actor.mouse.move(x+dx,y);await actor.waitForTimeout(82);
  }
  await actor.mouse.up();await armed(actor);
  await actor.keyboard.press('e');
  await actor.keyboard.press('ArrowLeft');await actor.keyboard.press('ArrowDown');await actor.keyboard.press('e');
  await actor.keyboard.press('r');
  for(let i=0;i<10;i++)await actor.keyboard.press('ArrowUp');
  await actor.keyboard.press('r');await armed(actor);
  for(const p of observers){
    await p.waitForFunction(az=>window.draws.some(d=>d.remote&&d.cue&&Math.abs(d.az-az)>.2&&
      d.left>.45&&d.up<-.45&&d.lift>6.3),first.az,{timeout:18000});
  }
  await viewer.locator('#orbit').tap();
  await viewer.waitForSelector('body.walking');
  await viewer.waitForTimeout(950);
  const grip=await actor.locator('#grip').boundingBox(),track=await actor.locator('#track').boundingBox();
  const bx=grip.x+grip.width/2,by=grip.y+grip.height/2;
  await actor.mouse.move(bx,by);await actor.mouse.down();
  const pull=async fraction=>actor.mouse.move(bx,by+track.height*fraction);
  const rendered=async()=>actor.evaluate(()=>window.draws.at(-1).at);
  await pull(.58);
  const back=await rendered();
  await Promise.all(observers.map(p=>p.waitForFunction(()=>window.draws.at(-1).offset>47,null,{timeout:18000})));
  const elapsed=await Promise.all(observers.map(p=>
    p.evaluate(t=>window.draws.find(d=>d.remote&&d.offset>0&&d.at>=t).at-t,back)));
  console.log('First render input at peer and watcher after local pull (ms)',elapsed);
  await shot(viewer,'watch-orbit');
  await pull(.10);
  const forward=await rendered();
  await Promise.all(observers.map(p=>p.waitForFunction(()=>window.draws.at(-1).offset<14)));
  await pull(.40);
  const again=await rendered();
  await Promise.all(observers.map(p=>p.waitForFunction(()=>window.draws.at(-1).offset>27)));
  console.log('Rehearsal direction changes received (ms)',await Promise.all(observers.map(p=>
    p.evaluate(([f,a])=>[window.draws.find(d=>d.remote&&d.at>=f&&d.offset<58).at-f,
      window.draws.find(d=>d.remote&&d.at>=a&&d.offset>14).at-a],[forward,again]))));
  // Cancel a rehearsal without sending a shot or advancing the clock.
  await actor.mouse.move(bx+(bx>board.width/2?-92:92),by+30);await actor.mouse.up();
  await armed(actor);
  await Promise.all(observers.map(p=>p.waitForFunction(()=>window.draws.at(-1).offset===0)));
  assert.equal((await call(viewer,'state')).state.version,initial.version);
  await viewer.locator('#returnAim').tap();
  await viewer.waitForTimeout(1000);
  await shot(viewer,'watch-mobile');
  await viewer.setViewportSize({width:1366,height:768});await viewer.waitForTimeout(400);
  await shot(viewer,'watch-desktop');
  await viewer.setViewportSize(portrait);
  await viewer.waitForTimeout(400);await shot(viewer,'watch-portrait');
  await viewer.setViewportSize(landscape);
  console.log('OK actual aim, side, low tip, elevation, two practice strokes and cancellation');
  await actor.keyboard.press('ArrowDown');
  await actor.locator('#strike').waitFor({state:'visible'});
  await peer.waitForFunction(()=>window.draws.at(-1).offset>.4);
  const response=actor.waitForResponse(r=>r.url().endsWith('/api/friend/step'));
  await actor.locator('#strike').click();
  const result=await (await response).json();
  for(const p of pages){
    await p.waitForFunction(()=>document.querySelector('#shots').textContent==='1');
    const snapshot=await call(p,'state');
    assert.deepEqual(snapshot.state.balls,result.state.balls);
    assert.deepEqual(snapshot.state.scores,result.state.scores);
    assert.equal(snapshot.last.pull,result.pull);
    const log=await p.evaluate(()=>window.draws);
    assert.ok(log.some(d=>d.cue&&d.t<0));
    assert.ok(log.some(d=>d.t>=0));
    assert.ok(log.filter(d=>d.remote).every(d=>d.cue));
    assert.ok(!log.some(d=>!Number.isFinite(d.offset)));
  }
  await viewer.locator('#manage').tap();
  assert.equal(await viewer.locator('#ruling button').count(),2);
  await byName(viewer,'退出观战').tap();
  await viewer.waitForURL(url+'/match#friends');
  await actor.waitForFunction(()=>document.querySelector('#audience').textContent==='观战 0');
  await viewer.locator('#code').fill(watch);await viewer.locator('#watchRoom').tap();
  await viewer.waitForURL(url+'/duel');
  await viewer.waitForFunction(()=>document.querySelector('#shots').textContent==='1');
  assert.ok(await viewer.locator('#resolve').isHidden());
  console.log('OK synchronized forward stroke, score, paths, spectator exit and manual re-entry');
};
