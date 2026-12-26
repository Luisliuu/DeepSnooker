"""Minimal, single-recipient transactional mail for the loopback preview."""
from getpass import getpass, GetPassWarning
from http.client import HTTPException, HTTPSConnection
import json
import os
import warnings

from accounts import AccountError, address

SENDER = 'noreply@auth.deepsnookerstudio.com'


class Brevo:
    def __init__(self, key, recipient):
        if not key or not key.isascii() or not key.isprintable() or ' ' in key:
            raise ValueError('缺少有效的 Brevo API 密钥。')
        self._key = key
        self.recipient = address(recipient)
        if self.recipient.endswith(('@example.com', '@example.org', '@example.net')):
            raise ValueError('请设置已授权的真实测试邮箱。')

    @classmethod
    def configured(cls, config=None, *, save=False):
        if config is not None and config.is_file():
            if save:
                raise ValueError('已有配置，请先将原文件移至安全位置再更换密钥。')
            if not any(os.environ.get(name) for name in ('DS_BREVO_API_KEY', 'DS_BREVO_RECIPIENT')):
                from windows_config import load
                return cls(*load(config))
        recipient = os.environ.get('DS_BREVO_RECIPIENT') or input('允许接收验证码的测试邮箱：')
        address(recipient)
        key = os.environ.pop('DS_BREVO_API_KEY', '')
        if not key:
            with warnings.catch_warnings():
                warnings.simplefilter('error', GetPassWarning)
                try:
                    key = getpass('Brevo API 密钥（输入不显示）：')
                except GetPassWarning:
                    raise ValueError('当前环境无法隐藏输入，请在本机交互窗口启动。') from None
        mail = cls(key.strip(), recipient)
        if save:
            from windows_config import save as save_config
            save_config(config, mail._key, mail.recipient)
        return mail

    def send(self, recipient, code, *, password=False):
        if recipient != self.recipient:
            raise AccountError('本机测试仅向指定的测试邮箱发信。', 403)
        purpose = '设置或重置密码' if password else '登录'
        payload = {
            'sender': {'name': 'DeepSnooker', 'email': SENDER},
            'to': [{'email': recipient}],
            'subject': f'DeepSnooker {purpose}验证码',
            'textContent': (
                f'你好，\n\n你的 DeepSnooker {purpose}验证码是 {code}。\n\n'
                '验证码 5 分钟内有效，仅可使用一次。请勿将验证码告诉他人。'
                f'如果你没有申请{purpose}，请忽略本邮件。\n\nDeepSnooker Studio'
            ),
        }
        # A fixed HTTPS endpoint, no redirects, no automatic retries, no response bodies in logs.
        connection = HTTPSConnection('api.brevo.com', timeout=8)
        try:
            connection.request('POST', '/v3/smtp/email', json.dumps(payload).encode(), {
                'api-key': self._key, 'Content-Type': 'application/json', 'Accept': 'application/json',
            })
            response = connection.getresponse()
            if response.status == 429:
                raise AccountError('发信服务已限流，请稍后再试。', 429, retry=60)
            if response.status in (401, 403):
                raise AccountError('请检查 Brevo 密钥、发信权限和 IP 授权。', 503)
            if response.status != 201:
                raise AccountError(f'发信失败（HTTP {response.status}），请检查发件人和域名认证。', 502)
            body = json.loads(response.read(8192))
            if not isinstance(body, dict) or not body.get('messageId'):
                raise AccountError('未收到发信确认，请稍后重试。', 502)
        except (HTTPException, OSError, ValueError):
            raise AccountError('无法确认邮件是否发出，请稍后重新获取验证码。', 502) from None
        finally:
            connection.close()
