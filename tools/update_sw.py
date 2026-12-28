"""Writes in docs/sw.js which files the game has, and the versions they make. Run it after every change in docs/.

    python tools/update_sw.py

A version is the hash of the files, so a cache has a new name exactly when something in it is new.
"""
import hashlib
import re
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / 'docs'
SKIPPED = {'sw.js', '.nojekyll'}


def group_of(name):
    return 'MUSIC' if name.startswith('assets/music/') else 'ASSETS' if name.startswith('assets/') else 'SHELL'


def version(names):
    """The same as keep() in sw.js."""
    lines = ''.join(f'{name} {hashlib.sha256((DOCS / name).read_bytes()).hexdigest()}\n' for name in names)
    return hashlib.sha256(lines.encode()).hexdigest()[:12]


def updated():
    """What docs/sw.js should be."""
    names = sorted(file.relative_to(DOCS).as_posix() for file in DOCS.rglob('*') if file.is_file())
    text = ''
    for group in ('SHELL', 'ASSETS', 'MUSIC'):
        files = [name for name in names if name not in SKIPPED and group_of(name) == group]
        text += f"const {group} = {{ version: '{version(files)}', files: [\n" + ''.join(f"\t'{name}',\n" for name in files) + '] };\n'
    old = (DOCS / 'sw.js').read_bytes().decode()
    return re.sub(r'(// <files>\n).*?(// </files>)', lambda m: m[1] + text + m[2], old, flags=re.S)


if __name__ == '__main__':
    (DOCS / 'sw.js').write_bytes(updated().encode())
