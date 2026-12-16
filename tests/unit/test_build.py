"""build.py: the store build is the chromium build without "key", nothing else.

Run: python -m unittest discover -s tests/unit -p "test_*.py"
"""
import json
import os
import sys
import tempfile
import unittest
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(os.path.dirname(HERE)))
import build  # noqa: E402


def files(folder):
    out = {}
    for dirpath, _, names in os.walk(folder):
        for name in names:
            full = os.path.join(dirpath, name)
            with open(full, "rb") as f:
                out[os.path.relpath(full, folder).replace(os.sep, "/")] = f.read()
    return out


class StoreBuild(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dist = self.tmp.name
        self.chromium = build.build("chromium", self.dist)
        self.store = build.build(build.STORE, self.dist)

    def tearDown(self):
        self.tmp.cleanup()

    def manifest(self, folder):
        with open(os.path.join(folder, "manifest.json"), encoding="utf-8") as f:
            return json.load(f)

    def test_no_key_otherwise_the_same(self):
        chromium = self.manifest(self.chromium)
        store = self.manifest(self.store)
        self.assertIn("key", chromium)
        self.assertNotIn("key", store)
        chromium.pop("key")
        self.assertEqual(store, chromium)

    def test_chromium_keeps_the_fixed_id(self):
        key = self.manifest(self.chromium)["key"]
        self.assertEqual(build.chromium_id(key), "jkeciohlhokpbbenpjfkdliecelbapfm")

    def test_same_files_besides_the_manifest(self):
        a, b = files(self.chromium), files(self.store)
        self.assertEqual(sorted(a), sorted(b))
        for name in a:
            if name != "manifest.json":
                self.assertEqual(a[name], b[name], name)

    def test_store_zip(self):
        version = build.store_manifest()["version"]
        path = build.pack(self.store, f"SecretSpace-Browser-{version}-chromium-store.zip")
        self.assertEqual(os.path.basename(path), f"SecretSpace-Browser-{version}-chromium-store.zip")
        with zipfile.ZipFile(path) as z:
            self.assertNotIn("key", json.loads(z.read("manifest.json")))
            self.assertEqual(sorted(z.namelist()), sorted(files(self.store)))


if __name__ == "__main__":
    unittest.main()
