"""Shared, local-only provenance for CLI experiments. No training imports at startup."""
from contextlib import contextmanager
from datetime import datetime, timezone
from importlib import metadata
from pathlib import Path
import csv
import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import time
import traceback
import uuid

from ds_revision import snapshot
from ds_versions import ROOT, CORE, MODELS, API

RUNS = ROOT/'runs'
SPLITS = ('train.npz', 'validation.npz', 'test.npz')


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write_json(path, obj):
    """Atomic per-file replacement so readers don't see partial JSON."""
    tmp = path.with_suffix(path.suffix+'.tmp')
    tmp.write_text(json.dumps(obj, default=str, ensure_ascii=False, allow_nan=False,
                              indent=2)+'\n', encoding='utf8')
    tmp.replace(path)


def clock():
    return datetime.now(timezone.utc).isoformat()


def skill_config(players):
    from deepsnooker.ai.execution import LEVELS
    return {name: dict(noise_scale=LEVELS[name][0], samples=LEVELS[name][1],
                       search_budget=LEVELS[name][2]) for name in players}


def environment(runtime):
    """The manager and the actual solver can run in different virtual environments."""
    if runtime and Path(runtime).resolve() != Path(sys.executable).resolve():
        try:
            result = subprocess.run([runtime, '-I', '-B', '-c',
                'from importlib import metadata as m; import platform,json;'
                'print(json.dumps([platform.python_version(),'
                '{p.name.lower():p.version for p in m.distributions() '
                'if p.name and p.name.lower() in ("numpy","pooltool-billiards","panda3d")}]))'],
                capture_output=True, check=True, timeout=15)
            return json.loads(result.stdout)
        except (OSError, subprocess.SubprocessError, ValueError):
            return None, {}
    deps = {}
    for package in ('numpy', 'pooltool-billiards', 'panda3d'):
        try:
            deps[package] = metadata.version(package)
        except metadata.PackageNotFoundError:
            pass
    return platform.python_version(), deps


def manifest(config, dataset, inputs, runtime=None):
    # Packaged apps may live under a completely unrelated checkout.
    code = (dict(git_commit=None, git_dirty=None, git_changes=None)
            if ROOT.name == 'app' else snapshot(ROOT))
    weights = {name: digest(path) for name in MODELS
               if (path := ROOT/'weights'/f'{name}_v1.npz').is_file()}
    python, deps = environment(runtime)
    levels = config.get('levels', {})
    noise = config.get('noise')
    if levels and (noise is None or config.get('players')):
        noise = {p: cfg['noise_scale'] for p,cfg in levels.items()}
    budget = {p: cfg['search_budget'] for p,cfg in levels.items()} or config.get('samples')
    return dict(schema_version=1, **code, engine_version=CORE, api_version=API,
                model_version=MODELS, model_sha256=weights, dataset_version=dataset,
                input_sha256={str(k): digest(v) for k,v in inputs.items() if Path(v).is_file()},
                seed=config.get('seed'), noise_scale=noise, search_budget=budget,
                python_version=python, platform=platform.system(),
                dependencies=deps, thread_settings={k: os.environ[k] for k in
                    ('OPENBLAS_NUM_THREADS','OMP_NUM_THREADS','MKL_NUM_THREADS') if k in os.environ})


class Record:
    def __init__(self, folder):
        self.folder = folder
        self.metrics = {}
        self.status = 'completed'

    def evaluation(self, data):
        write_json(self.folder/'evaluation.json', data)

    def training(self, report, model):
        epochs = report['epochs']
        if epochs:
            with (self.folder/'training.csv').open('w', newline='', encoding='utf8') as stream:
                writer = csv.DictWriter(stream, fieldnames=list(epochs[0]))
                writer.writeheader()
                writer.writerows(epochs)
        target = self.folder/'checkpoints'/model.name
        target.parent.mkdir()
        shutil.copyfile(model, target)
        self.metrics.update(report['summary'], checkpoint=target.relative_to(self.folder).as_posix(),
                            output_sha256=digest(target))
        self.evaluation(report['summary'])


@contextmanager
def experiment(kind, config, *, dataset=None, inputs=None, folder=None, root=None, runtime=None):
    """A supplied folder is a freshly created legacy run, never an earlier experiment."""
    if folder is None:
        stamp = datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S_%f')
        folder = (root or RUNS)/f'{stamp}_{uuid.uuid4().hex[:8]}_{kind}'
        folder.mkdir(parents=True)
    folder = Path(folder)
    path = folder/'metadata.json'
    if path.exists():
        raise FileExistsError(path)
    (folder/'logs').mkdir(exist_ok=True)
    record = Record(folder)
    start = time.perf_counter()
    meta = dict(experiment_id=folder.name, kind=kind, started_at=clock(), status='running')
    write_json(path, meta)
    try:
        write_json(folder/'config.json', config)
        meta.update(manifest(config, dataset, inputs or {}, runtime))
        write_json(path, meta)
        yield record
        write_json(folder/'metrics.json', record.metrics)
        meta['status'] = record.status
    except BaseException as error:
        meta['status'] = 'interrupted' if isinstance(error, KeyboardInterrupt) else 'failed'
        meta['error_type'] = type(error).__name__
        (folder/'logs/error.log').write_text(traceback.format_exc(), encoding='utf8')
        raise
    finally:
        meta.update(ended_at=clock(), duration_seconds=round(time.perf_counter()-start, 6))
        write_json(path, meta)
        if not (folder/'metrics.json').exists():
            try:
                write_json(folder/'metrics.json', record.metrics)
            except (TypeError, ValueError):
                write_json(folder/'metrics.json', {})
        report = (f"# {kind}\n\n{folder.name}\n\n- {meta['status']}\n"
                  f"- Git {meta.get('git_commit') or 'unknown'}\n- Core {CORE}\n"
                  f"- {meta['duration_seconds']} s\n\n[Config](config.json) · "
                  "[Metadata](metadata.json) · [Metrics](metrics.json)\n")
        if (folder/'logs/error.log').exists():
            report += '\n[Failure details](logs/error.log)\n'
        (folder/'report.md').write_text(report, encoding='utf8')


def train(kind, args, generate, fit, check=None):
    """Preserve existing dataset/weight locations and independently log each stage."""
    source, mode = args.folder, args.mode
    inputs = {k:source/k for k in SPLITS} if mode == 'fit' else {}
    if mode == 'check':
        inputs['candidate'] = source/'pot_v1.npz'
    config = dict(vars(args), folder=source.resolve())
    with experiment(f'{kind}_{mode}', config, dataset=f'synthetic-{kind}-v1', inputs=inputs) as run:
        print('Experiment', run.folder, flush=True)
        if mode == 'generate':
            generate(source, getattr(args, 'rows', None) or args.visits, args.seed, args.workers)
            run.metrics['splits_sha256'] = {name:digest(source/name) for name in SPLITS}
        elif mode == 'fit':
            fit(source, args.seed)
            run.training(json.loads((source/'training.json').read_text(encoding='utf8')),
                         source/f'{kind}_v1.npz')
        else:
            check(source, args.rows, args.seed, args.workers)
            data = json.loads((source/f'paired_{args.seed}.json').read_text(encoding='utf8'))
            run.metrics.update(data)
            run.evaluation(data)
