// Only table pages load this script. Polls, focus and passive mouse movement
// never reserve a slot. Neither input details nor a client timestamp are sent.
(() => {
  'use strict';
  const nonce = document.documentElement.dataset.web;
  if (!nonce || document.documentElement.dataset.friend==='watch') return;
  let next = 0, expired = false;
  function signal(event) {
    if (expired || document.hidden || !event.isTrusted || event.repeat) return;
    if (event.type === 'pointermove' && !event.buttons) return;
    const now = performance.now();
    if (now < next) return;
    next = now + 10000;
    fetch(document.documentElement.dataset.friend?'/api/friend/activity':'/api/activity', {
      method: 'POST', body: '{}', credentials: 'same-origin',
      headers: {'Content-Type': 'application/json', 'X-DeepSnooker-Room': nonce}
    }).then(response => {
      // Normal game synchronization handles expired sessions. Do not re-enter.
      if (response.status === 410) expired = true;
    }).catch(() => {});
  }
  for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel']) {
    window.addEventListener(type, signal, {capture: true, passive: true});
  }
})();
