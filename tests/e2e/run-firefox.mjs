// End-to-end test of browser autofill in FIREFOX, headless, in a throwaway
// profile: the installed Firefox (no other one can load an add-on and talk
// native messaging), driven over WebDriver BiDi by puppeteer-core; the
// extension (dist/firefox) installed as a temporary add-on; the same test
// SecretSpace (lab_door.py) and the app's real helper as run.mjs.
//
//   node tests/e2e/run-firefox.mjs --client E:\CLAUDE\SecretSpace-Client-Windows
//
// Windows: the helper is registered where Firefox looks for it,
// HKCU\Software\Mozilla\NativeMessagingHosts\<name> (what the installer
// writes). That key is read before the test and put back as it was after
// it. Linux: the test's own HOME, so ~/.mozilla/native-messaging-hosts is
// the test's. Screenshots go to tests/e2e/out/firefox-*.png.
import puppeteer from "puppeteer-core";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { createHmac, createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const OUT = path.join(HERE, "out");
const HOST = "io.github.usermanegermane.secretspace";
const GECKO_ID = "secretspace@usermanegermane.github.io";
const REG_PARENT = "HKCU\\Software\\Mozilla\\NativeMessagingHosts";
const REG_KEY = `${REG_PARENT}\\${HOST}`;

const argv = process.argv.slice(2);
const opt = (name, dflt) => {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : dflt;
};
const CLIENT = path.resolve(opt("--client", path.join(REPO, "..", "SecretSpace-Client-Windows")));
const PYTHON = opt("--python", process.platform === "win32" ? "py" : "python3");
const PYARGS = process.platform === "win32" && PYTHON === "py" ? ["-3.13"] : [];
const FIREFOX = opt("--firefox", process.env.SS_FIREFOX || (process.platform === "win32"
  ? "C:\\Program Files\\Mozilla Firefox\\firefox.exe" : "/usr/bin/firefox"));
const PASSWORD = "lab password, only for this test";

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
  return out;
}

// The list counts a click or Enter only once it was in sight for half a second.
const LOOK_MS = 700;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha12 = (text) => createHash("sha256").update(text).digest("hex").slice(0, 12);

async function until(what, test, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await test();
    if (v) return v;
    await sleep(150);
  }
  throw new Error(`timed out waiting for ${what}`);
}

// The registry key as it was, to put it back.
function regRead(key) {
  try {
    const out = execFileSync("reg", ["query", key, "/ve"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const m = out.match(/REG_SZ\s+(.*)/);
    return { exists: true, value: m ? m[1].trim() : "" };
  } catch (e) {
    return { exists: false, value: null };
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ss-e2e-ff-"));
  const events = path.join(tmp, "events.jsonl");
  const control = path.join(tmp, "control.json");
  fs.writeFileSync(control, JSON.stringify({ password: PASSWORD }));
  const readEvents = () => (fs.existsSync(events) ? fs.readFileSync(events, "utf8") : "")
    .split("\n").filter(Boolean).map((l) => JSON.parse(l));

  let lab;
  let server;
  let browser;
  let regBefore = null;
  let parentBefore = null;
  const env = Object.assign({}, process.env);
  try {
    execFileSync(PYTHON, [...PYARGS, path.join(REPO, "build.py")], { stdio: "ignore" });
    const extension = path.join(REPO, "dist", "firefox");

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

    // The helper, where Firefox looks.
    if (process.platform === "win32") {
      regBefore = regRead(REG_KEY);
      parentBefore = (() => {
        try { execFileSync("reg", ["query", REG_PARENT], { stdio: "ignore" }); return true; } catch (e) { return false; }
      })();
      console.log(`registry before: ${REG_KEY} ${regBefore.exists ? "= " + regBefore.value : "absent"}` +
        ` (parent ${parentBefore ? "present" : "absent"})`);
      execFileSync("reg", ["add", REG_KEY, "/ve", "/t", "REG_SZ", "/d", ready.firefox_manifest, "/f"],
        { stdio: "ignore" });
    } else {
      env.HOME = path.join(tmp, "home");
      const hosts = path.join(env.HOME, ".mozilla", "native-messaging-hosts");
      fs.mkdirSync(hosts, { recursive: true });
      fs.copyFileSync(ready.firefox_manifest, path.join(hosts, `${HOST}.json`));
    }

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

    // A temp profile; the add-on gets a known internal UUID and its host
    // permission ("all websites") from the start.
    // WebDriver may open the extension's own pages (the toolbar window) only
    // with system access, which Firefox takes from this variable.
    env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS = "1";
    const profile = path.join(tmp, "profile");
    fs.mkdirSync(profile);
    const uuid = randomUUID();
    browser = await puppeteer.launch({
      browser: "firefox",
      executablePath: FIREFOX,
      headless: true,
      userDataDir: profile,
      args: ["-no-remote"],
      env,
      extraPrefsFirefox: {
        "extensions.webextensions.uuids": JSON.stringify({ [GECKO_ID]: uuid }),
        "extensions.originControls.grantByDefault": true,
        "network.dns.localDomains": "bank.localhost,evil.localhost",
        "network.proxy.type": 0,
        "browser.shell.checkDefaultBrowser": false,
        "signon.rememberSignons": false,
      },
    });
    const installed = await browser.installExtension(extension);
    check("Firefox installs the add-on with its gecko id", (installed.id || installed) === GECKO_ID,
      String(installed.id || installed));
    const ext = `moz-extension://${uuid}`;
    // The extension's pages fire no load event WebDriver waits for: go, then
    // wait for what is needed.
    const openPopup = async () => {
      await page.goto(`${ext}/popup.html`, { waitUntil: [] , timeout: 10000 }).catch(() => {});
      await page.waitForSelector("#main", { timeout: 20000 });
    };
    const page = await browser.newPage();
    await page.setViewport({ width: 1000, height: 760 });

    // --- pairing, in the toolbar window (opened as a page) ----------------
    await openPopup();
    await until("the popup", async () => !/Asking/.test(await page.$eval("#main", (m) => m.textContent)), 30000);
    const first = await page.$eval("#main", (m) => m.textContent);
    if (!/Pair/.test(first)) throw new Error(`the popup says: ${first}`);
    const pairButton = await page.waitForSelector("button.primary");
    await pairButton.click();
    const shown = await (await page.waitForSelector("#pair-code", { timeout: 20000 }))
      .evaluate((n) => n.textContent);
    const asked = await until("the pairing window", () => readEvents().find((e) => e.ask === "pair"));
    check("pairing: the app's window and Firefox show the same code",
      /^\d{4}$/.test(shown) && shown === asked.code, `extension ${shown}, app ${asked.code}`);
    check("pairing: the app sees Firefox", asked.browser === "Firefox", asked.browser);
    await until("paired", async () => /web pages|Logins for|no login/i.test(
      await page.$eval("#main", (m) => m.textContent)), 20000);
    await page.screenshot({ path: path.join(OUT, "firefox-popup-paired.png") });

    // --- no fill on load, then the icon fills the right site --------------
    const values = () => page.evaluate(() => ["username", "password", "trap"].map(
      (i) => document.getElementById(i).value));
    const fills = () => readEvents().filter((e) => e.log && /password|2FA code$/.test(e.log.what)).length;
    const listShown = () => page.evaluate(() => !!document.activeElement &&
      document.activeElement.tagName === "SECRETSPACE-FILL");
    async function clickIcon(selector) {
      const field = await page.waitForSelector(selector);
      await field.click();
      const box = await field.boundingBox();
      await sleep(400);
      await page.mouse.click(box.x + box.width - 10 - 6, box.y + box.height / 2);
    }
    const before = fills();
    await page.goto(site("bank.localhost", "login.html"));
    await sleep(3000);
    check("no fill when the page loads", JSON.stringify(await values()) === '["","",""]' &&
      fills() === before);
    await page.screenshot({ path: path.join(OUT, "firefox-bank-before.png") });
    await clickIcon("#username");
    await until("the list of logins", listShown, 30000);
    await page.screenshot({ path: path.join(OUT, "firefox-bank-list.png") });
    await sleep(LOOK_MS);
    await page.keyboard.press("Enter");
    await until("the fill", async () => (await values())[1] !== "", 20000);
    const [user, pass, trap] = await values();
    check("the icon fills the right entry of the right site",
      user === "alice@bank" && pass === "bank-secret-1", `${user} / ${pass.length} chars`);
    check("an invisible field is never filled", trap === "");
    const log = readEvents().filter((e) => e.log).pop();
    check("the app logs the fill as Firefox's (no value)", log && log.log.browser === "Firefox" &&
      log.log.entry === "Bank" && !JSON.stringify(log).includes("bank-secret-1"), JSON.stringify(log && log.log));
    await page.screenshot({ path: path.join(OUT, "firefox-bank-after.png") });

    // --- another site gets nothing -----------------------------------------
    const fillsBefore = fills();
    await page.goto(site("evil.localhost", "login.html"));
    await sleep(1500);
    await clickIcon("#username");
    await sleep(4000);
    check("another site: no login offered", !(await listShown()));
    check("another site: nothing filled", JSON.stringify(await values()) === '["","",""]' &&
      fills() === fillsBefore);
    await page.screenshot({ path: path.join(OUT, "firefox-evil-nothing.png") });

    // --- 2FA: the master password every time --------------------------------
    const passwordAsks = () => readEvents().filter((e) => e.ask === "password");
    const otpValue = () => page.evaluate(() => document.getElementById("otp").value);
    await page.goto(site("bank.localhost", "otp.html"));
    await sleep(1000);
    for (let i = 1; i <= 2; i++) {
      await page.evaluate(() => { document.getElementById("otp").value = ""; });
      await clickIcon("#otp");
      await until("the 2FA list", listShown, 30000);
      await sleep(LOOK_MS);
      await page.keyboard.press("Enter");
      await until("the code", async () => (await otpValue()) !== "", 30000);
      const code = await otpValue();
      check(`2FA fill ${i}: the current code`, totp(ready.otp_secret).includes(code), code);
      check(`2FA fill ${i}: the master password was asked`, passwordAsks().length === i,
        `${passwordAsks().length} asks`);
    }
    fs.writeFileSync(control, JSON.stringify({ password: "not the password" }));
    await page.evaluate(() => { document.getElementById("otp").value = ""; });
    await clickIcon("#otp");
    await until("the 2FA list", listShown, 30000);
    await sleep(LOOK_MS);
    await page.keyboard.press("Enter");
    await until("the third ask", () => passwordAsks().length === 3, 30000);
    await sleep(1500);
    check("2FA with a wrong master password: no code", (await otpValue()) === "" &&
      passwordAsks()[2].right === false);
    await page.screenshot({ path: path.join(OUT, "firefox-otp-refused.png") });

    // --- save: offered in the extension's window, saved into the chosen vault
    fs.writeFileSync(control, JSON.stringify({ password: PASSWORD, save_vault: "Work" }));
    const writes = () => readEvents().filter((e) => e.wrote);
    await page.goto(site("bank.localhost", "login.html"));
    await (await page.waitForSelector("#username")).type("ffuser");
    await (await page.waitForSelector("#password")).type("ff-secret-7");
    const writesBefore = writes().length;
    await (await page.waitForSelector("#signin")).click();
    await sleep(3000);
    check("save: nothing goes to the app before the click", writes().length === writesBefore &&
      !readEvents().some((e) => e.ask === "save"));
    // The toolbar window, in the same tab: its offer is the tab's.
    await openPopup();
    const yes = await page.waitForSelector("#offer-yes", { timeout: 20000 });
    const offerText = await page.$eval("#offer", (o) => o.textContent);
    check("save: Firefox offers to save the new login, without its password",
      /Save this login for bank\.localhost/.test(offerText) && /ffuser/.test(offerText) &&
      !offerText.includes("ff-secret-7"), offerText);
    await page.screenshot({ path: path.join(OUT, "firefox-save-offer.png") });
    await yes.click();
    const result = await (await page.waitForSelector("#offer-result", { timeout: 30000 }))
      .evaluate((n) => n.textContent);
    const saveAsk = readEvents().filter((e) => e.ask === "save").pop();
    const wrote = writes().pop();
    check("save: the app's window asked, with the vaults it may change",
      saveAsk && saveAsk.browser === "Firefox" && JSON.stringify(saveAsk.vaults) === '["Personal","Work"]',
      JSON.stringify(saveAsk && saveAsk.vaults));
    check("save: the entry is in the chosen vault, as typed",
      /Saved/.test(result) && wrote && wrote.wrote === "Work" && wrote.entries.some(([n, u, url, h]) =>
        n === "bank.localhost" && u === "ffuser" && url === `http://bank.localhost:${port}` &&
        h === sha12("ff-secret-7")), `${result} ${JSON.stringify(wrote && wrote.entries)}`);
    check("save: the change log has the line, no value",
      wrote && wrote.change.action === "added" && !JSON.stringify(wrote).includes("ff-secret-7"));
    await page.screenshot({ path: path.join(OUT, "firefox-save-done.png") });
  } catch (e) {
    check("the run finished", false, e.stack || String(e));
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) server.close();
    if (lab) {
      lab.stdin.end();
      await sleep(500);
      lab.kill();
    }
    if (process.platform === "win32" && regBefore) {
      try {
        if (regBefore.exists) {
          execFileSync("reg", ["add", REG_KEY, "/ve", "/t", "REG_SZ", "/d", regBefore.value, "/f"],
            { stdio: "ignore" });
        } else {
          execFileSync("reg", ["delete", parentBefore ? REG_KEY : REG_PARENT, "/f"], { stdio: "ignore" });
        }
      } catch (e) {
        check("the registry was put back", false, String(e));
      }
      const after = regRead(REG_KEY);
      check("the registry key is as it was before",
        after.exists === regBefore.exists && after.value === regBefore.value,
        after.exists ? `= ${after.value}` : "absent");
    }
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  }
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main();
