# Store listings: Chrome Web Store, Edge Add-ons, Firefox Add-ons (AMO)

Texts to paste into the stores' dashboards. Nothing here is uploaded by
itself. The package for each store:

| Store | Package | Extension ID |
| --- | --- | --- |
| Chrome Web Store | `dist/SecretSpace-Browser-<version>-chromium-store.zip` (`python build.py --zip`) | given by the store on the first upload |
| Edge Add-ons | the same zip | given by the store |
| Firefox Add-ons | signed by `.github/workflows/sign-firefox.yml` from `dist/firefox` | `secretspace@usermanegermane.github.io` (fixed in the manifest) |

**Before Chrome and Edge go to review:** the desktop app's native-messaging
host accepts only the fixed ID `jkeciohlhokpbbenpjfkdliecelbapfm` today.
The store builds have no `"key"`, so each store gives its own ID, which
SecretSpace 5.2.x refuses ("SecretSpace is not connected to this browser").
Upload the zip as a draft to learn the ID, add it to the app (`CHROMIUM_IDS`
and the host manifests' `allowed_origins`), release the app, and only then
submit for review, so the reviewers (and users) get a working extension.
Firefox keeps its ID, so AMO can be tested with 5.2.x as it is.

Privacy policy URL (all three stores):
<https://github.com/usermaneGermane/SecretSpace-Browser/blob/main/PRIVACY.md>

Homepage / support URL:
<https://github.com/usermaneGermane/SecretSpace-Browser> (issues:
<https://github.com/usermaneGermane/SecretSpace-Browser/issues>)

---

## Name

SecretSpace

## Short summary

Chrome takes the summary from the manifest's `description` (at most 132
characters); Edge shows it too. Today's (102 characters):

> Fill your logins from the SecretSpace app on this PC. No account, no server: it talks only to the app.

AMO summary (at most 250 characters; also in `store/amo-metadata.json`):

> Fill your logins from the SecretSpace password manager on this computer. No account and no cloud: the extension talks only to the SecretSpace desktop app (free, Windows and Linux), and passwords never leave your computer.

## Full description

The same text for Chrome, Edge and AMO (plain text; Chrome and Edge show no
formatting, AMO allows simple Markdown).

```
SecretSpace fills your logins from the SecretSpace password manager on your computer, and offers to save a new login or a changed password.

It needs the free SecretSpace desktop app for Windows or Linux, version 5.2 or later:
https://github.com/usermaneGermane/SecretSpace-Client-Windows/releases/latest
https://github.com/usermaneGermane/SecretSpace-Client-Linux/releases/latest
Without the app it cannot fill anything.

No account, no cloud. The extension has no login of its own and connects to no server. It talks only to the SecretSpace app on the same computer, through the browser's native messaging, and every message is encrypted between the extension and the app. Passwords never leave your computer.

How it fills
- Only when you click: the SecretSpace icon in a login field, then a login from its list; or the toolbar button (Alt+Shift+L) and a login there. Nothing is filled when a page loads.
- Only for the right site: the site is the address the browser reports for the page or frame, not anything the page claims. Logins for other sites are never offered.
- Never into a field you cannot see.
- 2FA codes: the app asks your master password for every code.

Saving and updating
- After you sign in with a new login or a changed password, the toolbar button shows + (save) or ↻ (update).
- Nothing is stored until you say so twice: press Save or Update in the extension's window, then confirm in the SecretSpace app's own window. Never a prompt inside the page.

Pairing
Each browser profile pairs once: press Pair in the toolbar window, check that the app and the extension show the same four-digit code, and press Allow in the app.

Privacy
No data collected, no analytics, no tracking. The privacy policy:
https://github.com/usermaneGermane/SecretSpace-Browser/blob/main/PRIVACY.md

Open source (GPL-3.0): https://github.com/usermaneGermane/SecretSpace-Browser
```

## Category

- Chrome Web Store: *Privacy & Security* (under "Make Chrome Yours").
- Edge Add-ons: *Productivity* (Edge has no privacy category; pick the
  closest the dashboard offers).
- AMO: *Privacy & Security* (`privacy-security`, set in
  `store/amo-metadata.json`).

Edge search terms (at most 7): `password manager`, `autofill`,
`passwords`, `login`, `2FA`, `offline`, `SecretSpace`.

## Chrome: single purpose

> SecretSpace fills, and offers to save, website logins (usernames, passwords and 2FA codes) from the SecretSpace password manager app installed on the same computer. It talks only to that app, through native messaging.

## Chrome: permission justifications

**nativeMessaging**

> The extension's only way to reach the SecretSpace desktop app on the same computer. All logins come from the app and are saved by the app; the extension has no server and no storage of its own for logins.

**storage**

> Used only for storage.session (memory, cleared when the browser closes): a pending "save this login?" offer after the user signs in on a page, and a check value of the last fill so a just-filled login is not offered for saving. Both are deleted at most five minutes after they were made (sooner when the user answers in the extension's window or closes the tab). Nothing is written with storage.local or storage.sync.

**alarms**

> Wakes the extension's background when a pending "save this login?" offer (which holds the password the user typed, in memory) reaches five minutes, so it is deleted on time even if the user never opens the extension's window. No other use.

**activeTab**

> When the user opens the toolbar window (or presses Alt+Shift+L), the extension reads the current tab's address to list the SecretSpace logins for that site, and fills the one the user picks into that tab.

(Note for the owner: in Chrome and Edge the host permissions below already
give the tab's address, so `activeTab` adds nothing there; it matters in
Firefox, where the user may not grant the all-sites permission. A reviewer
may ask; dropping it from the Chromium manifest is an option.)

**Host permissions `http://*/*` and `https://*/*` (and the content script on all http and https pages, all frames)**

> A login form can be on any website, and inside a frame of another site, so the extension's in-page script must be present on every http and https page and frame to show the SecretSpace icon in a login field and to notice when the user signs in (to offer saving the login). The script does nothing until the user focuses a login field; it fills only after the user clicks the icon and picks a login, never on page load, and only logins of the site the browser reports for that frame. It looks only at form fields (their type and labels, and the values of a login form the user submits). Nothing of the page goes anywhere except, to the SecretSpace app on the same computer, the page's address and, when the user presses Save or Update, that login.

**Remote code**

> No. All code is in the package; nothing is loaded from the internet.

## Chrome: data usage (Privacy practices tab)

Categories the extension handles. All of it is processed only on the user's
computer, between the browser and the SecretSpace app; none of it is ever
transmitted off the device, stored on a server, or seen by the developer.

| Category | Tick? | Why |
| --- | --- | --- |
| Authentication information | **Yes** | Usernames, passwords and 2FA codes are filled into pages, and a login the user signs in with can be saved to the app. |
| Personally identifiable information | Yes (conservative) | Usernames are often email addresses. |
| Web history | Yes (conservative) | The full address of the page the user fills or signs in on is passed to the local app to find that site's logins (also when a sign-in form is sent, to decide whether to offer saving). No history is kept. |
| Website content | No | Only login fields' values are handled (counted above); no page text, images or links are read or kept. |
| User activity | No | The in-page script notices a form submit (click or Enter) to offer saving; it records no clicks, keystrokes or scrolling. |
| Health, Financial and payment, Personal communications, Location | No | Not handled. |

Certifications (tick all three):

- [x] I do not sell or transfer user data to third parties, outside of the approved use cases.
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes.

Privacy policy URL: see above.

## AMO: notes for the reviewer

```
SecretSpace is a password manager. This add-on is its browser part: it fills logins from the SecretSpace desktop app on the same computer and offers to save new ones. It connects to no server; it uses native messaging only.

How to test
1. Install the SecretSpace desktop app 5.2.x (free, GPL):
   Windows: https://github.com/usermaneGermane/SecretSpace-Client-Windows/releases/latest (installer)
   Linux: https://github.com/usermaneGermane/SecretSpace-Client-Linux/releases/latest (.deb, or the apt repository in that README). On Linux use Firefox from Mozilla's .deb or tarball: the Snap Firefox (Ubuntu's default) cannot start native messaging helpers the usual way.
   Create an account (device only; no server needed) and add a login, e.g. web address https://example.com, username test, any password.
2. In the app: Settings > Browser autofill > Configure... > turn on "Let browsers fill" (asks the master password) > "Connect browsers". This registers the native messaging host "io.github.usermanegermane.secretspace" (the program secretspace-cli, which only passes encrypted messages between the browser and the running app). The installer/package already registers it for Firefox. Restart Firefox.
3. Install this add-on (Firefox 142 or newer) and allow it on all websites (add-on permissions).
4. Press the SecretSpace toolbar button > Pair. The app shows a 4-digit code and the add-on shows the same code; press Allow in the app.
5. Open the login page of the site you saved, click the SecretSpace icon in the username or password field, pick the login: it is filled. Sign in with a new username/password on a site: the toolbar button shows "+", and its window offers to save (the app confirms in its own window).

Source code
The code is not minified, bundled or transpiled, and there are no third-party libraries, so no separate source upload is needed. The package is exactly the files in src/ of https://github.com/usermaneGermane/SecretSpace-Browser plus a manifest.json that build.py merges from manifest.base.json and manifest.firefox.json; build.py only copies files (see build() there). icon-data.js holds the field icon as a base64 PNG data URL, not code.

Data
No data collection (data_collection_permissions: none). Privacy policy: https://github.com/usermaneGermane/SecretSpace-Browser/blob/main/PRIVACY.md
```

## Edge Add-ons: notes for certification

```
SecretSpace is a password manager. This extension fills logins from the SecretSpace desktop app on the same computer through native messaging and connects to no server.

How to test: install the latest SecretSpace for Windows (https://github.com/usermaneGermane/SecretSpace-Client-Windows/releases/latest; it must be a release that accepts this extension's Edge ID), create an account (no server needed) and add a login for a test site. In the app: Settings > Browser autofill > Configure... > turn on "Let browsers fill" > "Connect browsers" (registers the native messaging host io.github.usermanegermane.secretspace, program secretspace-cli). Restart Edge, press the SecretSpace toolbar button > Pair, check the 4-digit code matches the app's and press Allow in the app. On the test site's login page click the SecretSpace icon in the login field and pick the login.

The code is not minified and has no third-party libraries. Privacy policy: https://github.com/usermaneGermane/SecretSpace-Browser/blob/main/PRIVACY.md
```

Edge-specific points:

- The package is the same chromium-store zip as Chrome's.
- Edge gives its own extension ID; the app must accept it before
  certification (see the note at the top).
- Edge asks whether the extension collects personal data: it handles login
  data locally only; the privacy policy URL above is required for that.
- Store logo: `src/icons/icon-128.png` (the dashboard may ask for 300x300;
  make one from the same artwork).
