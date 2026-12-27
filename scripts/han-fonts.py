"""Rebuild the optional offline CJK shards. Run from the project root with
python scripts/han-fonts.py .verify/han-fonts (fontTools + brotli).
The checked-in webfonts do not need to be rebuilt for an ordinary install.
"""
import hashlib
import html
import re
import sys
import zipfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

base = Path(sys.argv[1] if len(sys.argv)>1 else '.verify/han-fonts')
target = Path('assets/han')
noto = 'https://raw.githubusercontent.com/notofonts/noto-cjk/main/'
wen = 'https://raw.githubusercontent.com/takushun-wu/WenJinMincho/main/'
hashes = {
    'Serif.otf': '2a2eae2628df83556c54018c41e20fa532c1b862c5256ae8b3f23feb918d12ca',
    'Sans.otf': '2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b',
    'P0.ttf': 'dcfba47ed994c4326bc9e36f2a1d9b6ebf9272a19841b7b50a5a489f259351b9',
    'P2.ttf': 'f15903a01ebf4c2cad9406721484284916458f1cf7ccdaa9845c941890cd7772',
    'P3.ttf': '847078e7481fc6d986f64db9296f76008e44f13c4fce65fafa262bda3ec968ee',
    'LXGWWenKaiGBScreen.ttf': '0df4009ac9dce6eb3b8cb4c4e90de67bb9745e8992a255c03a58dd5fe3f1e503',
    'PlangothicP1-Regular.ttf': '550b5d0775b15405946b18f4843df439a51e69508d7e6778d94c1f7a53dc5ad6',
    'PlangothicP2-Regular.ttf': '681933370adfe0fc7253f77735275a82fea09fe4f8adba907bdeb46c110daf8f',
}

def source(name):
    if name.startswith('LXGW'):
        return 'https://github.com/lxgw/LxgwWenKai-Screen/releases/download/v1.530/'+name
    if name.startswith('Plangothic'):
        return 'https://github.com/Fitzgerald-Porthmouth-Koenigsegg/Plangothic_Project/releases/download/V2.9.5795/'+name
    if name.endswith('.otf'):
        kind = name.split('.')[0]
        return noto + f'{kind}/OTF/SimplifiedChinese/Noto{kind}CJKsc-Regular.otf'
    return wen + 'ttf/WenJinMincho' + name[:2] + '-Regular.ttf'

def cmap(path):
    with TTFont(path, lazy=True) as face:
        return set(face.getBestCmap())

def ideographs(codes):
    return {v for v in codes if 0x3400 <= v <= 0x9fff or 0xf900 <= v <= 0xfaff or 0x20000 <= v < 0x34000}

def sample():
    text = '淼𠮷𪚥𰻞𱁬龘䶮𬺓'
    for path in sorted(Path('public/books').glob('*.epub')):
        with zipfile.ZipFile(path) as epub:
            for file in epub.namelist():
                if file.endswith('.xhtml'):
                    text += html.unescape(re.sub('<[^>]+>', '', epub.read(file).decode()))
    return ideographs(map(ord,text))

def ranges(points):
    # Exact and disjoint ranges: ranges must never claim a glyph that is
    # in another face, even if two sets are interleaved throughout a block.
    runs = []
    for v in sorted(points):
        if runs and v == runs[-1][1]+1:
            runs[-1][1] = v
        else:
            runs.append([v,v])
    return ','.join(f'U+{a:X}' if a==b else f'U+{a:X}-{b:X}' for a,b in runs)

def make(task):
    src, family, prefix, codes = task
    path = target/(prefix+'.woff2')
    if not path.exists() or cmap(path) != codes:
        opts = subset.Options()
        opts.hinting = False
        opts.layout_features = ['vert','vrt2']
        opts.name_IDs = [0,1,2,3,4,5,6,13,14]
        opts.drop_tables += ['BASE','vhea','vmtx','VORG','DSIG','GPOS','kern']
        font = TTFont(base/src, recalcTimestamp=False)
        sub = subset.Subsetter(options=opts)
        sub.populate(unicodes=codes)
        sub.subset(font)
        label = 'Latice ' + prefix.replace('-',' ').title()
        ps = label.replace(' ','')
        for name in (1,3,4,6,16,17,18,21,22,25):
            font['name'].removeNames(nameID=name)
        for name in (1,3,4,6):
            font['name'].setName(ps if name==6 else label, name, 3,1,0x409)
        if 'CFF ' in font:
            cff = font['CFF '].cff
            cff.fontNames[0] = ps
            cff.topDictIndex[0].FullName = label
            cff.topDictIndex[0].FamilyName = label
        font.flavor='woff2'
        font.save(path)
        font.close()
        assert cmap(path)==codes
    print(prefix, len(codes),path.stat().st_size,flush=True)
    return ('@font-face{font-family:"'+family+'";font-style:normal;font-weight:400;'
            'font-display:swap;src:url("./han/'+path.name+'") format("woff2");'
            'unicode-range:'+ranges(codes)+'}\n')

if __name__ == '__main__':
    target.mkdir(parents=True,exist_ok=True)
    sources = []
    for name,digest in hashes.items():
        path=base/name
        if not path.is_file():
            raise FileNotFoundError(f'Download {source(name)} as {path}')
        assert hashlib.sha256(path.read_bytes()).hexdigest()==digest, name
        with TTFont(path,lazy=True) as f:
            sources.append('\n'.join([source(name),digest, f['name'].getDebugName(0)]))
    for group in ['Serif','Sans','Wen','kai','plan']:
        file = (group+'OFL.txt') if group[0].isupper() else (group+'.txt')
        ofl = (base/file).read_text('utf-8')
        assert 'SIL OPEN FONT LICENSE' in ofl.upper()
        sources.append(ofl)
    (target/'LICENSE.txt').write_text('Latice webfont subsets, released under the SIL Open Font License 1.1.\n'
        'Glyph subsetting, renaming, WOFF2 conversion. Sources and copyright notices:\n\n' + '\n\n'.join(sources),'utf-8')
    frequent=sample()
    jobs=[]
    def add(name, family, codes, short=None):
        first=codes & frequent
        rare=sorted(codes-first)
        for i, part in enumerate([first]+[set(rare[i:i+4096]) for i in range(0,len(rare),4096)]):
            if part:
                jobs.append((name,family,'han-'+(short or name.split('.')[0].lower())+'-'+str(i),part))
    coverage=[]
    for style in ('Serif','Sans'):
        original='noto-'+style.lower()+'-sc'
        basic=cmap('public/fonts/'+original+'.woff2')
        for w in (500,600,700):
            basic &= cmap('public/fonts/'+original+'-'+str(w)+'-normal.woff2')
        all_chars=ideographs(cmap(base/(style+'.otf')))
        add(style+'.otf','Latice Han '+style,all_chars-basic)
        coverage.append(all_chars|ideographs(basic))
    covered=coverage[0]&coverage[1]
    for n in ('P0.ttf','P2.ttf','P3.ttf'):
        chars=ideographs(cmap(base/n))-covered
        add(n,'Latice Han Extended',chars)
        covered.update(chars)
    # Match the two most common alternative text styles before crossing
    # into the general-purpose extension font. Avoid shipping a second copy
    # of the entire supplementary ideographic plane for rarely used styles.
    missing=frequent-coverage[1]
    for i in (1,2):
        n=f'PlangothicP{i}-Regular.ttf'
        points=cmap(base/n) & missing
        add(n,'Latice Han Gothic',points,'gothic'+str(i))
        missing-=points
    kai='LXGWWenKaiGBScreen.ttf'
    bundled=set()
    for p in Path('node_modules/lxgw-wenkai-screen-webfont/files').glob('lxgwwenkaigbscreen-subset-*.woff2'):
        bundled.update(cmap(p))
    assert ord('淼') in bundled
    add(kai, 'Latice Han Kai', (cmap(base/kai) - bundled) & (set(range(0x4e00,0xa000))|frequent), 'kai')
    assert not frequent-covered,sorted(frequent-covered)
    print(len(covered),'unique code points;',len(frequent),'in the samples and probes',flush=True)
    with ProcessPoolExecutor(max_workers=3) as pool:
        css=''.join(pool.map(make,jobs))
    (target/'han.css').write_text(css,'utf-8')
