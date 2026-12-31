// Real Web game, disposable database and isolated Chrome contexts. No external requests.
const {chromium} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), net = require('node:net'), path = require('node:path');

async function run() {
  const socket = net.createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port, url = 'http://127.0.0.1:' + port;
  await new Promise(resolve => socket.close(resolve));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-test-email-'));
  const errors = [];
  let server, browser;
  async function stop() {
    if (!server || server.exitCode !== null || server.signalCode !== null) return;
    const closed = once(server, 'exit');
    server.kill();
    await closed;
  }
  async function start(testDelivery = false) {
    await stop();
    // Exercise the real-mail UI without sending anything or reading real credentials.
    const fixture = [
      "from unittest.mock import patch",
      "import server",
      "with patch('brevo_mail.HTTPSConnection') as http, patch('accounts.secrets.randbelow', return_value=517):",
      "    response = http.return_value.getresponse.return_value",
      "    response.status = 201",
      "    response.read.return_value = b'{\"messageId\":\"test\"}'",
      "    server.main()",
    ].join('\n');
    const command = testDelivery ? ['-c', fixture, '--brevo'] : ['server.py'];
    server = spawn(process.env.STUDIO_PYTHON || 'python', [
      '-B', '-X', 'utf8', ...command, '--port', String(port), '--data-dir', tmp
    ], {cwd: __dirname, windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'],
      env: {...process.env, DS_BREVO_API_KEY: 'test-key', DS_BREVO_RECIPIENT: 'test@studio.invalid'}});
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) throw Error('Preview stopped');
      if ((await fetch(url + '/healthz', {headers: {Connection: 'close'}}).catch(() => null))?.ok) return;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw Error('Preview not ready');
  }
  async function context(options = {}) {
    const ctx = await browser.newContext(options);
    ctx.setDefaultTimeout(20000);
    ctx.on('page', page => page.on('pageerror', e => errors.push(e.message)));
    await ctx.route('**/*', route => {
      if (new URL(route.request().url()).origin === url) return route.continue();
      errors.push('External request');
      return route.abort();
    });
    return ctx;
  }
  async function capture(page, name) {
    assert(await page.evaluate(() => {
      const panel = document.getElementById('accountPanel');
      const brand = panel.querySelector('.account-brand span');
      return document.documentElement.scrollWidth <= innerWidth &&
        (!panel.open || brand.offsetHeight < 25) &&
        (!panel.open || (panel.scrollWidth <= panel.clientWidth && panel.offsetHeight <= innerHeight));
    }), name + ' overflow');
    if (process.env.DS_EMAIL_SCREENSHOTS) {
      await page.bringToFront();
      await page.screenshot({path: path.join(process.env.DS_EMAIL_SCREENSHOTS, name + '.png')});
    }
  }

  try {
    await start();
    browser = await chromium.launch({channel: process.env.STUDIO_BROWSER || 'chrome',
      headless: true, args: ['--disable-webgl', '--disable-gpu', '--mute-audio']});
    const ctx = await context({viewport: {width: 1360, height: 820}});
    const page = await ctx.newPage();
    await page.goto(url);
    await capture(page, 'home');
    await page.click('#accountEntry');
    await capture(page, 'login');
    await page.click('#stayGuest');
    await page.click('.links a[href="/match"]');
    await page.check('[value=local]');
    await page.click('#start');
    await page.waitForURL(url + '/game');
    await page.waitForSelector('#power:enabled');
    const shot = await page.evaluate(async () => {
      const {state} = await SnookerClient.request('step', {version: 2, action: {drive: .1, azimuth_deg: 90}});
      return {state, save: SnookerClient.saved()};
    });
    assert.equal(shot.save.shots, 1);
    const guest = await ctx.cookies();
    assert(!guest.some(c => c.name.startsWith('DeepSnookerPreview')));
    console.log('PASS guest opened a real game, played and saved a shot');

    const home = await ctx.newPage(), lobby = await ctx.newPage();
    await home.goto(url);
    await lobby.goto(url + '/practice');
    await home.click('#accountEntry');
    await home.click('#sampleEmail');
    await home.click('#emailForm .primary');
    await home.waitForSelector('#codeForm:visible');
    await home.reload();
    await home.click('#accountEntry');
    await home.click('#showMail');
    await home.waitForSelector('#letter:visible');
    await capture(home, 'inbox');
    const digits = await home.textContent('#digits');
    assert.match(digits, /^[0-9]{6}$/);
    const mobile = await context({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});
    const phone = await mobile.newPage();
    await phone.goto(url);
    assert.equal(await phone.evaluate(async () => (await fetch('/local-account/inbox', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{"email":"player@example.com"}'
    })).status), 410);
    await home.fill('#accountCode', digits === '999999' ? '000000' : '999999');
    await home.click('#codeForm .primary');
    await home.getByText(/还可尝试 4 次/).waitFor();
    await home.click('#fillCode');
    assert.equal(await home.inputValue('#accountCode'), digits);
    await home.check('#rememberLogin');
    await home.click('#codeForm .primary');
    await lobby.locator('#accountEntry').filter({hasText: '个人中心'}).waitFor();
    await home.fill('#playerName', '小林球友');
    await home.click('#playerForm .primary');
    await home.getByText('昵称已保存。').waitFor();
    await capture(home, 'profile');
    const persistent = (await ctx.cookies()).filter(c => c.name.startsWith('DeepSnookerPreview'));
    assert.equal(persistent.length, 1);
    assert(persistent[0].expires > Date.now() / 1000 + 29 * 86400 && persistent[0].httpOnly);
    await home.click('#signOut');
    await lobby.locator('#accountEntry').filter({hasText: '邮箱登录'}).waitFor();
    assert.deepEqual((await ctx.cookies()).filter(c => guest.some(g => g.name === c.name)), guest);
    assert.deepEqual(await page.evaluate(async () => ({
      state: (await SnookerClient.request('state')).state, save: SnookerClient.saved()
    })), shot);
    console.log('PASS private inbox, wrong code, login, nickname, tab sync, logout, unchanged game and save');
    await ctx.close();

    await phone.click('#accountEntry');
    await capture(phone, 'mobile-login');
    await phone.click('#sampleEmail');
    await phone.click('#emailForm .primary');
    await phone.click('#showMail');
    await phone.waitForSelector('#letter:visible');
    await capture(phone, 'mobile-mail');
    await phone.setViewportSize({width: 320, height: 640});
    await capture(phone, 'small-mail');
    await phone.setViewportSize({width: 844, height: 390});
    await capture(phone, 'landscape');
    assert(await phone.evaluate(() => {
      const panel = document.getElementById('accountPanel');
      return panel.scrollHeight <= panel.clientHeight;
    }), 'Landscape verification should fit on one screen');
    await phone.click('#fillCode');
    await phone.check('#rememberLogin');
    await phone.click('#codeForm .primary');
    await phone.waitForSelector('#playerForm:visible');
    assert.equal(await phone.inputValue('#playerName'), '小林球友');
    const saved = (await mobile.cookies()).filter(c => c.expires > 0);
    await mobile.close();
    await start();
    const restored = await context();
    await restored.addCookies(saved);
    const after = await restored.newPage();
    await after.goto(url + '/match#friends');
    await after.locator('#accountEntry').filter({hasText: '个人中心'}).waitFor();
    await after.click('#accountEntry');
    assert.equal(await after.inputValue('#playerName'), '小林球友');
    await after.click('#signOut');
    await after.locator('#accountEntry').filter({hasText: '邮箱登录'}).waitFor();
    await after.click('[data-path=private]');
    await after.waitForSelector('#createRoom:visible');
    await after.setViewportSize({width: 320, height: 640});
    await capture(after, 'small-lobby');
    await after.click('#accountEntry');
    await after.fill('#accountEmail', 'second@example.net');
    await after.click('#emailForm .primary');
    await after.click('#changeEmail');
    await after.fill('#accountEmail', 'another@example.net');
    await after.click('#emailForm .primary');
    await after.click('#showMail');
    await after.click('#fillCode');
    await after.click('#codeForm .primary');
    await after.waitForSelector('#playerForm:visible');
    assert.equal(await after.textContent('#playerEmail'), 'another@example.net');
    assert.equal(await after.inputValue('#playerName'), '球友');
    assert.equal((await restored.cookies()).find(c => c.name.startsWith('DeepSnookerPreview')).expires, -1);
    await after.click('#signOut');
    assert.deepEqual(errors, []);
    console.log('PASS mobile, process restart, guest friend lobby, email change and session-only cookie');
    await restored.close();
    await start(true);
    const delivery = await context({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});
    const mailPage = await delivery.newPage();
    await mailPage.goto(url);
    await mailPage.click('#accountEntry');
    assert.equal(await mailPage.locator('#sampleEmail, #showMail, #digits, #fillCode').count(), 0);
    await capture(mailPage, 'brevo-login');
    await mailPage.fill('#accountEmail', 'another@studio.invalid');
    await mailPage.click('#emailForm .primary');
    await mailPage.getByText('本机测试仅向指定的测试邮箱发信。').waitFor();
    await mailPage.fill('#accountEmail', 'test@studio.invalid');
    await mailPage.click('#emailForm .primary');
    await mailPage.waitForSelector('.mail-delivery');
    await capture(mailPage, 'brevo-code');
    await mailPage.reload();
    await mailPage.click('#accountEntry');
    await mailPage.fill('#accountCode', '000517');
    await mailPage.click('#codeForm .primary');
    await mailPage.waitForSelector('#playerForm:visible');
    assert.equal(await mailPage.textContent('#playerEmail'), 'test@studio.invalid');
    await mailPage.click('#signOut');
    await mailPage.waitForSelector('#accountPanel', {state: 'hidden'});
    assert.deepEqual(errors, []);
    console.log('PASS Brevo UI with fake HTTP response, recipient restriction, no mock inbox, verify and logout');
  } finally {
    if (browser) await browser.close();
    await stop();
    fs.rmSync(tmp, {recursive: true, force: true});
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
