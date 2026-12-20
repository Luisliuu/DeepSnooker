"""Offline checks for the public launcher. No CA or public DNS involved."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
from contextlib import ExitStack

sys.path.insert(0, str(Path(__file__).resolve().parent))
import host


def records(*addresses):
    return [(None, None, None, None, (v, 443)) for v in addresses]


class LaunchTest(unittest.TestCase):
    def test_require_one_public_v4(self):
        ip = '1.1.1.1'
        self.assertEqual(str(host.validate_dns(records(ip, ip))), ip)
        for bad in [(), ('10.0.0.5',), ('100.96.9.9',), ('127.0.0.1',), ('192.168.1.23',),
                    ('198.18.0.10',), ('169.254.8.2',), ('224.0.0.2',), ('192.0.2.1',),
                    ('::1',), (ip, '2606:4700:4700::1111'), (ip, '1.0.0.1')]:
            with self.subTest(bad=bad), self.assertRaises(RuntimeError):
                host.validate_dns(records(*bad))

    def test_unsafe_config(self):
        name, addr = 'play.example.com', '192.168.1.23'
        self.assertEqual(host.settings(name, addr), (name, addr))
        for invalid in ('0.0.0.0', '127.0.0.1', '8.8.8.8', '100.64.0.1', '::', '192.168.1.1:80'):
            with self.subTest(invalid=invalid), self.assertRaises((RuntimeError, ValueError)):
                host.settings(name, invalid)
        for invalid in ('', '*.example.com', 'x.test:8000', 'test.com\nbind', 'https://play.example.com/'):
            with self.subTest(invalid=invalid), self.assertRaises(RuntimeError):
                host.settings(invalid, addr)

    def test_no_launch_without_dns_wan_and_consent(self):
        for ips, answers in [((), []), (('10.0.0.1',), []), (('1.1.1.1',), ['1.0.0.1']),
                             (('1.1.1.1',), ['1.1.1.1', ''])]:
            with self.subTest(ips=ips, answers=answers), ExitStack() as stack:
                stack.enter_context(patch('host.gateway_env', return_value={}))
                stack.enter_context(patch('host.check_port'))
                stack.enter_context(patch('host.socket.getaddrinfo', return_value=records(*ips)))
                stack.enter_context(patch('builtins.input', side_effect=answers))
                stack.enter_context(patch('builtins.print'))
                child = stack.enter_context(patch('host.subprocess.Popen'))
                with self.assertRaises(RuntimeError):
                    host.serve_tls('play.example.com', '192.168.1.23')
                child.assert_not_called()

    def test_lan_is_independent(self):
        addr = '192.168.1.23'
        with patch('host.check_port'), patch('host.subprocess.Popen') as popen, \
                patch('host.wait_ready') as ready, patch('host.gateway_env') as proxy:
            popen.return_value.wait.return_value = 0
            host.serve_lan(addr)
            self.assertEqual(popen.call_args.args[0][-4:], ['--port', '8798', '--lan', addr])
            ready.assert_called_once()
            proxy.assert_not_called()


if __name__ == '__main__':
    unittest.main(verbosity=2)
