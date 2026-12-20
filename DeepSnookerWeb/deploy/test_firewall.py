"""Offline tests of the Windows audit. No firewall modification or network I/O."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from firewall_audit import summarize, render, valid


class AuditTest(unittest.TestCase):
    def setUp(self):
        self.lan = '192.168.1.23'
        self.game = r'C:\Users\Someone\DeepSnookerWeb\runtime\python.exe'
        self.probe = r'C:\Users\Someone\DeepSnooker-Check443\runtime\python.exe'
        self.raw = dict(profile='Private', found=True, fw=dict(enabled='True', excluded=False,
                        default='Block', local='True', inbound='True'), rules=[], listeners=[
                            dict(bind=self.lan, path=self.game, port=8798)])

    def rule(self, **opts):
        base = dict(action='Allow', local=['Any'], remote=['Any'], fromLocal=True, ports=['Any'],
                    profiles='Private, Public', program='Any', enforcement='Full', limited=False)
        self.raw['rules'].append(dict(base, **opts))

    def report(self):
        return summarize(self.raw, self.lan)

    def test_separate_apps_and_scopes(self):
        self.rule(program=self.game, remote=['LocalSubnet'])
        self.rule(program=self.probe)
        self.rule(program=r'C:\Users\Someone\DeepSnookerWeb\deploy\caddy.exe', ports=['440-445'])
        self.rule(program=r'C:\Other\python.exe')
        r = self.report()
        self.assertEqual((r['8798_lanAllow'], r['8798_allow'], r['8798_bind']), (1, 0, 4))
        self.assertEqual((r['18443_inferred'], r['18443_allow'], r['18443_appAny']), (1, 0, 1))
        self.assertEqual((r['443_allow'], r['443_bind']), (1, 1))

    def test_profile_and_explicit_block(self):
        self.rule(ports=[443], action='Block')
        self.rule(ports=['443'])
        self.rule(profiles='Domain', action='Block')
        self.rule(local=['192.168.2.0/24'])
        self.rule(remote=['::/0'])
        r = self.report()
        self.assertEqual((r['443_block'], r['443_allow'], r['443_otherProfile']), (1, 1, 1))
        self.assertEqual(r['18443_block'], 0)
        self.assertIn('明确阻止', render(r))

    def test_conditional_rule_not_promoted(self):
        self.rule(remote=['192.168.1.2-192.168.1.10'])
        self.rule(remote=['Internet'])
        self.rule(limited=True)
        self.rule(enforcement='InactiveProfile')
        self.rule(enforcement='DisabledInProfile')
        r = self.report()
        self.assertEqual((r['18443_allow'],r['18443_lanAllow'],r['18443_limitedAllow']), (0, 1, 4))

    def test_no_leaks(self):
        self.raw.update(drops=['192.168.1.34', '1.1.1.1'])
        self.rule(program=self.game)
        r = self.report()
        self.assertEqual((r['wfp'], r['drops'], r['dropsExternal']), (-1, 2, 1))
        self.assertTrue(valid(r))
        self.assertFalse(valid(dict(r, path='secret')))
        self.assertFalse(valid(dict(r, admin=False)))
        for token in ('Someone', self.lan, '1.1.1.1', '192.168.1.34'):
            self.assertNotIn(token, render(r))

    def test_partial_results(self):
        r = summarize({}, self.lan)
        self.assertIn('未能读取', render(r))
        self.assertEqual((r['443_bind'],r['enabled'],r['drops']), (0, -1, -1))


if __name__ == '__main__':
    unittest.main(verbosity=2)
