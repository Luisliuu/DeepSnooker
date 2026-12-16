"""Interactive menu for the Windows launcher."""
import os
import subprocess
import sys
from pathlib import Path
import json
from ds_versions import CORE as CORE_VERSION
from manage import ROOT, RUNS, CORE, dirs

dirs()
options={'1':'doctor','2':'test','3':'demo','4':'graph','5':'all','6':'install-pool',
         '7':'fetch','8':'pool','9':'setup','P':'plan'}
while True:
    print(f'\n   DeepSnooker   |   本地实验管理   ·   v{CORE_VERSION}')
    print('   '+str(ROOT))
    latest=next(iter(sorted(RUNS.glob('*_all/run.json'),reverse=True)),None)
    if latest:
        try:
            state=json.loads(latest.read_text(encoding='utf8'))['status']
            print('   最近完整实验',latest.parent.name, state)
        except (ValueError,KeyError): pass
    print("""
   1  环境检查                  2  自动化测试
   3  几何与球心误差实验        4  图模型与采样实验
   5  全部离线实验及基准对比    8  物理引擎测试（需先安装）

   6  联网安装并测试 Pooltool    7  联网获取交大项目与引擎源码
   9  准备核心环境（优先本地安装包，缺少时访问 PyPI）
   P  直攻选杆与轨迹回放（四个示例）  V  打开最近一次回放
   T  虚拟球房 · 摆球、击球与 AI 训练
   C  标定截图并导出球形              J  选择 JSON 球形进行选杆

   R  实验记录目录              D  截图与数据目录
   H  项目指南和报告            0  退出
""")
    try: key=input('   请选择 > ').strip().upper()
    except (EOFError,KeyboardInterrupt): break
    if key=='0': break
    if key=='T':
        if not CORE.exists():
            print('请先选择 9 准备核心环境。')
            continue
        subprocess.call([CORE,'-X','utf8',str(ROOT/'room_server.py')],cwd=ROOT)
        continue
    if key=='V':
        replay = next(iter(sorted(RUNS.glob('*/replay.html'), reverse=True)), None)
        if replay:
            os.startfile(str(replay))
        else:
            print('请先运行 P 或 8 生成回放。')
        continue
    if key in ('D','H','R','C'):
        os.startfile(str({'R':RUNS,'D':ROOT/'data','H':ROOT/'Guide.html','C':ROOT/'calibrate.html'}[key]))
        continue
    if key == 'J':
        try:
            path = Path(input('   粘贴球形 JSON 路径 > ').strip().strip('"'))
        except (EOFError,KeyboardInterrupt):
            break
        if path.suffix.lower() != '.json' or not path.is_file():
            print('未找到球形 JSON 文件。')
            continue
        args = ['plan', str(path)]
    elif key in options:
        args = [options[key]]
    else:
        continue
    code=subprocess.call([sys.executable,'-X','utf8',str(ROOT/'manage.py'),*args],cwd=ROOT)
    print('\n执行结束。' if not code else '\n本项未通过。请查看上方提示及 runs 中的日志。')
    try: input('按回车返回菜单…')
    except (EOFError,KeyboardInterrupt): break
