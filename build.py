"""
Build the SecretSpace extension for each browser family from one codebase:

    python build.py            -> dist/chromium/  (Chrome, Edge, Brave)
                                  dist/firefox/
    python build.py --zip      -> also dist/secretspace-<target>-<version>.zip

dist/chromium is what "Load unpacked" takes; dist/firefox is what Firefox's
about:debugging "Load Temporary Add-on" takes (pick its manifest.json).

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
    with open(os.path.join(out, "manifest.json"), "w", encoding="utf-8",
              newline="\n") as f:
        json.dump(manifest(target), f, indent=2)
        f.write("\n")
    return out


def pack(folder: str, name: str) -> str:
    path = os.path.join(os.path.dirname(folder), name)
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for dirpath, _, files in os.walk(folder):
            for file in sorted(files):
                full = os.path.join(dirpath, file)
                z.write(full, os.path.relpath(full, folder).replace(os.sep, "/"))
    return path


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--zip", action="store_true", help="also pack each one")
    args = parser.parse_args(argv)
    for target in TARGETS:
        folder = build(target)
        print(folder)
        if args.zip:
            version = manifest(target)["version"]
            print(pack(folder, f"secretspace-{target}-{version}.zip"))
    print("Chromium extension ID:", chromium_id(manifest("chromium")["key"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
