"""Build the static notice together with the portal, without touching a game worker."""
from datetime import datetime
from html import escape
from pathlib import Path

HERE = Path(__file__).resolve().parent


def insert(page, needle, value):
    if page.count(needle) != 1:
        raise ValueError(f'Expected exactly one {needle}')
    return page.replace(needle, value, 1)


def add_notice(page, message='', until=None, *, important=True):
    if 'id="updates"' in page:
        raise ValueError('Notice already present')
    css = (HERE / 'notice.css').read_text('utf-8')
    html = (HERE / 'notice.html').read_text('utf-8')
    if message:
        expires = datetime.fromisoformat(until)
        if expires.utcoffset() is None:
            raise ValueError('Specify the time zone')
        cutoff = round(expires.timestamp() * 1000)
        badge = '<b>重要公告</b>' if important else ''
        block = f'<div class="maintenance" role="status" id="ds-maint" hidden>{badge}{escape(message)}</div>'
        block += f"""<script>
(() => {{
  const item = document.getElementById('ds-maint');
  function check() {{ item.hidden = Date.now() >= {cutoff}; }}
  check();
  const timer = setInterval(() => {{ check(); if (item.hidden) clearInterval(timer); }}, 15000);
  window.addEventListener('pageshow', check);
}})();
</script>"""
        position = '<!-- current notice -->' if important else '<!-- regular notice -->'
        html = insert(html, position, block)
    page = insert(page, '</head>', '<style>\n' + css + '</style>\n</head>')
    at = '<nav class="creator"'
    if at not in page:
        at = '  </section>\n  <section id="setup"'
    return insert(page, at, html + at)
