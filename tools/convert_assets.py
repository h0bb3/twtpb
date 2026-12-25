"""Converts the content of the original game to what the browser reads.

    python tools/convert_assets.py <the original data folder> [docs/assets]

The original folder is the game's data/ (sprites.tga, waves.xml, models/ ...). Pictures become PNG
without any change of their pixels, sounds and music are copied as they are, and the XML files and
models become JSON. Needs Pillow, and ffmpeg for the AAC copies of the music (older Safari).
"""
import json
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

from PIL import Image

REPO = Path(__file__).resolve().parent.parent
SHIPS = ['sumo', 'thesvurd', 'transmorpher', 'samurai']
SPRITES = ['Player', 'Enemy', 'Bullet', 'PlayerBullet', 'Logo', 'PlayerShield', 'BallOfFury', 'Star', 'Beam',
           'BallBoss', 'TWTPB', 'Drone', 'Segment', 'BonusScore', 'BonusWeapon', 'BonusShield', 'Shock',
           'Debris1', 'Debris2', 'Spy', 'Muzzle', 'EngineParticle', 'Pill']
MUSIC = ['Briefing', 'Hiscore', 'LevelAA', 'LevelAB', 'Menu']


def number(text):
    value = float(text)
    return int(value) if value == int(value) else value


def attribute(element, name, default=0):
    return number(element.get(name, default))


def numbered(root, pattern):
    """The children named e.g. w_12, in number order (the files have them in text order)."""
    found = [(int(re.fullmatch(pattern, e.tag).group(1)), e) for e in root]
    return sorted(found, key=lambda pair: pair[0])


def levels(data):
    waves = []
    for _, e in numbered(ET.parse(data / 'waves.xml').find('waves'), r'w_(\d+)'):
        offset = e.find('off')
        wave = {
            'levelIx': attribute(e, 'lIx', -1),
            'triggerTime': attribute(e, 'tt'),
            'speedMultiplier': attribute(e, 'sm', 1),
            'controller': attribute(e, 'fc'),
            'formationIx': attribute(e, 'f', -1),
            'dropWeapon': attribute(e, 'wd'),
            'offset': {'x': attribute(offset, 'x') if offset is not None else 0,
                       'y': attribute(offset, 'y') if offset is not None else 0},
        }
        if wave['levelIx'] >= 0:
            waves.append(wave)

    formations = []
    for ix, e in numbered(ET.parse(data / 'formations.xml').find('formations'), r'_(\d+)'):
        while len(formations) < ix:
            formations.append([])
        formations.append([{
            'type': attribute(enemy, 'type'), 'time': attribute(enemy, 'time'),
            'x': attribute(enemy, 'space.x'), 'y': attribute(enemy, 'space.y'),
            'scale': attribute(enemy, 'scale', 1), 'shield': attribute(enemy, 'shi'),
        } for enemy in e.iter('e')])
    return {'waves': waves, 'formations': formations}


def sprite_uvs(data):
    root = ET.parse(data / 'sprites.xml').getroot()
    uvs = {}
    for name in SPRITES:
        e = next(root.iter(name))
        uvs[name] = [attribute(e, 'topLeft.u'), attribute(e, 'topLeft.v'),
                     attribute(e, 'bottomRight.u'), attribute(e, 'bottomRight.v')]
    return uvs


def ship(folder, name):
    """Triangles as position, normal and uv, eight numbers a corner, and where guns and engines sit."""
    positions, normals, uvs, vertices = [], [], [], []
    for line in (folder / f'{name}.obj').read_text().splitlines():
        words = line.split()
        if not words:
            continue
        if words[0] == 'v':
            positions.append([float(w) for w in words[1:4]])
        elif words[0] == 'vn':
            normals.append([float(w) for w in words[1:4]])
        elif words[0] == 'vt':
            uvs.append([float(words[1]), 1 - float(words[2])])
        elif words[0] == 'f':
            assert len(words) == 4, 'only triangles'
            for corner in words[1:]:
                v, t, n = (int(ix) - 1 for ix in corner.split('/'))
                vertices += [round(x, 6) for x in positions[v] + normals[n] + uvs[t]]

    view = ET.parse(folder / f'{name}.xml').getroot().find('playerViewData')

    def vector(tag):
        return [float(view.find(tag).get(axis)) for axis in 'xyz' if view.find(tag).get(axis) is not None]

    return {
        'vertices': vertices,
        'gunMounts': [vector(f'gunMount_{i}') for i in range(8)],
        'engines': [vector('leftEnginePos'), vector('rightEnginePos')],
        'engineParticle': {'startSize': vector('engineParticleStartSize'), 'endSize': vector('engineParticleEndSize'),
                           'speed': vector('engineParticleSpeed')},
    }


def strings():
    """Every text of the game, from Strings.h."""
    source = (REPO / 'src/Strings.h').read_text(encoding='utf-8-sig')
    found = re.findall(r'^#define\s+(\w+)\s+L"((?:[^"\\]|\\.)*)"', source, re.M)
    return {name: text.replace('\\n', '\n').replace('\\"', '"') for name, text in found}


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def main():
    data = Path(sys.argv[1])
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else REPO / 'docs/assets'
    for folder in ('images', 'ships', 'music', 'sounds'):
        (out / folder).mkdir(parents=True, exist_ok=True)

    pictures = [*data.glob('*.png'), *data.glob('*.tga'), *data.glob('*.bmp'), *(data / 'icons').glob('*.png')]
    for path in pictures:
        target = out / 'images' / (path.stem.replace('-', '_') + '.png')
        if path.suffix == '.png':
            shutil.copyfile(path, target)
        else:
            Image.open(path).save(target, optimize=True)

    # "player - kopia" holds the models as they shipped; sumo.obj in "player" was changed in 2017
    ships = data / 'models/player - kopia'
    if not ships.exists():
        ships = data / 'models/player'
    for name in SHIPS:
        write_json(out / 'ships' / f'{name}.json', ship(ships, name))
        for kind in ('diffuse', 'specular'):
            Image.open(ships / f'{name}_{kind}.tga').save(out / 'ships' / f'{name}_{kind}.png', optimize=True)

    for path in (data / 'sounds').glob('*.wav'):
        shutil.copyfile(path, out / 'sounds' / path.name.removeprefix('SE_'))
    for name in MUSIC:
        source = data / 'music' / f'{name}.ogg'
        shutil.copyfile(source, out / 'music' / source.name)
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', source, '-map', 'a', '-c:a', 'aac', '-b:a', '128k',
                        '-map_metadata', '-1', out / 'music' / f'{name}.m4a'], check=True)

    write_json(out / 'levels.json', levels(data))
    write_json(out / 'sprites.json', sprite_uvs(data))
    write_json(out / 'strings.json', strings())


if __name__ == '__main__':
    main()
