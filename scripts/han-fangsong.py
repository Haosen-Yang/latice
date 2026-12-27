"""Run from the project root after npm install, using Python + fontTools[woff].

The upstream OFL file is retained with the subset. The split CSS uses the
existing family alias only on the code points missing from 0.108.
"""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from urllib.request import urlopen
from zipfile import ZipFile

from fontTools import subset
from fontTools.ttLib import TTFont

WORK = Path('.verify/fangsong')
WORK.mkdir(parents=True, exist_ok=True)
OUTPUT = Path('assets/fang')
OUTPUT.mkdir(parents=True, exist_ok=True)
REPO = 'https://github.com/TrionesType/zhuque'
SOURCE = REPO + '/releases/download/v0.212/ZhuqueFangsong-v0.212.zip'
LICENSE = 'https://raw.githubusercontent.com/TrionesType/zhuque/v0.212/LICENSE.txt'


def asset(url, expected):
    dest = WORK / url.split('/')[-1]
    if not dest.is_file():
        with urlopen(url, timeout=90) as response:
            data = response.read()
    else:
        data = dest.read_bytes()
    if sha256(data).hexdigest() != expected:
        raise ValueError(f'Unexpected file {url}')
    dest.write_bytes(data)
    return data


def ranges(codes):
    start = end = codes[0]
    for code in codes[1:] + [None]:
        if code != end + 1:
            yield f'U+{start:X}' if start == end else f'U+{start:X}-{end:X}'
            start = code
        end = code


def make(part, codes, font_data):
    font = TTFont(BytesIO(font_data), recalcTimestamp=False)
    opts = subset.Options()
    opts.name_IDs = ['*']
    opts.name_languages = ['*']
    pack = subset.Subsetter(options=opts)
    pack.populate(unicodes=codes)
    pack.subset(font)
    family = 'Latice Fang Extension ' + str(part)
    ps = 'LaticeFangExtension' + str(part) + '-Regular'
    replacements = {1: family, 3: '0.212;LATC;' + ps, 4: family + ' Regular', 6: ps, 16: family}
    for record in font['name'].names:
        if record.nameID in replacements:
            record.string = replacements[record.nameID].encode(record.getEncoding())
    font.flavor = 'woff2'
    path = OUTPUT / f'fang-supplement-{part}.woff2'
    font.save(path)
    with TTFont(path) as check:
        assert set(check.getBestCmap()) == set(codes)
        assert check['name'].getDebugName(1) == family
    print(f'{path.name} {len(codes)} glyphs, {path.stat().st_size} bytes', flush=True)
    return (
        '@font-face{font-family:"Zhuque Fangsong";font-style:normal;'
        f'font-weight:400;font-display:swap;src:url("./{path.name}") format("woff2");'
        'unicode-range:' + ','.join(ranges(codes)) + '}\n'
    )


def main():
    archive = asset(SOURCE, 'bb8b661a7643d2296a72d9d10530a00949419c4e527fb61783f73c2ba1a8c062')
    license_data = asset(LICENSE, '66cc01ad4df62fca6936431a426104cb32a52ce8da49de9a7d643e02d7659043')
    with ZipFile(BytesIO(archive)) as source:
        font_data = source.read('ZhuqueFangsong-Regular.ttf')
    with TTFont(BytesIO(font_data)) as font:
        all_codes = set(font.getBestCmap())
    old = set()
    base = Path('node_modules/@chinese-fonts/zqfs/dist/ZhuqueFangsong-Regular')
    for part in base.glob('*.woff2'):
        with TTFont(part, lazy=True) as font:
            old.update(font.getBestCmap())
    assert len(old) == 8100 and old <= all_codes, 'Recheck the upgraded base face'
    extra = all_codes - old
    assert ord('淼') in extra
    # Keep the bundled readers' common additions in a single font request.
    frequent = {ord('淼')}
    for path in sorted(Path('public/books').glob('*.epub')):
        with ZipFile(path) as book:
            for file in book.namelist():
                if file.endswith('.xhtml'):
                    frequent.update(map(ord, book.read(file).decode()))
    first, rest = sorted(extra & frequent), sorted(extra - frequent)
    groups = [first] + [rest[start:start + 800] for start in range(0, len(rest), 800)]
    css = ''.join(make(index, codes, font_data) for index, codes in enumerate(groups))
    (OUTPUT / 'fang-supplement.css').write_text(css, encoding='utf-8')
    info = (
        'Latice Fang Extension (Webfont subset, OFL 1.1)\n'
        'Derived from Zhuque Fangsong v0.212 by TrionesType.\n'
        'Copyright 2023 JadeFoci\n'
        'Junyi Yu, Yeong-sy Han, Yehang Yin, Jianqiao Li\n'
        f'{REPO}/releases/tag/v0.212\n{SOURCE}\n'
        'Only additional characters missing in v0.108 are included. Converted to WOFF2 '
        'and given new internal font names. The original glyph designs are unchanged.\n\n'
    )
    (OUTPUT / 'fang-supplement-LICENSE.txt').write_bytes(info.encode() + license_data)
    print('added', len(extra), 'unified coverage',len(all_codes))


if __name__ == '__main__':
    main()
