"""Writes in docs/sw.js which files the game has, with their hashes. Run it after every change in docs/.

    python tools/update_sw.py

A version is the hash of a group of files, so a cache has a new name exactly when something in it is new.
The tests in a browser run it by themselves.
"""
import hashlib
import re
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / 'docs'
KINDS = {'.html', '.js', '.json', '.m4a', '.ogg', '.png', '.wav', '.webmanifest'}     # not what an editor or a Mac leaves there


def digest(data):
    return hashlib.sha256(data).hexdigest()[:16]


def group_of(name):
    return 'MUSIC' if name.startswith('assets/music/') else 'ASSETS' if name.startswith('assets/') else 'SHELL'


def updated():
    """What docs/sw.js should be."""
    names = sorted(file.relative_to(DOCS).as_posix() for file in DOCS.rglob('*') if file.is_file())
    text = ''
    for group in ('SHELL', 'ASSETS', 'MUSIC'):
        files = ''.join(f"\t'{name}': '{digest((DOCS / name).read_bytes())}',\n"
                        for name in names if name != 'sw.js' and Path(name).suffix in KINDS and group_of(name) == group)
        text += f"const {group} = {{ version: '{digest(files.encode())}', files: {{\n{files}}} }};\n"
    old = (DOCS / 'sw.js').read_bytes().decode()
    return re.sub(r'(// <files>\n).*?(// </files>)', lambda m: m[1] + text + m[2], old, flags=re.S)


def update():
    new = updated().encode()
    if new != (DOCS / 'sw.js').read_bytes():
        (DOCS / 'sw.js').write_bytes(new)
        print('docs/sw.js is updated')


if __name__ == '__main__':
    update()
