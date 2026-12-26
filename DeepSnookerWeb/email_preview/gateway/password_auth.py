"""Password sign-in for the verified gateway. Email codes never grant a session."""
from contextlib import closing
from dataclasses import dataclass
import hashlib
import hmac
import ipaddress
import re
import secrets
import sqlite3
import threading
import unicodedata

from accounts import AccountError, CODE_TTL, REMEMBER_TTL, SESSION_TTL, address, digest

PROOF_COOKIE = '__Host-DSVerify'
FORMAT = 'scrypt-32768-8-3-v1'
EXPIRED = '验证已失效，请重新获取验证码。'
INVALID = '邮箱或密码不正确。首次使用密码时，请先设置密码。'


def password(value, email=None):
    if not isinstance(value,str):
        raise AccountError('请输入密码。')
    value = unicodedata.normalize('NFC',value)
    if email is not None and not 8 <= len(value) <= 128:
        raise AccountError('新密码需要 8–128 个字符。',passwordIssue='length')
    if not 1 <= len(value) <= 128 or any(unicodedata.category(c) in ('Cc','Cs') for c in value):
        if email is not None:
            raise AccountError('请移除密码中的控制字符。',passwordIssue='control')
        raise AccountError('请输入有效密码，最多 128 个字符。')
    if email is not None:
        folded = value.casefold()
        simple = re.sub(r'[\W_0-9]+','',folded)
        if not value.strip():
            raise AccountError('密码不能全是空白字符。',passwordIssue='blank')
        if len(set(folded))<4:
            raise AccountError('至少用 4 个不同字符，大小写算同一个。',passwordIssue='distinct')
        if folded in (email,email.partition('@')[0]):
            raise AccountError('密码不能与邮箱地址或 @ 前的部分相同。',passwordIssue='email')
        if re.fullmatch(r'(.{1,8})\1+',folded):
            raise AccountError('请勿将同一段短串反复拼成密码。',passwordIssue='repeat')
        if (simple in ('password','passwordpassword','qwerty','qwertyuiop','deepsnooker','deepsnookerstudio',
                              'iloveyou','letmein','admin','abcdefghijklmno','abcdefghijklmnopqrstuvwxyz')
                or folded in ('abcdefgh','87654321','987654321','1q2w3e4r')
                or (len(folded) >= 8 and '12345678901234567890'.startswith(folded))):
            raise AccountError('这是常见或容易猜到的密码，请换一句独特的短语。',passwordIssue='common')
    return value.encode('utf8')


def derive(value,salt):
    return hashlib.scrypt(value,salt=salt,n=2**15,r=8,p=3,dklen=32,maxmem=64*1024*1024)


@dataclass(frozen=True)
class Grant:
    email: str
    expires: int
    reset: bool
    owner: int | None


class PasswordAuth:
    def __init__(self,store):
        self.store = store
        self.grants = {}
        # Leave room for guest practice and chat within the 144 MiB service budget.
        self.slot = threading.BoundedSemaphore(1)
        self.dummy = (FORMAT,secrets.token_bytes(16),secrets.token_bytes(32))
        with closing(sqlite3.connect(store.path)) as db, db:
            db.executescript("""
            CREATE TABLE IF NOT EXISTS credentials (
              player INTEGER PRIMARY KEY REFERENCES players(id), algorithm TEXT NOT NULL,
              salt BLOB NOT NULL, verifier BLOB NOT NULL, changed INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS password_attempts (
              sent INTEGER NOT NULL, recipient BLOB NOT NULL, source BLOB NOT NULL);
            CREATE INDEX IF NOT EXISTS password_window ON password_attempts(sent);
            """)

    def db(self):
        return closing(sqlite3.connect(self.store.path,timeout=4))

    def now(self):
        return int(self.store.clock())

    @staticmethod
    def current(db,token,now):
        if not token:
            return None
        return db.execute("""SELECT p.id,p.email,c.player IS NOT NULL FROM players p
            JOIN sessions s ON p.id=s.player LEFT JOIN credentials c ON c.player=p.id
            WHERE s.token_hash=? AND s.expires>?""",(digest(token),now)).fetchone()

    @staticmethod
    def lookup(db,email):
        return db.execute("""SELECT p.id,c.algorithm,c.salt,c.verifier FROM players p
            LEFT JOIN credentials c ON c.player=p.id WHERE p.email=?""",(email,)).fetchone()

    @staticmethod
    def session(db,uid,now,remember):
        token = secrets.token_urlsafe(32)
        ttl = REMEMBER_TTL if remember else SESSION_TTL
        db.execute('INSERT INTO sessions VALUES (?,?,?,?)',(digest(token),uid,now+ttl,remember))
        return token,ttl if remember else None

    def cleanup(self,now):
        for k,g in list(self.grants.items()):
            if g.expires<=now:
                del self.grants[k]
        for k,m in list(self.store.mail.items()):
            if m.sent+CODE_TTL<=now:
                del self.store.mail[k]

    def drop(self,key):
        self.grants.pop(key,None)
        self.store.mail.pop(key,None)

    def reserve(self,email,ip,token):
        source = ipaddress.ip_address(ip)
        scope = str(ipaddress.ip_network((source,64 if source.version==6 else 32),strict=False))
        def tag(s):
            return hmac.digest(self.store.salt,('sign-in/'+s).encode(),'sha256')
        dest,net = tag(email),tag(scope)
        with self.db() as db, db:
            db.execute('BEGIN IMMEDIATE')
            now = self.now()
            if self.current(db,token,now):
                raise AccountError('当前浏览器已登录。',409)
            db.execute('DELETE FROM password_attempts WHERE sent<=?',(now-900,))
            counts=db.execute("""SELECT count(*),count(*) FILTER(WHERE recipient=?),
                count(*) FILTER(WHERE source=?),count(*) FILTER(WHERE sent>?)
                FROM password_attempts""",(dest,net,now-60)).fetchone()
            if counts[1]>=8 or counts[2]>=40 or counts[3]>=60:
                raise AccountError('登录尝试过多，请稍后再试。',429)
            db.execute('INSERT INTO password_attempts VALUES(?,?,?)',(now,dest,net))
            return dest,self.lookup(db,email)

    def login(self,data,token,ticket):
        email=address(data.get('email'))
        value=password(data.get('password'))
        dest,record=self.reserve(email,data['_ip'],token)
        exists=bool(record and record[1]==FORMAT)
        _,salt,expected=record[1:] if exists else self.dummy
        ok=hmac.compare_digest(derive(value,salt),expected)
        if not ok or not exists:
            raise AccountError(INVALID,401)
        with self.store.lock,self.db() as db,db:
            db.execute('BEGIN IMMEDIATE')
            if self.lookup(db,email)!=record:
                raise AccountError(INVALID,401)
            db.execute('DELETE FROM password_attempts WHERE recipient=?',(dest,))
            change=self.session(db,record[0],self.now(),data.get('remember',False))
            self.drop(digest(ticket))
            return {'player':{'id':record[0]},'hasPassword':True},change,''

    def verify(self,db,data,key,owner,now):
        letter=self.store.mail.get(key)
        if not letter or letter.email!=address(data.get('email')):
            raise AccountError(EXPIRED,410)
        code=data.get('code')
        if not isinstance(code,str) or not re.fullmatch('[0-9]{6}',code):
            raise AccountError('请输入 6 位数字验证码。')
        if not hmac.compare_digest(hmac.digest(self.store.secret,code.encode(),'sha256'),letter.code):
            letter.attempts-=1
            if letter.attempts<=0:
                self.drop(key)
                raise AccountError(EXPIRED,410)
            raise AccountError('验证码不正确，请重新输入。')
        self.drop(key)
        row=self.lookup(db,letter.email)
        reset=bool(row and row[1])
        if owner and (owner[1]!=letter.email or reset):
            raise AccountError('账号状态已变化，请刷新。',409)
        ticket=secrets.token_urlsafe(32)
        self.grants[digest(ticket)]=Grant(letter.email,now+CODE_TTL,reset,owner[0] if owner else None)
        return {'approved':{'email':letter.email,'reset':reset}},None,ticket

    def finish(self,data,token,key):
        with self.store.lock:
            self.cleanup(self.now())
            grant=self.grants.get(key)
            if not grant or grant.email!=address(data.get('email')):
                raise AccountError(EXPIRED,410)
        value=password(data.get('password'),grant.email)
        if value!=password(data.get('confirm')):
            raise AccountError('两次输入的密码不一致。',passwordIssue='mismatch')
        salt=secrets.token_bytes(16)
        derived=derive(value,salt)
        with self.store.lock,self.db() as db,db:
            db.execute('BEGIN IMMEDIATE')
            now=self.now()
            owner=self.current(db,token,now)
            row=self.lookup(db,grant.email)
            if (self.grants.get(key)!=grant or grant.expires<=now or
                    (owner[0] if owner else None)!=grant.owner or bool(row and row[1])!=grant.reset):
                raise AccountError(EXPIRED,410)
            if not row:
                db.execute("INSERT INTO players(email,nickname,created) VALUES(?,'球友',?)",(grant.email,now))
                row=self.lookup(db,grant.email)
            uid=row[0]
            db.execute("""INSERT INTO credentials VALUES(?,?,?,?,?)
                ON CONFLICT(player) DO UPDATE SET algorithm=excluded.algorithm,
                salt=excluded.salt,verifier=excluded.verifier,changed=excluded.changed""",
                (uid,FORMAT,salt,derived,now))
            dest=hmac.digest(self.store.salt,('sign-in/'+grant.email).encode(),'sha256')
            db.execute('DELETE FROM password_attempts WHERE recipient=?',(dest,))
            if grant.reset:
                db.execute('DELETE FROM sessions WHERE player=?',(uid,))
                reply,change={'resetComplete':True,'email':grant.email},('',0)
            else:
                change=None if owner else self.session(db,uid,now,data.get('remember',False))
                reply={'player':{'id':uid},'hasPassword':True}
            for collection in (self.store.mail,self.grants):
                for k,item in list(collection.items()):
                    if item.email==grant.email:
                        del collection[k]
            return reply,change,''

    def request(self,action,data,token,ticket):
        # The verification cookie is independent of live account and table cookies.
        key=digest(ticket)
        if action in ('login','set-password'):
            if type(data.get('remember',False)) is not bool:
                raise AccountError('Invalid remember option')
            if not self.slot.acquire(timeout=.5):
                raise AccountError('当前登录繁忙，请稍后再试。',503)
            try:
                if action=='login':
                    return self.login(data,token,ticket)
                return self.finish(data,token,key)
            finally:
                self.slot.release()
        if action in ('cancel','logout'):
            with self.store.lock:
                self.drop(key)
            if action=='logout':
                result,change=self.store.request('logout',{},token)
                return result,change,''
            result,_,_=self.request('state',{},token,'')
            return result,None,''
        with self.store.lock,self.db() as db,db:
            now=self.now()
            self.cleanup(now)
            owner=self.current(db,token,now)
            if action=='state':
                db.execute('DELETE FROM sessions WHERE expires<=?',(now,))
                grant=self.grants.get(key)
                letter=self.store.mail.get(key)
                if grant and grant.owner==(owner[0] if owner else None):
                    return {'approved':{'email':grant.email,'reset':grant.reset}},None,None
                if letter and (not owner or letter.email==owner[1] and not owner[2]):
                    return {'pending':self.store._pending(letter,now)},None,None
                return {'player':{'id':owner[0]} if owner else None,'hasPassword':bool(owner and owner[2])},None,None
            if action=='verify':
                return self.verify(db,data,key,owner,now)
            if action!='send':
                raise AccountError('Not found',404)
            email=address(data.get('email'))
            if owner and (owner[1]!=email or owner[2]):
                raise AccountError('请在个人中心为当前账号设置密码。',409)
            if type(data.get('resend',False)) is not bool:
                raise AccountError('无效的重发请求。')
            letter=self.store.mail.get(key)
            if letter and letter.email==email and not data.get('resend'):
                # Retain the original expiry, ticket and failed-attempt budget.
                return {'pending':self.store._pending(letter,now),'reused':True},None,None
        result,(fresh,_)=self.store.request('send',data,ticket)
        with self.store.lock:
            for k,item in list(self.grants.items()):
                if k==key or item.email==email:
                    del self.grants[k]
        return result,None,fresh
