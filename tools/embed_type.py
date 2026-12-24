"""Embed the unmodified Latin variable face and license in the offline reader.

Put https://fonts.gstatic.com/s/geist/v5/gyByhwUxId8gMEwcGFWNOITd.woff2
in Geist-Latin.woff2 next to google/fonts/ofl/geist/OFL.txt (named OFL.txt).
"""
import base64
import hashlib
from pathlib import Path
import sys


def build(folder):
    def checked(filename, digest):
        data = (folder / filename).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Unexpected font asset " + filename)
        return data

    font = checked("Geist-Latin.woff2", "9b6f5ff45b278c744b5f379a2c4ecbaf858a842b8eaf82ac8d21b699ca16c608")
    license_text = checked("OFL.txt", "1781d2806a07d91c4edf4740b88449fab7d0eadad53f7c351b94cd4d4eb8c00f")
    license_text = "\n".join(line.rstrip() for line in license_text.decode().splitlines())
    return (f"/* {license_text.strip()}\n*/\n"
            '@font-face{font-family:"Geist";font-style:normal;font-display:swap;font-weight:100 900;'
            f'src:url(data:font/woff2;base64,{base64.b64encode(font).decode()}) format("woff2")}}\n')


if __name__ == "__main__":
    target = Path(__file__).resolve().parents[1] / "skills/paper-logic/assets/type.css"
    target.write_text(build(Path(sys.argv[1])), encoding="utf-8")
