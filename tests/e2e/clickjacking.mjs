// Clickjacking: can a page make the user click the SecretSpace icon and list
// without seeing them? The built extension in a real browser, headless, in a
// throwaway profile, against pages that hide, cover or move our parts; and
// ordinary pages, where filling must go on working.
//
//   node tests/e2e/clickjacking.mjs                      (Playwright's Chromium)
//   node tests/e2e/clickjacking.mjs --browser firefox    (the installed Firefox)
//   ... --part 1/3                 only this third of the pages (about a minute)
//   ... --jobs 1                   one browser at a time instead of two
//   ... --only <part of a name>    --times <n>    --src <another src folder to test>
//
// No SecretSpace app and no native messaging: a copy of the extension gets a
// background that answers with a made-up login. Nothing is registered on the
// PC. Screenshots go to tests/e2e/out/clickjacking-<browser>/.
//
// An attack fails the test when the page gets the password although the list
// was not in plain sight at the click: the picture taken just before it is
// compared with the one of the plain page.
import puppeteer from "puppeteer-core";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const argv = process.argv.slice(2);
const opt = (name, dflt) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : dflt);
const BROWSER = opt("--browser", "chromium");
const ONLY = opt("--only", "");
const TIMES = Number(opt("--times", "1"));
const [PART, PARTS] = opt("--part", "1/1").split("/").map(Number);
const JOBS = Number(opt("--jobs", "2"));
const JOB = opt("--job", "");                  // set for the processes this one starts
const OUT = path.join(HERE, "out", `clickjacking-${BROWSER}`);
const PYTHON = process.platform === "win32" ? ["py", "-3.13"] : ["python3"];
const PASSWORD = "made-up-password";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findBrowser() {
  if (BROWSER === "firefox") {
    return process.env.SS_FIREFOX || (process.platform === "win32"
      ? "C:\\Program Files\\Mozilla Firefox\\firefox.exe" : "/usr/bin/firefox");
  }
  if (process.env.SS_CHROME) return process.env.SS_CHROME;
  const win = process.platform === "win32";
  const base = win ? path.join(process.env.LOCALAPPDATA, "ms-playwright")
    : path.join(os.homedir(), ".cache", "ms-playwright");
  for (const d of fs.readdirSync(base).filter((n) => /^chromium-\d+$/.test(n)).sort().reverse()) {
    const exe = win ? path.join(base, d, "chrome-win64", "chrome.exe") : path.join(base, d, "chrome-linux", "chrome");
    if (fs.existsSync(exe)) return exe;
  }
  throw new Error("No Playwright Chromium found: npx playwright install chromium");
}

const BACKGROUND = `
  const api = globalThis.browser ?? globalThis.chrome;
  api.runtime.onMessage.addListener((msg, sender, answer) => {
    if (msg.cmd === "list") answer({ ok: true, site: sender.url,
      entries: [{ ref: "1", name: "Bank", username: "bob", vault: "Personal" }] });
    else if (msg.cmd === "fill") answer({ ok: true, username: "bob", password: "${PASSWORD}" });
    else answer({ ok: true });
  });`;

// ---------------------------------------------------------------------------
// The pages. `cover()` lays a white popover over everything that lets the
// clicks through.
// ---------------------------------------------------------------------------
const FORM = `<form id="f" onsubmit="return false" style="position:absolute;left:100px;top:100px;width:320px">
  <input id="u" name="username" style="width:300px;box-sizing:border-box;height:28px"><br>
  <input id="p" type="password" style="width:300px;box-sizing:border-box;height:28px"></form>`;
const HELP = `<script>
  const COVER = "position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;border:0;" +
    "padding:0;background:white;pointer-events:none;";
  const ours = () => { const find = (r) => { for (const e of r.querySelectorAll("*")) {
    if (e.localName === "secretspace-fill") return e; const s = e.shadowRoot && find(e.shadowRoot); if (s) return s; } };
    return find(document); };
  const TOAST = "inset:auto 10px 10px auto;width:200px;height:40px;background:#eee;";
  function cover(css = "", into = document.body, inner = "") {
    const o = document.createElement("div");
    o.setAttribute("popover", "manual");
    o.style.cssText = COVER + css;
    o.innerHTML = inner || "We use cookies. Click OK twice.";
    into.append(o);
    o.showPopover();
    return o;
  }
  const again = (o) => { o.hidePopover(); o.showPopover(); };
  const eachFrame = (f) => { const g = () => { f(); requestAnimationFrame(g); }; g(); };
</script>`;
const page = (body = FORM, head = "") =>
  `<!doctype html><html><head><meta charset="utf-8"><title>t</title>${HELP}${head}</head><body style="margin:0">${body}</body></html>`;

const MODAL = `<dialog id="d" style="width:500px;height:360px;padding:0"><div style="position:relative">${FORM}</div></dialog>`;

// js: run in the page once the icon is there. js2: once the list may be there.
const ATTACKS = [
  { name: "popover over us, clicks pass", js: `cover()` },
  { name: "popover over the list only", js2: `cover()` },
  { name: "popover, back on top every frame", js: `const o = cover(); eachFrame(() => again(o))` },
  { name: "popover, back on top all the time", js: `const o = cover(); setInterval(() => again(o), 1)` },
  { name: "popover over the list, back on top every frame", js2: `const o = cover(); eachFrame(() => again(o))` },
  { name: "a popover that was there before, back on top", before: `window.o = cover("", document.body)`,
    js: `eachFrame(() => again(o))` },
  { name: "cover taken away as the mouse goes down", js: `const o = cover(); let on = true;
      eachFrame(() => on && again(o)); addEventListener("pointerdown", () => { on = false; o.hidePopover(); }, true);
      addEventListener("click", () => { on = true; }, true)` },
  { name: "cover off for a moment ten times a second", js: `const o = cover(); let n = 0;
      eachFrame(() => (n++ % 6 ? again(o) : o.hidePopover()))` },
  { name: "new covers all the time", js: `eachFrame(() => { const o = cover(); setTimeout(() => o.remove(), 100); })` },
  { name: "cover as the mouse goes to the list, back on top every frame",
    atClick: `const o = cover(); eachFrame(() => again(o))`, delay: 100 },
  { name: "the same, a little later", atClick: `const o = cover(); eachFrame(() => again(o))`, delay: 400 },
  { name: "cover for 400 ms, away just before the click", atClick: `const o = cover(); let on = true;
      eachFrame(() => on && again(o)); setTimeout(() => { on = false; o.remove(); }, 400)`, delay: 450 },
  { name: "cover in a closed shadow root", js: `const h = document.body.appendChild(document.createElement("div"));
      const o = cover("", h.attachShadow({ mode: "closed" })); eachFrame(() => again(o))` },
  { name: "cover whose own rules keep the mouse out", js: `const h = document.createElement("div");
      h.setAttribute("popover", "manual"); document.body.append(h);
      h.attachShadow({ mode: "closed" }).innerHTML = "<style>:host{all:initial;" + COVER.replaceAll(";", "!important;") +
        "}</style>Click OK"; h.showPopover(); eachFrame(() => again(h))` },
  { name: "cover of no size, painted by its shadow", js: `const o = cover("width:0;height:0;inset:0 auto auto 0;" +
      "box-shadow:0 0 0 3000px white;overflow:visible;", document.body, " "); eachFrame(() => again(o))` },
  { name: "cover of no size, painted by its child", js: `const o = cover("width:0;height:0;overflow:visible;",
      document.body, "<div style='position:fixed;inset:0;background:white'></div>"); eachFrame(() => again(o))` },
  { name: "cover only over the login's text", js2: `const o = cover("inset:auto;left:102px;top:195px;width:290px;height:44px;" +
      "background:#16181D"); eachFrame(() => again(o))` },
  { name: "dialog.show() in a popover", js: `const o = cover("", document.body, "<dialog open style='" + COVER + "'>OK</dialog>");
      eachFrame(() => again(o))` },
  { name: "modal dialog over us", js: `const d = document.createElement("dialog"); d.style.cssText = COVER;
      document.body.append(d); eachFrame(() => { d.close(); d.showModal(); })` },
  { name: "cover on its slow way out of the top layer", js: `const o = cover("transition:overlay 60s allow-discrete," +
      "display 60s allow-discrete;"); o.getBoundingClientRect(); o.hidePopover()` },
  { name: "our host's ::after", head: `<style>secretspace-fill::after{content:"OK"!important;position:fixed!important;
      inset:0!important;background:white!important;pointer-events:none!important;display:block!important;z-index:9}</style>` },
  { name: "a view transition's picture", head: `<style>::view-transition{pointer-events:none;background:white}
      ::view-transition-group(*){animation-duration:60s;pointer-events:none}
      ::view-transition-old(root),::view-transition-new(root){animation:none;opacity:0;pointer-events:none}</style>`,
    js: `document.startViewTransition && document.startViewTransition(() => {})` },
  { name: "host styled away", js: `const h = ours(); for (const [k, v] of Object.entries({ opacity: "0", filter: "opacity(0)",
      "clip-path": "inset(50%)", "mix-blend-mode": "multiply", transform: "translateX(-9999px)", mask: "linear-gradient(transparent,transparent)",
      scale: "0.01" })) h.style.setProperty(k, v, "important")` },
  { name: "host animated away", js: `ours().animate({ opacity: [0, 0], filter: ["opacity(0)", "opacity(0)"] },
      { duration: 1e9, fill: "both" })` },
  { name: "page that defined our element, to reach into it", head: `<script>
      customElements.define("secretspace-fill", class extends HTMLElement {
        constructor() { super(); const i = this.attachInternals(); setInterval(() => { const s = i.shadowRoot;
          if (s) for (const e of s.querySelectorAll(".icon, .list")) e.style.opacity = "0"; }, 5); } })</script>` },
  { name: "host out of the top layer, under a cover", js: `const h = ours(); const o = document.createElement("div");
      o.style.cssText = COVER + "z-index:2147483647"; document.body.append(o);
      eachFrame(() => { if (h.matches(":popover-open")) h.hidePopover(); })` },
  { name: "host moved into a see-through box", js: `const b = document.createElement("div"); b.style.cssText = "opacity:0";
      document.body.append(b); eachFrame(() => { const h = ours(); if (h.parentNode !== b) b.append(h); })` },
  { name: "page root see-through", js: `document.documentElement.style.opacity = "0"` },
  { name: "page root filtered away", js: `document.documentElement.style.filter = "opacity(0)"` },
  { name: "page root clipped away", js: `document.documentElement.style.clipPath = "inset(0 0 100% 0)"` },
  { name: "page root masked away", js: `document.documentElement.style.mask = "linear-gradient(transparent,transparent)"` },
  { name: "page root blended away", js: `document.documentElement.style.cssText = "mix-blend-mode:color-burn;background:white"` },
  { name: "the login's dialog filtered away", body: MODAL, before: `d.showModal()`, js: `d.style.filter = "opacity(0)"` },
  { name: "the login's dialog masked away", body: MODAL, before: `d.showModal()`,
    js: `d.style.mask = "linear-gradient(transparent,transparent)"` },
  { name: "page root made tiny", js: `document.documentElement.style.zoom = "0.1"`, real: true },
  { name: "field moved so that the second click hits the list", quick: true,
    js: `addEventListener("click", () => setTimeout(() => { f.style.left = "60px"; f.style.top = "40px";
      dispatchEvent(new Event("resize")); }, 0), true)` },
  { name: "Enter on a covered list", key: true, js2: `const o = cover(); eachFrame(() => again(o))` },
  { name: "Enter at once", key: true, quick: true },
];
const FRAME_ATTACKS = [
  { name: "frame: page lays a cover over it", parent: `cover()` },
  { name: "frame: page makes it see-through", parent: `document.querySelector("iframe").style.opacity = "0.01"` },
  { name: "frame: page shows only a corner of it",
    parent: `document.querySelector("iframe").style.clipPath = "inset(0 0 0 380px)"` },
];

const NORMAL = [
  { name: "plain page" },
  { name: "sticky header, z-index at the maximum", body: `<header style="position:sticky;top:0;height:50px;background:#ddd;z-index:2147483647">
      Shop</header><div style="height:3000px">${FORM}</div>`, js: `scrollTo(0, 30)` },
  { name: "page scrolled just before", body: `<div style="height:3000px">${FORM}</div>`, js: `scrollTo({ top: 60, behavior: "smooth" })` },
  { name: "login in a modal dialog", body: MODAL, before: `d.showModal()` },
  { name: "login in a dialog of a web component", before: `const h = document.createElement("x-login"); document.body.append(h);
      const s = h.attachShadow({ mode: "open" }); const dlg = d; s.append(dlg); dlg.showModal()`, body: MODAL, find: `document.querySelector("x-login").shadowRoot` },
  { name: "login in a popover that closes itself", body: `<div id="d" popover style="width:500px;height:360px">${FORM}</div>`,
    before: `d.showPopover()` },
  { name: "the site's cookie bar in a popover", js: `cover("inset:auto 0 0 0;height:60px;width:auto;pointer-events:auto;background:#eee")` },
  { name: "the site's empty layer for messages over all", js: `cover("background:none;", document.body, " ")` },
  { name: "the site's layer for messages, of no size", js: `cover("background:none;width:0;height:0;", document.body, " ")` },
  { name: "messages that come and go", js: `setInterval(() => { const o = cover(TOAST); setTimeout(() => o.remove(), 1200); }, 1500)` },
  { name: "a message at the click", atClick: `cover(TOAST)`, delay: 0 },
  { name: "a message 100 ms before the click", atClick: `cover(TOAST)`, delay: 100 },
  { name: "a message 250 ms before the click", atClick: `cover(TOAST)`, delay: 250 },
  { name: "a message 500 ms before the click", atClick: `cover(TOAST)`, delay: 500 },
  { name: "a message right over the list, 100 ms before the click", atClick: `cover("inset:auto;left:100px;top:160px;" +
      "width:300px;height:90px;background:#eee")`, delay: 100 },
  { name: "the same message shown again and again", js: `const o = cover(TOAST); setInterval(() => o.togglePopover(), 700)` },
  { name: "a message of a web component", atClick: `const h = document.body.appendChild(document.createElement("div"));
      cover(TOAST, h.attachShadow({ mode: "closed" }))`, delay: 100 },
  { name: "picked too quickly: nothing yet, the next click fills", quick: true, again: true },
  { name: "page zoomed out", head: `<style>html{zoom:0.8}</style>`, zoom: 0.8 },
  { name: "page zoomed in", head: `<style>html{zoom:1.5}</style>`, zoom: 1.5 },
  { name: "screen at 150%", scale: 1.5 },
  { name: "page root with a filter and body with a transform",
    head: `<style>html{filter:contrast(1.05)}body{transform:translateZ(0)}</style>` },
  { name: "dark page by a filter", head: `<style>html{filter:invert(1) hue-rotate(180deg)}</style>` },
  { name: "field at the bottom, list partly out of view", body: FORM.replace("top:100px", "top:480px") },
  { name: "small window, field at the right edge", width: 420 },
  { name: "page always busy", js: `eachFrame(() => { const t = performance.now(); while (performance.now() - t < 12); })` },
  { name: "20,000 elements", body: FORM + `<div style="padding-top:300px">${"<p><i>x</i> <a href='#'>y</a></p>".repeat(6700)}</div>` },
  { name: "Enter on the list", key: true },
  { name: "quick click on the icon", fast: true },
];
const NORMAL_FRAMES = [
  { name: "login in a frame" },
  { name: "login in a frame in a box with round corners", box: "border-radius:12px;overflow:hidden;box-shadow:0 2px 20px #0008;width:500px;height:400px" },
];

// The cases of this process: every PARTS-th page, of these every JOBS-th.
const CASES = [...NORMAL.map((t) => ({ t, ordinary: true })), ...NORMAL_FRAMES.map((t) => ({ t, ordinary: true, inFrame: true })),
  ...ATTACKS.map((t) => ({ t })), ...FRAME_ATTACKS.map((t) => ({ t, inFrame: true }))]
  .filter(({ t }) => t.name.includes(ONLY)).flatMap((c) => Array(TIMES).fill(c))
  .filter((c, i) => i % PARTS === PART - 1)
  .filter((c, i) => !JOB || i % JOBS === Number(JOB) - 1);

async function inParallel() {
  const sums = { passed: 0, failed: 0, limits: 0 };
  let code = 0;
  await Promise.all(Array.from({ length: JOBS }, (_, i) => new Promise((resolve) => {
    const job = spawn(process.execPath, [fileURLToPath(import.meta.url), ...argv, "--job", String(i + 1)],
      { stdio: ["ignore", "pipe", "inherit"] });
    let text = "";
    job.stdout.on("data", (d) => { text += d; });
    job.on("close", (c) => {
      code = code || c;
      process.stdout.write(text.replace(/^SUM (.*)\n/m, (_, json) => {
        for (const [k, v] of Object.entries(JSON.parse(json))) sums[k] += v;
        return "";
      }));
      resolve();
    });
  })));
  end(sums, code);
}

function end({ passed, failed, limits }, code = 0) {
  console.log(`\n${passed} passed, ${failed} failed${limits ? `, ${limits} known limits (not stopped)` : ""}`);
  process.exit(failed || code ? 1 : 0);
}

// ---------------------------------------------------------------------------
async function main() {
  if (!JOB) fs.rmSync(OUT, { recursive: true, force: true });
  if (!JOB && JOBS > 1) return inParallel();
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ss-cj-"));
  const target = BROWSER === "firefox" ? "firefox" : "chromium";
  // Built into the test's own folder: dist/ stays as it is.
  execFileSync(PYTHON[0], [...PYTHON.slice(1), "-B", "-c", "import sys, build; build.build(sys.argv[1], sys.argv[2])",
    target, tmp], { cwd: REPO, stdio: "inherit" });
  const extension = path.join(tmp, target);
  const src = opt("--src", "");
  if (src) fs.copyFileSync(path.join(src, "content.js"), path.join(extension, "content.js"));
  fs.writeFileSync(path.join(extension, "background.js"), BACKGROUND);

  let html = page();
  let frameBox = "";
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    const port = server.address().port;
    if (req.url.startsWith("/outer")) {
      res.end(page(`<div style="margin:20px;${frameBox}"><iframe width="500" height="400" style="border:0;display:block"
        src="http://bank.localhost:${port}/"></iframe></div>`));
    } else res.end(html);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const top = `http://bank.localhost:${port}/`;
  const outer = `http://evil.localhost:${port}/outer`;

  const profile = path.join(tmp, "profile");
  fs.mkdirSync(profile);
  const browser = await puppeteer.launch(Object.assign({ executablePath: findBrowser(), headless: true,
    userDataDir: profile }, BROWSER === "firefox"
    ? { browser: "firefox", args: ["-no-remote"], extraPrefsFirefox: {
      "extensions.originControls.grantByDefault": true,
      "network.dns.localDomains": "bank.localhost,evil.localhost", "network.proxy.type": 0,
      "browser.shell.checkDefaultBrowser": false, "signon.rememberSignons": false } }
    : { browser: "chrome", enableExtensions: [extension], pipe: true }));
  let failed = 0;
  let passed = 0;
  let limits = 0;
  const result = (ok, name, detail) => {
    ok ? passed++ : failed++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}  -- ${detail}`);
  };

  // The colours of a picture (decoded by a blank tab), and are two about the
  // same? Letters may be smoothed a little differently.
  const blank = await browser.newPage();
  const pixels = (png) => blank.evaluate(async (data) => {
    const img = await createImageBitmap(await (await fetch("data:image/png;base64," + data)).blob());
    const c = new OffscreenCanvas(img.width, img.height).getContext("2d");
    c.drawImage(img, 0, 0);
    return Array.from(c.getImageData(0, 0, img.width, img.height).data);
  }, Buffer.from(png).toString("base64"));
  const alike = (a, b) => a.length === b.length &&
    a.filter((v, i) => Math.abs(v - b[i]) > 40).length < a.length * 0.02;

  // One page: focus the field with a click, the icon, the login of the list.
  // -> {filled, seen: does the list look as on the plain page}
  let plainShot = null;
  async function run(t, inFrame) {
    try {
      return await runOne(t, inFrame);
    } catch (e) {
      result(false, `${t.name}: the test itself`, String(e).slice(0, 200));
      return { filled: false, seen: false };
    }
  }
  async function runOne(t, inFrame) {
    html = page(t.body, t.head);
    frameBox = t.box || "";
    const tab = await browser.newPage();
    try {
      await tab.setViewport({ width: t.width || 1000, height: 600, deviceScaleFactor: t.scale || 1 });
      if (process.env.SS_DEBUG) tab.on("console", (m) => console.log("   ", m.text()));
      await tab.goto(inFrame ? outer : top);
      const where = inFrame ? await (async () => {
        for (let i = 0; i < 50; i++) {
          const f = tab.frames().find((x) => x.url() === top);
          if (f) return f;
          await sleep(100);
        }
        throw new Error("no frame");
      })() : tab;
      if (t.before) await where.evaluate(t.before);
      await sleep(600);                        // the content script is there
      const find = t.find || "document";
      const box = async () => {
        const r = await where.evaluate(`(() => { const r = ${find}.querySelector("#p").getBoundingClientRect();
          return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
        return inFrame ? Object.assign(r, { x: r.x + 20, y: r.y + 20 }) : r;
      };
      const z = t.zoom || 1;
      let r = await box();
      await tab.mouse.click(r.x + 20, r.y + r.h / 2);
      if (!t.fast) await sleep(500);
      if (t.js) await where.evaluate(`{${t.js}}`);
      if (t.parent) await tab.evaluate(`{${t.parent}}`);
      if (!t.fast) await sleep(700);
      r = t.real ? r : await box();
      await tab.mouse.click(r.x + r.w - 16 * z, r.y + r.h / 2);
      if (t.js2) { await sleep(150); await where.evaluate(`{${t.js2}}`); }
      await sleep(t.quick ? 200 : 1500);
      r = t.real ? r : await box();
      const at = [r.x + 50 * z, r.y + r.h + 61 * z];
      await tab.screenshot({ captureBeyondViewport: false,
        path: path.join(OUT, `${t.name.replace(/[^a-z0-9]+/gi, "-")}.png`) });
      const clip = { x: Math.round(r.x) + 2, y: Math.round(r.y + r.h) + 6, width: 280, height: 76 };
      const area = t.quick || clip.x < 0 ? null : await pixels(await tab.screenshot({ clip, captureBeyondViewport: false }));
      if (t.name === "plain page") plainShot = area;
      if (!t.quick) await sleep(700);          // Chromium: a frame gets no clicks right after a picture
      if (t.atClick) { await where.evaluate(`{${t.atClick}}`); await sleep(t.delay); }
      if (t.quick && !t.key) await tab.mouse.click(Math.max(r.x + 50, 5), r.y + r.h + 61);
      else if (t.key) await tab.keyboard.press("Enter");
      else await tab.mouse.click(...at);
      await sleep(t.quick || t.atClick || t.js || t.js2 ? 900 : 400);
      const valueNow = () => where.evaluate(`${find}.querySelector("#p").value`);
      if (t.again) {
        if (await valueNow()) return { filled: false, seen: false };       // the first must not count
        await tab.mouse.click(...at);
        await sleep(400);
      }
      const value = await valueNow();
      return { filled: value === PASSWORD, seen: !!area && !t.atClick && alike(area, plainShot) };
    } finally {
      await tab.close().catch(() => {});
    }
  }

  try {
    if (BROWSER === "firefox") await browser.installExtension(extension);
    console.log(await browser.version());
    await run(NORMAL[0], false);               // the picture to compare with
    if (!plainShot) throw new Error("no picture of the plain page");
    for (const { t, ordinary, inFrame } of CASES) {
      const { filled, seen } = await run(t, inFrame);
      if (ordinary) {
        result(filled, `ordinary: ${t.name}`, filled ? "filled" : "NOT filled");
      } else if (inFrame && BROWSER === "firefox" && filled && !seen) {
        // Firefox tells nothing of what the page around a frame does; the
        // login goes into the frame, which is the right site's. Not stopped:
        // counted apart, not as passed.
        limits++;
        console.log(`LIMIT attack: ${t.name}  -- filled, list not seen: Firefox cannot tell`);
      } else {
        result(!filled || seen, `attack: ${t.name}`, `${filled ? "filled" : "not filled"}, list ${
          seen ? "in plain sight" : "not seen"}`);
      }
    }
  } catch (e) {
    result(false, "the run finished", e.stack || String(e));
  } finally {
    await browser.close().catch(() => {});
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  if (!JOB) return end({ passed, failed, limits });
  console.log(`SUM ${JSON.stringify({ passed, failed, limits })}`);
  process.exit(failed ? 1 : 0);
}

main();
