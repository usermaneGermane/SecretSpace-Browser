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

  const STYLE = `
    :host { all: initial !important; }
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

  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement("secretspace-fill");
    host.setAttribute("popover", "manual");
    host.style.cssText = "all: initial !important; position: fixed !important; inset: 0 auto auto 0 !important;" +
      "width: 0 !important; height: 0 !important; margin: 0 !important; padding: 0 !important;" +
      "border: 0 !important; background: transparent !important; overflow: visible !important;" +
      "opacity: 1 !important; visibility: visible !important; display: block !important;" +
      "z-index: 2147483647 !important; pointer-events: auto !important;";
    root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = STYLE;
    root.appendChild(style);
    document.documentElement.appendChild(host);
    try { host.showPopover(); } catch (e) { /* no top layer: still fixed, on top */ }
  }

  function clearUi() {
    if (!root) return;
    for (const el of Array.from(root.querySelectorAll(".icon, .list"))) el.remove();
    listOpen = false;
  }

  function hide() {
    clearUi();
    anchor = null;
  }

  // Our own element, as the user sees it: not hidden, not covered, not
  // made see-through by the page (clickjacking).
  function oursIsSeen(el, event) {
    if (!host || !host.isConnected || !el.isConnected) return false;
    const hs = getComputedStyle(host);
    if (parseFloat(hs.opacity) < 1 || hs.visibility !== "visible" || hs.display === "none") return false;
    if (host.checkVisibility && !host.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const top = document.elementFromPoint(event.clientX, event.clientY);
    return top === host;
  }

  function place() {
    if (!anchor || !root) return;
    if (!visible(anchor)) return hide();
    const r = anchor.getBoundingClientRect();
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
    ensureHost();
    if (anchor === field && root.querySelector(".icon")) return;
    clearUi();
    anchor = field;
    const icon = document.createElement("button");
    icon.className = "icon";
    icon.title = "Fill from SecretSpace";
    icon.setAttribute("aria-label", "Fill from SecretSpace");
    icon.addEventListener("mousedown", (e) => e.preventDefault());   // keep the field's focus
    icon.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!e.isTrusted || !oursIsSeen(icon, e) || !visible(anchor)) return;
      openList();
    });
    root.appendChild(icon);
    place();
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
    return list;
  }

  function say(list, text) {
    const note = document.createElement("div");
    note.className = "note";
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
      row.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        // A real click or Enter on a list the user can see.
        if (!e.isTrusted || !visible(field)) return;
        if (e.detail > 0 && !oursIsSeen(row, e)) return;
        pick(field, entry, forCode);
      });
      list.appendChild(row);
      first = first || row;
    }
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

  // Step 2 (save and update) will watch for a login form being submitted
  // here and tell the background, which asks in its own popup.
})();
