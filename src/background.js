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
  importScripts("sealing.js", "expiry.js");       // Chromium's service worker
}

const api = globalThis.browser ?? globalThis.chrome;
const S = globalThis.SecretSpaceSealing;
const E = globalThis.SecretSpaceExpiry;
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
    const reply = await ask({ type: msg.otp ? "fill_otp" : "fill", origin: sender.url, ref: msg.ref });
    if (reply.ok && !msg.otp) await noteFilled(sender.tab.id, sender.url, reply.password);
    return reply;
  }
  if (msg.cmd === "captured") {
    if (!sender.tab || !isWebPage(sender.url) || fromExtension(sender)) {
      return { error: "refused", message: "Not a web page." };
    }
    return captured(msg, sender.tab.id, sender.url);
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
      if (!msg.otp) await noteFilled(tab.id, tab.url, reply.password);
      try {
        return await api.tabs.sendMessage(tab.id, {
          cmd: "fill-in", origin: originOf(tab.url), otp: !!msg.otp,
          username: reply.username, password: reply.password, code: reply.code,
        }, { frameId: 0 });
      } catch (e) {
        return { error: "refused", message: "This page cannot be filled. Reload it and try again." };
      }
    }
    case "offer": {
      const tab = await activeTab();
      const offer = tab && await offerFor(tab.id);
      if (!offer) return { ok: true, offer: null };
      // Never the password: the window shows dots.
      return { ok: true, tabId: tab.id, offer: { kind: offer.kind, site: offer.site,
        username: offer.username, entry: offer.entry || "" } };
    }
    case "offer-accept":
      return acceptOffer(msg.tabId);
    case "offer-dismiss":
      await dropOffer(msg.tabId);
      return { ok: true };
    default:
      return { error: "refused", message: "Not understood." };
  }
}

// ---------------------------------------------------------------------------
// Step 2: offer to save or update a login the user sent. What was typed is
// kept only in storage.session (memory, never on disk, not readable by
// content scripts), and goes to the app only when the user presses Save or
// Update in this extension's own window.
//
// Five minutes at most, also when nobody opens the window and the worker
// sleeps: every item carries the time it was made ("at"); expired ones are
// deleted on every event this background gets and when it starts, and an
// alarm wakes it when the next one runs out (expiry.js decides which).
// ---------------------------------------------------------------------------
const OFFER_MS = E.LIFETIME_MS;
const ALARM = "secretspace-expire";
const session = api.storage.session;

// Changes to storage.session one at a time, so a purge never deletes an
// offer that was just replaced by a new one.
let sessionQueue = Promise.resolve();
function sessionTurn(work) {
  const run = sessionQueue.then(work, work);
  sessionQueue = run.catch(() => {});
  return run;
}

let shortTimer = null;
async function schedule(items) {
  const now = Date.now();
  const when = E.nextExpiry(items, now);
  clearTimeout(shortTimer);
  shortTimer = null;
  if (when === null) {
    await api.alarms.clear(ALARM);
    return;
  }
  await api.alarms.create(ALARM, { when });
  // Chrome fires alarms no sooner than 30 seconds out: a nearer end is also
  // timed here, while the worker is awake anyway.
  if (when - now < 30000) shortTimer = setTimeout(() => { purge().catch(() => {}); }, when - now + 50);
}

async function clearBadge(tabId) {
  try {
    await api.action.setBadgeText({ tabId, text: "" });
    await api.action.setTitle({ tabId, title: "SecretSpace" });
  } catch (e) { /* the tab is gone */ }
}

// Delete what has run out, and set the alarm for what is left.
function purge() {
  return sessionTurn(async () => {
    const items = await session.get(null);
    const gone = E.expiredKeys(items, Date.now());
    if (gone.length) await session.remove(gone);
    for (const key of gone) {
      delete items[key];
      if (key.startsWith("offer:")) await clearBadge(Number(key.slice("offer:".length)));
    }
    await schedule(items);
  });
}

function keep(key, value) {
  return sessionTurn(async () => {
    await session.set({ [key]: value });
    await schedule(await session.get(null));
  });
}

function forget(keys) {
  return sessionTurn(async () => {
    await session.remove(keys);
    await schedule(await session.get(null));
  });
}

async function sha256hex(text) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function noteFilled(tabId, url, password) {
  if (!password) return;
  await keep(`filled:${tabId}`, { hash: await sha256hex(`${originOf(url)}\n${password}`),
    at: Date.now() });
}

async function justFilled(tabId, url, password) {
  const key = `filled:${tabId}`;
  const found = (await session.get(key))[key];
  if (!found || E.isExpired(found.at, Date.now())) return false;
  return found.hash === await sha256hex(`${originOf(url)}\n${password}`);
}

// Never an expired offer, whether the purge has run yet or not.
async function offerFor(tabId) {
  const key = `offer:${tabId}`;
  const offer = (await session.get(key))[key];
  if (offer && E.isExpired(offer.at, Date.now())) {
    await dropOffer(tabId);
    return null;
  }
  return offer || null;
}

async function dropOffer(tabId) {
  await forget([`offer:${tabId}`]);
  await clearBadge(tabId);
}

async function decide(msg, origin) {
  // What the app knows of the site: names, usernames, and a check of each
  // password that only says "the same" or not. Locked: nothing, no prompt.
  const known = await ask({ type: "known", origin });
  if (known.error === "not_paired" || known.error === "no_host") return null;
  const entries = (known.ok && known.entries) || [];
  // Locked (or not open): the app decides when the user says yes.
  if (msg.change && !entries.length && known.locked !== false) return { kind: "update", ref: null, entry: "" };
  const same = [];
  for (const e of entries) {
    if (await S.passwordCheck(e.salt, msg.password) === e.check) same.push(e);
  }
  if (msg.change) {
    if (same.length) return null;                 // the new one is saved already
    const writable = entries.filter((e) => e.writable);
    let target = null;
    for (const e of writable) {
      if (msg.old && await S.passwordCheck(e.salt, msg.old) === e.check) { target = e; break; }
    }
    target = target || writable.find((e) => msg.username && e.username === msg.username) ||
      (writable.length === 1 ? writable[0] : null);
    if (target) return { kind: "update", ref: target.ref, entry: target.name };
    return writable.length ? { kind: "update", ref: null, entry: "" } : { kind: "save" };
  }
  if (same.some((e) => e.username === msg.username || !msg.username)) return null;
  const mine = entries.find((e) => e.writable && msg.username && e.username === msg.username);
  if (mine) return { kind: "update", ref: mine.ref, entry: mine.name };
  return { kind: "save" };
}

async function captured(msg, tabId, url) {
  const password = typeof msg.password === "string" ? msg.password : "";
  if (!password || password.length > 4096) return { ok: true };
  const username = typeof msg.username === "string" ? msg.username.slice(0, 500) : "";
  if (!msg.change && await justFilled(tabId, url, password)) return { ok: true, offer: null };
  const what = await decide({ change: !!msg.change, username, password,
    old: typeof msg.old === "string" ? msg.old : "" }, url);
  if (!what) return { ok: true, offer: null };
  const site = new URL(url).host;
  await keep(`offer:${tabId}`, Object.assign(what, {
    origin: originOf(url), url, site, username, password, at: Date.now() }));
  await api.action.setBadgeBackgroundColor({ tabId, color: "#2EA86B" });
  await api.action.setBadgeText({ tabId, text: what.kind === "update" ? "↻" : "+" });
  await api.action.setTitle({ tabId, title: what.kind === "update"
    ? `SecretSpace: update the password for ${site}?` : `SecretSpace: save this login for ${site}?` });
  return { ok: true, offer: what.kind };
}

async function acceptOffer(tabId) {
  const offer = await offerFor(tabId);
  if (!offer) return { error: "refused", message: "There is nothing to save any more." };
  const reply = offer.kind === "update"
    ? await ask({ type: "update", origin: offer.url, ref: offer.ref, username: offer.username,
      password: offer.password })
    : await ask({ type: "save", origin: offer.url, username: offer.username,
      password: offer.password, name: offer.site.replace(/^www\./, "").replace(/:\d+$/, "") });
  if (reply.ok || /cancelled/.test(reply.message || "")) await dropOffer(tabId);
  return reply;
}

api.tabs.onRemoved.addListener((tabId) => {
  forget([`offer:${tabId}`, `filled:${tabId}`]).then(purge).catch(() => {});
});

api.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) purge().catch(() => {});
});

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  purge().catch(() => {}).then(() => handle(msg, sender)).then(sendResponse, (e) => sendResponse({
    error: "refused", message: "Something went wrong: " + (e && e.message || e) }));
  return true;                                    // answers later
});

// The worker (or Firefox's event page) has just started: what ran out while
// it slept goes now.
purge().catch(() => {});

