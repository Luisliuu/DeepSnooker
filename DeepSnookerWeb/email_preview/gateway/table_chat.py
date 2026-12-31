"""Transient two-seat chat. No routing key, display name or seat is supplied by the sender."""
from collections import deque
from threading import Lock, Thread
import re
import time
import unicodedata

from accounts import AccountError, digest

TTL = 1800
LIMIT = 50


class TableChat:
    def __init__(self, clock=time.monotonic):
        self.clock = clock
        self.lock = Lock()
        self.rooms = {}
        self.sequence = 0

    def sweep(self):
        with self.lock:
            self._expire(self.clock())

    def _expire(self, now):
        for key in [k for k, v in self.rooms.items() if now-v['last'] >= TTL]:
            del self.rooms[key]

    def start(self):
        def cleanup():
            while True:
                time.sleep(5)
                self.sweep()
        Thread(target=cleanup, name='chat-expiry', daemon=True).start()

    def exchange(self, player, seat, info, data):
        if info.get('listed') or info.get('role') is not None:
            raise AccountError('公开对局不开放文字聊天。',403)
        if (info.get('viewer') is not False or info.get('me') not in (0,1) or
                type(info.get('host')) is not bool or info.get('phase') not in ('playing','finished') or
                info.get('peer') not in ('online','away')):
            raise AccountError('聊天仅限本房间的两名球员。',403)
        room, role = info['code'], int(not info['host'])
        identity = (player, digest(seat))
        cursor = data.get('after',0)
        if type(cursor) is not int or not 0 <= cursor <= 2**53-1:
            raise AccountError('无效的消息位置。')
        sending = 'text' in data
        if sending:
            text, mid = data['text'], data.get('id')
            if (not isinstance(text,str) or not 1 <= len(text.strip()) <= 160 or
                    any(unicodedata.category(c).startswith('C') and c!='\u200d' for c in text) or
                    not isinstance(mid,str) or not re.fullmatch(r'[a-z0-9]{20,40}',mid)):
                raise AccountError('请输入 1 到 160 个字的单行消息。')
            text = text.strip()
        with self.lock:
            now = self.clock()
            self._expire(now)
            channel = self.rooms.get(room)
            # Numeric invitations can be reused. Never release a transcript to
            # a new seat. Both seats must check in before the first message.
            if not channel or channel['members'][role] not in (None,identity):
                if not channel and len(self.rooms)>=128:
                    del self.rooms[min(self.rooms,key=lambda k:self.rooms[k]['last'])]
                channel = self.rooms[room] = dict(members=[None,None],last=now,
                        log=deque(maxlen=LIMIT),rates=[deque(),deque()])
            channel['members'][role] = identity
            ready = all(channel['members'])
            log = channel['log']
            if sending:
                if not ready:
                    raise AccountError('等待对手进入新版球桌。',409)
                prior = next((row for row in log if row[1]==role and row[2]==mid),None)
                if prior and prior[3]!=text:
                    raise AccountError('重复的消息编号。',409)
                if not prior:
                    rate = channel['rates'][role]
                    while rate and now-rate[0]>=10:
                        rate.popleft()
                    if len(rate)>=5:
                        raise AccountError('发送太快，请稍后再试。',429)
                    rate.append(now)
                    self.sequence += 1
                    channel['last']=now
                    log.append((self.sequence,role,mid,text,int(time.time())))
            return dict(ready=ready,first=log[0][0] if log else 0,
                        messages=[dict(seq=n,mine=r==role,text=body,at=stamp)
                                  for n,r,_,body,stamp in log if n>cursor])
