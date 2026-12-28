// SecretSpace browser autofill: the part in each web page (and each frame).
//
// It shows the SecretSpace icon in a login field the user is in. Nothing is
// ever filled when a page loads, nor without a click of the user: the icon,
// then an entry of the list it opens; or the toolbar button (or its keyboard
// shortcut) and an entry there. Only visible fields are filled. Which site it
// is, the extension's background takes from the browser (this frame's
// address), not from this script.
(() => {
  "use strict";
  const api = globalThis.browser ?? globalThis.chrome;
  const ICON = globalThis.SECRETSPACE_ICON;
  const SIZE = 20;            // the icon, in CSS pixels
  const ROW = 44;             // a row of the list
  const HEAD = 30;            // the list's title

  // -------------------------------------------------------------------------
  // Which fields
  // -------------------------------------------------------------------------
  const TEXTLIKE = ["text", "email", "tel", "number", ""];
  const OTP_WORDS = /\b(otp|totp|2fa|mfa)\b|one.?time|verification.?code|auth(entication)?.?code|security.?code|two.?factor|totp|otp/;
  const USER_WORDS = /user|login|e-?mail|account|ident|nutzer|anmelde/;

  function words(el) {
    return [el.name, el.id, el.placeholder, el.getAttribute("aria-label"),
      el.getAttribute("autocomplete")].join(" ").toLowerCase();
  }

  function kind(el) {
    if (!(el instanceof HTMLInputElement) || el.disabled || el.readOnly) return null;
    const type = (el.getAttribute("type") || "text").toLowerCase();
    if (type === "password") return "password";
    if (!TEXTLIKE.includes(type)) return null;
    const ac = (el.getAttribute("autocomplete") || "").toLowerCase();
    const w = words(el);
    if (ac.includes("one-time-code") || OTP_WORDS.test(w)) return "otp";
    if (/username|email/.test(ac) || USER_WORDS.test(w)) return "username";
    if (passwordAfter(el)) return "username";
    return null;
  }

  function inputsOf(el) {
    const scope = el.form || el.getRootNode();
    const list = el.form ? Array.from(el.form.elements) : Array.from(scope.querySelectorAll("input"));
    return list.filter((i) => i instanceof HTMLInputElement && visible(i));
  }

  function passwordAfter(el) {
    const inputs = inputsOf(el);
    const at = inputs.indexOf(el);
    return inputs.slice(at + 1).find((i) => (i.getAttribute("type") || "").toLowerCase() === "password");
  }

  // Never a field the user cannot see: not hidden, not see-through, on screen.
  function visible(el) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    if (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return false;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true,
      contentVisibilityAuto: true })) return false;
    for (let n = el; n; n = n.parentElement || (n.getRootNode() && n.getRootNode().host)) {
      const cs = getComputedStyle(n);
      if (cs.display === "none" || cs.visibility !== "visible" || parseFloat(cs.opacity) < 0.6) return false;
    }
    return true;
  }

  function loginFields(anchor) {
    const inputs = inputsOf(anchor);
    const type = (i) => (i.getAttribute("type") || "text").toLowerCase();
    const password = type(anchor) === "password" ? anchor : inputs.find((i) => type(i) === "password") || null;
    let username = null;
    if (kind(anchor) === "username") username = anchor;
    else if (password) {
      const before = inputs.slice(0, inputs.indexOf(password))
        .filter((i) => TEXTLIKE.includes(type(i)) && kind(i) !== "otp");
      username = before[before.length - 1] || null;
    }
    return { username, password };
  }

  function setValue(el, value) {
    if (!visible(el)) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    el.focus();
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function fillLogin(anchor, username, password) {
    const f = loginFields(anchor);
    let n = 0;
    if (f.username && username) n += setValue(f.username, username) ? 1 : 0;
    if (f.password && password) n += setValue(f.password, password) ? 1 : 0;
    return n;
  }

  // -------------------------------------------------------------------------
  // The icon and its list: in a closed shadow root, in the top layer
  // -------------------------------------------------------------------------
  let host = null;
  let root = null;
  let anchor = null;
  let listOpen = false;

  // !important in a shadow tree wins over anything the page says about the
  // host, its inline style and animations included; ::before and ::after of
  // the host would be the page's to draw over our own parts.
  const STYLE = `
    :host { all: initial !important; }
    :host::before, :host::after { content: none !important; display: none !important; }
    .veil { position: fixed; inset: 0; }
    .icon { position: fixed; width: ${SIZE}px; height: ${SIZE}px; padding: 0; margin: 0;
      border: 0; background: transparent url(${ICON}) center / contain no-repeat; cursor: pointer; }
    .list { position: fixed; box-sizing: border-box; min-width: 260px; max-width: 420px;
      background: #16181D; color: #E8EAED; border: 1px solid #2E323A; border-radius: 10px;
      box-shadow: 0 8px 24px rgba(0,0,0,.35); font: 13px/1.3 system-ui, sans-serif; padding: 4px; }
    .head { height: ${HEAD}px; display: flex; align-items: center; padding: 0 8px; color: #9AA0A6;
      font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    button.row { display: block; width: 100%; height: ${ROW}px; box-sizing: border-box; text-align: left;
      border: 0; border-radius: 8px; background: transparent; color: inherit; font: inherit;
      padding: 4px 8px; cursor: pointer; }
    button.row:hover, button.row:focus { background: #252932; outline: none; }
    .name { font-weight: 600; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sub { color: #9AA0A6; font-size: 12px; display: block; white-space: nowrap; overflow: hidden;
      text-overflow: ellipsis; }
    .note { padding: 8px; color: #E8EAED; }
  `;

  // Where our element goes: into the dialog or popover the field is in (what
  // is outside an open modal dialog cannot be clicked), else the page's root.
  function homeOf(field) {
    for (let n = field; n; n = n.parentElement || n.getRootNode().host) {
      if (n.matches(":modal, :popover-open")) return n;
    }
    return document.documentElement;
  }

  function ensureHost(field) {
    const home = homeOf(field);
    if (host && host.isConnected && host.parentNode === home && inTopLayer()) return;
    if (!host) {
      // A page that has defined an element of this name could reach into our
      // closed shadow tree (attachInternals): then another name.
      host = document.createElement("secretspace-fill");
      while (host.matches(":defined")) {
        host = document.createElement(`secretspace-fill-${Math.random().toString(36).slice(2)}`);
      }
      root = host.attachShadow({ mode: "closed" });
      const style = document.createElement("style");
      style.textContent = STYLE;
      root.appendChild(style);
    }
    host.setAttribute("popover", "manual");
    host.style.cssText = "all: initial !important; position: fixed !important; inset: 0 auto auto 0 !important;" +
      "width: 0 !important; height: 0 !important; margin: 0 !important; padding: 0 !important;" +
      "border: 0 !important; background: transparent !important; overflow: visible !important;" +
      "opacity: 1 !important; visibility: visible !important; display: block !important;" +
      "z-index: 2147483647 !important; pointer-events: auto !important;";
    if (host.parentNode !== home) home.appendChild(host);
    toTop();
  }

  function clearUi() {
    unwatch();
    if (!root) return;
    for (const el of Array.from(root.querySelectorAll(".icon, .list"))) el.remove();
    listOpen = false;
  }

  function hide() {
    clearUi();
    anchor = null;
  }

  // -------------------------------------------------------------------------
  // Does the user see it? (clickjacking)
  //
  // A click on our icon or list counts only if that part was in plain sight,
  // in the same place, for a while before the click. A page can lay a picture
  // of its own over ours and let the clicks through (pointer-events: none),
  // so asking what is under the mouse is not enough:
  //   - only something later in the browser's top layer can be over us. We go
  //     back to its end when something new is there;
  //   - Chromium says itself whether anything is painted over an element or
  //     changes how it looks, also from outside this frame
  //     (IntersectionObserver with trackVisibility);
  //   - Firefox does not have that: there we find every element of the top
  //     layer and prove, by hit tests, that it is under us (isUnder);
  //   - all of it is looked at again and again at times the page cannot
  //     foresee, so taking a cover away just before the click does not help;
  //   - a site's own message (a toast) may come at any moment. We go over it
  //     and prove that we stay there: then what was in sight before goes on
  //     counting, once a second at most ("wait": a click then counts as soon
  //     as that is proven). A page that puts itself over us again starts the
  //     time from zero.
  // Not proven = no fill: the user is told to use the toolbar button, whose
  // window no page can touch.
  // -------------------------------------------------------------------------
  const ICON_MS = 200;        // in sight before a click on the icon counts
  const LIST_MS = 500;        // and before a login of the list can be picked
  const GAP_MS = 250;         // not looked at for this long: start again
  const BLINK_MS = 500;       // Chromium's observers notice that we went on top by then
  const V2 = "isVisible" in IntersectionObserverEntry.prototype;
  const TOP = ":popover-open, :modal, :fullscreen";
  const now = () => performance.now();

  let seenSince = 0;          // all well since then; 0: it is not
  let lastLook = 0;
  let lastBlink = -1000;
  let lastSpot = "";
  let lookTimer = 0;
  let observers = [];         // [{io, state: Map(part -> {ok, since})}]
  let below = new Set();      // of the top layer, when we last went on top
  let raises = [];
  let roots = [];
  let rootsUntil = 0;

  function inTopLayer() {
    try { return host.matches(":popover-open"); } catch (e) { return false; }
  }

  // The document and, if `deep`, every shadow tree of the page.
  function scopes(deep) {
    if (!deep) return [document];
    if (now() < rootsUntil) return roots;
    const inside = (el) => (api.dom && api.dom.openOrClosedShadowRoot
      ? el instanceof HTMLElement && api.dom.openOrClosedShadowRoot(el) : el.openOrClosedShadowRoot);
    roots = [document];
    for (let i = 0; i < roots.length; i++) {
      const walk = document.createTreeWalker(roots[i], NodeFilter.SHOW_ELEMENT);
      while (walk.nextNode()) {
        const inner = walk.currentNode !== host && inside(walk.currentNode);
        if (inner) roots.push(inner);
      }
    }
    rootsUntil = now() + 100 + Math.random() * 200;
    return roots;
  }

  function topLayer(deep) {
    return scopes(deep).flatMap((s) => Array.from(s.querySelectorAll(TOP))).filter((x) => x !== host);
  }

  // To the end of the top layer: over everything that is there now.
  function toTop() {
    const focused = root.activeElement;
    try { host.hidePopover(); } catch (e) { /* it was not open */ }
    try { host.showPopover(); } catch (e) { /* no top layer: no click counts */ }
    if (focused && root.activeElement !== focused) focused.focus({ preventScroll: true });
    rootsUntil = 0;
    below = new Set(topLayer(true));
    seenSince = 0;
  }

  // The same, but no endless fight with a page that does it too.
  function raise() {
    const t = now();
    raises = raises.filter((r) => t - r < 5000);
    if (raises.length >= 8 || t - (raises[raises.length - 1] || -1000) < 100) return false;
    raises.push(t);
    if (anchor && host.parentNode !== homeOf(anchor)) homeOf(anchor).appendChild(host);
    if (!host.hasAttribute("popover")) host.setAttribute("popover", "manual");
    toTop();
    return true;
  }

  const hitsUs = (x, y) => host.getRootNode().elementFromPoint(x, y) === host;

  function middleOf(el) {
    const r = el.getBoundingClientRect();
    const left = Math.max(r.left, 0), right = Math.min(r.right, innerWidth);
    const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, innerHeight);
    return right - left > 1 && bottom - top > 1 ? [(left + right) / 2, (top + bottom) / 2] : null;
  }

  // Is x, an element of the top layer, under us? At a point where x
  // is hit when we step aside, a veil of ours over the whole view must be hit
  // instead of it. Nothing of this is ever painted: it is undone at once.
  function isUnder(x) {
    const veil = document.createElement("div");
    veil.className = "veil";
    const parts = [veil, ...root.querySelectorAll(".icon, .list")];
    const aside = (yes) => parts.forEach((p) => { p.style.pointerEvents = yes ? "none" : ""; });
    const tree = x.getRootNode();
    const test = (point) => {
      if (!point) return null;
      aside(true);
      const hit = tree.elementFromPoint(...point);
      if (!hit || hit === host || !x.contains(hit)) return null;    // not there
      aside(false);
      return hitsUs(...point);
    };
    root.appendChild(veil);
    try {
      let under = test(middleOf(x));
      for (const el of Array.from(x.querySelectorAll("*")).slice(0, 20)) {
        if (under !== null) break;
        under = test(middleOf(el));
      }
      return under !== null ? under : spread(x, () => test([innerWidth / 2, innerHeight / 2]));
    } finally {
      veil.remove();
      aside(false);
    }
  }

  // x lets the mouse through, or has no size of its own: for one hit test, as
  // large as the view and open to the mouse.
  function spread(x, test) {
    const was = x.style.cssText;
    const had = x.hasAttribute("style");
    const force = (rules) => Object.entries(rules).forEach(([k, v]) => x.style.setProperty(k, v, "important"));
    force({ transition: "none", "pointer-events": "auto", visibility: "visible", position: "fixed",
      top: "0", left: "0", right: "auto", bottom: "auto", margin: "0", width: "100vw", height: "100vh",
      "min-width": "0", "min-height": "0", "max-width": "none", "max-height": "none",
      transform: "none", translate: "none", rotate: "none", scale: "none", "clip-path": "none" });
    try {
      return test();
    } finally {
      x.style.cssText = was;
      force({ transition: "none" });           // so that the way back is not animated
      x.getBoundingClientRect();
      x.style.cssText = was;
      if (!had) x.removeAttribute("style");
    }
  }

  // Firefox: a filter of the page's root also changes the top layer. Those of
  // dark or grey pages are fine, one that could wash us out is not.
  function filteredAway() {
    const filter = getComputedStyle(document.documentElement).filter;
    if (!filter || filter === "none") return false;
    return !filter.split(/\s+(?=[a-z])/).every((f) => {
      const [, name, value] = f.match(/^([a-z-]+)\(([\d.]+)(?:deg|rad|turn)?\)$/) || [];
      if (["grayscale", "sepia", "hue-rotate"].includes(name)) return true;
      if (name === "invert") return value <= 0.1 || value >= 0.8;
      return ["opacity", "brightness", "contrast", "saturate"].includes(name) && value >= 0.75 && value <= 1.5;
    });
  }

  // A picture of the page in motion is painted over everything, the top
  // layer included; so is an element on its slow way out of the top layer.
  function pictureOver() {
    try {
      if (document.querySelector(":active-view-transition")) return true;
    } catch (e) { /* not known here */ }
    if (document.activeViewTransition) return true;
    return scopes(!V2).some((s) => s.getAnimations().some((a) => a.transitionProperty === "overlay"));
  }

  // Why a click would not count now: "" (it would), "early" (not yet), "new"
  // (something came over us, or may have), "unseen" (the browser's observers
  // say so) or "covered".
  function trouble() {
    const list = root.querySelector(".list");
    const part = list || root.querySelector(".icon");
    if (!part) return "early";
    if (!host.isConnected || !inTopLayer() || host.parentNode !== homeOf(anchor)) return "covered";
    const hs = getComputedStyle(host);
    if (parseFloat(hs.opacity) < 1 || hs.visibility !== "visible" || hs.display === "none") return "covered";
    const zoom = host.currentCSSZoom || 1;
    if (zoom < 0.5 || zoom > 3) return "covered";
    // Another window in front (it may lie over this one), or a transition.
    if (!document.hasFocus() || pictureOver()) return "early";
    const eyes = inSight(list ? list.querySelector(".head") : part, 0, now());
    const deep = !V2 || eyes === "unseen" || now() - lastBlink < BLINK_MS;
    const others = topLayer(deep).filter((x) => x.checkVisibility() || getComputedStyle(x).display === "contents");
    for (const x of below) if (!x.matches(TOP)) below.delete(x);
    if (others.some((x) => !below.has(x))) return "new";
    const r = part.getBoundingClientRect();
    const spot = [r.left, r.top, r.width].map(Math.round).join();
    if (spot !== lastSpot) seenSince = 0;
    lastSpot = spot;
    const right = Math.min(r.right, innerWidth), bottom = Math.min(r.bottom, innerHeight);
    if (right - r.left < 8 || bottom - r.top < 8) return "covered";
    const edge = Math.min(4 * zoom, (right - r.left) / 3, (bottom - r.top) / 3);     // round corners
    for (const [x, y] of [[r.left + edge, r.top + edge], [right - edge, r.top + edge], [r.left + edge, bottom - edge],
      [right - edge, bottom - edge], [(r.left + right) / 2, (r.top + bottom) / 2]]) {
      if (x >= 0 && y >= 0 && !hitsUs(x, y)) return "covered";
    }
    if (!V2 && filteredAway()) return "covered";
    if (deep && !others.every(isUnder)) return "new";
    return eyes;
  }

  // "", "early", "covered", or "wait": in sight until just now, and we are
  // over what came; the observers have not noticed yet.
  function look() {
    const t = now();
    if (t - lastLook > GAP_MS) seenSince = 0;
    lastLook = t;
    let why = trouble();
    const since = seenSince;
    if (why === "new") {
      why = "covered";
      if (raise() && since && t - lastBlink > 1000) {
        lastBlink = t;
        why = "wait";
      }
    } else if (why === "unseen" && since && t - lastBlink < BLINK_MS) {
      why = "wait";
    } else if (why === "unseen" || why === "covered") {
      why = "covered";
      raise();
    }
    seenSince = why === "wait" ? since : why ? 0 : since || t;
    return why;
  }

  // What the browser's observers say of one part: at the time `at`, was it in
  // sight for `ms`?
  function inSight(part, ms, at) {
    let why = "";
    for (const { state } of observers) {
      const s = state.get(part);
      if (s && !s.ok) return "unseen";
      if (!s || at - s.since < ms) why = "early";
    }
    return why;
  }

  // For a click (or Enter), made at the time `at`, on one of our parts.
  function sightOf(part, event, ms, at) {
    if (!host || !part.isConnected) return "covered";
    const why = look();
    if (why) return why;
    if (event && event.detail > 0 && !hitsUs(event.clientX, event.clientY)) return "covered";
    if (at - seenSince < ms) return "early";
    const eyes = inSight(part, ms, at);
    if (eyes !== "unseen") return eyes;
    return now() - lastBlink < BLINK_MS ? "wait" : "covered";
  }

  function unwatch() {
    clearTimeout(lookTimer);
    for (const { io } of observers) io.disconnect();
    observers = [];
    seenSince = 0;
  }

  // Start again with the parts shown now.
  function watch() {
    unwatch();
    const parts = Array.from(root.querySelectorAll(".icon, .head, .row"));
    // Chromium looks at most every `delay` ms: several, at different times.
    for (let i = 0; i < (V2 ? 3 : 1); i++) {
      const state = new Map();
      const io = new IntersectionObserver((entries) => {
        for (const e of entries) {
          const ok = e.isIntersecting && e.intersectionRatio >= 0.4 &&
            e.intersectionRect.left <= e.boundingClientRect.left + 2 && (!V2 || e.isVisible);
          const s = state.get(e.target);
          const t = now();
          if (!s) state.set(e.target, { ok, since: t, was: 0 });
          else if (s.ok && !ok) Object.assign(s, { ok, since: t, was: s.since });
          else if (!s.ok && ok) {
            // Only because of a message that we went over (look).
            const blink = s.was && seenSince && lastBlink > s.since - GAP_MS && t - lastBlink < BLINK_MS;
            Object.assign(s, { ok, since: blink ? s.was : t });
          }
        }
      }, Object.assign({ threshold: [0, 0.2, 0.4, 0.6, 0.8, 1] },
        V2 ? { trackVisibility: true, delay: 100 + Math.random() * 80 } : {}));
      parts.forEach((p) => io.observe(p));
      observers.push({ io, state });
    }
    const again = () => {
      const t = now();
      look();
      lookTimer = setTimeout(again, Math.min(150, Math.max(20 + Math.random() * 40, (now() - t) * 10)));
    };
    again();
  }

  // Not proven that the user saw what was clicked: say so, on top, and how to
  // go on. (The toolbar window fills only the page itself, not its frames.)
  function refuse() {
    raise();
    say(listBox("SecretSpace"), "Not filled: something on this page is, or was just now, over SecretSpace. " +
      (window === window.top
        ? "Press the SecretSpace button in the browser's toolbar (Alt+Shift+L) and pick the login there."
        : "Open this login form in a tab of its own, or copy the login from the SecretSpace app."));
  }

  function place() {
    if (!anchor || !root) return;
    if (!visible(anchor)) return hide();
    // On a page with CSS zoom our own lengths are zoomed as well.
    const z = host.currentCSSZoom || 1;
    const b = anchor.getBoundingClientRect();
    const r = { left: b.left / z, right: b.right / z, top: b.top / z, bottom: b.bottom / z,
      width: b.width / z, height: b.height / z };
    const icon = root.querySelector(".icon");
    if (icon) {
      icon.style.left = `${Math.round(r.right - SIZE - 6)}px`;
      icon.style.top = `${Math.round(r.top + (r.height - SIZE) / 2)}px`;
    }
    const list = root.querySelector(".list");
    if (list) {
      list.style.left = `${Math.round(r.left)}px`;
      list.style.top = `${Math.round(r.bottom + 4)}px`;
      list.style.width = `${Math.max(260, Math.round(r.width))}px`;
    }
  }

  function showIcon(field) {
    ensureHost(field);
    if (anchor === field && root.querySelector(".icon")) return;
    clearUi();
    anchor = field;
    const icon = document.createElement("button");
    icon.className = "icon";
    icon.title = "Fill from SecretSpace";
    icon.setAttribute("aria-label", "Fill from SecretSpace");
    icon.addEventListener("mousedown", (e) => e.preventDefault());   // keep the field's focus
    let waiting = false;
    icon.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!e.isTrusted || waiting || !visible(anchor)) return;
      // A quick click, right after the icon came: it counts once the icon has
      // been there long enough.
      waiting = true;
      const end = now() + 1500;
      let why = sightOf(icon, e, ICON_MS, now());
      while ((why === "early" || why === "wait") && now() < end) {
        await new Promise((r) => setTimeout(r, 30));
        if (!icon.isConnected) return;
        why = sightOf(icon, null, ICON_MS, now());
      }
      waiting = false;
      if (why) refuse();
      else openList();
    });
    root.appendChild(icon);
    place();
    watch();
  }

  function listBox(title) {
    const old = root.querySelector(".list");
    if (old) old.remove();
    const list = document.createElement("div");
    list.className = "list";
    list.setAttribute("role", "listbox");
    const head = document.createElement("div");
    head.className = "head";
    head.textContent = title;
    list.appendChild(head);
    root.appendChild(list);
    listOpen = true;
    place();
    watch();
    return list;
  }

  function say(list, text) {
    const note = document.createElement("div");
    note.className = "note";
    note.setAttribute("role", "status");
    note.textContent = text;
    list.appendChild(note);
  }

  async function openList() {
    const field = anchor;
    const forCode = kind(field) === "otp";
    let list = listBox("SecretSpace");
    say(list, "Asking SecretSpace…");
    const reply = await api.runtime.sendMessage({ cmd: "list" });
    if (anchor !== field) return;
    list = listBox(reply && reply.site ? `SecretSpace — ${new URL(reply.site).host}` : "SecretSpace");
    if (!reply || !reply.ok) {
      say(list, (reply && reply.message) || "SecretSpace did not answer.");
      return;
    }
    const entries = reply.entries.filter((e) => !forCode || e.otp);
    if (!entries.length) {
      say(list, forCode ? "No login with a 2FA code for this site." : "No logins for this site.");
      return;
    }
    let first = null;
    let picked = false;
    for (const entry of entries) {
      const row = document.createElement("button");
      row.className = "row";
      row.setAttribute("role", "option");
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = entry.name || "(no name)";
      const sub = document.createElement("span");
      sub.className = "sub";
      sub.textContent = forCode ? "2FA code — asks your master password"
        : [entry.username, entry.vault].filter(Boolean).join(" · ");
      row.append(name, sub);
      row.addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        // A real click or Enter on a list the user has seen.
        if (!e.isTrusted || picked || !visible(field)) return;
        // It counts for what was in sight up to the click, not after it.
        picked = true;
        const at = now();
        let why = sightOf(row, e, LIST_MS, at);
        while (why === "wait" && now() - at < 1000) {
          await new Promise((r) => setTimeout(r, 30));
          if (!row.isConnected) return;
          why = sightOf(row, null, LIST_MS, at);
        }
        picked = false;
        if (why === "early" || why === "wait") list.querySelector(".head").textContent = "Too quick: look at the list, then pick again.";
        else if (why) refuse();
        else pick(field, entry, forCode);
      });
      // An Enter still held down from before the list came.
      row.addEventListener("keydown", (e) => { if (e.repeat) e.preventDefault(); });
      list.appendChild(row);
      first = first || row;
    }
    watch();
    if (first) first.focus();
  }

  async function pick(field, entry, forCode) {
    let list = listBox("SecretSpace");
    say(list, forCode ? "Enter your master password in SecretSpace…" : "Filling…");
    const reply = await api.runtime.sendMessage({ cmd: "fill", ref: entry.ref, otp: forCode });
    if (!reply || !reply.ok) {
      list = listBox("SecretSpace");
      say(list, (reply && reply.message) || "SecretSpace did not answer.");
      return;
    }
    if (forCode) setValue(field, reply.code);
    else fillLogin(field, reply.username, reply.password);
    hide();
  }

  // -------------------------------------------------------------------------
  // When to show it
  // -------------------------------------------------------------------------
  document.addEventListener("focusin", (e) => {
    const el = e.composedPath ? e.composedPath()[0] : e.target;
    if (el === host) return;
    if (kind(el) && visible(el)) showIcon(el);
    else if (!listOpen) hide();
  }, true);

  // As the mouse goes down, not only at the click after it.
  addEventListener("pointerdown", () => { if (observers.length) look(); }, true);
  document.addEventListener("pointerdown", (e) => {
    if (e.composedPath()[0] === host || e.target === host || e.target === anchor) return;
    if (listOpen) hide();
  }, true);

  // A click into a field that already had the focus (after a fill) shows it
  // again.
  document.addEventListener("click", (e) => {
    const el = e.composedPath ? e.composedPath()[0] : e.target;
    if (el !== host && el !== anchor && kind(el) && visible(el)) showIcon(el);
  }, true);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && anchor) hide();
  }, true);

  let pending = false;
  const replace = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; place(); });
  };
  addEventListener("scroll", replace, true);
  addEventListener("resize", replace, true);

  // -------------------------------------------------------------------------
  // A fill the toolbar button asked for (the top frame only)
  // -------------------------------------------------------------------------
  api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (sender.id !== api.runtime.id || !msg || msg.cmd !== "fill-in") return false;
    if (location.origin !== msg.origin || document.visibilityState !== "visible") {
      sendResponse({ error: "refused", message: "The page changed." });
      return false;
    }
    const inputs = Array.from(document.querySelectorAll("input")).filter(visible);
    const active = document.activeElement instanceof HTMLInputElement ? document.activeElement : null;
    let n = 0;
    if (msg.otp) {
      const field = active && kind(active) === "otp" ? active : inputs.find((i) => kind(i) === "otp");
      if (field) n = setValue(field, msg.code) ? 1 : 0;
    } else {
      const field = active && ["password", "username"].includes(kind(active)) ? active
        : inputs.find((i) => kind(i) === "password") || inputs.find((i) => kind(i) === "username");
      if (field) n = fillLogin(field, msg.username, msg.password);
    }
    sendResponse(n ? { ok: true, filled: n }
      : { error: "no_field", message: msg.otp ? "No 2FA field on this page." : "No login field on this page." });
    return false;
  });

  // -------------------------------------------------------------------------
  // Step 2: a login, or a new password, being sent. Only what the user sent
  // (a real submit, click or Enter), only visible fields. The background
  // keeps it in memory for a few minutes and offers to save it in the
  // extension's own window; nothing goes to the app before the user says so.
  // -------------------------------------------------------------------------
  // The submit, the click and the Enter of one sign-in come within moments
  // of each other: the last login sent is kept only that long (REPEAT_MS) to
  // send it once, then forgotten, and at once when the page is left.
  const REPEAT_MS = 5000;
  let lastSent = "";
  let lastSentAt = 0;
  let forgetTimer = 0;

  function forgetSent() {
    clearTimeout(forgetTimer);
    lastSent = "";
    lastSentAt = 0;
  }
  addEventListener("pagehide", forgetSent, true);

  function typeOf(i) {
    return (i.getAttribute("type") || "text").toLowerCase();
  }

  function scopeOf(el) {
    return el.form || el.closest("form") || el.getRootNode();
  }

  function passwordsIn(scope) {
    const list = scope instanceof HTMLFormElement ? Array.from(scope.elements)
      : Array.from(scope.querySelectorAll("input"));
    return list.filter((i) => i instanceof HTMLInputElement && typeOf(i) === "password" &&
      i.value && visible(i));
  }

  // A form that changes a password: the current one and a new one (twice).
  function changeOf(pws) {
    const ac = (i) => (i.getAttribute("autocomplete") || "").toLowerCase();
    let old = pws.find((i) => ac(i).includes("current-password"));
    let fresh = pws.filter((i) => ac(i).includes("new-password"));
    if (!old && !fresh.length) {
      if (pws.length === 3) [old, ...fresh] = pws;
      else if (pws.length === 2 && pws[0].value !== pws[1].value) [old, ...fresh] = pws;
      else fresh = pws.length === 2 ? pws : [];
    } else if (!fresh.length) {
      fresh = pws.filter((i) => i !== old);
    }
    if (!fresh.length || fresh.some((i) => i.value !== fresh[0].value)) return null;
    return { old: old ? old.value : "", fresh: fresh[0].value };
  }

  function sent(from) {
    const scope = scopeOf(from);
    const pws = passwordsIn(scope);
    if (!pws.length) return;
    let message;
    const anchor = pws[0];
    const userField = loginFields(anchor).username;
    const username = userField && visible(userField) ? userField.value.trim() : "";
    if (pws.length >= 2) {
      const change = changeOf(pws);
      if (!change) return;
      message = { cmd: "captured", change: !!change.old, username,
        password: change.fresh, old: change.old };
    } else {
      message = { cmd: "captured", change: false, username, password: anchor.value };
    }
    // The submit, the click and the Enter of one sign-in: once.
    const key = `${message.username}\n${message.password}`;
    if (key === lastSent && Date.now() - lastSentAt < REPEAT_MS) return;
    clearTimeout(forgetTimer);
    lastSent = key;
    lastSentAt = Date.now();
    forgetTimer = setTimeout(forgetSent, REPEAT_MS);
    api.runtime.sendMessage(message).catch(() => {});
  }

  function submitter(el) {
    if (!(el instanceof Element)) return null;
    const b = el.closest("button, input[type=submit], input[type=image]");
    if (!b) return null;
    const type = (b.getAttribute("type") || (b.tagName === "BUTTON" ? "submit" : "")).toLowerCase();
    return ["submit", "image"].includes(type) ? b : null;
  }

  document.addEventListener("submit", (e) => {
    if (e.isTrusted && e.target instanceof HTMLFormElement) sent(e.target);
  }, true);
  document.addEventListener("click", (e) => {
    if (!e.isTrusted) return;
    const b = submitter(e.composedPath()[0]);
    if (b && b !== host) sent(b);
  }, true);
  document.addEventListener("keydown", (e) => {
    if (!e.isTrusted || e.key !== "Enter") return;
    const el = e.composedPath()[0];
    if (el instanceof HTMLInputElement && el !== host && kind(el)) sent(el);
  }, true);
})();
