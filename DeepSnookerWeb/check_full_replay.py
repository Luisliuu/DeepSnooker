"""A deterministic, synthetic 15-red frame via the local Web API; no saved games."""
import hashlib
import json
import time
import unittest

import check_records


def signature(shot):
    fields = ('start','ticks','paths','action','omega','events','state','caught_start','pots')
    data = json.dumps([shot[k] for k in fields], sort_keys=True, separators=(',', ':'))
    return hashlib.sha256(data.encode()).digest()


class FullReplay(unittest.TestCase):
    def test_standard_frame(self):
        env = check_records.JournalTests()
        env.setUp()
        self.addCleanup(env.doCleanups)
        state = env.cmd('reset',mode='match',preset='rack')['state']
        self.assertEqual(len(state['balls']),22)
        shots = []
        start = time.perf_counter()
        for n in range(150):
            if state['done']:
                break
            env.web.now += 5  # advance synthetic user clock only
            plan = env.cmd('tactics')
            for command in plan['decisions']:
                state = env.cmd('decision',**command)['state']
            if plan['action'] is not None:
                shot = env.cmd('step',action=plan['action'])
                state = shot['state']
                shots.append(signature(shot))
        self.assertTrue(state['done'], 'truncated test frame')
        ref = env.ref()
        link = env.api('share',**ref)['link']
        env.web.restart()
        env.install()
        record = env.api('read',check_records.B,link=link)
        self.assertEqual((record['shots'],record['scores'],record['winner'],record['ending']),
                         (len(shots),state['scores'],state['winner'],state['ending']))
        sequence = [e['seq'] for e in record['events'] if e['shot']]
        for seq, digest in zip(sequence,shots,strict=True):
            result = env.api('shot',check_records.B,link=link,seq=seq)
            self.assertEqual(signature(result),digest)
        self.assertFalse(env.web.app.rooms.seats)
        with env.db.connect() as db:
            size = db.execute('SELECT sum(length(body)) FROM events').fetchone()[0]
        print('synthetic 15 reds, 22 balls, shots',len(shots),'events',len(record['events']),
              'scores',state['scores'],'ending',state['ending'],'compressed bodies',size,
              'bytes, elapsed test seconds',round(time.perf_counter()-start,2))


if __name__ == '__main__':
    unittest.main()
