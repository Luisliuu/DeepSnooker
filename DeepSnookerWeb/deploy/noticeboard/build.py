"""Prepare public HTML and assets from the already deployed, read-only pages."""
import argparse
from pathlib import Path
import shutil
from notice import HERE, add_notice, insert


def build(home, monitor, output):
    if 'id="updates"' not in home:
        home = add_notice(home)
    button = ('<button type="button" id="leave-comment" hidden aria-haspopup="dialog">'
              '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 4h16v12H9l-5 4zM8 8h8M8 12h5"/></svg>'
              '意见反馈</button>')
    home = insert(home, '<!-- feedback button -->', button)
    monitor = insert(monitor, '历史统计</button></nav>', '历史统计</button>'
                     '<button id="open-inbox" aria-haspopup="dialog">玩家评论</button></nav>')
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
    args = parser.parse_args()
    home = args.home.read_text('utf-8').replace('data-page="PAGE_NAME"','data-page="home"')
    build(home, args.monitor.read_text('utf-8'), args.output)
