"""
Build the SecretSpace extension for each browser family from one codebase:

    python build.py            -> dist/chromium/  (Chrome, Edge, Brave)
                                  dist/firefox/
                                  dist/chromium-store/
    python build.py --zip      -> also dist/SecretSpace-Browser-<version>-<target>.zip
                                  for chromium, firefox and chromium-store

The zips are reproducible: the same source gives the same bytes (a fixed
file time and mode, the files in a fixed order).

dist/chromium is what "Load unpacked" takes; dist/firefox is what Firefox's
about:debugging "Load Temporary Add-on" takes (pick its manifest.json).

dist/chromium-store is for the Chrome Web Store and Edge Add-ons: the
chromium build without "key", which the Chrome Web Store refuses on the
first upload (each store gives the item its own ID). Loaded by hand it gets
a different ID, which the desktop app does not accept: use dist/chromium.

The manifest is manifest.base.json with manifest.<target>.json on top:
Chromium gets the fixed extension ID's public key ("key") and a service
worker, Firefox its add-on id (gecko) and background scripts.
"""

import argparse
import json
import os
import shutil
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "src")
DIST = os.path.join(HERE, "dist")
TARGETS = ("chromium", "firefox")
STORE = "chromium-store"


def store_manifest() -> dict:
    """The chromium manifest without "key", for the Chrome Web Store and Edge Add-ons."""
    out = manifest("chromium")
    out.pop("key")
    return out


def manifest(target: str) -> dict:
    with open(os.path.join(HERE, "manifest.base.json"), encoding="utf-8") as f:
        out = json.load(f)
    with open(os.path.join(HERE, f"manifest.{target}.json"), encoding="utf-8") as f:
        out.update(json.load(f))
    return out


def chromium_id(key_b64: str) -> str:
    """The extension ID Chrome gives the public key in "key"."""
    import base64
    import hashlib
    digest = hashlib.sha256(base64.b64decode(key_b64)).hexdigest()[:32]
    return "".join(chr(ord("a") + int(c, 16)) for c in digest)


def build(target: str, dist: str = DIST) -> str:
    out = os.path.join(dist, target)
    shutil.rmtree(out, ignore_errors=True)
    shutil.copytree(SRC, out)
    data = store_manifest() if target == STORE else manifest(target)
    with open(os.path.join(out, "manifest.json"), "w", encoding="utf-8",
              newline="\n") as f:
        json.dump(data, f, indent=2)
        f.write("\n")
    return out


ZIP_TIME = (1980, 1, 1, 0, 0, 0)   # the earliest a zip can say: no build time in it


def pack(folder: str, name: str) -> str:
    """Zip the folder reproducibly: sorted paths, fixed time, mode and level."""
    path = os.path.join(os.path.dirname(folder), name)
    files = []
    for dirpath, _, names in os.walk(folder):
        for file in names:
            full = os.path.join(dirpath, file)
            files.append((os.path.relpath(full, folder).replace(os.sep, "/"), full))
    with zipfile.ZipFile(path, "w") as z:
        for arcname, full in sorted(files):
            info = zipfile.ZipInfo(arcname, ZIP_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3                    # the same on Windows and Linux
            info.external_attr = 0o644 << 16
            with open(full, "rb") as f:
                z.writestr(info, f.read(), compresslevel=9)
    return path


def zip_name(target: str, version: str) -> str:
    return f"SecretSpace-Browser-{version}-{target}.zip"


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--zip", action="store_true", help="also pack each one")
    args = parser.parse_args(argv)
    for target in TARGETS + (STORE,):
        folder = build(target)
        print(folder)
        if args.zip:
            version = manifest("chromium" if target == STORE else target)["version"]
            print(pack(folder, zip_name(target, version)))
    print("Chromium extension ID:", chromium_id(manifest("chromium")["key"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
