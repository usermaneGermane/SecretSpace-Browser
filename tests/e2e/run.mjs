// End-to-end test of browser autofill, HEADLESS, in a throwaway browser
// profile: Playwright's Chrome for Testing (branded Chrome and Edge 137+
// ignore --load-extension) with dist/chromium loaded, a test SecretSpace
// (lab_door.py: a TEST account in a temp folder, the app's real door and
// gate) and the app's real helper (secretspace-cli's browser host), local
// test pages on bank.localhost / evil.localhost.
//
//   node tests/e2e/run.mjs --client E:\CLAUDE\SecretSpace-Client-Windows
//
// The helper is registered for Chrome for Testing only (Windows:
// HKCU\Software\Chromium\NativeMessagingHosts\<name>, which this build
// reads (only Chromium builds do; branded Chrome reads Google\Chrome); Linux:
// the test profile's own NativeMessagingHosts folder) and removed again.
// Screenshots go to tests/e2e/out/.
import { chromium } from "playwright-core";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { createHmac, createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const OUT = path.join(HERE, "out");
const HOST = "io.github.usermanegermane.secretspace";
const EXPECTED_ID = "jkeciohlhokpbbenpjfkdliecelbapfm";
const REG_KEY = `HKCU\\Software\\Chromium\\NativeMessagingHosts\\${HOST}`;
const REG_PARENT = "HKCU\\Software\\Chromium\\NativeMessagingHosts";

const argv = process.argv.slice(2);
const opt = (name, dflt) => {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : dflt;
};
const CLIENT = path.resolve(opt("--client", path.join(REPO, "..", "SecretSpace-Client-Windows")));
const PYTHON = opt("--python", process.platform === "win32" ? "py" : "python3");
const PYARGS = process.platform === "win32" && PYTHON === "py" ? ["-3.13"] : [];

function findChrome() {
  if (process.env.SS_CHROME) return process.env.SS_CHROME;
  const base = process.platform === "win32"
    ? path.join(process.env.LOCALAPPDATA, "ms-playwright")
    : path.join(os.homedir(), ".cache", "ms-playwright");
  const dirs = fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse();
  for (const d of dirs) {
    const exe = process.platform === "win32"
      ? path.join(base, d, "chrome-win64", "chrome.exe")
      : path.join(base, d, "chrome-linux", "chrome");
    if (fs.existsSync(exe)) return exe;
  }
  throw new Error("No Playwright Chromium found: npx playwright install chromium");
}

// ---------------------------------------------------------------------------
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  -- " + detail : ""}`);
}

function totp(secret, at = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/=+$/, "")) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const out = [];
  for (const step of [0, -1]) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000) + step));
    const h = createHmac("sha1", key).update(counter).digest();
    const o = h[h.length - 1] & 15;
    out.push(String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0"));
  }
  return out;                                 // now, and the step before
}

// The list counts a click or Enter only once it was in sight for half a second.
const LOOK_MS = 700;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(what, test, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await test();
    if (v) return v;
    await sleep(150);
  }
  throw new Error(`timed out waiting for ${what}`);
}

// ---------------------------------------------------------------------------
async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ss-e2e-"));
  const events = path.join(tmp, "events.jsonl");
  const control = path.join(tmp, "control.json");
  fs.writeFileSync(control, JSON.stringify({ password: "lab password, only for this test" }));
  const readEvents = () => (fs.existsSync(events) ? fs.readFileSync(events, "utf8") : "")
    .split("\n").filter(Boolean).map((l) => JSON.parse(l));

  let lab;
  let server;
  let context;
  let registered = false;
  let createdParent = false;
  try {
    // The extension, built.
    execFileSync(PYTHON, [...PYARGS, path.join(REPO, "build.py")], { stdio: "ignore" });
    const extension = path.join(REPO, "dist", "chromium");

    // The test SecretSpace.
    lab = spawn(PYTHON, [...PYARGS, path.join(HERE, "lab_door.py"), "--client",
      path.join(CLIENT, "sourceFiles"), "--data", tmp, "--events", events, "--control", control],
    { stdio: ["pipe", "pipe", "inherit"] });
    const ready = await new Promise((resolve, reject) => {
      const rl = readline.createInterface({ input: lab.stdout });
      rl.on("line", (line) => { try { resolve(JSON.parse(line)); } catch (e) { /* not yet */ } });
      lab.on("exit", (code) => reject(new Error(`lab_door exited (${code})`)));
      setTimeout(() => reject(new Error("lab_door did not start")), 60000);
    });
    check("the test SecretSpace's door is open", ready.ready);

    // The helper, for Chrome for Testing only.
    const profile = path.join(tmp, "profile");
    fs.mkdirSync(profile);
    if (process.platform === "win32") {
      try {
        execFileSync("reg", ["query", REG_PARENT], { stdio: "ignore" });
      } catch (e) {
        createdParent = true;
      }
      execFileSync("reg", ["add", REG_KEY, "/ve", "/t", "REG_SZ", "/d", ready.manifest, "/f"],
        { stdio: "ignore" });
      registered = true;
    } else {
      const hosts = path.join(profile, "NativeMessagingHosts");
      fs.mkdirSync(hosts);
      fs.copyFileSync(ready.manifest, path.join(hosts, `${HOST}.json`));
    }

    // The test pages: one server, the site is the Host header.
    server = createServer((req, res) => {
      const name = new URL(req.url, "http://x").pathname.replace(/^\//, "") || "login.html";
      const file = path.join(HERE, "pages", path.basename(name));
      if (!fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(fs.readFileSync(file));
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;
    const site = (host, page) => `http://${host}:${port}/${page}`;

    context = await chromium.launchPersistentContext(profile, {
      executablePath: findChrome(),
      headless: true,
      viewport: { width: 1000, height: 760 },
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
        ...(process.env.SS_CHROME_LOG ? ["--enable-logging=stderr", "--vmodule=*native*=3"] : [])],
    });
    let [worker] = context.serviceWorkers();
    worker = worker || await context.waitForEvent("serviceworker", { timeout: 20000 });
    const id = worker.url().split("/")[2];
    check("the extension has its fixed ID (manifest key)", id === EXPECTED_ID, id);

    // --- pairing, from the toolbar window (opened as a page) ---------------
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await until("the popup", async () => !/Asking/.test(await popup.textContent("#main")));
    if (process.env.SS_DEBUG) {
      console.log("popup:", await popup.textContent("#main"));
      console.log("native:", await worker.evaluate(() => globalThis.lastNativeError));
    }
    await popup.getByRole("button", { name: "Pair" }).click({ timeout: 20000 });
    const shown = await (await popup.waitForSelector("#pair-code", { timeout: 20000 })).textContent();
    const asked = await until("the pairing window", () => readEvents().find((e) => e.ask === "pair"));
    check("pairing: the app's window and the extension show the same code",
      /^\d{4}$/.test(shown) && shown === asked.code, `extension ${shown}, app ${asked.code}`);
    check("pairing: the app sees which browser", asked.browser === "Chromium" || asked.browser === "Chrome",
      asked.browser);
    await until("paired", async () => /web pages|Logins for|no login/i.test(await popup.textContent("#main")));
    check("pairing: done", true);
    await popup.screenshot({ path: path.join(OUT, "popup-paired.png") });
    await popup.close();

    // --- no fill on load ---------------------------------------------------
    const page = await context.newPage();
    const fills = () => readEvents().filter((e) => e.log && /password|2FA code$/.test(e.log.what)).length;
    const before = fills();
    await page.goto(site("bank.localhost", "login.html"));
    await sleep(3000);
    const values = () => page.evaluate(() => ["username", "password", "trap"].map(
      (i) => document.getElementById(i).value));
    check("no fill when the page loads", JSON.stringify(await values()) === '["","",""]' &&
      fills() === before);
    await page.screenshot({ path: path.join(OUT, "bank-before.png") });

    // --- the icon fills the right site --------------------------------------
    async function clickIcon(where, selector) {
      const field = where.locator(selector);
      await field.click();
      const box = await field.boundingBox();
      await sleep(300);
      await page.mouse.click(box.x + box.width - 10 - 6, box.y + box.height / 2);
    }
    const listShown = (where) => where.evaluate(() => document.activeElement &&
      document.activeElement.tagName === "SECRETSPACE-FILL");
    await clickIcon(page, "#username");
    await until("the list of logins", () => listShown(page));
    await page.screenshot({ path: path.join(OUT, "bank-list.png") });
    await sleep(LOOK_MS);
    await page.keyboard.press("Enter");
    await until("the fill", async () => (await values())[1] !== "");
    const [user, pass, trap] = await values();
    check("the icon fills the right entry of the right site",
      user === "alice@bank" && pass === "bank-secret-1", `${user} / ${pass.length} chars`);
    check("an invisible field is never filled", trap === "");
    const log = readEvents().filter((e) => e.log).pop();
    check("the app logs the fill (site, entry, browser; no value)",
      log && log.log.site === `http://bank.localhost:${port}` && log.log.entry === "Bank" &&
      !JSON.stringify(log).includes("bank-secret-1"), JSON.stringify(log && log.log));
    await page.screenshot({ path: path.join(OUT, "bank-after.png") });

    // --- a different site gets nothing --------------------------------------
    const fillsBefore = fills();
    await page.goto(site("evil.localhost", "login.html"));
    await sleep(1500);
    await clickIcon(page, "#username");
    await sleep(4000);
    check("another site: no login offered", !(await listShown(page)));
    check("another site: nothing filled", JSON.stringify(await values()) === '["","",""]' &&
      fills() === fillsBefore);
    await page.screenshot({ path: path.join(OUT, "evil-nothing.png") });

    // --- another site's frame in the bank's page gets nothing ----------------
    await page.goto(site("bank.localhost", "frame.html?frame=evil.localhost"));
    const frame = await until("the frame", () => page.frames().find((f) => /evil\.localhost/.test(f.url()) &&
      f.url().endsWith("login.html")));
    await frame.waitForSelector("#username");
    await sleep(1000);
    await clickIcon(frame, "#username");
    await sleep(4000);
    const frameValues = await frame.evaluate(() => [document.getElementById("username").value,
      document.getElementById("password").value]);
    check("a cross-origin frame is matched by its own origin: nothing for evil.localhost",
      !(await listShown(frame)) && frameValues.join("") === "");
    await page.screenshot({ path: path.join(OUT, "frame-nothing.png") });

    // --- 2FA codes ask the master password every time -----------------------
    const passwordAsks = () => readEvents().filter((e) => e.ask === "password");
    const otpValue = () => page.evaluate(() => document.getElementById("otp").value);
    await page.goto(site("bank.localhost", "otp.html"));
    await sleep(1000);
    for (let i = 1; i <= 2; i++) {
      await page.evaluate(() => { document.getElementById("otp").value = ""; });
      await clickIcon(page, "#otp");
      await until("the 2FA list", () => listShown(page));
      await sleep(LOOK_MS);
      await page.keyboard.press("Enter");
      await until("the code", async () => (await otpValue()) !== "");
      const code = await otpValue();
      check(`2FA fill ${i}: the current code`, totp(ready.otp_secret).includes(code), code);
      check(`2FA fill ${i}: the master password was asked`, passwordAsks().length === i,
        `${passwordAsks().length} asks`);
    }
    await page.screenshot({ path: path.join(OUT, "otp-after.png") });
    fs.writeFileSync(control, JSON.stringify({ password: "not the password" }));
    await page.evaluate(() => { document.getElementById("otp").value = ""; });
    await clickIcon(page, "#otp");
    await until("the 2FA list", () => listShown(page));
    await sleep(LOOK_MS);
    await page.keyboard.press("Enter");
    await until("the third ask", () => passwordAsks().length === 3);
    await sleep(1500);
    check("2FA with a wrong master password: no code", (await otpValue()) === "" &&
      passwordAsks()[2].right === false);
    await page.screenshot({ path: path.join(OUT, "otp-refused.png") });

    // --- the toolbar window's fill (its handler, for the active tab) ---------
    fs.writeFileSync(control, JSON.stringify({ password: "lab password, only for this test" }));
    await page.goto(site("bank.localhost", "login.html"));
    // The toolbar window asks for the active tab of its window: only ours.
    for (const other of context.pages()) if (other !== page) await other.close();
    await page.bringToFront();
    await sleep(1000);
    if (process.env.SS_DEBUG) {
      console.log("tabs:", JSON.stringify(await worker.evaluate(async () =>
        (await chrome.tabs.query({})).map((t) => [t.id, t.active, t.windowId, t.url]))));
    }
    const viaPopup = await worker.evaluate(async () => {
      const sender = { id: chrome.runtime.id, url: chrome.runtime.getURL("popup.html") };
      const listed = await handle({ cmd: "popup-list" }, sender);
      if (!listed.ok || !listed.entries.length) return { listed };
      const bank = listed.entries.find((e) => e.name === "Bank");
      const filled = await handle({ cmd: "popup-fill", tabId: listed.tabId, url: listed.url,
        ref: bank.ref, otp: false }, sender);
      return { listed: listed.entries.map((e) => e.name), filled };
    });
    const [pu, pp] = await values();
    check("the toolbar window lists and fills the active tab",
      viaPopup.filled && viaPopup.filled.ok && pu === "alice@bank" && pp === "bank-secret-1",
      JSON.stringify(viaPopup.listed));
    await page.screenshot({ path: path.join(OUT, "popup-fill-after.png") });

    // === Step 2: save and update ==========================================
    const sha12 = (text) => createHash("sha256").update(text).digest("hex").slice(0, 12);
    const offerNow = () => worker.evaluate(async () => {
      const sender = { id: chrome.runtime.id, url: chrome.runtime.getURL("popup.html") };
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const found = await handle({ cmd: "offer" }, sender);
      return Object.assign({ badge: await chrome.action.getBadgeText({ tabId: tab.id }) }, found);
    });
    const writes = () => readEvents().filter((e) => e.wrote);
    async function signIn(user, pass, host = "bank.localhost", fill = true) {
      if (fill) {
        await page.goto(site(host, "login.html"));
        await page.fill("#username", user);
        await page.fill("#password", pass);
      }
      await page.click("#signin");
      await sleep(2500);
    }
    // The popup, in the same tab (its offer is the tab's): click its button.
    async function acceptInPopup(shot) {
      await page.goto(`chrome-extension://${id}/popup.html`);
      await page.waitForSelector("#offer-yes", { timeout: 15000 });
      await page.screenshot({ path: path.join(OUT, `${shot}-offer.png`) });
      await page.click("#offer-yes");
      const result = await (await page.waitForSelector("#offer-result", { timeout: 30000 })).textContent();
      await page.screenshot({ path: path.join(OUT, `${shot}-done.png`) });
      return result;
    }

    // The login just filled (by the toolbar window, above): nothing to offer.
    await signIn("", "", "bank.localhost", false);
    let offer = await offerNow();
    check("save: no offer for the login SecretSpace just filled", offer.offer === null && !offer.badge,
      JSON.stringify(offer));
    // Typed by hand, but exactly what the entry has: nothing to offer.
    await signIn("alice@bank", "bank-secret-1");
    offer = await offerNow();
    check("save: no offer for a login SecretSpace already has", offer.offer === null, JSON.stringify(offer));

    // A new login: offered to save, in the extension's own window.
    fs.writeFileSync(control, JSON.stringify({ password: "lab password, only for this test", save_vault: "Work" }));
    const writesBefore = writes().length;
    await signIn("newuser", "new-secret-9");
    offer = await offerNow();
    check("save: a new login is offered (badge + popup), without its password",
      offer.offer && offer.offer.kind === "save" && offer.badge === "+" &&
      !JSON.stringify(offer).includes("new-secret-9"), JSON.stringify(offer));
    check("save: nothing goes to the app before the click", writes().length === writesBefore &&
      !readEvents().some((e) => e.ask === "save"));
    const saved = await acceptInPopup("save");
    const saveAsk = readEvents().filter((e) => e.ask === "save").pop();
    check("save: the app's window offers only vaults it may change",
      saveAsk && JSON.stringify(saveAsk.vaults) === '["Personal","Work"]', JSON.stringify(saveAsk && saveAsk.vaults));
    let wrote = writes().pop();
    check("save: the entry is in the chosen vault, as typed",
      /Saved/.test(saved) && wrote && wrote.wrote === "Work" && wrote.entries.some(([n, u, url, h]) =>
        n === "bank.localhost" && u === "newuser" && url === `http://bank.localhost:${port}` &&
        h === sha12("new-secret-9")), `${saved} ${JSON.stringify(wrote)}`);
    check("save: the change log has the line, no value",
      wrote && wrote.change.action === "added" && wrote.change.by === "lab" &&
      !JSON.stringify(wrote).includes("new-secret-9"), JSON.stringify(wrote && wrote.change));
    check("save: the badge is gone", !(await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return chrome.action.getBadgeText({ tabId: tab.id });
    })));

    // The same username, another password: offered as an update of that entry.
    await signIn("alice@bank", "changed-pass-2");
    offer = await offerNow();
    check("update: a known username with a new password is offered as an update",
      offer.offer && offer.offer.kind === "update" && offer.offer.entry === "Bank", JSON.stringify(offer));
    await acceptInPopup("update");
    const upd = readEvents().filter((e) => e.ask === "update").pop();
    check("update: only this site's entries are offered, the right one picked",
      upd && upd.preferred === "Bank" && upd.entries.every(([n]) => /^(Bank|bank\.localhost)$/.test(n)) &&
      !upd.entries.some(([n]) => n === "Mail"), JSON.stringify(upd));
    wrote = writes().pop();
    check("update: the entry has the new password",
      wrote && wrote.wrote === "Personal" && wrote.entries.some(([n, u, , h]) =>
        n === "Bank" && u === "alice@bank" && h === sha12("changed-pass-2")) &&
      wrote.change.action === "edited" && JSON.stringify(wrote.change.fields) === '["password"]',
      JSON.stringify(wrote && wrote.change));

    // A password change form: the entry whose password was the current one.
    await page.goto(site("bank.localhost", "change.html"));
    await page.fill("#current", "new-secret-9");
    await page.fill("#new1", "newer-secret-10");
    await page.fill("#new2", "newer-secret-10");
    await page.click("#go");
    await sleep(2500);
    offer = await offerNow();
    check("update: a password change form is offered for the entry it changes",
      offer.offer && offer.offer.kind === "update" && offer.offer.entry === "bank.localhost",
      JSON.stringify(offer));
    await acceptInPopup("change");
    wrote = writes().pop();
    check("update: the changed password is stored",
      wrote && wrote.wrote === "Work" && wrote.entries.some(([n, u, , h]) =>
        u === "newuser" && h === sha12("newer-secret-10")), JSON.stringify(wrote && wrote.entries));

    // Another site's password change: never an update of the bank's entries.
    const updatesBefore = readEvents().filter((e) => e.ask === "update").length;
    await page.goto(site("evil.localhost", "change.html"));
    await page.fill("#current", "newer-secret-10");
    await page.fill("#new1", "stolen-1");
    await page.fill("#new2", "stolen-1");
    await page.click("#go");
    await sleep(2500);
    offer = await offerNow();
    check("another site: its password change is never an update of this site's entries",
      (!offer.offer || offer.offer.kind === "save") &&
      readEvents().filter((e) => e.ask === "update").length === updatesBefore, JSON.stringify(offer));
    await page.screenshot({ path: path.join(OUT, "evil-change.png") });
  } catch (e) {
    check("the run finished", false, e.stack || String(e));
  } finally {
    if (context) await context.close().catch(() => {});
    if (server) server.close();
    if (lab) {
      lab.stdin.end();
      await sleep(500);
      lab.kill();
    }
    if (registered) {
      try {
        execFileSync("reg", ["delete", createdParent ? REG_PARENT : REG_KEY, "/f"], { stdio: "ignore" });
      } catch (e) {
        check("the test registration was removed", false, String(e));
      }
    }
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  }
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main();
