"""Prepare public HTML and assets from the already deployed, read-only pages."""
import argparse
from pathlib import Path
import shutil
from notice import HERE, add_notice, insert


def official_pages(home, monitor):
    """Only for the hosted site with the account and announcement services."""
    import re
    import sys
    sys.path.insert(0, str(HERE.parents[1] / 'email_preview' / 'gateway'))
    try:
        import home_entry
    finally:
        sys.path.pop(0)
    link = re.search(r'<a href="https://github\.com/Luisliuu/DeepSnooker".*?</a>', home)
    if not link:
        raise ValueError('Expected the project navigation link')
    panel = (HERE / 'contact.html').read_text('utf-8')
    home = insert(home, link[0], '<!--language-position-->' + panel)
    if 'id="ds-bulletin"' not in home:
        home = insert(home, '<meta charset="utf-8">', '<meta charset="utf-8">\n'
                      '<script type="application/json" id="ds-bulletin">{"id":"none","until":0}</script>')
    home = home_entry.build(home.encode()).decode()
    monitor = insert(monitor, '</nav>', '<a href="/monitor/announcements">公告管理</a></nav>')
    return home, monitor


def build(home, monitor, output, *, official=False):
    if 'id="updates"' not in home:
        home = add_notice(home)
    button = ('<button type="button" id="leave-comment" hidden aria-haspopup="dialog">'
              '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 4h16v12H9l-5 4zM8 8h8M8 12h5"/></svg>'
              '意见反馈</button>')
    home = insert(home, '<!-- feedback button -->', button)
    monitor = insert(monitor, '</nav>',
                     '<button id="open-inbox" aria-haspopup="dialog">玩家评论</button></nav>')
    if official:
        home, monitor = official_pages(home, monitor)
    static = output / 'notices'
    static.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(HERE / 'board.css', static / 'board.css')
    for name, page, dest in [('feedback', home, output), ('inbox', monitor, output/'monitor')]:
        page = insert(page, '</head>', '<link rel="stylesheet" href="/notices/board.css">\n'
                      f'<script defer src="/notices/{name}.js"></script>\n</head>')
        page = insert(page, '</body>', (HERE / (name+'.html')).read_text('utf-8') + '</body>')
        dest.mkdir(parents=True, exist_ok=True)
        (dest/'index.html').write_bytes(page.encode())
        shutil.copyfile(HERE / (name+'.js'), static / (name+'.js'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('home', type=Path)
    parser.add_argument('monitor', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--official', action='store_true', help='Include the hosted account, contact and announcement menus')
    args = parser.parse_args()
    home = args.home.read_text('utf-8').replace('data-page="PAGE_NAME"','data-page="home"')
    build(home, args.monitor.read_text('utf-8'), args.output, official=args.official)
