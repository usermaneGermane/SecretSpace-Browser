// The toolbar button's window (also opened by its keyboard shortcut): pair
// this browser, and fill the current tab from a list of its site's logins.
"use strict";

const api = globalThis.browser ?? globalThis.chrome;
const main = document.getElementById("main");
const footer = document.getElementById("footer");

function send(msg) {
  return api.runtime.sendMessage(msg);
}

function el(tag, props, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props || {});
  for (const child of children) node.append(child);
  return node;
}

function show(...nodes) {
  main.replaceChildren(...nodes);
}

function foot(...nodes) {
  footer.replaceChildren(...nodes);
}

async function start() {
  const state = await send({ cmd: "state" });
  if (state.pairing) return waitForPairing(state.code);
  if (!state.paired) return notPaired(state);
  if (state.error) {
    show(el("p", { className: "error", textContent: state.message || "SecretSpace did not answer." }));
    foot(unpairButton());
    return;
  }
  return listForTab();
}

function notPaired(state) {
  foot();
  if (!state.app) {
    show(el("p", { textContent: state.message || "Open SecretSpace and unlock it." }),
      el("p", { className: "muted", textContent: "Browser autofill must be on in SecretSpace: " +
        "Settings, Browser autofill." }),
      el("button", { className: "quiet", textContent: "Try again", onclick: start }));
    return;
  }
  show(el("p", { textContent: "Pair this browser with SecretSpace, once. SecretSpace then " +
    "fills the logins of the sites you visit when you click its icon." }),
    el("button", { className: "primary", textContent: "Pair", onclick: pair }));
}

async function pair() {
  const started = await send({ cmd: "pair-start" });
  if (!started.ok) {
    show(el("p", { className: "error", textContent: started.message || "SecretSpace did not answer." }));
    return;
  }
  return waitForPairing(started.code);
}

async function waitForPairing(code) {
  show(el("p", { textContent: "SecretSpace asks you to allow this browser. Allow it only if " +
    "SecretSpace shows this code:" }),
  el("div", { className: "code", id: "pair-code", textContent: code }),
  el("p", { className: "muted", textContent: "If SecretSpace is locked, unlock it first." }));
  foot();
  const done = await send({ cmd: "pair-wait" });
  if (done && done.paired) return listForTab();
  show(el("p", { className: "error", textContent: (done && done.message) || "Not paired." }),
    el("button", { className: "quiet", textContent: "Try again", onclick: start }));
}

function unpairButton() {
  return el("button", { className: "quiet danger", textContent: "Forget pairing",
    title: "This browser then has to be paired again.",
    onclick: async () => { await send({ cmd: "unpair" }); start(); } });
}

// Step 2: a login this tab sent, offered to save or update. Only here, in
// the extension's own window: nothing goes to the app before Save/Update.
async function offerBox() {
  const found = await send({ cmd: "offer" });
  if (!found || !found.offer) return null;
  const o = found.offer;
  const box = el("div", { className: "offer", id: "offer" });
  if (o.kind === "update") {
    box.append(el("p", { className: "title", textContent: o.entry
      ? `Update the password of “${o.entry}”?` : `Update a password for ${o.site}?` }));
  } else {
    box.append(el("p", { className: "title", textContent: `Save this login for ${o.site}?` }));
  }
  box.append(el("p", { className: "muted", textContent:
    `${o.username || "(no username)"} · password ••••••••` }));
  const yes = el("button", { className: "primary", id: "offer-yes",
    textContent: o.kind === "update" ? "Update" : "Save" });
  const no = el("button", { className: "quiet", id: "offer-no", textContent: "Not now" });
  yes.onclick = async () => {
    box.replaceChildren(el("p", { className: "muted",
      textContent: "Confirm it in SecretSpace…" }));
    const reply = await send({ cmd: "offer-accept", tabId: found.tabId });
    box.replaceChildren(el("p", { className: reply.ok ? "done" : "error", id: "offer-result",
      textContent: reply.ok ? (o.kind === "update" ? `Updated: ${reply.name}` : `Saved: ${reply.name}`)
        : (reply.message || "Not saved.") }));
  };
  no.onclick = async () => {
    await send({ cmd: "offer-dismiss", tabId: found.tabId });
    listForTab();
  };
  box.append(el("div", { className: "buttons" }, no, yes));
  return box;
}

async function listForTab() {
  show(el("p", { className: "muted", textContent: "Asking SecretSpace…" }));
  foot(unpairButton());
  const offer = await offerBox();
  if (offer) {
    show(offer);
    return;
  }
  const reply = await send({ cmd: "popup-list" });
  if (!reply.ok) {
    show(el("p", { className: reply.error === "no_page" ? "muted" : "error",
      textContent: reply.message || "SecretSpace did not answer." }));
    if (reply.error === "not_paired") start();
    return;
  }
  const site = new URL(reply.site).host;
  const title = el("p", { className: "muted", textContent: `Logins for ${site}` });
  if (!reply.entries.length) {
    show(title, el("p", { textContent: "SecretSpace has no login for this site." }));
    return;
  }
  const rows = reply.entries.map((entry) => {
    const fill = el("button", { className: "fill", title: "Fill the username and password" },
      el("span", { className: "name", textContent: entry.name || "(no name)" }),
      el("span", { className: "sub", textContent: [entry.username, entry.vault].filter(Boolean).join(" · ") }));
    fill.onclick = () => doFill(reply, entry, false);
    const row = el("div", { className: "entry" }, fill);
    if (entry.otp) {
      row.append(el("button", { className: "otp", textContent: "2FA",
        title: "Fill the 2FA code (SecretSpace asks your master password)",
        onclick: () => doFill(reply, entry, true) }));
    }
    return row;
  });
  show(title, ...rows);
}

async function doFill(listed, entry, otp) {
  show(el("p", { className: "muted", textContent: otp
    ? "Enter your master password in SecretSpace…" : "Filling…" }));
  const reply = await send({ cmd: "popup-fill", tabId: listed.tabId, url: listed.url, ref: entry.ref, otp });
  if (reply && reply.ok) {
    window.close();
    return;
  }
  show(el("p", { className: "error", textContent: (reply && reply.message) || "Not filled." }),
    el("button", { className: "quiet", textContent: "Back", onclick: listForTab }));
}

start().catch((e) => show(el("p", { className: "error", textContent: String(e && e.message || e) })));
