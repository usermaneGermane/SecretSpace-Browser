// The background's own expiry (src/background.js) in Node, with a fake
// browser API and clock: no browser is started. What it checks: a pending
// offer (with the typed password) and the check of the last fill are gone
// five minutes after they were made: at the start of the worker (it slept
// through the end), by the alarm, and on any message, and an expired offer
// is never handed out. Run: node --test tests/unit
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const MIN = 60 * 1000;
const T0 = 1_800_000_000_000;
const source = (name) => readFileSync(new URL(`../../src/${name}`, import.meta.url), "utf8");

function worker(store, clock) {
  const on = { message: [], removed: [], alarm: [] };
  const alarms = new Map();
  const badges = [];
  const copy = (v) => structuredClone(v);
  const api = {
    runtime: {
      id: "ext", getURL: (p) => `chrome-extension://ext/${p}`,
      onMessage: { addListener: (f) => on.message.push(f) },
      connectNative() { throw new Error("no host here"); },
    },
    tabs: {
      onRemoved: { addListener: (f) => on.removed.push(f) },
      query: async () => [{ id: 5, url: "https://shop.example/login" }],
    },
    alarms: {
      create: async (name, info) => { alarms.set(name, info.when); },
      clear: async (name) => alarms.delete(name),
      onAlarm: { addListener: (f) => on.alarm.push(f) },
    },
    action: {
      setBadgeText: async (o) => { badges.push(o); },
      setTitle: async () => {},
      setBadgeBackgroundColor: async () => {},
    },
    storage: {
      session: {
        get: async (keys) => {
          if (keys === null) return copy(store);
          const out = {};
          for (const k of [].concat(keys)) if (k in store) out[k] = copy(store[k]);
          return out;
        },
        set: async (items) => { Object.assign(store, copy(items)); },
        remove: async (keys) => { for (const k of [].concat(keys)) delete store[k]; },
      },
    },
  };
  class FakeDate extends Date {
    static now() { return clock.now; }
  }
  const context = vm.createContext({
    chrome: api, crypto: globalThis.crypto, TextEncoder, TextDecoder, btoa, atob,
    setTimeout, clearTimeout, console, Date: FakeDate, navigator: {},
  });
  for (const file of ["sealing.js", "expiry.js", "background.js"]) {
    vm.runInContext(source(file), context, { filename: file });
  }
  const send = (msg, sender) => new Promise((resolve) => {
    const async = on.message[0](msg, sender, resolve);
    assert.equal(async, true);
  });
  const fromPopup = { id: "ext", url: "chrome-extension://ext/popup.html" };
  return { on, alarms, badges, send, fromPopup };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

test("the worker starts after it slept through the end: expired items go at once", async () => {
  const clock = { now: T0 };
  const store = {
    "offer:5": { kind: "save", password: "typed", username: "u", site: "shop.example", at: T0 - 6 * MIN },
    "offer:6": { kind: "save", password: "typed2", username: "v", site: "b.example", at: T0 - 1 * MIN },
    "filled:6": { hash: "aa", at: T0 - 2 * MIN },
  };
  const w = worker(store, clock);
  await settle();
  assert.deepEqual(Object.keys(store).sort(), ["filled:6", "offer:6"]);
  assert.ok(w.badges.some((b) => b.tabId === 5 && b.text === ""), "the expired offer's badge is cleared");
  assert.equal(w.alarms.get("secretspace-expire"), T0 + 3 * MIN, "woken when the next one runs out");
});

test("the alarm deletes each item five minutes after it was made, then clears itself", async () => {
  const clock = { now: T0 };
  const store = {
    "offer:6": { kind: "save", password: "typed", username: "v", site: "b.example", at: T0 - 1 * MIN },
    "filled:6": { hash: "aa", at: T0 - 2 * MIN },
  };
  const w = worker(store, clock);
  await settle();
  clock.now = w.alarms.get("secretspace-expire");              // T0 + 3 min
  w.on.alarm[0]({ name: "secretspace-expire" });
  await settle();
  assert.deepEqual(Object.keys(store), ["offer:6"]);
  assert.equal(w.alarms.get("secretspace-expire"), T0 + 4 * MIN);
  clock.now = T0 + 4 * MIN;
  w.on.alarm[0]({ name: "secretspace-expire" });
  await settle();
  assert.deepEqual(Object.keys(store), [], "the typed password is gone");
  assert.equal(w.alarms.has("secretspace-expire"), false);
});

test("any message purges first, and an expired offer is never handed out", async () => {
  const clock = { now: T0 };
  const store = {
    "offer:5": { kind: "save", password: "typed", username: "u", site: "shop.example", at: T0 },
  };
  const w = worker(store, clock);
  await settle();
  const valid = await w.send({ cmd: "offer" }, w.fromPopup);
  assert.equal(valid.offer.kind, "save");
  assert.equal(valid.offer.username, "u");
  assert.equal("password" in valid.offer, false, "the window never gets the password");
  clock.now = T0 + 5 * MIN;                                    // the alarm has not fired yet
  const late = await w.send({ cmd: "offer" }, w.fromPopup);
  assert.equal(late.offer, null);
  assert.deepEqual(Object.keys(store), []);
});

test("a closed tab takes its items with it", async () => {
  const clock = { now: T0 };
  const store = {
    "offer:5": { kind: "save", password: "typed", at: T0 },
    "filled:5": { hash: "aa", at: T0 },
  };
  const w = worker(store, clock);
  await settle();
  w.on.removed[0](5);
  await settle();
  assert.deepEqual(Object.keys(store), []);
  assert.equal(w.alarms.has("secretspace-expire"), false);
});
