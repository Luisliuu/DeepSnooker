"""Explicit local entry point. The regular Web server never imports this module."""
import argparse
import json
from pathlib import Path
import re
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from web_server import JSON, Reject, WebApp, cookie_value, encoded, site_for
from accounts import AccountError, LocalAccounts

BASE = '/local-account/'
ACTIONS = {'state', 'send', 'inbox', 'verify', 'profile', 'logout'}
DATA = HERE.parent / 'runs' / 'private' / 'email-preview'


class Preview(WebApp):
    def __init__(self, port, data=DATA, *, delivery=None):
        super().__init__(site_for(port), save_key=data / 'resume.key')
        db = 'verified.sqlite3' if delivery else 'accounts.sqlite3'
        self.accounts = LocalAccounts(data / db, delivery=delivery)
        self.cookie = f'DeepSnookerVerified{port}' if delivery else f'DeepSnookerPreview{port}'
        self.files = {
            BASE + 'account.css': ('text/css', (HERE / 'account.css').read_bytes()),
            BASE + 'account.js': ('text/javascript', (HERE / 'account.js').read_bytes()),
        }
        head = (b'<link rel="stylesheet" href="/local-account/account.css">'
                b'<script defer src="/local-account/account.js"></script>')
        button, panel = (HERE / 'account.html').read_bytes().split(b'<!--panel-->')
        mode = b'mock' if delivery else b'real'
        panel = re.sub(b'<!--' + mode + b'-->.*?<!--/' + mode + b'-->', b'', panel, flags=re.S)
        if delivery:
            panel = panel.replace(b'player@example.com', '请输入获准测试的邮箱'.encode())
            panel = panel.replace(b'id="accountPanel"', b'id="accountPanel" data-real="true"')
            panel = panel.replace('本机测试'.encode(), '真实邮件'.encode(), 1)
        for page in ('/', '/practice', '/match'):
            mime, html, _, _ = self.assets[page]
            html = html.replace(b'</head>', head + b'</head>', 1)
            html = html.replace(b'</nav>', button + b'</nav>', 1)
            html = html.replace(b'</body>', panel + b'</body>', 1)
            # HTML is always returned uncompressed and no-store by WebApp.
            self.assets[page] = (mime, html, None, None)

    def route(self, env):
        if (env.get('REMOTE_ADDR') != '127.0.0.1'
                or env.get('HTTP_HOST') != f'127.0.0.1:{self.site.port}'
                or any(h in env for h in ('HTTP_X_FORWARDED_FOR', 'HTTP_X_REAL_IP', 'HTTP_FORWARDED'))):
            raise Reject(403, '仅限本机访问。')
        path = env['PATH_INFO']
        if not path.startswith(BASE):
            return super().route(env)
        if env.get('HTTP_SEC_FETCH_SITE', 'same-origin') != 'same-origin':
            raise Reject(403, '仅限本站访问。')
        if path in self.files and env['REQUEST_METHOD'] == 'GET':
            mime, raw = self.files[path]
            return 200, mime, raw, []
        action = path[len(BASE):]
        if action not in ACTIONS or (self.accounts.delivery and action == 'inbox'):
            raise Reject(404, '没有这个资源。')
        if env['REQUEST_METHOD'] != 'POST':
            raise Reject(405, '请使用 POST。')
        if env.get('HTTP_ORIGIN') != self.site.origin:
            raise Reject(403, '请求来源不符。')
        if env.get('CONTENT_TYPE', '').partition(';')[0].strip() != JSON:
            raise Reject(415, '请使用 JSON。')
        size = int(env.get('CONTENT_LENGTH') or 0)
        if not 0 < size <= 2048:
            raise Reject(413, '请检查请求大小。')
        data = json.loads(env['wsgi.input'].read(size).decode())
        if not isinstance(data, dict):
            raise Reject(400, '请检查请求内容。')
        token = cookie_value(env.get('HTTP_COOKIE', ''), self.cookie)
        headers = []
        try:
            result, change = self.accounts.request(action, data, token)
        except AccountError as error:
            if 'retry' in error.details:
                headers.append(('Retry-After', str(error.details['retry'])))
            return error.status, JSON, encoded(dict(error=str(error), **error.details)), headers
        if change:
            value, age = change
            cookie = f'{self.cookie}={value}; Path={BASE}; HttpOnly; SameSite=Strict'
            if age is not None:
                cookie += f'; Max-Age={age}'
            headers.append(('Set-Cookie', cookie))
        return 200, JSON, encoded(result), headers


def main():
    from waitress import create_server

    parser = argparse.ArgumentParser(description='DeepSnooker 本机邮箱登录')
    parser.add_argument('--port', type=int)
    parser.add_argument('--brevo', action='store_true', help='仅向指定邮箱发送真实验证码')
    parser.add_argument('--save-brevo', action='store_true', help='用当前 Windows 用户加密保存发信配置并退出')
    parser.add_argument('--data-dir', type=Path, default=DATA, help='本机测试数据目录')
    parser.add_argument('--open-site', action='store_true', help='启动后打开本机测试首页')
    args = parser.parse_args()
    delivery = None
    if args.brevo or args.save_brevo:
        from brevo_mail import Brevo
        try:
            delivery = Brevo.configured(args.data_dir / 'brevo.dpapi', save=args.save_brevo)
        except (ValueError, AccountError, EOFError, OSError) as error:
            parser.error(str(error) or '请提供 Brevo 密钥和指定邮箱。')
        if args.save_brevo:
            print('已使用当前 Windows 用户加密保存。未发送邮件。')
            return
    port = args.port if args.port is not None else (8798 if delivery else 8797)
    app = Preview(port, args.data_dir, delivery=delivery)
    server = create_server(app, host=app.site.bind, port=app.site.port, threads=8,
                           max_request_header_size=16384, max_request_body_size=16385,
                           expose_tracebacks=False, ident='DeepSnooker-Local')
    notice = '使用 Brevo，仅向指定测试邮箱发信。' if delivery else '仅使用模拟收件箱，不会发送邮件。'
    print(f'本机测试站 {app.site.origin}/\n{notice}请勿对外转发端口。'
          '\n保留窗口以继续运行，按 Ctrl+C 停止。', flush=True)
    try:
        if args.open_site:
            import webbrowser
            webbrowser.open(app.site.origin + '/')
        server.run()
    finally:
        server.close()


if __name__ == '__main__':
    main()
