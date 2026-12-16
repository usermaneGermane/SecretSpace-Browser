// The store screenshots (store/screenshots.md), HEADLESS, in a throwaway
// profile: the same setup as run.mjs (Playwright's Chrome for Testing with
// dist/chromium loaded, the test SecretSpace of lab_door.py, here with its
// made-up --demo logins, and the app's real helper), with demo pages on
// bank.example and shop.example (mapped to a local server by
// --host-resolver-rules, so no port shows).
//
//   node tests/e2e/screenshots.mjs [output folder] --client <SecretSpace-Client-Windows>
//   npm run screenshots -- <output folder> --client <...>
//
// Output (default dist/screenshots): 1280x800 PNGs, the promo tile
// (440x280) and the 128x128 store icon. Everything in a picture is the real
// extension rendered for real: the icon's list in the page, and the toolbar
// window (popup.html, which a headless browser cannot open as a popup: it
// is opened in a tab, its target tab given to the background the way the
// toolbar button would, and its picture laid over the page's). Only the thin
// browser frame around the page is drawn here (a headless browser has
// none); its toolbar button is the extension's icon with the badge the
// extension really set (text and colour read from chrome.action).
//
// The SecretSpace app's own windows are not in any picture (screenshots 3,
// 5 and 6 of the list show one beside the browser): lab_door.py answers
// them by script, nothing opens on the screen.
//
// Windows: the helper is registered at
// HKCU\Software\Chromium\NativeMessagingHosts\<name> for the run; the key
// is read first and put back exactly as it was (checked at the end).
import { chromium } from "playwright-core";
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const HOST = "io.github.usermanegermane.secretspace";
const EXPECTED_ID = "jkeciohlhokpbbenpjfkdliecelbapfm";
const REG_KEY = `HKCU\\Software\\Chromium\\NativeMessagingHosts\\${HOST}`;
const REG_PARENT = "HKCU\\Software\\Chromium\\NativeMessagingHosts";

const argv = process.argv.slice(2);
const WITH_VALUE = ["--client", "--python"];
const opt = (name, dflt) => {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : dflt;
};
const positional = argv.filter((a, i) => !a.startsWith("--") && !WITH_VALUE.includes(argv[i - 1]));
const OUT = path.resolve(positional[0] || path.join(REPO, "dist", "screenshots"));
const CLIENT = path.resolve(opt("--client", path.join(REPO, "..", "SecretSpace-Client-Windows")));
const PYTHON = opt("--python", process.platform === "win32" ? "py" : "python3");
const PYARGS = process.platform === "win32" && PYTHON === "py" ? ["-3.13"] : [];

// 1280x800 pictures: a 1024x640 CSS-pixel layout at 1.25 device pixels
// per CSS pixel, so text is as large as on a 125 % display.
const SCALE = 1.25;
const W = 1024;
const H = 640;
const BAR = 44;                       // the drawn browser frame's toolbar
const PAGE = { width: W, height: H - BAR };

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
// The registry: read before, put back after, exactly
// ---------------------------------------------------------------------------
function reg(args) {
  try {
    return execFileSync("reg", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch (e) {
    return null;
  }
}
const regTree = () => reg(["query", REG_PARENT, "/s"]);
function regDefault() {
  const out = reg(["query", REG_KEY, "/ve"]);
  if (out === null) return null;
  const m = out.match(/\(Default\)\s+REG_SZ\s+(.*?)\r?$/m);
  return m ? m[1] : "";
}

// ---------------------------------------------------------------------------
// The demo pages: made-up sites, neutral styling, no real brand
// ---------------------------------------------------------------------------
const SITES = {
  "bank.example": { brand: "Example Bank", accent: "#1F4F8A", nav: ["Accounts", "Cards", "Loans", "Help"],
    lead: "Sign in to online banking." },
  "shop.example": { brand: "Example Shop", accent: "#2B6B5E", nav: ["New in", "Offers", "Orders", "Help"],
    lead: "Sign in to see your orders and saved items." },
  "mail.example": { brand: "Example Mail", accent: "#6A4C93", nav: ["Help"], lead: "Sign in to your mailbox." },
};

function demoPage(host, which) {
  const s = SITES[host] || SITES["bank.example"];
  const css = `
    * { box-sizing: border-box; }
    body { margin: 0; font: 15px/1.45 "Segoe UI", system-ui, sans-serif; background: #EEF1F5; color: #1D2433; }
    header { height: 60px; background: #fff; border-bottom: 1px solid #DDE2EA; display: flex;
      align-items: center; padding: 0 40px; gap: 28px; }
    .brand { font-weight: 700; font-size: 18px; color: ${s.accent}; letter-spacing: .2px; }
    nav { margin-left: auto; display: flex; gap: 26px; color: #5B6474; font-size: 14px; }
    main { display: flex; justify-content: center; padding-top: 48px; }
    .card { width: 400px; background: #fff; border: 1px solid #DDE2EA; border-radius: 12px;
      padding: 28px 32px 24px; box-shadow: 0 6px 24px rgba(20,30,50,.06); }
    h1 { font-size: 22px; margin: 0 0 4px; font-weight: 600; }
    .lead { color: #5B6474; margin: 0 0 8px; font-size: 14px; }
    label { display: block; font-size: 13px; font-weight: 600; margin: 16px 0 6px; color: #3A4252; }
    input { width: 100%; height: 42px; padding: 0 12px; font: inherit; border: 1px solid #C9D0DB;
      border-radius: 8px; background: #fff; color: #1D2433; }
    input:focus { outline: none; border-color: ${s.accent}; box-shadow: 0 0 0 3px ${s.accent}33; }
    button { margin-top: 22px; width: 100%; height: 44px; border: 0; border-radius: 8px;
      background: ${s.accent}; color: #fff; font: 600 15px "Segoe UI", system-ui, sans-serif; }
    .links { display: flex; justify-content: space-between; margin-top: 14px; font-size: 13px;
      color: ${s.accent}; }
    .keep { display: flex; align-items: center; gap: 8px; margin-top: 14px; font-size: 13px; color: #3A4252; }
    .keep i { width: 16px; height: 16px; border: 1px solid #C9D0DB; border-radius: 4px; }
    .verify .links { margin-top: 30px; }
    .done p { color: #3A4252; margin: 10px 0 0; }
    .tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 18px; }
    .tiles div { background: #F4F6F9; border-radius: 8px; padding: 12px; font-size: 13px; color: #5B6474; }
    .tiles b { display: block; color: #1D2433; font-size: 15px; }`;
  let body;
  if (which === "verify") {
    body = `<div class="card verify"><h1>Two-step verification</h1>
      <p class="lead">Enter the 6-digit code from your authenticator app.</p>
      <form onsubmit="return false"><label for="otp">Verification code</label>
      <input id="otp" name="otp" inputmode="numeric" autocomplete="one-time-code">
      <button type="submit">Verify</button></form>
      <div class="links"><span>Use another way</span><span></span></div></div>`;
  } else {
    body = `<div class="card" id="card"><h1>Sign in</h1><p class="lead">${s.lead}</p>
      <form id="login"><label for="username">Email or username</label>
      <input id="username" name="username" autocomplete="username">
      <label for="password">Password</label>
      <input id="password" name="password" type="password" autocomplete="current-password">
      <div class="keep"><i></i>Keep me signed in on this device</div>
      <button type="submit" id="signin">Sign in</button></form>
      <div class="links"><span>Forgot your password?</span><span>Create an account</span></div></div>
      <script>
        document.getElementById("login").addEventListener("submit", (e) => {
          e.preventDefault();
          const who = document.getElementById("username").value;
          setTimeout(() => {
            const card = document.getElementById("card");
            card.className = "card done";
            card.innerHTML = "<h1>Welcome back</h1><p></p><div class='tiles'><div><b>2</b>open orders</div>" +
              "<div><b>5</b>saved items</div><div><b>1</b>new message</div><div><b>0</b>returns</div></div>";
            card.querySelector("p").textContent = "Signed in as " + who + ".";
          }, 100);
        });
      </script>`;
  }
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
    <title>${which === "verify" ? "Verify" : "Sign in"} · ${s.brand}</title><style>${css}</style></head>
    <body><header><span class="brand">${s.brand}</span><nav>${s.nav.map((n) => `<span>${n}</span>`).join("")}</nav>
    </header><main>${body}</main></body></html>`;
}

// ---------------------------------------------------------------------------
// A picture: the page, the drawn frame, the real toolbar window over it
// ---------------------------------------------------------------------------
const dataUrl = (buf) => `data:image/png;base64,${buf.toString("base64")}`;
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function frameHtml({ page, popup, address, badge, toolbarIcon }) {
  const badgeHtml = badge && badge.text
    ? `<span class="badge" style="background:rgba(${badge.color.slice(0, 3).join(",")},1)">${esc(badge.text)}</span>`
    : "";
  const popupHtml = popup ? `<div class="popup"><img src="${dataUrl(popup)}" style="width:340px"></div>` : "";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: #1B1D22; }
    .bar { position: absolute; left: 0; top: 0; width: ${W}px; height: ${BAR}px; background: #1B1D22;
      border-bottom: 1px solid #2E323A; box-sizing: border-box; display: flex; align-items: center;
      font: 13px "Segoe UI", system-ui, sans-serif; color: #9AA0A6; }
    .nav { display: flex; gap: 4px; padding: 0 10px 0 12px; }
    .nav span { width: 28px; height: 28px; display: grid; place-items: center; font-size: 16px; }
    .address { flex: 1; height: 30px; border-radius: 15px; background: #2A2D34; color: #E8EAED;
      display: flex; align-items: center; padding: 0 16px; font-size: 13.5px; }
    .address .path { color: #9AA0A6; }
    .tool { position: relative; width: 32px; height: 32px; margin: 0 10px 0 10px; border-radius: 6px;
      display: grid; place-items: center; background: ${popup ? "#2E323A" : "transparent"}; }
    .tool img { width: 18px; height: 18px; }
    .badge { position: absolute; right: 1px; bottom: 2px; min-width: 13px; height: 13px; padding: 0 3px;
      box-sizing: border-box; border-radius: 4px; color: #fff; font: 700 10px/13px "Segoe UI", sans-serif;
      text-align: center; }
    .menu { width: 28px; height: 28px; display: grid; place-items: center; margin-right: 8px; font-size: 16px; }
    .page { position: absolute; left: 0; top: ${BAR}px; width: ${W}px; height: ${H - BAR}px; }
    .page img { width: ${W}px; height: ${H - BAR}px; display: block; }
    .popup { position: absolute; top: ${BAR + 2}px; right: 12px; border-radius: 8px; overflow: hidden;
      border: 1px solid #3A3E47; box-shadow: 0 10px 32px rgba(0,0,0,.45), 0 2px 8px rgba(0,0,0,.3); }
    .popup img { display: block; }
  </style></head><body>
    <div class="bar"><div class="nav"><span>&#8592;</span><span>&#8594;</span><span>&#8635;</span></div>
      <div class="address">${esc(address.host)}<span class="path">${esc(address.path || "")}</span></div>
      <div class="tool"><img src="${dataUrl(toolbarIcon)}">${badgeHtml}</div><div class="menu">&#8942;</div></div>
    <div class="page"><img src="${dataUrl(page)}"></div>
    ${popupHtml}
  </body></html>`;
}

// PNG: check it is RGB (no alpha) at the expected size, and mark it sRGB.
function pngInfo(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("not a PNG");
  const chunks = [];
  for (let at = 8; at < buf.length;) {
    const len = buf.readUInt32BE(at);
    chunks.push(buf.toString("latin1", at + 4, at + 8));
    at += 12 + len;
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colorType: buf[25], chunks };
}

function markSrgb(buf) {
  const info = pngInfo(buf);
  if (info.chunks.includes("sRGB") || info.chunks.includes("iCCP")) return buf;
  const type = Buffer.from("sRGB", "latin1");
  const data = Buffer.from([0]);                  // rendering intent: perceptual
  const len = Buffer.alloc(4);
  len.writeUInt32BE(1);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([type, data])) >>> 0);
  const ihdrEnd = 8 + 12 + buf.readUInt32BE(8);
  return Buffer.concat([buf.subarray(0, ihdrEnd), len, type, data, crc, buf.subarray(ihdrEnd)]);
}

const written = [];
function save(name, buf, width, height, { allowAlpha = false } = {}) {
  const info = pngInfo(buf);
  if (info.width !== width || info.height !== height) {
    throw new Error(`${name}: ${info.width}x${info.height}, not ${width}x${height}`);
  }
  if (!allowAlpha && info.colorType !== 2) throw new Error(`${name}: PNG colour type ${info.colorType}, not RGB`);
  const file = path.join(OUT, name);
  fs.writeFileSync(file, allowAlpha ? buf : markSrgb(buf));
  written.push(`${name}  ${info.width}x${info.height}`);
  console.log(`wrote ${file}  (${info.width}x${info.height})`);
}

// ---------------------------------------------------------------------------
async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ss-shots-"));
  const events = path.join(tmp, "events.jsonl");
  const control = path.join(tmp, "control.json");
  fs.writeFileSync(control, JSON.stringify({ password: "lab password, only for this test", pair_seconds: 6 }));

  let lab;
  let server;
  let context;
  let failed = null;
  const regBefore = process.platform === "win32" ? { tree: regTree(), value: regDefault() } : null;
  let registered = false;
  try {
    execFileSync(PYTHON, [...PYARGS, path.join(REPO, "build.py")], { stdio: "ignore" });
    const extension = path.join(REPO, "dist", "chromium");
    fs.mkdirSync(OUT, { recursive: true });

    // The test SecretSpace, with the demo logins.
    lab = spawn(PYTHON, [...PYARGS, path.join(HERE, "lab_door.py"), "--client",
      path.join(CLIENT, "sourceFiles"), "--data", tmp, "--events", events, "--control", control, "--demo"],
    { stdio: ["pipe", "pipe", "inherit"] });
    const ready = await new Promise((resolve, reject) => {
      const rl = readline.createInterface({ input: lab.stdout });
      rl.on("line", (line) => { try { resolve(JSON.parse(line)); } catch (e) { /* not yet */ } });
      lab.on("exit", (code) => reject(new Error(`lab_door exited (${code})`)));
      setTimeout(() => reject(new Error("lab_door did not start")), 60000);
    });
    if (!ready.ready) throw new Error("the test SecretSpace did not start");

    // The helper, for Chrome for Testing only.
    const profile = path.join(tmp, "profile");
    fs.mkdirSync(profile);
    if (process.platform === "win32") {
      execFileSync("reg", ["add", REG_KEY, "/ve", "/t", "REG_SZ", "/d", ready.manifest, "/f"], { stdio: "ignore" });
      registered = true;
    } else {
      const hosts = path.join(profile, "NativeMessagingHosts");
      fs.mkdirSync(hosts);
      fs.copyFileSync(ready.manifest, path.join(hosts, `${HOST}.json`));
    }

    // The demo sites: one local server, the site is the Host header.
    server = createServer((req, res) => {
      const host = String(req.headers.host || "").replace(/:\d+$/, "");
      const which = new URL(req.url, "http://x").pathname.replace(/^\//, "");
      if (!SITES[host] || !["", "verify"].includes(which)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(demoPage(host, which));
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;
    const rules = Object.keys(SITES).map((h) => `MAP ${h} 127.0.0.1:${port}`).join(",");

    context = await chromium.launchPersistentContext(profile, {
      executablePath: findChrome(),
      headless: true,
      viewport: PAGE,
      deviceScaleFactor: SCALE,
      colorScheme: "dark",            // the toolbar window's theme, one for the whole set
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
        `--host-resolver-rules=${rules}`, "--disable-features=HttpsUpgrades", "--hide-scrollbars",
        "--force-color-profile=srgb"],
    });
    let [worker] = context.serviceWorkers();
    worker = worker || await context.waitForEvent("serviceworker", { timeout: 20000 });
    const id = worker.url().split("/")[2];
    if (id !== EXPECTED_ID) throw new Error(`the extension's ID is ${id}, not the fixed one`);
    const POPUP = `chrome-extension://${id}/popup.html`;
    const toolbarIcon = fs.readFileSync(path.join(extension, "icons", "icon-32.png"));

    const page = context.pages()[0] || await context.newPage();
    const composer = await context.newPage();
    await composer.setViewportSize({ width: W, height: H });
    const shot = () => page.screenshot();

    // The toolbar window, as a tab: the background answers it for the tab
    // the toolbar button would have been pressed on (activeTab() of
    // background.js, which a popup opened by the button reaches as the
    // active tab of its window).
    async function toolbarWindow(target, ready) {
      const worker = context.serviceWorkers().find((w) => w.url().includes(id)) ||
        await context.waitForEvent("serviceworker", { timeout: 20000 });
      await worker.evaluate((url) => {
        globalThis.screenshotTarget = url;
        activeTab = async () => (await chrome.tabs.query({}))
          .find((t) => t.url && t.url.startsWith(globalThis.screenshotTarget));
      }, target);
      const pop = await context.newPage();
      await pop.goto(POPUP);
      await until("the toolbar window", () => ready(pop));
      await sleep(300);
      const picture = await pop.locator("body").screenshot();
      const text = await pop.textContent("#main");
      return { pop, picture, text };
    }
    async function badgeOf(target) {
      const worker = context.serviceWorkers().find((w) => w.url().includes(id));
      return worker.evaluate(async (url) => {
        const tab = (await chrome.tabs.query({})).find((t) => t.url && t.url.startsWith(url));
        return { text: await chrome.action.getBadgeText({ tabId: tab.id }),
          color: await chrome.action.getBadgeBackgroundColor({ tabId: tab.id }) };
      }, target);
    }
    async function compose(name, parts) {
      await composer.setContent(frameHtml(Object.assign({ toolbarIcon }, parts)));
      await composer.waitForFunction(() => Array.from(document.images).every((i) => i.complete && i.naturalWidth));
      await sleep(200);
      save(name, await composer.screenshot(), W * SCALE, H * SCALE);
    }
    async function clickIcon(selector) {
      const field = page.locator(selector);
      await field.click();
      const box = await field.boundingBox();
      await sleep(300);
      await page.mouse.click(box.x + box.width - 10 - 6, box.y + box.height / 2);
    }
    const listShown = () => page.evaluate(() => document.activeElement &&
      document.activeElement.tagName === "SECRETSPACE-FILL");

    // --- 6: pairing, the code the app's window also shows -----------------
    await page.goto("http://bank.example/");
    await sleep(1500);
    const bankPlain = await shot();
    {
      const pop = await context.newPage();
      await pop.goto(POPUP);
      await pop.getByRole("button", { name: "Pair" }).click({ timeout: 20000 });
      await pop.waitForSelector("#pair-code", { timeout: 20000 });
      await sleep(300);
      const picture = await pop.locator("body").screenshot();
      await compose("06-pairing.png", { page: bankPlain, popup: picture, address: { host: "bank.example" } });
      await until("paired", async () => !(await pop.$("#pair-code")), 30000);
      await pop.close();
    }

    // --- 1: the icon's list in the login field -------------------------------
    await page.bringToFront();
    await clickIcon("#username");
    await until("the list of logins", listShown);
    await sleep(500);
    await compose("01-field-list.png", { page: await shot(), address: { host: "bank.example" } });

    // --- 2: the toolbar window on the same page ------------------------------
    await page.goto("http://bank.example/");
    await sleep(1000);
    const bank2 = await shot();
    {
      const { pop, picture, text } = await toolbarWindow("http://bank.example/",
        async (p) => (await p.$$(".entry")).length >= 2);
      if (!/Logins for bank\.example/.test(text)) throw new Error(`toolbar window: ${text}`);
      await compose("02-toolbar-list.png", { page: bank2, popup: picture, address: { host: "bank.example" } });
      await pop.close();
    }

    // --- 3: a 2FA field ------------------------------------------------------
    await page.bringToFront();
    await page.goto("http://bank.example/verify");
    await sleep(1000);
    await clickIcon("#otp");
    await until("the 2FA list", listShown);
    await sleep(500);
    await compose("03-2fa-code.png", { page: await shot(), address: { host: "bank.example", path: "/verify" } });

    // --- 4: a new login, offered to save -------------------------------------
    async function signIn(user, pass) {
      await page.bringToFront();
      await page.goto("http://shop.example/");
      await sleep(800);
      await page.fill("#username", user);
      await page.fill("#password", pass);
      await page.click("#signin");
      await sleep(2500);
    }
    await signIn("alice.home@mail.example", "demo-new-7");
    {
      const badge = await badgeOf("http://shop.example/");
      if (badge.text !== "+") throw new Error(`save: badge ${JSON.stringify(badge)}`);
      const behind = await shot();
      const { pop, picture, text } = await toolbarWindow("http://shop.example/", (p) => p.$("#offer-yes"));
      if (!/Save this login for shop\.example\?/.test(text)) throw new Error(`save offer: ${text}`);
      await compose("04-save-offer.png", { page: behind, popup: picture, badge, address: { host: "shop.example" } });
      await pop.close();
    }

    // --- 7: a changed password, offered as an update -------------------------
    await signIn("alice@mail.example", "demo-shop-2");
    {
      const badge = await badgeOf("http://shop.example/");
      if (badge.text !== "↻") throw new Error(`update: badge ${JSON.stringify(badge)}`);
      const behind = await shot();
      const { pop, picture, text } = await toolbarWindow("http://shop.example/", (p) => p.$("#offer-yes"));
      if (!/Update the password of “Shop”\?/.test(text)) throw new Error(`update offer: ${text}`);
      await compose("07-update-offer.png", { page: behind, popup: picture, badge, address: { host: "shop.example" } });
      await pop.close();
    }

    // --- the small promo tile (440x280) and the store icon -------------------
    const icon128 = fs.readFileSync(path.join(REPO, "src", "icons", "icon-128.png"));
    await composer.setViewportSize({ width: 440 / SCALE, height: 280 / SCALE });
    await composer.setContent(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      html, body { margin: 0; width: ${440 / SCALE}px; height: ${280 / SCALE}px; overflow: hidden; }
      body { background: radial-gradient(circle at 24% 46%, #1B1E24 0, #0F1115 72%); color: #E8EAED;
        font-family: "Segoe UI", system-ui, sans-serif; display: flex; align-items: center; gap: 18px;
        padding: 0 22px; box-sizing: border-box; border-bottom: 3px solid #2EA86B; }
      .tile { width: 80px; height: 80px; flex: none; border-radius: 18px; overflow: hidden;
        border: 1px solid #2E323A; box-shadow: 0 6px 18px rgba(0,0,0,.45); }
      .tile img { width: 100%; height: 100%; display: block; }
      h1 { margin: 0; font-size: 29px; font-weight: 700; letter-spacing: .2px; }
      p { margin: 4px 0 0; font-size: 13px; color: #9AA0A6; white-space: nowrap; }
    </style></head><body><div class="tile"><img src="${dataUrl(icon128)}"></div><div><h1>SecretSpace</h1>
      <p>Autofill from the app on your PC</p></div></body></html>`);
    await composer.waitForFunction(() => Array.from(document.images).every((i) => i.complete && i.naturalWidth));
    await sleep(200);
    save("promo-440x280.png", await composer.screenshot(), 440, 280);
    save("store-icon-128.png", icon128, 128, 128, { allowAlpha: true });
  } catch (e) {
    failed = e;
  } finally {
    if (context) await context.close().catch(() => {});
    if (server) server.close();
    if (lab) {
      lab.stdin.end();
      await sleep(500);
      lab.kill();
    }
    if (registered) {
      // Exactly as it was: the value back, or the key (or its parent) gone.
      if (regBefore.value !== null) {
        execFileSync("reg", ["add", REG_KEY, "/ve", "/t", "REG_SZ", "/d", regBefore.value, "/f"], { stdio: "ignore" });
      } else {
        reg(["delete", regBefore.tree === null ? REG_PARENT : REG_KEY, "/f"]);
      }
    }
    if (regBefore) {
      const same = regTree() === regBefore.tree && regDefault() === regBefore.value;
      console.log(`${same ? "PASS" : "FAIL"}  the registry is as before (${REG_PARENT})`);
      if (!same && !failed) failed = new Error("the registry was not put back");
    }
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  }
  if (failed) {
    console.error(failed.stack || String(failed));
    process.exit(1);
  }
  console.log(`\n${written.length} files in ${OUT}:\n  ${written.join("\n  ")}`);
}

main();
