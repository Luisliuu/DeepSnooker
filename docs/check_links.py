"""Check local Markdown destinations against the exact paths in the Git index."""
import posixpath
import re
import subprocess
from pathlib import Path, PurePosixPath
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
LINK = re.compile(r"""\]\(([^\s)]+)|<(?:img|video|source)\b[^>]*?\bsrc=["']([^"']+)""", re.I)


def main():
    raw = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT)
    files = set(raw.decode("utf-8").split("\0")) - {""}
    # Match exact Git paths even on a case-insensitive Windows checkout.
    targets = files | {str(p) for name in files for p in PurePosixPath(name).parents}
    count = 0
    errors = []
    for name in sorted(files):
        if not name.endswith(".md"):
            continue
        for n, line in enumerate((ROOT / name).read_text("utf-8").splitlines(), 1):
            for match in LINK.finditer(line):
                url = urlsplit(match[1] or match[2])
                if url.scheme or url.netloc or not url.path:
                    continue
                path = posixpath.normpath(posixpath.join(posixpath.dirname(name), unquote(url.path)))
                count += 1
                if path not in targets:
                    errors.append(f"{name}:{n}: unknown Git path {path}")
    if errors:
        raise SystemExit("\n".join(errors))
    print(f"Checked {count} local Markdown links and media paths.")


if __name__ == "__main__":
    main()
