"""Black-box WSGI tests using temporary local data only."""
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from server import BASE, Preview, WebApp, site_for
from accounts import CODE_TTL, REMEMBER_TTL, SESSION_TTL
from brevo_mail import Brevo, SENDER


@unittest.skipUnless(sys.platform == 'win32', 'Windows DPAPI')
class LocalConfigTest(unittest.TestCase):
    @patch.dict(os.environ, {'DS_BREVO_RECIPIENT': 'player@studio.invalid',
                             'DS_BREVO_API_KEY': 'offline-test-key'})
    def test_user_scoped_config(self):
        with tempfile.TemporaryDirectory() as tmp:
            config = Path(tmp) / 'private' / 'brevo.dpapi'
            mail = Brevo.configured(config, save=True)
            self.assertNotIn('DS_BREVO_API_KEY', os.environ)
            del os.environ['DS_BREVO_RECIPIENT']
            encrypted = config.read_bytes()
            self.assertNotIn(mail._key.encode(), encrypted)
            self.assertNotIn(mail.recipient.encode(), encrypted)
            with patch('builtins.input', side_effect=AssertionError):
                loaded = Brevo.configured(config)
                self.assertEqual((loaded._key, loaded.recipient), (mail._key, mail.recipient))
                with self.assertRaises(ValueError):
                    Brevo.configured(config, save=True)
            self.assertEqual(config.read_bytes(), encrypted)

    @patch.dict(os.environ, {'DS_BREVO_RECIPIENT': '', 'DS_BREVO_API_KEY': ''})
    def test_invalid_config_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            config = Path(tmp) / 'brevo.dpapi'
            config.write_bytes(b'invalid')
            with self.assertRaises(ValueError):
                Brevo.configured(config)


class AccountTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.data = Path(tmp.name)
        self.now = 1000000
        self.restart()

    def restart(self):
        self.app = Preview(8797, self.data)
        self.app.accounts.clock = lambda: self.now

    def call(self, action, cookie='', expected=200, data=None, **env):
        body = json.dumps(data if data is not None else {}).encode()
        request = dict(HTTP_HOST='127.0.0.1:8797', REMOTE_ADDR='127.0.0.1', HTTP_COOKIE=cookie,
                       PATH_INFO=BASE + action, REQUEST_METHOD='POST', CONTENT_TYPE='application/json',
                       CONTENT_LENGTH=str(len(body)), HTTP_ORIGIN=self.app.site.origin)
        request['wsgi.input'] = BytesIO(body)
        request.update(env)
        response = []
        raw = b''.join(self.app(request, lambda status, fields: response.append((int(status[:3]), dict(fields)))))
        status, headers = response[0]
        if expected:
            self.assertEqual(status, expected, (action, raw[:180]))
        self.assertIn('no-store', headers['Cache-Control'])
        return json.loads(raw), headers, status

    def send(self, email='Player@Example.com', cookie=''):
        result, headers, _ = self.call('send', cookie, data={'email': email})
        self.assertNotIn('code', result)
        ticket = headers['Set-Cookie'].split(';')[0]
        address = result['pending']['email']
        self.assertEqual(address, email.lower().strip())
        mail = self.call('inbox', ticket, data={'email': address})[0]
        self.assertRegex(mail['code'], r'^[0-9]{6}$')
        return ticket, {'email': address, 'code': mail['code']}

    def login(self, remember=False):
        ticket, proof = self.send()
        result, headers, _ = self.call('verify', ticket, data=dict(proof, remember=remember))
        setting = headers['Set-Cookie']
        self.assertIn('HttpOnly', setting)
        self.assertIn('SameSite=Strict', setting)
        self.assertIn('Path=' + BASE, setting)
        self.assertEqual('Max-Age=' in setting, remember)
        self.assertNotEqual(setting.split(';')[0], ticket)
        self.call('verify', ticket, 410, proof)
        self.call('inbox', ticket, 410, proof)
        return setting.split(';')[0], result['player']

    def test_lifecycle(self):
        cookie, first = self.login(True)
        self.assertEqual(first['expires'], self.now + REMEMBER_TTL)
        self.assertNotIn(cookie.split('=')[1].encode(), self.app.accounts.path.read_bytes())
        for bad in (' ', 'a\nb', 'x' * 17):
            self.call('profile', cookie, 400, {'nickname': bad})
        self.call('profile', cookie, data={'nickname': ' 台球爱好者 '})
        self.restart()
        self.assertEqual(self.call('state', cookie)[0]['player']['nickname'], '台球爱好者')
        self.assertIn('Max-Age=0', self.call('logout', cookie)[1]['Set-Cookie'])
        self.assertIsNone(self.call('state', cookie)[0]['player'])
        self.call('profile', cookie, 401, {'nickname': 'a'})
        self.now += 1
        ticket, proof = self.send(' player@example.com ')
        result = self.call('verify', ticket, data=proof)[0]
        self.assertEqual(result['player']['id'], first['id'])
        self.assertEqual(result['player']['created'], first['created'])
        self.assertEqual(result['player']['nickname'], '台球爱好者')

    def test_session_lifetimes(self):
        session, _ = self.login()
        remember, _ = self.login(True)
        self.now += SESSION_TTL
        self.assertIsNone(self.call('state', session)[0]['player'])
        self.assertTrue(self.call('state', remember)[0]['player'])
        self.now += REMEMBER_TTL - SESSION_TTL
        self.assertIsNone(self.call('state', remember)[0]['player'])

    def test_codes_are_private_and_short_lived(self):
        with patch('accounts.secrets.randbelow', return_value=42):
            ticket, proof = self.send()
        self.assertEqual(proof['code'], '000042')
        self.assertNotIn('code', self.call('state', ticket)[0]['pending'])
        self.call('inbox', '', 410, proof)
        self.call('verify', '', 410, proof)
        self.call('inbox', ticket, 409, {'email': 'other@example.com'})
        self.call('verify', ticket, 409, dict(proof, email='other@example.com'))
        response = self.call('send', ticket, 429, proof)
        self.assertEqual(response[1]['Retry-After'], '60')
        self.now += 60
        other, _ = self.send(cookie=ticket)
        self.call('verify', ticket, 410, proof)
        self.now += CODE_TTL
        self.call('inbox', other, 410, proof)
        self.call('verify', other, 410, proof)
        ticket, proof = self.send()
        self.restart()
        self.call('verify', ticket, 410, proof)

    def test_wrong_and_concurrent_codes(self):
        ticket, proof = self.send()
        wrong = dict(proof, code='111111' if proof['code'] != '111111' else '222222')
        for status in [400, 400, 400, 400, 410]:
            self.call('verify', ticket, status, wrong)
        self.call('verify', ticket, 410, proof)
        ticket, proof = self.send()
        with ThreadPoolExecutor(2) as pool:
            statuses = list(pool.map(lambda _: self.call('verify', ticket, None, proof)[2], range(2)))
        self.assertEqual(sorted(statuses), [200, 410])

    def test_invalid_requests(self):
        for address in ('', 'a..b@example.com', 'user@domain', 'A@-example.net', 'a@b.c\n', [], None):
            self.call('send', expected=400, data={'email': address})
        self.call('send', expected=400, data=[])
        self.call('send', expected=413, data={'email': 'X' * 3000})
        self.call('send', expected=415, CONTENT_TYPE='text/plain')
        self.call('inbox', expected=405, REQUEST_METHOD='GET')
        for env in (dict(REMOTE_ADDR='192.168.0.1'), dict(HTTP_ORIGIN=None),
                    dict(HTTP_HOST='example.org'), dict(HTTP_ORIGIN='http://127.0.0.1:1234'),
                    dict(HTTP_SEC_FETCH_SITE='cross-site'), dict(HTTP_X_REAL_IP='192.168.0.1')):
            self.call('state', expected=403, **env)
        ticket, proof = self.send()
        for args in (dict(code=123456), dict(code='１２３４５６'), dict(remember='false')):
            self.call('verify', ticket, 400, dict(proof, **args))

    def test_limited_requests(self):
        for _ in range(30):
            self.send()
        self.call('send', expected=429, data={'email': 'p@example.org'})
        self.now += 600
        self.send()

    def use_brevo(self):
        self.recipient = 'player@studio.invalid'
        mailer = Brevo('offline-test-key', self.recipient)
        self.app = Preview(8797, self.data, delivery=mailer)
        self.app.accounts.clock = lambda: self.now

    @patch('brevo_mail.HTTPSConnection')
    def test_real_mode_isolation_and_verify(self, https):
        mock, _ = self.login(True)
        self.use_brevo()
        self.assertIsNone(self.call('state', mock)[0]['player'])
        for path in ['/', '/match', '/practice']:
            page = self.app.assets[path][1].decode()
            self.assertIn('真实邮件', page)
            self.assertNotIn('模拟收件箱', page)
            self.assertNotIn('sampleEmail', page)
            self.assertNotIn(self.recipient, page)
        self.call('send', expected=403, data={'email': 'other@studio.invalid'})
        https.assert_not_called()
        connection = https.return_value
        response = connection.getresponse.return_value
        response.status = 201
        response.read.return_value = b'{"messageId":"test-id"}'
        data = {'email': self.recipient}
        with patch('accounts.secrets.randbelow', return_value=375):
            result, headers, _ = self.call('send', data=data)
        ticket = headers['Set-Cookie'].split(';')[0]
        https.assert_called_once_with('api.brevo.com', timeout=8)
        method, path, payload, fields = connection.request.call_args.args
        self.assertEqual((method, path), ('POST', '/v3/smtp/email'))
        self.assertEqual(fields['api-key'], 'offline-test-key')
        content = json.loads(payload)
        self.assertEqual(content['sender']['email'], SENDER)
        self.assertEqual(content['to'], [data])
        self.assertIn('000375', content['textContent'])
        self.assertNotIn('000375', content['subject'])
        self.assertNotIn('000375', json.dumps(result))
        self.assertNotIn('000375', str(self.app.accounts.mail))
        self.assertNotIn('000375', str(self.call('state', ticket)[0]))
        self.call('inbox', ticket, 404, data)
        proof = dict(data, code='000375')
        self.call('verify', '', 410, proof)
        self.call('verify', ticket, 400, dict(data, code='123456'))
        login, _, _ = self.call('verify', ticket, data=proof)
        self.assertEqual(login['player']['email'], self.recipient)
        self.call('verify', ticket, 410, proof)
        self.assertNotIn(b'000375', self.app.accounts.path.read_bytes())

    @patch('brevo_mail.HTTPSConnection')
    def test_failure_and_persistent_limits(self, https):
        self.use_brevo()
        data = {'email': self.recipient}
        connection = https.return_value
        response = connection.getresponse.return_value
        response.read.return_value = b'{}'
        for status, expected in [(401, 503), (403, 503), (429, 429), (500, 502), (201, 502)]:
            response.status = status
            _, headers, _ = self.call('send', expected=expected, data=data)
            self.assertNotIn('Set-Cookie', headers)
            self.assertFalse(self.app.accounts.mail)
            self.now += 60
        connection.request.side_effect = TimeoutError('do not expose this')
        failure = self.call('send', expected=502, data=data)[0]
        self.assertNotIn('do not expose this', str(failure))
        self.use_brevo()
        self.call('send', expected=429, data=data)
        connection.request.side_effect = None
        response.read.return_value = b'{"messageId":"test-id"}'
        for _ in range(4):
            self.now += 60
            self.call('send', data=data)
        self.now += 61
        self.call('send', expected=429, data=data)
        self.assertEqual(connection.request.call_count, 10)
        self.assertEqual(connection.close.call_count, 10)
        self.now += 86400
        self.call('send', data=data)

    def test_normal_site_unchanged(self):
        default = WebApp(site_for(8797), save_key=self.data / 'default.key')
        for url in ('/', '/match', '/practice'):
            self.assertIn(b'accountEntry', self.app.assets[url][1])
            self.assertNotIn(b'accountEntry', default.assets[url][1])
        for url in ('/game', '/studio', '/flat', '/docs'):
            self.assertEqual(self.app.assets[url], default.assets[url])
        self.app = default
        for route in ('inbox', 'send', 'account.js', 'account.css'):
            self.call(route, expected=404, REQUEST_METHOD='GET')


if __name__ == '__main__':
    unittest.main()
