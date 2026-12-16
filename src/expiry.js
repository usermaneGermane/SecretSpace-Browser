// SecretSpace browser autofill: when what the background keeps in
// storage.session runs out. Each item there ("offer:<tab>", a login the user
// sent and may save; "filled:<tab>", a check of the last fill) carries the
// time it was made ("at", ms since 1970) and lives at most LIFETIME_MS.
//
// Pure functions, no browser API: the background uses them (the Chromium
// service worker loads this with importScripts, Firefox lists it before
// background.js) and the tests import it in Node.
(function (root) {
  "use strict";
  const LIFETIME_MS = 5 * 60 * 1000;
  const PREFIXES = ["offer:", "filled:"];
  // A clock set back by more than this makes an item count as expired, so a
  // clock change never stretches its life.
  const CLOCK_SLACK_MS = 1000;

  function expires(key) {
    return typeof key === "string" && PREFIXES.some((p) => key.startsWith(p));
  }

  // Expired: no valid time, made LIFETIME_MS or more ago, or "made" in the future.
  function isExpired(at, now, lifetime = LIFETIME_MS) {
    if (typeof at !== "number" || !Number.isFinite(at)) return true;
    return now - at >= lifetime || at - now > CLOCK_SLACK_MS;
  }

  // The keys of the items (storage.session.get(null)) that must go now.
  function expiredKeys(items, now, lifetime = LIFETIME_MS) {
    return Object.keys(items || {}).filter((key) => expires(key) &&
      isExpired(items[key] && items[key].at, now, lifetime));
  }

  // When the next item that is still valid runs out (ms since 1970), or null.
  function nextExpiry(items, now, lifetime = LIFETIME_MS) {
    let next = null;
    for (const key of Object.keys(items || {})) {
      if (!expires(key)) continue;
      const at = items[key] && items[key].at;
      if (isExpired(at, now, lifetime)) continue;
      const end = at + lifetime;
      if (next === null || end < next) next = end;
    }
    return next;
  }

  root.SecretSpaceExpiry = { LIFETIME_MS, isExpired, expiredKeys, nextExpiry };
})(globalThis);
