"""Build the static notice together with the portal, without touching a game worker."""
from datetime import datetime
from html import escape
from pathlib import Path

HERE = Path(__file__).resolve().parent


def insert(page, needle, value):
    if page.count(needle) != 1:
        raise ValueError(f'Expected exactly one {needle}')
    return page.replace(needle, value, 1)


def add_notice(page, message='', until=None, *, important=True, reminder_en=None):
    if 'id="updates"' in page:
        raise ValueError('Notice already present')
    css = (HERE / 'notice.css').read_text('utf-8')
    html = (HERE / 'notice.html').read_text('utf-8')
    if message:
        expires = datetime.fromisoformat(until)
        if expires.utcoffset() is None:
            raise ValueError('Specify the time zone')
        cutoff = round(expires.timestamp() * 1000)
        # Keep the complete notice on the home page, even for long updates.
        import hashlib
        key = hashlib.sha256(f'{cutoff}|{message}'.encode()).hexdigest()[:24]
        summary = message if len(message) <= 90 else '网站有新公告，请在首页查看详情。'
        page = set_bulletin(page, key, summary, reminder_en or
                            'New announcement. See the home page for details.', until)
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


def set_bulletin(page, notice_id, zh, en, until):
    """Attach one bounded, bilingual match reminder to the public home page."""
    import json
    import re
    if not re.fullmatch(r'[a-zA-Z0-9._-]{1,64}', notice_id):
        raise ValueError('Invalid announcement ID')
    end = datetime.fromisoformat(until)
    if end.utcoffset() is None:
        raise ValueError('Specify the time zone')
    if any(not line.strip() or len(line) > 180 for line in (zh, en)):
        raise ValueError('Use a short announcement in each language')
    data = dict(id=notice_id, zh=zh.strip(), en=en.strip(), until=int(end.timestamp()*1000))
    # ASCII also protects the original strings from the English UI translator.
    raw = json.dumps(data, ensure_ascii=True, separators=(',', ':')).replace('<', r'\u003c')
    start = '<script type="application/json" id="ds-bulletin">'
    tag = start + raw + '</script>'
    if start in page:
        old = page[page.index(start):page.index('</script>', page.index(start)) + 9]
        page = insert(page, old, tag)
    else:
        page = insert(page, '<meta charset="utf-8">', '<meta charset="utf-8">\n' + tag)
    if len(page[:page.index(tag)+len(tag)].encode()) > 2048:
        raise ValueError('Announcement must fit the first 2 KiB of the page')
    return page
