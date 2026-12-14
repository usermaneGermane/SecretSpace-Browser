"""
Write tests/vectors.json: what the SecretSpace app (browser_access.py) makes
from fixed keys, for the extension's own tests (tests/unit) to check that
both ends seal alike.

    py -3.13 tests/make_vectors.py E:\\CLAUDE\\SecretSpace-Client-Windows\\sourceFiles
"""

import base64
import json
import os
import sys

sys.path.insert(0, sys.argv[1])
import browser_access as b                                   # noqa: E402
from cryptography.hazmat.primitives import serialization       # noqa: E402
from cryptography.hazmat.primitives.asymmetric.x25519 import \
    X25519PrivateKey                                          # noqa: E402

app = X25519PrivateKey.from_private_bytes(bytes(range(1, 33)))
ext = X25519PrivateKey.from_private_bytes(bytes(range(101, 133)))
app_pub, ext_pub = b.public_bytes(app), b.public_bytes(ext)
key = b.channel_key(app, ext_pub)
pid = b.pairing_id(ext_pub)
reply = b.seal(key, b.reply_aad(pid, 7), {"ok": True, "username": "me",
                                           "password": "pässwörd"})
out = {
    "app_public": b.b64(app_pub),
    "ext_private_pkcs8": base64.b64encode(ext.private_bytes(
        serialization.Encoding.DER, serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption())).decode(),
    "ext_public": b.b64(ext_pub),
    "code": b.pairing_code(app_pub, ext_pub),
    "id": pid,
    "n": 7,
    "reply": reply,
    "reply_plain": {"ok": True, "username": "me", "password": "pässwörd"},
}
# The "known" answer's check of a stored password.
import hmac                                               # noqa: E402
salt = bytes(range(200, 232))
out["password_check"] = {"salt": b.b64(salt), "password": "pässwörd",
                         "check": hmac.new(salt, "pässwörd".encode(),
                                           "sha256").hexdigest()}
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "vectors.json")
with open(path, "w", encoding="utf-8", newline="\n") as f:
    json.dump(out, f, indent=2, ensure_ascii=False)
    f.write("\n")
print(path)
