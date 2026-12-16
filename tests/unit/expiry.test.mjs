// When what the background keeps in storage.session runs out (src/expiry.js):
// a pending offer (with the typed password) and the check of the last fill
// live at most five minutes. Run: node --test tests/unit
import { test } from "node:test";
import assert from "node:assert/strict";
import "../../src/expiry.js";

const X = globalThis.SecretSpaceExpiry;
const MIN = 60 * 1000;
const T = 1_800_000_000_000;

test("five minutes", () => {
  assert.equal(X.LIFETIME_MS, 5 * MIN);
});

test("valid until five minutes after it was made, not a moment longer", () => {
  assert.equal(X.isExpired(T, T), false);
  assert.equal(X.isExpired(T, T + 5 * MIN - 1), false);
  assert.equal(X.isExpired(T, T + 5 * MIN), true);
  assert.equal(X.isExpired(T, T + 60 * MIN), true);
});

test("no valid time, or a time in the future, counts as expired", () => {
  for (const at of [undefined, null, "1", NaN, Infinity, {}]) assert.equal(X.isExpired(at, T), true, String(at));
  assert.equal(X.isExpired(T + 500, T), false);          // a clock a moment off
  assert.equal(X.isExpired(T + 2000, T), true);          // the clock was set back
});

test("only offers and fill checks expire, each by its own time", () => {
  const items = {
    "offer:1": { at: T - 6 * MIN, password: "old" },
    "offer:2": { at: T - 1 * MIN, password: "new" },
    "filled:1": { at: T - 5 * MIN, hash: "aa" },
    "filled:2": { at: T, hash: "bb" },
    "offer:3": { password: "no time" },
    "something-else": { at: 0 },
  };
  assert.deepEqual(X.expiredKeys(items, T).sort(), ["filled:1", "offer:1", "offer:3"]);
  assert.deepEqual(X.expiredKeys({}, T), []);
  assert.deepEqual(X.expiredKeys(undefined, T), []);
});

test("the alarm is for the next one that runs out", () => {
  const items = {
    "offer:2": { at: T - 1 * MIN },
    "filled:2": { at: T - 3 * MIN },
    "offer:1": { at: T - 9 * MIN },                     // already gone: no alarm for it
    "other": { at: T - 4 * MIN },
  };
  assert.equal(X.nextExpiry(items, T), T + 2 * MIN);
  assert.equal(X.nextExpiry({ "offer:1": { at: T - 9 * MIN } }, T), null);
  assert.equal(X.nextExpiry({}, T), null);
});

test("an item never outlives five minutes across purges", () => {
  // Purge at the alarm time: what was valid a moment before is gone now.
  const items = { "offer:7": { at: T } };
  const when = X.nextExpiry(items, T + 1000);
  assert.equal(when, T + 5 * MIN);
  assert.deepEqual(X.expiredKeys(items, when), ["offer:7"]);
  assert.deepEqual(X.expiredKeys(items, when - 1), []);
});
