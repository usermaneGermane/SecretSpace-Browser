"""build.py: the store build is the chromium build without "key", nothing
else; the zips are reproducible and named as the releases are.

Run: python -m unittest discover -s tests/unit -p "test_*.py"
"""
import hashlib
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
        path = build.pack(self.store, build.zip_name(build.STORE, version))
        self.assertEqual(os.path.basename(path), f"SecretSpace-Browser-{version}-chromium-store.zip")
        with zipfile.ZipFile(path) as z:
            self.assertNotIn("key", json.loads(z.read("manifest.json")))
            self.assertEqual(sorted(z.namelist()), sorted(files(self.store)))

    def test_zip_names_as_the_releases(self):
        self.assertEqual(build.zip_name("chromium", "5.2.1"), "SecretSpace-Browser-5.2.1-chromium.zip")
        self.assertEqual(build.zip_name("firefox", "5.2.1"), "SecretSpace-Browser-5.2.1-firefox.zip")
        self.assertEqual(build.zip_name(build.STORE, "5.2.1"),
                         "SecretSpace-Browser-5.2.1-chromium-store.zip")


def sha256(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


class Reproducible(unittest.TestCase):
    """Two builds of the same source, with different file times, give the
    same zips byte for byte, in a fixed order."""

    def test_same_bytes_twice(self):
        for target in build.TARGETS + (build.STORE,):
            with self.subTest(target=target), tempfile.TemporaryDirectory() as one, \
                    tempfile.TemporaryDirectory() as two:
                hashes = []
                for n, dist in enumerate((one, two)):
                    folder = build.build(target, dist)
                    when = 1_000_000_000 + n * 86_400      # a day apart
                    for dirpath, _, names in os.walk(folder):
                        for name in names:
                            os.utime(os.path.join(dirpath, name), (when, when))
                    hashes.append(sha256(build.pack(folder, build.zip_name(target, "0"))))
                self.assertEqual(hashes[0], hashes[1])

    def test_fixed_order_time_and_mode(self):
        with tempfile.TemporaryDirectory() as dist:
            folder = build.build("firefox", dist)
            with zipfile.ZipFile(build.pack(folder, "x.zip")) as z:
                infos = z.infolist()
            names = [i.filename for i in infos]
            self.assertEqual(names, sorted(names))
            self.assertEqual({i.date_time for i in infos}, {build.ZIP_TIME})
            self.assertEqual({i.external_attr for i in infos}, {0o644 << 16})
            self.assertEqual({i.create_system for i in infos}, {3})


if __name__ == "__main__":
    unittest.main()
