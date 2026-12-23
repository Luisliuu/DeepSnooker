(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const entry = $('accountEntry'), panel = $('accountPanel');
  const realMail = panel.dataset.real === 'true';
  const email = $('accountEmail'), code = $('accountCode'), nickname = $('playerName');
  const forms = [$('emailForm'), $('codeForm'), $('playerForm')];
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('ds-local-account') : null;
  let busy = false, player = null, pending = null, timer = null, revision = 0;

  function message(text = '', error = false) {
    $('accountStatus').textContent = text;
    $('accountStatus').classList.toggle('error', error);
  }

  async function request(action, data = {}) {
    const response = await fetch('/local-account/' + action, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      cache: 'no-store', body: JSON.stringify(data), signal: AbortSignal.timeout(20000)
    });
    const body = await response.json();
    if (!response.ok) {
      throw Object.assign(new Error(body.error), {status: response.status, pending: body.pending});
    }
    return body;
  }

  function hideMail() {
    if (realMail) return;
    $('digits').textContent = '';
    $('letter').hidden = true;
    $('showMail').setAttribute('aria-expanded', 'false');
    $('mailAction').textContent = '查看验证码';
  }

  function countdown() {
    if (!pending || $('codeForm').hidden) return;
    const seconds = deadline => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const wait = seconds(pending.resend), ttl = seconds(pending.expiry);
    $('resendCode').textContent = wait ? wait + ' 秒后重发' : '重新获取';
    $('resendCode').disabled = busy || wait > 0;
    if (!realMail) $('showMail').disabled = busy || !ttl;
    $('codeForm').querySelector('[type=submit]').disabled = busy || !ttl;
    $('codeExpiry').textContent = ttl
      ? '验证码将在 ' + Math.floor(ttl / 60) + ' 分 ' + ttl % 60 + ' 秒后失效'
      : '验证码已失效，请重新获取。';
    if (!ttl) {
      hideMail();
      code.value = '';
      clearInterval(timer);
    }
  }

  function display(form, title) {
    clearInterval(timer);
    hideMail();
    code.value = '';
    message();
    for (const item of forms) item.hidden = item !== form;
    $('stayGuest').hidden = !!player;
    $('accountTitle').textContent = title;
    panel.scrollTop = 0;
    if (panel.open) $('accountTitle').focus();
  }

  function render() {
    if (player) {
      display($('playerForm'), '个人中心');
      $('playerEmail').textContent = player.email;
      nickname.value = player.nickname;
      $('joinedOn').textContent = new Date(player.created * 1000).toLocaleDateString('zh-CN');
      $('loginDuration').textContent = player.remember ? '已记住登录 · 30 天' : '本次会话 · 最长 12 小时';
    } else if (pending) {
      display($('codeForm'), '输入验证码');
      $('recipient').textContent = pending.email;
      email.value = pending.email;
      countdown();
      timer = setInterval(countdown, 1000);
    } else {
      display($('emailForm'), '邮箱登录');
    }
  }

  function update(state, force = false) {
    const changed = player?.id !== state.player?.id || pending?.email !== state.pending?.email;
    if (player && !state.player) {
      email.value = nickname.value = $('playerEmail').textContent = '';
      $('recipient').textContent = '';
    }
    player = state.player || null;
    const mail = state.pending;
    pending = mail ? {
      email: mail.email, expiry: Date.now() + mail.remaining * 1000, resend: Date.now() + mail.resend * 1000
    } : null;
    entry.querySelector('span').textContent = player ? '个人中心' : '邮箱登录';
    if (panel.open && (force || changed)) render();
  }

  async function refresh(force = false) {
    if (busy) return;
    const seq = ++revision;
    try {
      const state = await request('state');
      if (seq === revision) update(state, force);
    } catch {
      if (seq === revision && panel.open) message('暂时无法连接本机账号服务，仍可用游客模式开局。', true);
    }
  }

  async function act(action, data) {
    if (busy) return;
    ++revision;
    busy = true;
    message();
    if (realMail && action === 'send') message('正在请求发送验证码…');
    const buttons = panel.querySelectorAll('button:not(#accountClose):not(#stayGuest)');
    for (const button of buttons) button.disabled = true;
    let sync = false;
    try {
      const result = await request(action, data);
      if (!realMail && action === 'inbox') {
        if (!panel.open) return;
        $('digits').textContent = result.code;
        $('letter').hidden = false;
        $('showMail').setAttribute('aria-expanded', 'true');
        $('mailAction').textContent = '收起';
        return;
      }
      update(result, true);
      channel?.postMessage('changed');
      if (action === 'verify') {
        $('rememberLogin').checked = false;
        message('登录成功，可以关闭窗口继续游玩。');
      }
      if (action === 'profile') message('昵称已保存。');
      if (action === 'logout') panel.close();
    } catch (error) {
      if (error.pending) update({pending: error.pending}, true);
      if (error.status === 410 || error.status === 401) update({}, true);
      if (error.status === 409) sync = true;
      message(error.status ? error.message : '连接失败，请检查本机服务后重试。', true);
      if (action === 'verify' && !$('codeForm').hidden) code.select();
    } finally {
      busy = false;
      for (const button of buttons) button.disabled = false;
      countdown();
      if (sync) refresh(true);
    }
  }

  entry.onclick = () => {
    render();
    panel.showModal();
    $('accountTitle').focus();
    refresh();
  };
  $('accountClose').onclick = $('stayGuest').onclick = () => panel.close();
  panel.addEventListener('close', () => {
    clearInterval(timer);
    hideMail();
    code.value = '';
    $('rememberLogin').checked = false;
  });
  if (!realMail) $('sampleEmail').onclick = () => { email.value = 'player@example.com'; email.focus(); };
  $('emailForm').onsubmit = event => {
    event.preventDefault();
    act('send', {email: email.value});
  };
  $('changeEmail').onclick = () => {
    display($('emailForm'), '邮箱登录');
    email.select();
  };
  $('resendCode').onclick = () => act('send', {email: pending.email});
  if (!realMail) $('showMail').onclick = () => {
    if ($('letter').hidden) act('inbox', {email: pending.email});
    else hideMail();
  };
  if (!realMail) $('fillCode').onclick = () => {
    code.value = $('digits').textContent;
    hideMail();
    code.focus();
  };
  $('codeForm').onsubmit = event => {
    event.preventDefault();
    act('verify', {email: pending.email, code: code.value, remember: $('rememberLogin').checked});
  };
  $('playerForm').onsubmit = event => {
    event.preventDefault();
    act('profile', {nickname: nickname.value});
  };
  $('signOut').onclick = () => act('logout');
  if (channel) channel.onmessage = () => refresh(true);
  window.addEventListener('pageshow', () => refresh());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();
