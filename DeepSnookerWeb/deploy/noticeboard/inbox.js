(() => {
  const el = id => document.getElementById(id);
  const dialog = el('inbox'), list = el('inbox-list'), state = el('inbox-state');
  const more = el('more-comments'), reload = el('reload-comments');
  const categories = {idea:'建议',problem:'问题反馈',other:'其他评论'};
  const date = new Intl.DateTimeFormat('zh-CN', {
    timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  });
  let cursor, request;
  function clear() {
    request?.abort(); request = null;
    list.replaceChildren(); cursor = null;
    more.hidden = true; state.textContent = '';
  }
  async function load(append = false) {
    if (!append) clear();
    if (request) return;
    const controller = request = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    reload.disabled = more.disabled = true; state.textContent = '正在读取…';
    try {
      const response = await fetch('/monitor/comments' + (cursor ? '?before=' + cursor : ''), {
        cache:'no-store', credentials:'same-origin', signal:controller.signal
      });
      if (controller !== request) return;
      if ([401,403].includes(response.status)) {
        clear(); state.textContent = '登录已失效，请重新登录监控。'; return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (controller !== request || !dialog.open) return;
      for (const item of data.comments) {
        const row = document.createElement('article'), head = document.createElement('strong');
        const body = document.createElement('p');
        head.textContent = categories[item.kind] + ' · ' + date.format(item.created*1000);
        body.textContent = item.message;
        row.append(head,body); list.append(row);
      }
      cursor = data.next; more.hidden = !cursor;
      state.textContent = list.childElementCount ? '' : '暂时没有评论。';
    } catch {
      if (controller === request) state.textContent = '读取失败，请稍后刷新。';
    } finally {
      clearTimeout(timer);
      if (controller === request) request = null;
      if (!request) reload.disabled = more.disabled = false;
    }
  }
  el('open-inbox').onclick = () => { dialog.showModal(); load(); };
  reload.onclick = () => load();
  more.onclick = () => load(true);
  dialog.querySelector('[data-dismiss]').onclick = () => dialog.close();
  dialog.addEventListener('close', clear);
  const close = () => { clear(); if (dialog.open) dialog.close(); };
  window.addEventListener('pagehide', close);
  el('out').addEventListener('click', close);
  const nav = el('monitorTabs') || el('views');
  new MutationObserver(() => { if (nav.hidden) close(); }).observe(nav, {attributes:true,attributeFilter:['hidden']});
})();
