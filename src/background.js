// SecretSpace browser autofill: the extension's background (a service worker
// in Chrome, Edge and Brave; an event page in Firefox).
//
// It talks only to the SecretSpace app on this PC, through the native
// messaging host io.github.usermanegermane.secretspace (the app's
// secretspace-cli). Pairing gives this browser profile a key shared with the
// app; every later message is sealed with it (sealing.js). The site a fill is
// for is the address the browser gives for the frame (sender.url / the tab's
// URL), never something a page says.
"use strict";

if (typeof importScripts === "function" && !globalThis.SecretSpaceSealing) {
  importScripts("sealing.js");                    // Chromium's service worker
}

const api = globalThis.browser ?? globalThis.chrome;
const S = globalThis.SecretSpaceSealing;
const HOST = "io.github.usermanegermane.secretspace";
const DB_NAME = "secretspace";
const STORE = "keys";

// ---------------------------------------------------------------------------
// Keys and the pairing, in this profile's IndexedDB (the private key and the
// shared key cannot be exported)
// ---------------------------------------------------------------------------
function db() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function dbGet(name) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = d.transaction(STORE).objectStore(STORE).get(name);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbPut(name, value) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, "readwrite");
    if (value === undefined) tx.objectStore(STORE).delete(name);
    else tx.objectStore(STORE).put(value, name);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function ourKeys() {
  let mine = await dbGet("self");
  if (!mine) {
    mine = await S.newKeyPair();
    await dbPut("self", mine);
  }
  return mine;
}

async function browserName() {
  try {
    if (navigator.brave && await navigator.brave.isBrave()) return "Brave";
  } catch (e) { /* not Brave */ }
  if (/Firefox\//.test(navigator.userAgent)) return "Firefox";
  const brands = (navigator.userAgentData && navigator.userAgentData.brands || [])
    .map((b) => b.brand);
  if (brands.some((b) => /Edge/.test(b)) || /Edg\//.test(navigator.userAgent)) return "Edge";
  if (brands.some((b) => /Google Chrome/.test(b))) return "Chrome";
  if (brands.some((b) => /Chromium/.test(b))) return "Chromium";
  return "Chrome";
}

// ---------------------------------------------------------------------------
// The native host: one connection per question
// ---------------------------------------------------------------------------
const NO_HOST = "SecretSpace is not connected to this browser. In the SecretSpace " +
  "app: Settings, Browser autofill, Connect browsers. Then restart the browser.";

function nativeAsk(message) {
  return new Promise((resolve) => {
    let port;
    let done = false;
    const finish = (reply) => {
      if (done) return;
      done = true;
      try { port.disconnect(); } catch (e) { /* gone */ }
      resolve(reply);
    };
    try {
      port = api.runtime.connectNative(HOST);
    } catch (e) {
      resolve({ error: "no_host", message: NO_HOST });
      return;
    }
    port.onMessage.addListener((reply) => finish(reply && typeof reply === "object"
      ? reply : { error: "refused", message: "SecretSpace answered something unknown." }));
    port.onDisconnect.addListener((p) => {
      const why = ((p && p.error) || api.runtime.lastError || {}).message || "";
      globalThis.lastNativeError = why;              // for a look in the console
      finish(/not found|forbidden|access/i.test(why)
        ? { error: "no_host", message: NO_HOST }
        : { error: "closed", message: "SecretSpace did not answer. Open SecretSpace and unlock it." });
    });
    port.postMessage(message);
  });
}

// One sealed question at a time: the counter must only go up.
let queue = Promise.resolve();
function inTurn(work) {
  const run = queue.then(work, work);
  queue = run.catch(() => {});
  return run;
}

function ask(inner) {
  return inTurn(async () => {
    const channel = await dbGet("channel");
    if (!channel) return { error: "not_paired", message: "Pair this browser with SecretSpace first: press the SecretSpace button in the toolbar." };
    const n = channel.n + 1;
    channel.n = n;
    await dbPut("channel", channel);
    const sealed = await S.seal(channel.key, S.requestAad(channel.id, n),
      Object.assign({}, inner, { t: Date.now() }));
    const reply = await nativeAsk({ type: "sealed", id: channel.id, n, iv: sealed.iv, ct: sealed.ct });
    if (reply.type === "sealed") {
      try {
        return await S.unseal(channel.key, S.replyAad(channel.id, n), reply.iv, reply.ct);
      } catch (e) {
        return { error: "refused", message: "The answer could not be read. Pair this browser again." };
      }
    }
    if (reply.error === "not_paired") await dbPut("channel", undefined);
    return reply;
  });
}

// ---------------------------------------------------------------------------
// Pairing
// ---------------------------------------------------------------------------
let pairing = null;          // {code, appPublic, promise} while one is going on

async function pairStart() {
  const hello = await nativeAsk({ type: "hello" });
  if (!hello.ok) return hello;
  const mine = await ourKeys();
  const appPublic = S.unb64(hello.key);
  const code = await S.pairingCode(appPublic, mine.publicRaw);
  const browser = await browserName();
  pairing = { code, browser, done: null };
  pairing.done = inTurn(async () => {
    const reply = await nativeAsk({ type: "pair", pub: S.b64(mine.publicRaw), browser,
      key: hello.key });
    if (reply.paired) {
      const key = await S.channelKey(mine.privateKey, mine.publicRaw, appPublic);
      await dbPut("channel", { id: reply.id, key, n: 0, appPublic: hello.key, browser,
        paired: new Date().toISOString() });
    }
    return reply;
  }).finally(() => { pairing = null; });
  return { ok: true, code, browser, locked: hello.locked };
}

async function state() {
  const channel = await dbGet("channel");
  if (pairing) return { pairing: true, code: pairing.code, browser: pairing.browser };
  if (!channel) {
    const hello = await nativeAsk({ type: "hello" });
    return hello.ok ? { paired: false, app: true, locked: hello.locked }
      : { paired: false, app: false, error: hello.error, message: hello.message };
  }
  const status = await ask({ type: "status" });
  return Object.assign({ paired: !!(await dbGet("channel")) }, status);
}

// ---------------------------------------------------------------------------
// Questions from the pages' content scripts and from the popup
// ---------------------------------------------------------------------------
function isWebPage(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url);
}

function fromExtension(sender) {
  return sender.id === api.runtime.id && typeof sender.url === "string" &&
    sender.url.startsWith(api.runtime.getURL(""));
}

function originOf(url) {
  try { return new URL(url).origin; } catch (e) { return null; }
}

async function activeTab() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function handle(msg, sender) {
  if (!msg || typeof msg !== "object" || sender.id !== api.runtime.id) {
    return { error: "refused", message: "Not understood." };
  }
  // A content script: the frame's own address, as the browser gives it.
  if (msg.cmd === "list" || msg.cmd === "fill") {
    if (!sender.tab || !isWebPage(sender.url) || fromExtension(sender)) {
      return { error: "refused", message: "Not a web page." };
    }
    if (msg.cmd === "list") return ask({ type: "list", origin: sender.url });
    return ask({ type: msg.otp ? "fill_otp" : "fill", origin: sender.url, ref: msg.ref });
  }
  if (!fromExtension(sender)) return { error: "refused", message: "Not understood." };
  switch (msg.cmd) {
    case "state":
      return state();
    case "pair-start":
      return pairing ? { ok: true, code: pairing.code, browser: pairing.browser } : pairStart();
    case "pair-wait":
      return pairing ? pairing.done : state();
    case "unpair":
      await dbPut("channel", undefined);
      return { ok: true };
    case "popup-list": {
      const tab = await activeTab();
      if (!tab || !isWebPage(tab.url)) return { error: "no_page", message: "SecretSpace fills web pages (http and https)." };
      const reply = await ask({ type: "list", origin: tab.url });
      return Object.assign({ tabId: tab.id, url: tab.url }, reply);
    }
    case "popup-fill": {
      // The tab's address now, not when the popup opened.
      const tab = await api.tabs.get(msg.tabId);
      if (!tab || !isWebPage(tab.url) || originOf(tab.url) !== originOf(msg.url)) {
        return { error: "refused", message: "The page changed. Open SecretSpace's button again." };
      }
      const reply = await ask({ type: msg.otp ? "fill_otp" : "fill", origin: tab.url, ref: msg.ref });
      if (!reply.ok) return reply;
      try {
        return await api.tabs.sendMessage(tab.id, {
          cmd: "fill-in", origin: originOf(tab.url), otp: !!msg.otp,
          username: reply.username, password: reply.password, code: reply.code,
        }, { frameId: 0 });
      } catch (e) {
        return { error: "refused", message: "This page cannot be filled. Reload it and try again." };
      }
    }
    default:
      return { error: "refused", message: "Not understood." };
  }
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handle(msg, sender).then(sendResponse, (e) => sendResponse({
    error: "refused", message: "Something went wrong: " + (e && e.message || e) }));
  return true;                                    // answers later
});

// Step 2 (save and update) will listen here for the content script's
// "a login was submitted" and ask the app through its own popup window.
