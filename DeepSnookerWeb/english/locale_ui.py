"""Localise shipped browser assets. Game API values and saves remain authoritative."""
from pathlib import Path
import hashlib
import json
import re

ROOT = Path(__file__).parent
def read(name):
    return (ROOT / name).read_text(encoding='utf-8')

words = {}
for name in ('home', 'player', 'studio', 'portal', 'live', 'server', 'extra', 'tutorial'):
    words.update(json.loads(read(name + '.json')))
TOKEN = re.compile(r'[\u4e00-\u9fff][\u4e00-\u9fff\u3001-\u301f\uff01-\uff5e…“”\w .%·+×/°—:：±−↓↑→←()⁄-]*')
PAGES = ('/', '/docs', '/practice', '/match', '/game', '/duel', '/studio', '/flat', '/replays')
LOBBIES = PAGES[:4]
NAV = re.compile(r"""(["'])(/(?:game|duel|replays|practice|match|docs|flat|studio|tutorial))(?=[#?"'])""")
ASSET = re.compile(r'(/static/[0-9a-f]{24}/(?:[\w-]+/)*[\w.-]+\.(?:js|css))\b')
STYLE = read('english.css')
SWITCH = read('switch.js')
FEEDBACK = read('feedback.js') if (ROOT / 'feedback.js').is_file() else ''
ZH_ENTRY = FEEDBACK.rstrip() + '\n' + read('entry.js').replace(
    "'/* shared */'", json.dumps(STYLE.split('/* English */')[0])) if FEEDBACK else ''
MESSAGES = {**json.loads(read('server.json')), **json.loads(read('extra.json'))}
SESSION_ASSET = re.compile(r"""(["'])(/(?:[\w-]+|play/(?:music|sound))\.(?:css|js))(?=["'])""")
CLIENT = read('messages.js').replace('/*CATALOG*/{}', json.dumps(MESSAGES, ensure_ascii=False))
# A translation-only release must also invalidate relative module imports.
# Keep the game asset fingerprint and prefix only the translated module tree.
_catalogue = json.dumps(words, sort_keys=True, ensure_ascii=False) + CLIENT + read('locale_ui.py')
LOCALE_PATH = '/en/lang-' + hashlib.sha256(_catalogue.encode()).hexdigest()[:12]


def literal(m):
    key = m[0].rstrip(' .+/-')
    return words.get(key, key) + m[0][len(key):]


def english(text):
    """Only called for first-party UI sources, never request bodies or JSON."""
    text = TOKEN.sub(literal, text)
    text = text.replace('zh-CN', 'en-GB').replace('zh-cn', 'en-GB')
    text = SESSION_ASSET.sub(r'\1/en/ui\2', text)
    text = NAV.sub(r'\1/en\2', text)
    text = ASSET.sub(lambda m: m[0] if '/vendor/' in m[0] else LOCALE_PATH + m[0], text)
    for before, after in (
        ('href="/"', 'href="/en"'), ("location.assign('/')", "location.assign('/en')"),
        ('/notices/feedback.js', '/en/feedback.js'), ('B ilibili', 'Bilibili'),
        ('Luis  WeChat', 'Luis WeChat'), ('>snooker simulation', '>Snooker simulation'),
        ('>Suggest</option>', '>Suggestion</option>'), ('8.0 +', '8.0+'),
        ("modes[mode]+(p?'':'Side spin')", "modes[mode]"),
        ('>practice</button>', '>Practice</button>'), ('>table</button>', '>Room</button>'),
        ('D  in hand', 'Ball in hand'), ('>3D  ', '>3D '), ('3D  unavailable', '3D unavailable'),
        ('Luis WeChat support code', 'WeChat QR code for Luis'),
        ('Snooker simulation and online play', 'Play snooker online'),
        ("'Watch '+room.viewers+' watching'", "room.viewers+' watching'"),
        ("'Watch '+friend.viewers", "friend.viewers+' watching'"),
        ("player(state,state.turn)+'Shoot'", "player(state,state.turn)+' to play'"),
        ("?'Deciding':'Shoot'", "?' deciding':' to play'"),
        ("'D  placement'", "'Placement in the D'"),
        ("'AI Referee decision'", "'AI reviewing a foul'"),
        ("reds+' reds'", "reds+(reds===1?' red':' reds')"),
        ("colours+' colours'", "colours+(colours===1?' colour':' colours')"),
        ("'Remaining '+remaining+'  reds'", "remaining+(remaining===1?' red left':' reds left')"),
        ('>Watch code　', '>Watch code '),
        ('>Play a match</a>', '>Match setup</a>'),
        ('Choose Play a match → Play a friend', 'Choose Play a friend'),
        ('，', ', '), ('。', '.'), ('「', '“'), ('」', '”'), ('（', '('), ('）', ')'),
        ('：', ': '), ('、', ', '), ('？', '?'), ('！', '!'),
    ):
        text = text.replace(before, after)
    return text


def script(path, text):
    result = english(text)
    # Use the original shared Three.js modules, including their relative imports.
    base = path.rsplit('/', 1)[0].removesuffix('/play')
    for prefix in ('./vendor/', '../vendor/'):
        result = result.replace("'" + prefix, "'" + base + '/vendor/')
        result = result.replace('"' + prefix, '"' + base + '/vendor/')
    if path.endswith('/client.js'):
        result = result.replace('result=await r.json()', 'result=displayMessages(await r.json())')
        result += '\n' + CLIENT
    return result


def document(path, text, en, *, offline=False):
    dest = path if en else '/en' + path.rstrip('/')
    lang, label = ('zh-CN', '中文') if en else ('en', 'English')
    if path == "/" and not en and not offline:
        return text
    if en:
        text = english(text)
    link = f'<a id="language" lang="{lang}" hreflang="{lang}" href="{dest}">{label}</a>'
    if offline and path in (*LOBBIES, '/tutorial'):
        text = text.replace('<span class="offline">', link + '<span class="offline">', 1)
    elif path in LOBBIES:
        text = text.replace('<a href="https://github.com/', link + '\n    <a href="https://github.com/', 1)
    elif path == '/replays':
        text = text.replace('</body>', link + '</body>', 1)
    elif path in ('/duel', '/game'):
        text = text.replace('<div class="row"><a href=', '<div class="row">' + link + '<a href=', 1)
    else:
        text = text.replace('<div class="menu">', '<div class="menu">' + link, 1)
    style = STYLE if en else STYLE.split('/* English */')[0]
    head = (f'<link rel="alternate" hreflang="{lang}" href="{dest}">'
            f'<style>{style}</style><script defer src="/en/switch.js"></script>')
    return text.replace('</head>', head + '</head>', 1)
