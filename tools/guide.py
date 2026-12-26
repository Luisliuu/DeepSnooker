"""Small, read-only task index. Python 3.11+, no game imports or network."""
from dataclasses import dataclass
from functools import cached_property
from pathlib import Path
import re
import subprocess
import sys
import tomllib

ROOT = Path(__file__).resolve().parents[1]
HELP = """guide.py list [GROUP] | check | changed | audit | MODULE [files | find TEXT | outline FILE | show FILE [LINE]]
find searches literal text. show prints at most 28 lines. Paths are relative to the module.
guide.py play find adopt    guide.py physics show engine.py 50"""
DEFINITION = re.compile(
    r'^\s*(?:(?:export\s+)?(?:async\s+)?(?:function|class|def)\s+[\w$]+'
    r'|(?:export\s+)?(?:const|let)\s+\w+\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>'
    r'|#{1,4}\s+\S|<h[1-4]\b|\[[\w.-]+\]$)')
SOURCE = set(('.py .js .cjs .mjs .ts .css .html .toml .yml .swift .cs .java .c .cu .cmd .ps1 '
              '.gradle .caddy .xml .properties .service').split())
TEXT = SOURCE | {'.json', '.md', '.txt'}


def inside(root, rel):
    path = (root / rel).resolve()
    if not path.is_relative_to(root) or not path.exists():
        raise ValueError(f'Missing or outside the module root: {rel}')
    return path


def git(path, *args):
    return subprocess.check_output(['git', '--no-optional-locks', '-C', str(path), *args],
                                   encoding='utf8', errors='replace', stderr=subprocess.DEVNULL).strip()


def status(path):
    if not (path / '.git').exists():
        return 'local'
    try:
        rows = git(path, 'status', '-sb', '--untracked-files=normal').splitlines()
        return f'{rows[0][3:].split("...")[0]} @{git(path, "rev-parse", "--short", "HEAD")} · {len(rows)-1} changes'
    except (OSError, subprocess.CalledProcessError, IndexError):
        return 'git status unavailable'


@dataclass
class Module:
    group: str
    root: Path
    title: str
    entry: list[str]
    note: str
    base: str = '.'
    scope: tuple = ()
    test: tuple = ()
    doc: str = ''
    tree: str = '.'

    @cached_property
    def checkout(self):
        return inside(self.root, self.tree)

    def owns(self, relative):
        """Match Git paths even when the working copy no longer contains the file."""
        if relative.as_posix() in (*self.test, self.doc):
            return True
        if not relative.is_relative_to(self.base):
            return False
        name = relative.relative_to(self.base)
        if name.as_posix() in self.entry:
            return True
        return any(len(name.parts) == len(Path(p).parts) and name.match(p) for p in self.scope)

    def files(self):
        """Only declared text files. Never crawl parent folders, artifacts or the entire repo."""
        folder = inside(self.checkout, self.base)
        paths = [inside(folder, name) for name in self.entry]
        for pattern in self.scope:
            if '..' in Path(pattern).parts or '**' in pattern or Path(pattern).is_absolute():
                raise ValueError(f'Expected a bounded glob: {pattern}')
            found = sorted(p for p in folder.glob(pattern) if p.is_file())
            if not found:
                raise ValueError(f'Empty scope: {pattern}')
            paths.extend(inside(folder, p.relative_to(folder)) for p in found)
        paths.extend(inside(self.checkout, name) for name in self.test)
        if self.doc:
            paths.append(inside(self.checkout, self.doc))
        result = {}
        for path in paths:
            is_text = path.suffix.lower() in TEXT or path.name in ('LICENSE', 'Caddyfile')
            if not path.is_file() or not is_text or path.stat().st_size > 512_000:
                raise ValueError(f'Expected a small source or doc: {path.name}')
            name = path.relative_to(folder) if path.is_relative_to(folder) else path.relative_to(self.checkout)
            result[name.as_posix()] = path
        return result

    def describe(self, workspace):
        location = self.checkout.relative_to(workspace).as_posix()
        print(f'{self.title} | {location} | {status(self.checkout)}')
        print(f'{self.base}  →  {", ".join(self.entry)}')
        print(self.note)
        if self.test:
            print('Tests  ' + '  '.join(self.test))
        if self.doc:
            print('Read   ' + self.doc)


def catalog(root, folder):
    for file in sorted(folder.glob('*.toml')):
        for name, options in tomllib.loads(file.read_text('utf8')).items():
            yield name, Module(file.stem, root, **options)


def read(path):
    return path.read_text('utf-8-sig').splitlines()


def clip(line, pos=0):
    start = max(0, pos - 40)
    end = start + 148
    return ('…' if start else '') + line[start:end] + ('…' if end < len(line) else '')


def limited(items, limit):
    for i, value in enumerate(items):
        if i == limit:
            print('… refine the query or use show FILE LINE')
            return
        print(value)


def matches(files, term):
    for name, path in files.items():
        for i, line in enumerate(read(path), 1):
            pos = line.casefold().find(term.casefold())
            if pos >= 0:
                yield f'{name}:{i} {clip(line, pos).strip()}'


def inspect(files, args):
    match args:
        case ['files']:
            limited(files, 48)
        case ['find', term] if term.strip():
            limited(matches(files, term), 10)
        case ['show' | 'outline', name, *rest] if len(rest) <= 1:
            name = name.replace('\\', '/')
            if name not in files:
                raise ValueError('Unknown file. Use files to see the allowed module paths.')
            lines = read(files[name])
            if args[0] == 'outline':
                limited((f'{i} {clip(line.strip())}' for i, line in enumerate(lines, 1)
                         if DEFINITION.match(line)), 40)
                return
            start = int(rest[0]) if rest else 1
            if not 1 <= start <= max(1, len(lines)):
                raise ValueError(f'Line out of range (1–{len(lines)})')
            for i, line in enumerate(lines[start-1:start+27], start):
                print(f'{i} {clip(line)}')
            if start + 27 < len(lines):
                print(f'… next {start+28}/{len(lines)}')
        case _:
            raise ValueError(HELP)


def changed(modules, workspace):
    """List affected areas without diff contents or names of other private files."""
    for checkout in sorted({m.checkout for m in modules.values() if (m.checkout / '.git').exists()}):
        paths = set()
        for cmd in (('diff', '--name-only', '-z', 'HEAD'), ('ls-files', '--others', '--exclude-standard', '-z')):
            paths.update(Path(name) for name in git(checkout, *cmd).split('\0') if name)
        if not paths:
            continue
        hits, covered = [], set()
        for key, item in modules.items():
            if item.checkout != checkout:
                continue
            owned = {p for p in paths if item.owns(p)}
            if owned:
                hits.append(key)
                covered.update(owned)
        extra = f' · {len(paths-covered)} unindexed' if paths != covered else ''
        print(f'{checkout.relative_to(workspace).as_posix()} ({len(paths)})  ' + ' '.join(hits) + extra)


def audit(modules, root):
    """Report possible gaps. Never scan archives or the contents of a data file."""
    owned = {p for item in modules.values() if item.checkout == root for p in item.files().values()}
    tracked = [Path(p) for p in git(root, 'ls-files', '-z').split('\0') if p]
    code = [p for p in tracked if (p.suffix in SOURCE or p.name == 'Caddyfile')
            and 'vendor' not in p.parts and p.name != '__init__.py']
    missing = [p.as_posix() for p in code if root / p not in owned]
    print(f'{len(code)-len(missing)}/{len(code)} source and configuration files indexed')
    limited(missing, 25)


def run(sources, workspace, args):
    modules = {}
    for root, folder in sources:
        if not folder.is_dir():
            raise ValueError(f'Missing index: {folder}')
        for key, item in catalog(root, folder):
            if key in modules or key in ('list', 'check', 'trees', 'changed', 'audit'):
                raise ValueError(f'Duplicate or reserved key: {key}')
            modules[key] = item
    if not modules:
        raise ValueError('Empty module index')
    if not args or args == ['list']:
        for group in dict.fromkeys(m.group for m in modules.values()):
            print(f'{group:10} ' + ' '.join(k for k, m in modules.items() if m.group == group))
        print(HELP.splitlines()[0])
    elif args[0] == 'list' and len(args) == 2:
        selection = [f'{k:12} {m.title}' for k, m in modules.items() if m.group == args[1]]
        if not selection:
            raise ValueError('Unknown group. Use list.')
        print('\n'.join(selection))
    elif args == ['changed']:
        changed(modules, workspace)
    elif args == ['audit']:
        audit(modules, sources[0][0])
    elif args == ['check']:
        errors, paths = [], set()
        for key, item in modules.items():
            try:
                paths.update(item.files().values())
            except (ValueError, OSError) as exc:
                errors.append(f'{key}: {exc}')
        if errors:
            raise ValueError('\n'.join(errors))
        print(f'OK · {len(modules)} modules · {len(paths)} distinct files')
    elif args[0] in modules:
        module = modules[args[0]]
        files = module.files()
        if len(args) == 1:
            module.describe(workspace)
        else:
            inspect(files, args[1:])
    elif args[0] in ('-h', '--help', 'help'):
        print(HELP)
    else:
        term = args[0].casefold()
        starts = [k for k, v in modules.items() if v.title.casefold().startswith(term)]
        hits = starts or [k for k, v in modules.items() if term in k or term in v.title.casefold()]
        if len(hits) == 1:
            return run(sources, workspace, [hits[0], *args[1:]])
        if not hits:
            raise ValueError('No matching module. Use list.')
        for key in hits:
            print(key, modules[key].title)


def main(*, workspace=ROOT, extra=()):
    try:
        run([(ROOT, ROOT/'tools/modules'), *extra], workspace, sys.argv[1:])
    except (OSError, ValueError, TypeError, subprocess.CalledProcessError) as exc:
        raise SystemExit(str(exc)) from None


if __name__ == '__main__':
    main()
