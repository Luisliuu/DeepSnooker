"""Isolated transient chat checks. Uses a simulated clock and invented seats."""
import unittest
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parent.parent))
from table_chat import TableChat, AccountError


class ChatTests(unittest.TestCase):
    def setUp(self):
        self.now = 100.
        self.chat = TableChat(lambda:self.now)
        self.read(0)
        self.read(1)

    def read(self, side=0, code='123456', seat=None, **payload):
        info=dict(code=code,host=not side,me=side,peer='online',phase='playing',viewer=False)
        return self.chat.exchange(100+side,seat or str(side),info,payload)

    def send(self,n,**kw):
        return self.read(id=str(n).zfill(24),text='hello '+str(n),**kw)

    def test_no_text_or_history_for_open_tables(self):
        seat = dict(code='123456',me=0,peer='online',phase='playing',viewer=False)
        for flags in (dict(listed=True,host=True), dict(role='owner'), dict(listed=True,role='guest')):
            for payload in ({},dict(id='f'*24,text='hello')):
                with self.assertRaises(AccountError) as fault:
                    self.chat.exchange(100,'0',dict(seat,**flags),payload)
                self.assertEqual(fault.exception.status,403)
        self.assertEqual(self.read(1)['messages'],[])

    def test_idle_does_not_extend_lifetime(self):
        self.send(1)
        self.now+=1799
        self.assertEqual(len(self.read(1)['messages']),1)
        self.now+=1
        self.chat.sweep()
        self.assertFalse(self.chat.rooms)
        self.assertFalse(self.read()['messages'])

    def test_limit_and_rate(self):
        for i in range(55):
            if i%5==0:self.now+=10
            self.send(i)
        self.assertEqual(len(self.send(54)['messages']),50)
        with self.assertRaises(AccountError) as fault:self.send(55)
        self.assertEqual(fault.exception.status,429)
        history=self.read(1)['messages']
        self.assertEqual(history[0]['text'],'hello 5')
        self.assertEqual(len(history),50)
        self.assertFalse(any(row['mine'] for row in history))

    def test_isolated_by_room_and_new_seat(self):
        self.send(1)
        self.assertFalse(self.read(1,code='222222')['messages'])
        self.assertEqual(len(self.read(1)['messages']),1)
        self.assertFalse(self.read(1,seat='new')['messages'])
        with self.assertRaises(AccountError):self.send(2,side=1,seat='new')

    def test_invalid_messages(self):
        for msg in ('','x'*161,' \n','a\u202eb',None):
            with self.assertRaises(AccountError):self.read(text=msg,id='f'*24)
        self.assertFalse(self.read(1)['messages'])


if __name__=='__main__':
    unittest.main()
