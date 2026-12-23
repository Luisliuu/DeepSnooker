"""Confirm minimum LOAD alignment including native modules extracted by Chaquopy."""
from pathlib import Path
from zipfile import ZipFile
from io import BytesIO
import struct,json,os,sys
os.chdir(Path(__file__).resolve().parents[1])
phone=sys.argv[1:]==['--arm-phone']
out=Path('out/arm64' if phone else 'out')
def elf(data):
    magic=data[:6]
    assert magic==b'\x7fELF\x02\x01'
    off,=struct.unpack_from('<Q',data,32)
    size,count=struct.unpack_from('<HH',data,54)
    align=[]
    for i in range(count):
        kind,flags,offset,addr,phys,sz,mem,a=struct.unpack_from('<II6Q',data,off+i*size)
        if kind==1:
            assert offset % a == addr % a
            align.append(a)
    return min(align)
results={}
def read(z,src):
    for name in z.namelist():
        if name.endswith('.imy'):
            read(ZipFile(BytesIO(z.read(name))),name+'/')
        if '.so' in name:
            content=z.read(name)
            if content.startswith(b'\x7fELF'):results[src+name]=elf(content)
with ZipFile(out/'DeepSnooker-0.8.1-offline.2-arm64.apk' if phone else next(Path('dist').glob('*.apk'))) as z:
    read(z,'')
assert results
(out/'elf.json').write_text(json.dumps(results,indent=2),'utf8')
if phone:assert min(results.values())>=16384
print(len(results),'ELF binaries checked. Minimum alignment',min(results.values()))
print('Below 16 KB:',[n for n,v in results.items() if v<16384][:10])
