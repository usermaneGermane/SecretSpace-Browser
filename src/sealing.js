// SecretSpace browser autofill: the sealing between this extension and the
// SecretSpace app (browser_access.py in the desktop app). The same on both
// ends:
//
//   key   = HKDF-SHA256(X25519(ours, the app's), salt "SecretSpace browser",
//                       info "SecretSpace browser v1" + app public + ours)
//   code  = first 4 bytes of SHA-256("SecretSpace browser pairing v1" +
//           app public + ours), as a number, mod 10000, 4 digits
//   seal  = AES-GCM(key, random 12-byte iv, JSON,
//                   aad "SecretSpace browser request <id> <n>")
//   reply = AES-GCM(key, its own iv, JSON, aad "SecretSpace browser reply <id> <n>")
//
// A classic script: the Chromium service worker loads it with importScripts,
// Firefox lists it before background.js, the tests import it in Node.
(function (root) {
  "use strict";
  const subtle = root.crypto.subtle;
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function b64(bytes) {
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let text = "";
    for (let i = 0; i < view.length; i += 0x8000) {
      text += String.fromCharCode.apply(null, view.subarray(i, i + 0x8000));
    }
    return btoa(text);
  }

  function unb64(text) {
    const raw = atob(text);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function concat(...parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }

  async function newKeyPair() {
    // The private key cannot be exported: it stays in this browser profile.
    const pair = await subtle.generateKey({ name: "X25519" }, false, ["deriveBits"]);
    const pub = new Uint8Array(await subtle.exportKey("raw", pair.publicKey));
    return { privateKey: pair.privateKey, publicRaw: pub };
  }

  async function pairingCode(appPublic, ourPublic) {
    const digest = new Uint8Array(await subtle.digest("SHA-256", concat(
      enc.encode("SecretSpace browser pairing v1"), appPublic, ourPublic)));
    const n = ((digest[0] << 24) >>> 0) + (digest[1] << 16) + (digest[2] << 8) + digest[3];
    return String(n % 10000).padStart(4, "0");
  }

  async function channelKey(privateKey, ourPublic, appPublic) {
    const appKey = await subtle.importKey("raw", appPublic, { name: "X25519" }, true, []);
    const shared = await subtle.deriveBits({ name: "X25519", public: appKey }, privateKey, 256);
    const hkdf = await subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
    return subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: enc.encode("SecretSpace browser"),
        info: concat(enc.encode("SecretSpace browser v1"), appPublic, ourPublic) },
      hkdf, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }

  function requestAad(id, n) {
    return enc.encode(`SecretSpace browser request ${id} ${n}`);
  }

  function replyAad(id, n) {
    return enc.encode(`SecretSpace browser reply ${id} ${n}`);
  }

  async function seal(key, aad, message) {
    const iv = root.crypto.getRandomValues(new Uint8Array(12));
    const ct = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, key,
      enc.encode(JSON.stringify(message)));
    return { iv: b64(iv), ct: b64(ct) };
  }

  async function unseal(key, aad, iv, ct) {
    const raw = await subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: aad },
      key, unb64(ct));
    return JSON.parse(dec.decode(raw));
  }

  // The app's one-time check of a stored password (its "known" answer):
  // HMAC-SHA256 under a random key, hex. Says "the same" or not, nothing more.
  async function passwordCheck(saltB64, password) {
    const key = await subtle.importKey("raw", unb64(saltB64), { name: "HMAC", hash: "SHA-256" },
      false, ["sign"]);
    const sig = new Uint8Array(await subtle.sign("HMAC", key, enc.encode(password)));
    return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  root.SecretSpaceSealing = {
    b64, unb64, concat, newKeyPair, pairingCode, channelKey, requestAad, replyAad,
    seal, unseal, passwordCheck,
  };
})(globalThis);
