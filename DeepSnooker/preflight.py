"""Inspect local research inputs without executing third-party code or unpickling."""
import argparse, hashlib, importlib.metadata, importlib.util, json, sys
from pathlib import Path

def sha(p):
    with p.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()

def audit(repo,grasp):
    out={'python':sys.version.split()[0],'sources':{},'distributions':{},'missing':[]}
    for name in ('numpy','torch','torch-geometric','pooltool-billiards','panda3d','bayesian-optimization'):
        try: out['distributions'][name]=importlib.metadata.version(name)
        except importlib.metadata.PackageNotFoundError: out['distributions'][name]=None
    spec=importlib.util.find_spec('pooltool')
    out['current_python_sees_pooltool']=spec is not None
    for root,files,name in [(repo,['agents/greedy_agent.py','agents/basic_agent.py',
                    'agents/basic_agent_pro.py','simulation_engine.py','poolenv.py',
                    'evaluate.py','requirements.txt','pooltool/__init__.py'],'AI3603'),
                    (grasp,['README.md','splits.json','features.json','labels.jsonl'],'Grasp_local_contract')]:
        entries={}
        for file in files:
            p=root/file
            entries[file]=sha(p) if p.is_file() else None
            if not entries[file]: out['missing'].append(name+'/'+file)
        if name=='AI3603':
            for p in (root/'models').glob('*.pth'):
                if p.is_file(): entries[str(p.relative_to(root))]=sha(p)
            if not any(k.endswith('.pth') for k in entries): out['missing'].append('AI3603/models/*.pth')
            out['local_package_can_shadow_pip']=bool(entries['pooltool/__init__.py'])
        out['sources'][name]=entries
    out['note']='File presence only. Grasp_local_contract is a proposed exchange format. No external run.'
    return out

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--repo',type=Path,default=Path('AI3603-Billiards'))
    parser.add_argument('--grasp',type=Path,default=Path('grasp_inputs'))
    a=parser.parse_args()
    print(json.dumps(audit(a.repo,a.grasp),indent=2,ensure_ascii=False))
