"""One release manifest for the monorepo, extracted core source and portable apps."""
from pathlib import Path
import argparse
import re
import tomllib

ROOT = Path(__file__).resolve().parent
MANIFEST = ROOT/'versions.toml'
if not MANIFEST.is_file():
    MANIFEST = ROOT.parent/'versions.toml'


def load(path):
    with path.open('rb') as stream:
        data = tomllib.load(stream)
    core, studio, models = data['core'], data['studio'], data['models']
    for version in (core['version'], studio['version'], models['pot'], models['position']):
        if not re.fullmatch(r'(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)', version):
            raise ValueError(f'Invalid version {version}')
    if not re.fullmatch(r'[1-9]\d*', data['api']['version']):
        raise ValueError('Invalid API version')
    if core['version'] != studio['compatible_core']:
        raise ValueError('Studio compatibility must be verified against this core version')
    return data


VERSIONS = load(MANIFEST)
CORE = VERSIONS['core']['version']
STUDIO = VERSIONS['studio']['version']
API = VERSIONS['api']['version']
MODELS = VERSIONS['models']


def documents(root=ROOT):
    # Only live labels. Never update headings or measurements in historical reports.
    rules = {
        'Guide.html': [(r'(LOCAL WORKSPACE\s*/\s*v)', CORE)],
        'README.md': [(r'(^# DeepSnooker · )', CORE), (r'(DeepSnooker-)(?=\d+\.\d+\.\d+-win-x64\.zip)', CORE)],
        'docs/RELEASE.md': [(r'(^# 构建与验收 DeepSnooker )', CORE),
                            (r'(DeepSnooker-)(?=\d+\.\d+\.\d+-(?:win-x64|source)\.zip)', CORE),
                            (r'(dist\\)', CORE)],
        'tools/portable/README.txt': [(r'(^DeepSnooker )', CORE)],
    }
    if (root.parent/'DeepSnookerStudio/studio').is_dir():
        rules.update({
            '../README.md': [(r'(。Studio )', STUDIO), (r'( 和 2D 球房 )', CORE)],
            '../DeepSnookerStudio/README.md': [(r'(^# DeepSnooker Studio　)', STUDIO),
                                              (r'(当前对应核心版本 )', CORE)],
            '../DeepSnookerStudio/studio/README.md': [(r'(^# DeepSnooker Studio )', STUDIO)]
        })
    for name, items in rules.items():
        path = root/name
        before = after = path.read_text(encoding='utf8')
        for prefix, version in items:
            after, count = re.subn(prefix + r'\d+\.\d+\.\d+',
                                   lambda m: m[1]+version, after, flags=re.MULTILINE)
            if not count:
                raise ValueError(f'Cannot find version field in {name}: {prefix}')
        if before != after:
            yield path, after


def sync(write=False):
    outdated = []
    for path, text in documents():
        if write:
            path.write_text(text, encoding='utf8', newline='\n')
        else:
            outdated.append(str(path))
    if outdated:
        raise ValueError('Run python ds_versions.py --write to update: ' + ', '.join(outdated))


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--write', action='store_true', help='Refresh live labels in static documents')
    sync(cli.parse_args().write)
    print(f'Core {CORE} / Studio {STUDIO} / API {API}')
