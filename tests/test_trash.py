"""Trash hides a selected saved copy while preserving the paper and its notebook."""
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/paper-logic/scripts"))
import library
from fieldbook import Notebook


class TrashTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        home = Path(temp.name).resolve()
        env = patch.dict(os.environ, HOME=str(home), USERPROFILE=str(home),
                         PAPER_LOGIC_HOME="", PAPER_LOGIC_PREVIEW="")
        for guard in (env, patch.object(library, "desktop_app", return_value=None),
                      patch.object(library, "fetch", side_effect=AssertionError("Unexpected network"))):
            guard.start()
            self.addCleanup(guard.stop)
        os.environ.pop("PAPER_LOGIC_TRIAL", None)

        self.root = home / "Library"
        library.configure(self.root)
        self.original = home / "report.html"
        shutil.copyfile(ROOT / "examples/demo/report.html", self.original)
        self.doc = library.read(ROOT / "examples/demo/source.json")
        self.sid = self.doc["source_id"]
        self.title = self.doc["title"]
        self.folder = Path(library.resolve(self.title, source=self.original)["out"])
        Notebook(self.folder, self.doc).add("s1", "Synthetic first-copy note")

    def trash(self, action, copy=None, **overrides):
        key = str((copy or self.folder).relative_to(self.root))
        fields = dict(action=action, key=key, id=self.sid, folder=str(self.root))
        library.update_trash({**fields, **overrides})

    def inventory(self):
        trash = []
        active = {folder for folder, _ in library.inventory(trash=trash)}
        return active, {folder for folder, _ in trash}

    def test_round_trip_preserves_the_original_files_and_collection(self):
        collection = library.update_collection(dict(action="create", name="Reading list", source=self.sid))[0]
        files = {p: p.read_bytes() for p in self.folder.rglob("*") if p.is_file()}
        files[self.original] = self.original.read_bytes()
        self.assertEqual(library.find_notes("first-copy", collection=collection["id"])["total"], 1)

        self.trash("move")
        self.assertEqual(self.inventory(), (set(), {self.folder}))
        with patch.object(library, "workspace", return_value=[self.folder]):
            self.assertEqual(library.known(self.title), [])
            self.assertEqual(library.find_saved(self.title)["state"], "missing")
        self.assertEqual(library.find_notes("first-copy")["total"], 0)
        with self.assertRaisesRegex(ValueError, "Trash"):
            library.resolve(self.title, source=self.original)
        self.assertEqual(set(self.folder.parent.iterdir()), {self.folder})
        self.assertEqual(library.collections(), [collection])
        self.assertEqual({p: p.read_bytes() for p in files}, files)

        self.trash("restore")
        self.assertEqual(self.inventory(), ({self.folder}, set()))
        self.assertEqual(library.find_notes("first-copy", collection=collection["id"])["total"], 1)
        self.assertEqual(library.collections(), [collection])
        self.assertEqual({p: p.read_bytes() for p in files}, files)
        reopened = library.resolve(self.title, source=self.original)
        self.assertEqual((reopened["out"], reopened["note_count"]), (str(self.folder), 1))

    def test_duplicate_copies_have_independent_trash_state(self):
        second = self.folder.with_name("Unregistered second copy")
        second.mkdir()
        for name in ("source.json", "report.html"):
            shutil.copyfile(self.folder / name, second / name)
        Notebook(second, self.doc).add("s1", "Synthetic second-copy note")
        self.assertEqual(self.inventory(), ({self.folder, second}, set()))

        self.trash("move", second)
        self.assertEqual(self.inventory(), ({self.folder}, {second}))
        self.assertEqual([folder for folder, _ in library.known(self.title)], [self.folder])
        self.assertEqual(library.find_notes("first-copy")["total"], 1)
        self.assertEqual(library.find_notes("second-copy")["total"], 0)

        self.trash("restore", second)
        self.assertEqual(self.inventory(), ({self.folder, second}, set()))
        hits = library.find_notes("synthetic")["matches"]
        self.assertEqual({hit["key"] for hit in hits},
                         {str(folder.relative_to(self.root)) for folder in (self.folder, second)})

    def test_rejects_stale_keys_editions_states_and_busy_analysis(self):
        catalog = library.home() / "library.json"
        saved = catalog.read_bytes()
        for action, request in (("restore", {}), ("move", dict(id="0" * 16)),
                                ("move", dict(key="../report.html")),
                                ("move", dict(folder=str(self.root.with_name("Former library"))))):
            with self.subTest(request=request), self.assertRaises(ValueError):
                self.trash(action, **request)
        with library.analysis_lock(self.sid), self.assertRaisesRegex(ValueError, "being analyzed"):
            self.trash("move")
        self.assertEqual(catalog.read_bytes(), saved)
        self.assertEqual(self.inventory(), ({self.folder}, set()))

        self.trash("move")
        trashed = catalog.read_bytes()
        with self.assertRaises(ValueError):
            self.trash("move")
        source = self.folder / "source.json"
        original = source.read_bytes()
        source.write_text(json.dumps({**self.doc, "title": "Changed edition"}), encoding="utf-8")
        with self.assertRaises(ValueError):
            self.trash("restore")
        self.assertEqual(catalog.read_bytes(), trashed)
        self.assertEqual(self.inventory(), (set(), {self.folder}))
        source.write_bytes(original)
        self.trash("restore")
        self.assertEqual(self.inventory(), ({self.folder}, set()))
