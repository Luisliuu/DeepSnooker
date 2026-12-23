(() => {
  const el = id => document.getElementById(id);
  const dialog = el('feedback'), form = el('comment-form'), send = el('send-comment');
  const message = el('comment-message'), done = el('comment-done'), state = el('comment-state');
  let busy = false;
  const count = () => { el('count').textContent = message.value.length + ' / 500'; };
  const inform = text => { state.textContent = text; };
  dialog.querySelectorAll('[data-dismiss]').forEach(x => x.onclick = () => dialog.close());
  el('leave-comment').onclick = () => {
    if (form.hidden && !busy) {
      form.hidden = false;
      done.hidden = true;
      inform('');
    }
    dialog.showModal();
  };
  message.addEventListener('input', () => { count(); if (!busy) inform(''); });
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    const text = message.value.trim();
    if (!text) { inform('请输入评论内容。'); message.focus(); return; }
    send.disabled = busy = message.readOnly = el('comment-kind').disabled = true;
    inform('正在提交…');
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch('/notices/comments', {
        method:'POST', credentials:'omit', signal:controller.signal, cache:'no-store',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({kind:el('comment-kind').value, message:text})
      });
      if (res.status === 429) return inform('提交较频繁，请稍后再试。');
      if (res.status === 400 || res.status === 413) return inform('请检查评论内容，最多 500 字。');
      if (res.status !== 201 || !(await res.json()).ok) throw Error();
      form.reset(); count(); form.hidden = true; done.hidden = false;
      if (dialog.open) done.querySelector('button').focus();
    } catch {
      inform('未能确认送达，内容已保留，请稍后重试。');
    } finally {
      clearTimeout(timer);
      send.disabled = busy = message.readOnly = el('comment-kind').disabled = false;
    }
  };
  el('leave-comment').hidden = false;
})();
