// The extension's sealing against what the SecretSpace app makes
// (tests/vectors.json, written by tests/make_vectors.py from the app's
// browser_access.py). Run: node --test tests/unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "../../src/sealing.js";

const S = globalThis.SecretSpaceSealing;
const V = JSON.parse(readFileSync(new URL("../vectors.json", import.meta.url), "utf8"));
const subtle = globalThis.crypto.subtle;

async function extensionKey() {
  const priv = await subtle.importKey("pkcs8", S.unb64(V.ext_private_pkcs8), { name: "X25519" },
    false, ["deriveBits"]);
  return S.channelKey(priv, S.unb64(V.ext_public), S.unb64(V.app_public));
}

test("the pairing code is the app's", async () => {
  assert.equal(await S.pairingCode(S.unb64(V.app_public), S.unb64(V.ext_public)), V.code);
});

test("the key opens what the app sealed, for that request only", async () => {
  const key = await extensionKey();
  const opened = await S.unseal(key, S.replyAad(V.id, V.n), V.reply.iv, V.reply.ct);
  assert.deepEqual(opened, V.reply_plain);
  await assert.rejects(S.unseal(key, S.replyAad(V.id, V.n + 1), V.reply.iv, V.reply.ct));
  await assert.rejects(S.unseal(key, S.requestAad(V.id, V.n), V.reply.iv, V.reply.ct));
});

test("a sealed request opens with the same key and label", async () => {
  const key = await extensionKey();
  const sealed = await S.seal(key, S.requestAad("p", 3), { type: "list", t: 1 });
  assert.deepEqual(await S.unseal(key, S.requestAad("p", 3), sealed.iv, sealed.ct),
    { type: "list", t: 1 });
  const other = await S.newKeyPair();
  const wrong = await S.channelKey(other.privateKey, other.publicRaw, S.unb64(V.app_public));
  await assert.rejects(S.unseal(wrong, S.requestAad("p", 3), sealed.iv, sealed.ct));
});

test("a new key pair: 32 bytes public, the private one not exportable", async () => {
  const pair = await S.newKeyPair();
  assert.equal(pair.publicRaw.length, 32);
  await assert.rejects(subtle.exportKey("pkcs8", pair.privateKey));
});

test("base64 both ways", () => {
  const bytes = new Uint8Array(70000).map((_, i) => i % 256);
  assert.deepEqual(S.unb64(S.b64(bytes)), bytes);
});

test("the password check is the app's", async () => {
  const c = V.password_check;
  assert.equal(await S.passwordCheck(c.salt, c.password), c.check);
  assert.notEqual(await S.passwordCheck(c.salt, c.password + "x"), c.check);
});
