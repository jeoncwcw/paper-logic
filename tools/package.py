"""Create redistributable archives from an explicit list, without scanning manuscripts."""
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL = (
    "LICENSE", "NOTICE",
    "SKILL.md", "agents/openai.yaml", "assets/viewer.html", "assets/viewer.css", "assets/icons.css", "assets/type.css",
    "assets/viewer.js", "assets/spatial.js", "assets/discuss.js", "assets/annotations.js",
    "assets/notebook.js", "assets/bridge.js", "assets/argument.js", "assets/workbench.css",
    "assets/pdf.js", "assets/pdf.css",
    "scripts/fieldbook.py", "scripts/paper.py", "scripts/review.py", "scripts/codex_models.py", "scripts/cli_runtime.py",
    "scripts/tex_source.py", "scripts/discussion.py", "scripts/library.py", "scripts/pdf_source.py","scripts/pdf_pages.py",
    "references/contract.md", "references/by-title.md", "references/reviewing.md", "references/library.md",
    "assets/math/katex.min.js", "assets/math/LICENSE", "scripts/live.py",
)
SAMPLE = ("main.tex", "references.bib", "sections/introduction.tex", "sections/method.tex",
          "sections/results.tex", "sections/discussion.tex")
DEMO = ("source.json", "review.json", "crossref.json", "report.html", "report.md", "diagram.mmd", "reply.json")
MAC = ("Reader.icns","Reader.m","PDF.m","engine.py","generate.py","native_pdf.py","library.html","library.css","library.js")
OTHER = (".gitignore", "README.md", "DESIGN.md", "LICENSE", "NOTICE", "tools/package.py", "tools/install.py", "tools/subset_icons.py", "tools/embed_type.py",
         "GUIDE.md", "CHANGELOG.md", "docs/argument-branches.png", "docs/paragraph-flow.png", "docs/highlight.png",
         "docs/motion-example.png", "docs/question-evidence.png", "docs/review-a-draft.png",
         "docs/argument-map.png", "docs/paragraph.png", "tools/build_mac.py", "tools/Installer.m", "tests/library.cjs",
         "examples/moca4d/report.html","reader.py","macos/web.js","tests/browser.cjs","tests/test_library.py","tests/test_generate.py",
         "tests/test_paper.py", "tests/test_reading.py", "tests/test_discussion.py", "tests/viewer.cjs",
         "tests/test_fieldbook.py", "tests/test_titles.py", "tests/notebook.cjs", "tests/argument.cjs", "tests/network.cjs", "tests/reader_fixture.py",
         "tools/lab.py","docs/first-reading.md","docs/ux-evaluation.md","docs/local-preview.md",
         "docs/reader-trial.html","tests/worksheet.cjs","tests/search.cjs","tests/dense.cjs","tests/formulas.cjs",
         "docs/reading-workspace.md","docs/collections.png","docs/notes-at-source.png","docs/table-reading.png",
         "docs/recover-map.png","docs/delete-paper.png",
         "tests/test_lab.py","tests/test_scientific.py","tests/test_collections.py","tests/test_trash.py","tests/test_conversation.py","tests/test_mobility.py",
         "tests/connected.cjs","tests/test_preview_analysis.py","tests/test_reading_layout.py","tests/reading-layout.cjs",
         "tests/printed_fixture.py","tests/test_printed.py","tests/printed.cjs",
         "tests/annotations.cjs","tests/collections.cjs","tests/continuity.cjs","tests/exhibits.cjs","tests/imports.cjs","tests/source-tables.cjs",
         "tests/long-session.cjs","tests/workspace.cjs","tests/preview.cjs","tests/accessibility.cjs","tests/sync.cjs","tests/reader_exit.m",
         "tests/reader_preview.py","tests/reader_preview.m")


def public_paths():
    return [*OTHER, *("macos/"+s for s in MAC), *("skills/paper-logic/"+s for s in SKILL),
            *("examples/manuscript/"+s for s in SAMPLE), *("examples/demo/"+s for s in DEMO)]


def make(name, mapping, destination):
    destination.mkdir(parents=True, exist_ok=True)
    target = destination / (name+".zip")
    if target.is_symlink():
        raise ValueError("Refusing to overwrite symlink " + str(target))
    with zipfile.ZipFile(target, "w") as z:
        for dest, source in sorted(mapping.items()):
            file = ROOT / source
            if file.resolve() != file or not file.is_file():
                raise ValueError(f"Expected a regular input file: {source}")
            info = zipfile.ZipInfo(dest, date_time=(2026, 1, 1, 0, 0, 0))
            info.external_attr = 0o100644 << 16
            z.writestr(info, file.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(target) as z:
        if z.testzip() or sorted(z.namelist()) != sorted(mapping):
            raise ValueError("Archive integrity check failed")
    return target


def build(destination):
    return [
        make("paper-logic", {"paper-logic/"+s:"skills/paper-logic/"+s for s in SKILL}, destination),
        make("overleaf-example", {s:"examples/manuscript/"+s for s in SAMPLE}, destination),
        make("paper-logic-starter", {"paper-logic-starter/"+s:s for s in public_paths()}, destination)
    ]


if __name__ == "__main__":
    for path in build(ROOT / "dist"):
        print(path)
