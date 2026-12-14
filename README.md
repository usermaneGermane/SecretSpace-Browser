# SecretSpace for browsers

The SecretSpace extension for **Chrome, Edge, Brave and Firefox**: it fills
your logins from the SecretSpace desktop app on the same PC. No account in
the browser, no server in between: the extension talks only to the running
app, through the browser's *native messaging*, and passwords never leave the
PC.

Status: **step 1 of 3 (fill)**. Step 2 (save and update) comes before the
desktop apps' 5.2.0 release; step 3 puts it in the browsers' stores. Until
then it is loaded by hand. The design and the owner's decisions:
`DESIGN-BROWSER.md` beside the SecretSpace projects.

## How it fits together

```
page -- content.js (the icon, the list, the fill)
     -- background.js (service worker / Firefox event page; sealing.js)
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
  cannot be exported; it stays in the profile's IndexedDB). *Pair* in the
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
  time), `status`.

## The rules it keeps

- Never fills when a page loads, never without the user's click: the
  SecretSpace icon in a login field and an entry of its list, or the toolbar
  window (Alt+Shift+L) and an entry there. Fields that are hidden, see-through
  or off screen are never filled.
- The site is what the browser says (`sender.url` of the frame, the tab's
  URL), never what the page says. The app matches it (the Android app's
  rules, `site_match.py`): the same host or one a subdomain of the other,
  `www.` ignored; `http://` pages only for `http://` entries; a frame of
  another site by its own address.
- The icon and its list live in a closed shadow root in the top layer; a
  click counts only if it is a real one (`isTrusted`) on an element that is
  visible and not covered or made see-through by the page.
- **Limit:** no wall against malware that already runs as the user.

## Build and load by hand

```
python build.py              # dist/chromium and dist/firefox
python build.py --zip        # and a zip of each
```

- **Chrome, Edge, Brave:** `chrome://extensions` (`edge://extensions`,
  `brave://extensions`) → *Developer mode* → *Load unpacked* → `dist/chromium`.
- **Firefox (142 or newer):** `about:debugging` → *This Firefox* → *Load
  Temporary Add-on* → `dist/firefox/manifest.json` (it is gone when Firefox
  closes). Then, in the add-on's permissions, allow it on all websites.
- **The app:** SecretSpace 5.2.0 (desktop): *Settings → Browser autofill →
  Configure…* → turn on → *Connect browsers*. Restart the browser, press the
  SecretSpace toolbar button → *Pair*, allow it in the app.

## Tests

```
npm install                  # playwright-core and web-ext, for the tests
npm test                     # the sealing against the app's (tests/vectors.json)
npm run lint:firefox         # web-ext lint of dist/firefox
node tests/e2e/run.mjs --client <path to SecretSpace-Client-Windows>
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
  wrong one refused), the toolbar window's fill, and the fill log. The
  helper is registered for that browser only (Windows:
  `HKCU\Software\Chromium\NativeMessagingHosts\…`, which only Chromium
  builds read; removed again) and screenshots go to `tests/e2e/out/`.
- Firefox: `web-ext lint` (0 errors, 0 warnings) and a headless
  `web-ext run` that installs it as a temporary add-on. Its native
  messaging path is the same helper; not driven end to end yet.

## License

GPL-3.0, like the other SecretSpace projects: see [LICENSE](LICENSE).
