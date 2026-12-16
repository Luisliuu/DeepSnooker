"""Local Windows project entry point. Keep experiments outside tracked fixtures."""
import argparse
from datetime import datetime, timezone
from pathlib import Path
import hashlib
import json
import os
import shutil
import subprocess
import sys
import traceback
from ds_revision import revision
import ds_runs
from history_view import render
from replay import write_replay

ROOT = Path(__file__).resolve().parent
RUNS = ROOT / 'runs'
EXT = ROOT / 'external'
CORE = ROOT / '.venv/Scripts/python.exe'
POOL = ROOT / '.venv-pool/Scripts/python.exe'
SJTU = ROOT / '.venv-sjtu/Scripts/python.exe'
AGENT = EXT / 'AI3603-Billiards'
FORK = EXT / 'SJTU-pooltool'
TEMP = ROOT / '.cache/tmp'
NUMPY = '2.3.5'
PANDA = 'panda3d==1.11.0.dev4050'
COURSE_PANDA = 'panda3d==1.11.0.dev3702'

def dirs():
    for d in (TEMP, RUNS, EXT, ROOT/'models', ROOT/'data/screenshots', ROOT/'data/video',
              ROOT/'data/annotations', ROOT/'.wheels'):
        d.mkdir(parents=True,exist_ok=True)
    os.environ.update(TEMP=str(TEMP),TMP=str(TEMP),PYTHONUTF8='1',PYTHONNOUSERSITE='1',
                      PYTHONDONTWRITEBYTECODE='1', PIP_DISABLE_PIP_VERSION_CHECK='1',
                      GIT_TERMINAL_PROMPT='0')
    for key in ['PYTHONHOME','PYTHONPATH']:
        os.environ.pop(key,None)

def run(cmd,cwd=ROOT,timeout=300,print_output=True,log=None):
    cp=subprocess.run([str(a) for a in cmd],cwd=cwd,stdout=subprocess.PIPE,
                      stderr=subprocess.STDOUT,encoding='utf-8',errors='replace',timeout=timeout)
    if log is not None:
        log.write_text(cp.stdout,encoding='utf8')
    if print_output or cp.returncode:
        print(cp.stdout.rstrip(),flush=True)
    if cp.returncode:
        raise RuntimeError(f'命令退出码 {cp.returncode}，请检查上方信息或本次日志。')
    return cp.stdout.strip()

def digest(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()

def write_json(path,data):
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')

def ensure(py):
    if not py.exists():
        base=ROOT/'.runtime/python.exe'
        if not base.exists(): base=Path(sys.executable)
        run([base,'-I','-m','venv',py.parents[1]],timeout=180)
    if not py.exists(): raise RuntimeError('虚拟环境未创建。')

def pip(py,*args,**options):
    return run([py,'-I','-X','utf8','-m','pip','--disable-pip-version-check',*args],
               timeout=900,**options)

def setup():
    if sys.version_info[:2]!=(3,12): raise RuntimeError('请选用 Python 3.12 x64。')
    ensure(CORE)
    wheels=ROOT/'.wheels'
    if list(wheels.glob('numpy-2.3.5-cp312-cp312-win_amd64.whl')):
        pip(CORE,'install','--no-index','--find-links',wheels,'-r','requirements.txt')
    else:
        pip(CORE,'install','--only-binary=:all:','-r','requirements.txt')
    pip(CORE,'check')
    doctor()

def doctor():
    print('项目根目录',ROOT)
    print('Git 快照',revision() or '当前为源码副本或 Git 不可用')
    for name,py in [('核心实验',CORE),('独立物理',POOL),('课程复现',SJTU)]:
        print('\n'+name,py.relative_to(ROOT))
        if py.exists():
            run([py,'-I','-X','utf8','-c',
                 'import sys,importlib.metadata as m;print(sys.version.split()[0]);'
                 'print(", ".join(sorted(d.name+" "+d.version for d in m.distributions() '
                 'if d.name.lower() in ("pip","numpy","pooltool-billiards","panda3d","bayesian-optimization"))))'])
        else: print('尚未建环境')
    print('课程代理源码', '已发现' if (AGENT/'evaluate.py').is_file() else '缺少')
    print('课程引擎分支', '已发现' if (FORK/'pyproject.toml').is_file() else '缺少')
    print('物理实测请以成功的 pool 运行记录为准。')
    if not CORE.exists(): raise RuntimeError('请先运行 setup。')
    run([CORE,'-I','-c','import numpy as n; assert n.__version__=="2.3.5";'
         'n.testing.assert_allclose(n.linalg.solve(n.eye(2),[7,8]),[7,8]); print("NumPy OK")'])
    pip(CORE,'check')

def install_physics(py,panda,folder):
    ensure(py)
    # Resolve the Panda3D development build only from its documented archive.
    pip(py,'install','--only-binary=:all:','--no-deps','--index-url',
        'https://archive.panda3d.org/simple/','--retries','1','--timeout','25',panda,
        log=folder/'panda.log')

def install_pool(folder):
    install_physics(POOL,PANDA,folder)
    pip(POOL,'install','--index-url','https://pypi.org/simple','--only-binary=:all:',
        '--retries','1','-r',ROOT/'requirements-pool.txt',log=folder/'pool-install.log')
    pip(POOL,'check')
    pip(POOL,'freeze',print_output=False,log=folder/'pool-freeze.txt')
    probe(folder)

def probe(folder):
    if not POOL.exists(): raise RuntimeError('请先安装独立物理依赖。')
    reports = []
    for scene in ('straight','cut','grid'):
        target=folder/(scene+'-pool.json')
        run([POOL,'-X','utf8',ROOT/'pool_probe.py',ROOT/'examples'/(scene+'.json'),
             '--repeat','30','--out',target],cwd=folder,timeout=900,log=folder/(scene+'.log'))
        out=json.loads(target.read_text(encoding='utf8'))
        route = out['route']
        result = out['outcome']
        if result['first'] != route['target'] or result['pots'].get(route['target']) != route['pocket']:
            raise RuntimeError(scene+' 的首碰或目标袋不符，检查事件日志。')
        if result['scratch'] != (scene == 'straight') or result['off_table']:
            raise RuntimeError(scene+' 的母球落袋或飞出台面情况与参照不符。')
        reports.append(single_report(scene, out, 'example'))
    write_replay(folder, reports)
    print('三种球形的首碰、落袋和轨迹符合参照。直球 1.3 m/s 母球也落袋。')

def single_report(name, shot, source='custom'):
    return dict(name=name, source=source, scene=shot['scene'], version=shot['version'], baseline=shot,
                selected=None, check=None, routes=[], trials=[], manual=True)

def simulate(folder, action, scene, stroke):
    if not POOL.exists(): raise RuntimeError('请先运行 start.cmd install-pool。')
    pip(POOL, 'freeze', print_output=False, log=folder/'pool-freeze.txt')
    if action == 'shot':
        target = folder/'shot.json'
        run([POOL, '-X', 'utf8', ROOT/'pool_probe.py', scene, *stroke, '--repeat', '1',
             '--out', target], cwd=folder, timeout=900, log=folder/'shot.log')
        source = 'example' if scene.parent == ROOT/'examples' else 'custom'
        reports = [single_report(scene.stem, json.loads(target.read_text(encoding='utf8')), source)]
    else:
        scenes = [scene] if scene else [ROOT/'examples'/f'{name}.json'
                                        for name in ('straight', 'cut', 'long', 'grid')]
        target = folder/'plan.json'
        run([POOL, '-X', 'utf8', ROOT/'planner.py', *scenes, '--out', target],
            cwd=folder, timeout=900, log=folder/'plan.log')
        reports = json.loads(target.read_text(encoding='utf8'))
    write_replay(folder, reports)

def fetch_agent(folder):
    if not shutil.which('git'): raise RuntimeError('未发现 Git。')
    urls=[(AGENT,'https://github.com/cny123222/AI3603-Billiards.git'),
          (FORK,'https://github.com/SJTU-RL2/pooltool.git')]
    failures=[]
    for target,url in urls:
        try:
            if not target.exists():
                run(['git','clone','--depth','1','--no-recurse-submodules',url,target],
                    log=folder/(target.name+'.log'),timeout=900)
            head = revision(target, independent=True)
            if not head or run(['git','remote','get-url','origin'],cwd=target,print_output=False)!=url:
                raise RuntimeError('已有同名目录或来源不同。保留本地内容，未覆盖。')
            print(target.name,head)
        except (RuntimeError, subprocess.TimeoutExpired) as exc:
            failures.append(target.name+' '+str(exc))
    if failures: raise RuntimeError('；'.join(failures))
    run([CORE,ROOT/'preflight.py','--repo',AGENT,'--grasp',ROOT/'data/annotations/grasp'],
        log=folder/'inventory.json',print_output=False)
    write_json(folder/'revisions.json',{t.name:revision(t, independent=True) for t,_ in urls})
    print('源码与提交号已保存。课程模型仅计算指纹。')

def agent_env(folder):
    if not (AGENT/'evaluate.py').exists() or not (FORK/'pyproject.toml').exists():
        raise RuntimeError('请先获取课程仓库。')
    install_physics(SJTU,COURSE_PANDA,folder)
    pip(SJTU,'install','--index-url','https://pypi.org/simple','--only-binary=:all:',
        '-r',ROOT/'requirements-course.txt',log=folder/'course-base.log')
    # Install only the course fork. Never load student checkpoints here.
    pip(SJTU,'install','--index-url','https://pypi.org/simple',FORK,log=folder/'course-fork.log')
    pip(SJTU,'check')
    pip(SJTU,'freeze',print_output=False,log=folder/'course-freeze.txt')
    run([SJTU,'-X','utf8','-c','import importlib.util as u;print(u.find_spec("pooltool").origin)'],
        cwd=AGENT,log=folder/'import-origin.txt')
    print('请核对 import-origin.txt 中实际加载的引擎。未自动启动课程对战。')

def course(folder):
    if not SJTU.exists():
        raise RuntimeError('请先安装交大课程环境。')
    pip(SJTU, 'freeze', print_output=False, log=folder/'course-freeze.txt')
    with (folder/'course.log').open('w', encoding='utf8') as log:
        result = subprocess.run([SJTU, '-X', 'utf8', '-u', ROOT/'course_check.py', folder],
                                cwd=folder, stdout=log, stderr=subprocess.STDOUT, timeout=1800)
    output = (folder/'course.log').read_text(encoding='utf8')
    if result.returncode or 'Traceback (most recent call last)' in output:
        raise RuntimeError('课程对战运行异常，请检查 course.log。')
    print(output.splitlines()[-1])

def tests(folder):
    run([CORE,'-X','utf8','-m','unittest','discover','-v'],log=folder/'tests.log')

def experiment(mode,folder):
    if mode in ('test','all'): tests(folder)
    if mode in ('demo','all'):
        run([CORE,ROOT/'experiment.py'],cwd=folder,log=folder/'geometry.log')
        run([CORE,ROOT/'geometry.py',ROOT/'examples/cut.json','--margin-mm','1'],
            cwd=folder,log=folder/'cut-candidates.json',print_output=False)
    if mode in ('graph','all'):
        print('开始合成球形训练和采样复核…',flush=True)
        for script in ('graph_benchmark','search_check'):
            run([CORE,ROOT/(script+'.py')],cwd=folder,log=folder/(script+'.log'),timeout=900)
    if mode in ('demo','graph','all'):
        names=[]
        if mode!='graph': names+=['baseline.json','sensitivity.csv','straight.svg','long.svg','cut.svg']
        if mode!='demo': names+=['benchmark.json','sampling.json','test_cases.json']
        comparison={}
        for name in names:
            ref=ROOT/'results'/name
            if not ref.exists(): ref=ROOT/'docs/review/results'/name
            actual=folder/'results'/name
            if not actual.exists(): raise RuntimeError('未生成 '+name)
            comparison[name]=actual.read_bytes().replace(b'\r\n',b'\n')==ref.read_bytes().replace(b'\r\n',b'\n')
        write_json(folder/'compare.json',comparison)
        print('与历史基准一致',sum(comparison.values()),'/',len(names))
        if not all(comparison.values()):
            print('检测到差异，详见 compare.json。请检查平台浮点差异或算法变更。')

def dispatch(action, scene=None, stroke=()):
    dirs()
    if action=='doctor': return doctor()
    if action=='setup': return setup()
    folder=RUNS/(datetime.now().strftime('%Y%m%d_%H%M%S_%f')+'_'+action)
    folder.mkdir()
    print('输出目录',folder,flush=True)
    data = {f'file_{i}':v for i,v in enumerate([scene,*stroke]) if isinstance(v,Path)}
    seed = int(stroke[stroke.index('--seed')+1]) if action=='spread' and '--seed' in stroke else None
    if action=='spread' and seed is None:
        from ds_defaults import SPREAD_SEED
        seed=SPREAD_SEED
    settings = dict(action=action,scene=scene,stroke=stroke,seed=seed)
    runtime = (POOL if action in ('shot','plan','pool','spin','curve','install-pool') else
               SJTU if action in ('course','course-env') else CORE)
    with ds_runs.experiment(action,settings,folder=folder,inputs=data,runtime=runtime,
                            dataset='user-files' if data else 'built-in') as record:
        _run_action(folder,action,scene,stroke,record)


def _run_action(folder, action, scene, stroke, record):
    inputs = [*ROOT.glob('*.py'), *sorted((ROOT/'deepsnooker').rglob('*.py')),
              *ROOT.glob('tests/*.py'), *ROOT.glob('room/*.js'),
              ROOT/'room/index.html', ROOT/'room/room.css', *ROOT.glob('requirements*.txt'), ROOT/'templates/replay.html',
              ROOT/'calibrate.html', ROOT/'templates/training.html', ROOT/'templates/dynamics.html',
              ROOT/'templates/collision.html', ROOT/'templates/spin.html', ROOT/'templates/curve.html',
              ROOT/'templates/spread.html']
    meta=dict(action=action,start=datetime.now(timezone.utc).isoformat(),commit=revision(),
              files={p.relative_to(ROOT).as_posix():digest(p) for p in inputs},status='running')
    write_json(folder/'run.json',meta)
    try:
        if action in ('plan', 'shot'):
            simulate(folder, action, scene, stroke)
        elif action in ('spin', 'curve'):
            if not POOL.exists(): raise RuntimeError('请先安装 Pooltool 环境。')
            run([POOL,'-X','utf8',ROOT/f'sp_{action}.py',*stroke,'--out',folder],
                cwd=folder,log=folder/f'{action}.log')
        elif action in ('training','dynamics','collision','inputs','spread'):
            if not CORE.exists(): raise RuntimeError('核心环境缺失，请运行 setup。')
            run([CORE,'-X','utf8',ROOT/f'sp_{action}.py',*stroke,'--out',folder],
                cwd=folder,log=folder/f'{action}.log')
        elif action == 'course':
            course(folder)
        elif action in ('install-pool','pool','fetch','course-env'):
            {'install-pool':install_pool,'pool':probe,'fetch':fetch_agent,'course-env':agent_env}[action](folder)
        else:
            if not CORE.exists(): raise RuntimeError('核心环境缺失，请运行 setup。')
            pip(CORE,'freeze',print_output=False,log=folder/'environment.txt')
            experiment(action,folder)
        meta['status']='passed'
        record.metrics['action']=action
        if (folder/'compare.json').exists() and not all(json.loads((folder/'compare.json').read_text()).values()):
            meta['status']='changed'
            record.status='changed'
    except BaseException:
        meta['status']='failed'
        (folder/'error.log').write_text(traceback.format_exc(),encoding='utf8')
        raise
    finally:
        record.metrics['legacy_status']=meta['status']
        meta['end']=datetime.now(timezone.utc).isoformat()
        write_json(folder/'run.json',meta)
        render(RUNS)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    commands = parser.add_subparsers(dest='action', required=True)
    for action in ('doctor','setup','test','demo','graph','all','install-pool','pool','fetch','course-env','course'):
        commands.add_parser(action)
    commands.add_parser('plan').add_argument('scene', nargs='?', type=Path)
    spread = commands.add_parser('spread')
    spread.add_argument('scene', nargs='?', type=Path)
    for key in ('n','seed','route'):
        spread.add_argument('--'+key, type=int)
    for key in ('drive','aim','elevation','roll'):
        spread.add_argument('--'+key, type=float)
    spread.add_argument('--tip', nargs=2, type=float)
    commands.add_parser('training').add_argument('sources', nargs='+', type=Path)
    commands.add_parser('spin')
    inputs = commands.add_parser('inputs')
    inputs.add_argument('sources', nargs='+', type=Path)
    inputs.add_argument('--stroke', choices=['mouse', 'space'])
    inputs.add_argument('--last', type=int)
    commands.add_parser('curve').add_argument('sources', nargs='*', type=Path)
    collision = commands.add_parser('collision')
    collision.add_argument('sources', nargs='+', type=Path)
    collision.add_argument('--validation', nargs='+', type=Path)
    collision.add_argument('--position', type=int)
    dynamics = commands.add_parser('dynamics')
    dynamics.add_argument('sources', nargs=2, type=Path)
    dynamics.add_argument('--offline-exe', type=Path)
    shot = commands.add_parser('shot')
    shot.add_argument('scene', type=Path)
    for key in ('speed', 'azimuth', 'left', 'top', 'elevation'):
        shot.add_argument('--'+key, type=float)
    args = parser.parse_args()
    scene = getattr(args, 'scene', None)
    stroke = []
    if args.action in ('training','dynamics','collision','curve','inputs'):
        stroke = [p.resolve() for p in args.sources]
        if args.action == 'inputs':
            if args.stroke:
                stroke.extend(['--stroke', args.stroke])
            if args.last is not None:
                stroke.extend(['--last', str(args.last)])
        if args.action == 'collision' and args.position is not None:
            stroke.extend(['--position', str(args.position)])
        if getattr(args, 'validation', None):
            stroke.extend(['--validation', *(p.resolve() for p in args.validation)])
        if getattr(args, 'offline_exe', None):
            stroke.extend(['--offline-exe', args.offline_exe.resolve()])
    if args.action == 'spread' and scene:
        stroke.append(scene.resolve())
    if args.action in ('shot','spread'):
        for key, value in vars(args).items():
            if key not in ('action','scene') and value is not None:
                stroke.extend(['--'+key, *(map(str,value) if isinstance(value,list) else [str(value)])])
    try: dispatch(args.action, scene.resolve() if scene else None, stroke)
    except (OSError,RuntimeError,subprocess.TimeoutExpired) as e:
        print('未完成',e,file=sys.stderr)
        sys.exit(1)
