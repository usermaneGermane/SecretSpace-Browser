# SecretSpace for browsers

[![Latest release](https://img.shields.io/github/v/release/usermaneGermane/SecretSpace-Browser?label=release)](https://github.com/usermaneGermane/SecretSpace-Browser/releases/latest)
[![Licence](https://img.shields.io/github/license/usermaneGermane/SecretSpace-Browser?label=licence)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/usermaneGermane/SecretSpace-Browser/ci.yml?branch=main&label=CI)](https://github.com/usermaneGermane/SecretSpace-Browser/actions/workflows/ci.yml)
![Platform: Chrome | Edge | Brave | Firefox](https://img.shields.io/badge/platform-Chrome%20%7C%20Edge%20%7C%20Brave%20%7C%20Firefox-blue)

**SecretSpace is an open-source password manager, and this is its browser
extension for Chrome, Edge, Brave and Firefox.** It fills your logins from
the SecretSpace app on the same PC: no browser login, no account and no
server in between, and passwords never leave the PC. The app keeps your
vaults encrypted on your devices, with post-quantum protection for the vault
keys, and syncs only through a server you run yourself, if you want one.

| | |
|---|---|
| ![The SecretSpace list in a login field on a demo page](docs/images/field-list.png) | ![The toolbar window lists this site's logins](docs/images/toolbar-list.png) |

*Made-up logins on demo pages.*

**Install:**

- **Firefox (142 or newer):** [add it from Firefox Add-ons](https://addons.mozilla.org/firefox/addon/secretspace/).
- **Chrome, Brave:** [add it from the Chrome Web Store](https://chromewebstore.google.com/detail/secretspace/nmgbfjeaalhmapaagdhcfhjodihjmohh).
- **Edge:** [add it from Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/eccjkmopnhafabfccclmionmdfmaelec).

It needs SecretSpace for Windows or Linux on the same PC: 5.3.4 or newer for
the Edge version, 5.3.3 or newer for the Chrome Web Store version, 5.2.0 or
newer for Firefox. To load it by hand instead, see
[Build and load by hand](#build-and-load-by-hand).

| SecretSpace app | Repository | How you get it |
|---|---|---|
| Windows | [SecretSpace-Client-Windows](https://github.com/usermaneGermane/SecretSpace-Client-Windows) | installer from Releases |
| Linux | [SecretSpace-Client-Linux](https://github.com/usermaneGermane/SecretSpace-Client-Linux) | apt, or a .deb from Releases |
| Android | [SecretSpace-Android](https://github.com/usermaneGermane/SecretSpace-Android) | APK from Releases |
| iPhone | [SecretSpace-iOS](https://github.com/usermaneGermane/SecretSpace-iOS) | work in progress: build it yourself |
| **Browser extension (Chrome, Edge, Brave, Firefox)** | **SecretSpace-Browser** (this one) | fills from the Windows or Linux app |
| Sync server for Windows | [SecretSpace-Server-Windows](https://github.com/usermaneGermane/SecretSpace-Server-Windows) | installer from Releases (optional) |
| Sync server for Linux | [SecretSpace-Server-Linux](https://github.com/usermaneGermane/SecretSpace-Server-Linux) | apt, or a .deb from Releases (optional) |

## SecretSpace and other password managers

A rough guide to a few facts side by side (December 2026). They
change, so check each project's own website before you choose.

| | SecretSpace | Bitwarden | KeePassXC | 1Password |
|---|---|---|---|---|
| Open source | yes (GPL-3.0) | yes (GPL-3.0 and AGPL-3.0; some parts under its own licence) | yes (GPL) | no |
| Sync between devices | optional, through a server you run yourself | Bitwarden's cloud, or a server you host yourself | no server: you sync the database file yourself | 1Password's cloud |
| Online account needed | no: the account lives on your device | yes | no | yes |
| Platforms | Windows, Linux, Android, iPhone (in progress), browser extension | Windows, macOS, Linux, Android, iOS, browser extensions, web | Windows, macOS, Linux, browser extension; phones through other KeePass apps | Windows, macOS, Linux, Android, iOS, browser extensions, web |
| Price | free | free plan and paid plans | free | paid subscription |

**Help and contributing:** [questions and ideas (Discussions)](https://github.com/usermaneGermane/SecretSpace-Browser/discussions) · [reporting a security problem](SECURITY.md) · [contributing](CONTRIBUTING.md) · [what changed in each version](CHANGELOG.md).

## In more detail

The SecretSpace extension for **Chrome, Edge, Brave and Firefox**: it fills
your logins from the SecretSpace desktop app on the same PC. No account in
the browser, no server in between: the extension talks only to the running
app, through the browser's *native messaging*, and passwords never leave the
PC.

Status: it fills, saves and updates logins with the desktop apps 5.2.0 or
newer, and is in the Firefox, Chrome and Edge stores
([Stores](#stores)). The design and the owner's decisions:
`DESIGN-BROWSER.md` beside the SecretSpace projects.

## How it fits together

```
page -- content.js (the icon, the list, the fill)
     -- background.js (service worker / Firefox event page; sealing.js, expiry.js)
     -- native messaging: 4-byte length + JSON on stdio
     -- secretspace-cli, started by the browser as host
        io.github.usermanegermane.secretspace (browser_host.py in the app)
     -- the app's browser door: a local pipe with a random name and key
     -- the running SecretSpace app (browser_access.py): unlock, decide, fill
```

- **IDs.** Chromium: `jkeciohlhokpbbenpjfkdliecelbapfm`, fixed by the public
  key in `manifest.chromium.json` (`key`); the private key is kept outside
  this repository by the maintainer. Firefox: `secretspace@usermanegermane.github.io`.
  The app's host manifests allow exactly these (`allowed_origins`,
  `allowed_extensions`). The stores may give other IDs: those are added to
  the app's `CHROMIUM_IDS` then.
- **Pairing.** Each browser profile makes an X25519 key pair (the private key
  cannot be exported; it stays in the profile's IndexedDB, on disk, with the
  pairing: its id, the shared key, also not exportable, the counter, the
  app's public key, the browser's name and the pairing time; nothing else is
  stored on disk). *Pair* in the
  toolbar window sends the public key; the app shows "*<browser> wants to
  fill from SecretSpace*" and a four-digit code, the extension shows the same
  code (both from SHA-256 of the two public keys). Only *Allow* in the app
  pairs it.
- **Sealed.** After that every question is sealed with AES-GCM under a key
  both ends derive (X25519, HKDF-SHA256), with a counter that only goes up
  and the time, against replay; the answer is sealed for that question only.
  The helper and the pipe see no password.
- **Questions.** `list` (names and usernames for the frame's site, no
  secrets), `fill` (one entry's username and password, for that site),
  `fill_otp` (one entry's 2FA code: the app asks the master password every
  time), `status`; for saving: `known` (the site's entries, each with a
  one-time HMAC check of its password, never the password; nothing when the
  app is locked), `save` and `update` (the app's own window confirms).

## The rules it keeps

- Never fills when a page loads, never without the user's click: the
  SecretSpace icon in a login field and an entry of its list, or the toolbar
  window (Alt+Shift+L) and an entry there. Fields that are hidden, see-through
  or off screen are never filled.
- The site is what the browser says (`sender.url` of the frame, the tab's
  URL), never what the page says; that full address (path and query too)
  goes to the local app, which matches it (the Android app's
  rules, `site_match.py`): the same host or one a subdomain of the other,
  `www.` ignored; `http://` pages only for `http://` entries; a frame of
  another site by its own address.
- The icon and its list live in a closed shadow root in the top layer. A
  click, or Enter, counts only if it is a real one (`isTrusted`) on a part
  that was in plain sight, in the same place, before it: the icon for 0.2
  seconds, a login of the list for half a second.
- **Clickjacking.** A page can lay something of its own over the list that
  lets clicks through. So the extension keeps itself last in the browser's top
  layer and, while the icon or list is shown, checks at irregular times that
  nothing is over it. Chrome, Edge and Brave report that themselves, for the
  page around a frame too (`IntersectionObserver` with `trackVisibility`). In
  Firefox the extension looks up every open popover, modal dialog and
  full-screen element, also in closed shadow trees, and proves by hit tests
  that it is under the list. A site's own message (a toast) that comes at
  that moment does not get in the way: the list goes over it, and the click
  counts once it is proven to stay there. A pick that comes too soon fills
  nothing; the list says "pick again", and the next click fills. If in doubt
  nothing is filled, and a note says so and points to the toolbar button,
  whose window a page cannot reach.
  Limits: in Firefox a page around a frame can cover or fade that frame
  unnoticed (the login still goes only to the frame's own site); and no check
  stops a page from talking the user into picking a login they can see.
- **Save and update.** When the user sends a login form (a real submit,
  click or Enter; visible fields only), the content script hands the
  username and password, or the current and new password of a change form,
  to the background with the frame's address as the browser gives it (the
  content script keeps them 5 seconds, to send one sign-in once). The
  background keeps them in `storage.session` (memory only, not readable by
  content scripts) for at most 5 minutes: each item carries the time it was
  made, expired ones are deleted on every event the background gets and
  when it starts, and an alarm (`alarms`) wakes the sleeping worker or
  event page when the next one runs out (`expiry.js`); the check of the
  last fill (`filled:<tab>`) the same way. It decides with `known` (asked
  for every sign-in form sent, with the page's address; nothing when the
  app is locked): nothing
  when it is the login SecretSpace just filled or one it already has; an
  update when the username (or, on a change form, the current password)
  belongs to one of the site's entries; else a save. It shows a badge on the
  toolbar button; the offer is in the extension's own window ("Save this
  login for …?" / "Update the password of …?"), never in the page. Nothing
  goes to the app before Save or Update there, and the app then shows its
  own window (vault, name, username; which entry), unlocking first if it
  must. Only vaults the user may change, only entries of the same site.
- **Limit:** no wall against malware that already runs as the user.

## Build and load by hand

```
python build.py              # dist/chromium, dist/firefox, dist/chromium-store
python build.py --zip        # and a zip of each, SecretSpace-Browser-<version>-<target>.zip
```

The zips are reproducible: the same source gives the same bytes (fixed file
time and mode, files in a fixed order), so a zip can be checked against a
build from the tag.

`dist/chromium-store` (zip: `SecretSpace-Browser-<version>-chromium-store.zip`)
is for the stores only: see [Stores](#stores).

- **Chrome, Edge, Brave:** `chrome://extensions` (`edge://extensions`,
  `brave://extensions`) → *Developer mode* → *Load unpacked* → `dist/chromium`.
- **Firefox (142 or newer):** `about:debugging` → *This Firefox* → *Load
  Temporary Add-on* → `dist/firefox/manifest.json` (it is gone when Firefox
  closes). Then, in the add-on's permissions, allow it on all websites.
- **The app:** SecretSpace 5.2.0 (desktop): *Settings → Browser autofill →
  Configure…* → turn on → *Connect browsers*. Restart the browser, press the
  SecretSpace toolbar button → *Pair*, allow it in the app.

## Stores

Status: **in [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/secretspace/)**,
the [Chrome Web Store](https://chromewebstore.google.com/detail/secretspace/nmgbfjeaalhmapaagdhcfhjodihjmohh)
(also for Brave) and [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/eccjkmopnhafabfccclmionmdfmaelec)
since December 2026. A store can be a version behind while it reviews a new
one. Privacy policy (linked from the stores):
[PRIVACY.md](PRIVACY.md).

- **Chrome Web Store, Edge Add-ons:** `SecretSpace-Browser-<version>-chromium-store.zip`,
  the chromium build without `key` (the Chrome Web Store refuses a `key` on
  the first upload). Each store gives the extension its own ID, so the
  desktop app must accept those IDs before the store versions can work.
- **Firefox Add-ons (AMO):** the same ID as today. The workflow
  *Sign for Firefox* (`.github/workflows/sign-firefox.yml`) signs
  `dist/firefox` with `web-ext sign`: by hand (channel `unlisted` or
  `listed`), and unlisted for each published release, whose signed `.xpi`
  it attaches. It needs the secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET`;
  without them it does nothing.
- The listing texts, permission justifications and reviewer notes are in
  [store/listing.md](store/listing.md) (AMO's listing metadata in
  `store/amo-metadata.json`); the screenshots to make in
  [store/screenshots.md](store/screenshots.md).

## Tests

```
npm install                  # playwright-core, puppeteer-core and web-ext, for the tests
npm test                     # the sealing against the app's (tests/vectors.json); the 5-minute expiry
npm run test:build           # the store build is the chromium one without "key"; reproducible zips
npm run lint:firefox         # web-ext lint of dist/firefox
node tests/e2e/run.mjs --client <path to SecretSpace-Client-Windows>
node tests/e2e/run-firefox.mjs --client <path to SecretSpace-Client-Windows>
npm run e2e:clickjacking                        # no app needed; -- --browser firefox
npm run screenshots -- <output folder> --client <path to SecretSpace-Client-Windows>
```

- `tests/vectors.json` comes from the app's own code:
  `python tests/make_vectors.py <client>/sourceFiles`.
- **End to end** (`tests/e2e/run.mjs`), headless only, in a throwaway
  profile of Playwright's Chrome for Testing (branded Chrome and Edge 137+
  ignore `--load-extension`): a test SecretSpace (`lab_door.py`: a test
  account in a temp folder, the app's real door, gate and helper), local
  pages on `bank.localhost` / `evil.localhost`. It checks the fixed ID,
  pairing with the same code on both sides, no fill on load, the icon
  filling the right site and not a hidden field, nothing for another site or
  another site's frame, the master password asked for every 2FA code (and a
  wrong one refused), the toolbar window's fill, and the fill log; then
  save and update: no offer for a login just filled or already saved, a new
  login offered (badge, the popup's Save), saved in the vault the app's
  window picked, with its change-log line and no value in it; a known
  username with a new password and a password change form offered as an
  update of the right entry; another site's change never an update. On
  Windows the helper is reached over a local bridge (`bridge.mjs`), so the
  registry entry of an installed SecretSpace is never touched; screenshots go to `tests/e2e/out/`.
- **Firefox end to end** (`tests/e2e/run-firefox.mjs`,
  `npm run e2e:firefox -- --client <path>`): the installed Firefox, headless,
  in a throwaway profile, driven over WebDriver BiDi by puppeteer-core
  (Playwright's Firefox cannot load add-ons); the extension installed as a
  temporary add-on with a known internal UUID and its host permission
  granted from the start; the same test SecretSpace and helper. It checks
  the pairing code, the icon filling the right site and not a hidden field,
  nothing for another site, the master password for every 2FA code (a wrong
  one refused), and a new login offered in the toolbar window and saved
  into the vault the app's window picked. Windows: the same bridge, no
  registry.
  `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` lets WebDriver open the extension's own
  page (the toolbar window) in a tab. Plus `web-ext lint` (0 errors, 0
  warnings).
- **Clickjacking** (`tests/e2e/clickjacking.mjs`, `npm run e2e:clickjacking`,
  with `-- --browser firefox` for the installed Firefox): the built extension
  with a stand-in background that answers with a made-up login, so it needs no
  SecretSpace app and registers nothing on the PC. Pages that cover, hide,
  fade, move or shrink the icon and list must not get the password unless the
  list was in plain sight at the click (a screenshot is compared); ordinary
  pages (sticky headers, the site's own dialogs and messages, zoom, scrolling,
  the site's messages at the moment of the click, frames, 20,000 elements)
  must still be filled. Two browsers run at the same time; `--part 1/3` runs a
  third of the pages (about a minute).
- **Store screenshots** (`tests/e2e/screenshots.mjs`, `npm run screenshots
  -- <folder>`, default `dist/screenshots`): the same headless setup with
  made-up logins (`lab_door.py --demo`) and demo pages on `bank.example` and
  `shop.example` (mapped to a local server): the pictures of
  [store/screenshots.md](store/screenshots.md) that need no window of the
  app (1, 2, 3, 4, 6 and 7) at 1280x800, the 440x280 promo tile and the
  128x128 store icon. The toolbar window is the real `popup.html`, opened
  in a tab and laid over the page; only the thin browser frame is drawn (its
  badge is the one the extension set). The registry is not touched.

## License

GPL-3.0, like the other SecretSpace projects: see [LICENSE](LICENSE).
