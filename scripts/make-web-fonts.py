"""Makes the small web fonts in public/fonts/web from full TTFs.
Usage: make-web-fonts.py <folder with anek <script>.ttf files> <public/fonts>   (needs fonttools, brotli)"""
import sys
from io import BytesIO
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ANEK, FONTS = Path(sys.argv[1]), Path(sys.argv[2])
JOIN = [0x200C, 0x200D, 0x25CC, 0x964, 0x965]
LATIN = [*range(0x20, 0x250), *range(0x2010, 0x2028), 0x20B9, 0x2022, 0x2192, 0x2212]
SCRIPTS = {  # name: (Anek file, Noto file, block)
    'latin': ('latin', '', None), 'devanagari': ('devanagari', 'Devanagari', 0x900), 'bengali': ('bangla', 'Bengali', 0x980),
    'gurmukhi': ('gurmukhi', 'Gurmukhi', 0xA00), 'gujarati': ('gujarati', 'Gujarati', 0xA80), 'odia': ('odia', 'Oriya', 0xB00),
    'tamil': ('tamil', 'Tamil', 0xB80), 'telugu': ('telugu', 'Telugu', 0xC00), 'kannada': ('kannada', 'Kannada', 0xC80),
    'malayalam': ('malayalam', 'Malayalam', 0xD00),
}
NAMES = {'devanagari': 'हिन्दीमराठी', 'bengali': 'বাংলা', 'gujarati': 'ગુજરાતી', 'kannada': 'ಕನ್ನಡ', 'malayalam': 'മലയാളം', 'odia': 'ଓଡ଼ିଆ', 'gurmukhi': 'ਪੰਜਾਬੀ', 'tamil': 'தமிழ்', 'telugu': 'తెలుగు'}

def make(job):
    src, out, axes, chars = job
    font = TTFont(src)
    limits = {a.axisTag: axes[a.axisTag] for a in font['fvar'].axes if a.axisTag in axes}
    font = instantiateVariableFont(font, limits)
    buf = BytesIO(); font.save(buf); buf.seek(0); font = TTFont(buf)  # reload: the subsetter needs settled tables
    opt = subset.Options(layout_features=['*'], flavor='woff2', hinting=False)
    s = subset.Subsetter(opt); s.populate(unicodes=[0x20, *chars]); s.subset(font)
    font.flavor = 'woff2'; font.save(out)
    return out.name, out.stat().st_size

if __name__ == '__main__':
    web = FONTS / 'web'; web.mkdir(exist_ok=True)
    jobs = []
    for name, (anek, noto, block) in SCRIPTS.items():
        chars = LATIN if block is None else [*range(block, block + 128), *JOIN]
        jobs.append((ANEK / f'{anek}.ttf', web / f'anek-{name}.woff2', {'wdth': 100, 'wght': 700}, chars))
        jobs.append((FONTS / f'NotoSans{noto}.ttf', web / f'noto-{name}.woff2', {'wdth': 100, 'wght': (400, 700)}, chars))
        if name in NAMES:  # just the letters of the language names, for the language list
            jobs.append((ANEK / f'{anek}.ttf', web / f'name-{name}.woff2', {'wdth': 100, 'wght': 700}, [ord(c) for c in NAMES[name]]))
    with ProcessPoolExecutor() as ex:
        for n, size in ex.map(make, jobs): print(f'{size / 1024:6.1f} KB  {n}')
