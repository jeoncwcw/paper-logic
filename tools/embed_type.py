"""Build the reader's offline text faces from the two Fontsource distributions."""
import base64
import hashlib
import io
from pathlib import Path
import sys
import tarfile

FACES = [
    ("source-serif-4", "Source Serif 4", "5.3.2", "200 900", ["normal", "italic"],
     "Ln8jJcT7PsLnzDs2t3VdebJxi6VLGaRdHSpeuKq5rAj3i4hBLloJtC66t087eMi3SolETmmXKEh8XsmdmLopAg=="),
    ("ibm-plex-sans", "IBM Plex Sans", "5.3.1", "100 700", ["normal"],
     "q1+RXYULMId4Bi579nef8g5v1frmpfniMguOQrVzENha/xDrXlwP2WNl6hkZuNm0lLfHKHIaxVpZX85TKnaoyw==")
]


def build(folder):
    result = []
    for slug, family, version, weight, styles, digest in FACES:
        name = f"fontsource-variable-{slug}-{version}.tgz"
        data = (folder / name).read_bytes()
        if base64.b64encode(hashlib.sha512(data).digest()).decode() != digest:
            raise ValueError("Unexpected font distribution " + name)
        with tarfile.open(fileobj=io.BytesIO(data)) as package:
            license_text = package.extractfile("package/LICENSE").read().decode("utf-8")
            result.append(f"/* @fontsource-variable/{slug} {version} · https://fontsource.org/fonts/{slug}")
            result.extend((license_text.strip(), "*/"))
            for style in styles:
                axes = "standard" if slug == "source-serif-4" else "wght"
                file = f"package/files/{slug}-latin-{axes}-{style}.woff2"
                font = package.extractfile(file).read()
                if not font.startswith(b"wOF2"):
                    raise ValueError(file)
                encoded = base64.b64encode(font).decode()
                result.append(f'@font-face{{font-family:"{family}";font-style:{style};'
                              f'font-display:swap;font-weight:{weight};'
                              f'src:url(data:font/woff2;base64,{encoded}) format("woff2")}}')
    return "\n".join(result) + "\n"


if __name__ == "__main__":
    target = Path(__file__).resolve().parents[1] / "skills/paper-logic/assets/type.css"
    target.write_text(build(Path(sys.argv[1])), encoding="utf-8")
