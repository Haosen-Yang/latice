"""Rebuild the tiny Android shelf subset after updating shelf-excerpts.json.

Run after npm ci with Python, FontTools and Brotli. Regular builds use the
checked-in subset. The complete Noto Serif SC and its OFL are bundled too.
"""
import json
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1]
excerpts = json.loads((root / "src/shelf-excerpts.json").read_text(encoding="utf-8"))
codes = {ord(char) for lines in excerpts.values() for line in lines for char in line}
target = root / "assets/shelf.woff2"
opts = subset.Options()
opts.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
with TTFont(root / "public/fonts/noto-serif-sc-600-normal.woff2", recalcTimestamp=False) as face:
    font = subset.Subsetter(options=opts)
    font.populate(unicodes=codes)
    font.subset(face)
    for key in (1, 3, 4, 6, 16, 17, 18, 21, 22, 25):
        face["name"].removeNames(nameID=key)
    for key in (1, 3, 4, 6):
        face["name"].setName("LaticeShelf" if key == 6 else "Latice Shelf", key, 3, 1, 0x409)
    face.flavor = "woff2"
    face.save(target)
with TTFont(target) as result:
    assert set(result.getBestCmap()) == codes
print(f"Saved {len(codes)} characters in {target.stat().st_size} bytes")
