"""Rebuild Paper Logic's offline artwork from two upstream archives.

Usage: python3 tools/subset_icons.py phosphor-icons-web-2.1.2.tgz fluentui-svg-icons-1.1.348.tgz
Run in a build environment with fonttools, brotli and resvg-py 0.5.0.
The viewer and CLI require none of these tools.
"""
import base64
import hashlib
import io
import re
import struct
import sys
import tarfile
from pathlib import Path

import resvg_py
from fontTools import subset
from fontTools.ttLib import TTFont

PHOSPHOR_512 = "rPAR9o/bEcp4Cw4DEeZHXf+nlGCMNGkNDRizYHM47NLxz9vvEHp/Tt6FMK1NcWadzw/pFDPnRBGi/ofRya958A=="
FLUENT_512 = "NbIPFqGAf8FhYumpsuuUw5/vEaFmZZ9mY9WcWw5/c/uOlzpHYObDhoHVibHBZ2ciF2fGOpnU5Sgp2soRLL5kTQ=="
# https://github.com/microsoft/fluentui-system-icons/blob/main/LICENSE
FLUENT_LICENSE = """MIT License

Copyright (c) 2020 Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE."""

ICONS = {
    "book":"book-open-text", "highlighter":"highlighter", "down":"caret-down", "back":"arrow-left",
    "prev":"caret-left", "next":"caret-right", "search":"magnifying-glass", "map":"graph",
    "cube":"cube", "max":"corners-out", "min":"corners-in", "info":"info", "x":"x",
    "trash":"trash", "page":"file-text", "table":"table", "jump":"arrow-up-right",
    "copy":"copy", "work":"stack", "test":"flask", "derived":"math-operations",
    "axiom":"hexagon", "limit":"warning", "missing":"circle-dashed", "fact":"check-circle",
    "default":"circle", "focus":"arrow-counter-clockwise", "example":"video-camera",
    "play":"play", "pause":"pause", "plus":"plus", "minus":"minus",
    "arrow":"arrow-right", "scope":"target",
    "chat":"chat-circle", "gallery":"images", "photo":"image-square", "quote":"quotes",
    "review":"list-checks", "pen":"pencil-line", "check":"check", "send":"arrow-up",
    "path":"path", "flag":"flag", "return":"arrow-bend-up-left", "label":"tag",
}
# Filled controls remain legible at toolbar sizes. Thin, open controls
# like search and expand retain the regular cut.
FILLED = {"info", "play", "pause", "example", "work", "test", "page", "book", "fact", "limit", "cube"}


def verified(path, checksum):
    data = Path(path).read_bytes()
    if base64.b64encode(hashlib.sha512(data).digest()).decode() != checksum:
        raise ValueError("Unexpected upstream archive: " + str(path))
    return tarfile.open(fileobj=io.BytesIO(data))


def face(package, weight, members):
    def read(name):
        return package.extractfile("package/src/"+weight+"/"+name).read()
    style = read("style.css").decode()
    family = "Phosphor" + ("-Fill" if weight == "fill" else "")
    font = TTFont(io.BytesIO(read(family+".ttf")), recalcTimestamp=False)
    lookup = dict(re.findall(r'\.ph(?:-fill)?\.ph-([\w-]+):before\s*{\s*content:\s*"\\([0-9a-f]+)"', style))
    codes = {key: lookup[name] for key,name in ICONS.items() if key in members}
    points = {int(c,16) for c in codes.values()}
    builder = subset.Subsetter()
    builder.populate(unicodes=points)
    builder.subset(font)
    assert set(font.getBestCmap()) == points
    font.flavor = "woff2"
    selected = io.BytesIO()
    font.save(selected)
    data = base64.b64encode(selected.getvalue()).decode()
    css = ['@font-face{font-family:"'+family+'";font-style:normal;font-weight:400;font-display:block;'
           'src:url(data:font/woff2;base64,'+data+') format("woff2")}']
    for name, code in codes.items():
        css.append('.ph-'+name+'::before{content:"\\'+code+'"}')
    print(family, len(points), "glyphs,", len(selected.getvalue()), "bytes")
    return css, codes


def finder_icon(original):
    """Use the same licensed Fluent artwork at native Finder resolutions."""
    chunks=[]
    for name,size in zip((b"icp4",b"icp5",b"icp6",b"ic07",b"ic08",b"ic09",b"ic10"),(16,32,64,128,256,512,1024)):
        png=resvg_py.svg_to_bytes(svg_string=original.decode(),width=size,height=size,skip_system_fonts=True)
        chunks.append(name+struct.pack(">I",8+len(png))+png)
    data=b"".join(chunks)
    target=Path(__file__).resolve().parents[1]/"macos/Reader.icns"
    target.write_bytes(b"icns"+struct.pack(">I",8+len(data))+data)


def main():
    with verified(sys.argv[2], FLUENT_512) as fluent:
        original = fluent.extractfile("package/icons/library_32_color.svg").read()
    finder_icon(original)
    # Use the original color illustration as published, rendered at triple
    # resolution. No generated paths or remote assets enter the reader.
    png = resvg_py.svg_to_bytes(svg_string=original.decode(), width=96, height=96, skip_system_fonts=True)
    assert png.startswith(b"\x89PNG")
    logo = base64.b64encode(png).decode()
    with verified(sys.argv[1], PHOSPHOR_512) as ph:
        license_text = ph.extractfile("package/LICENSE").read().decode("utf-8")
        regular, codes = face(ph, "regular", set(ICONS) - FILLED)
        fill, _ = face(ph, "fill", FILLED)

    css = [
        "/* Fluent UI System Icons, Library Color 32, 1.1.348. https://github.com/microsoft/fluentui-system-icons",
        FLUENT_LICENSE, "*/",
        '.brand-art{display:block;flex:none;background:url(data:image/png;base64,'+logo+') center/contain no-repeat}',
        "/* Phosphor Icons, Regular and Fill 2.1.2. Subsets of https://github.com/phosphor-icons/web",
        license_text.strip(), "*/",
        *regular, *fill,
        '.ph{display:inline-grid;place-items:center;flex:none;vertical-align:middle;'
        'font:400 18px/1 "Phosphor";font-style:normal;letter-spacing:0;text-transform:none;'
        'text-indent:0;speak:never;-webkit-font-smoothing:antialiased;user-select:none}',
    ]
    css.append(','.join('.ph-'+name for name in sorted(FILLED))+'{font-family:"Phosphor-Fill"}')
    for sel, name in (('summary','plus'), ('details[open]>summary','minus')):
        css.append(sel+'::after{content:"\\'+codes[name]+'";font:400 16px/1 "Phosphor"}')
    target = Path(__file__).resolve().parents[1]/"skills/paper-logic/assets/icons.css"
    target.write_text("\n".join(css)+"\n",encoding="utf-8")
    print("Fluent Library,", len(png), "bytes")


if __name__ == "__main__":
    main()
