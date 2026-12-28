# Changelog

Every released version of SecretSpace-Browser, newest first. Built from the [GitHub releases](https://github.com/usermaneGermane/SecretSpace-Browser/releases). Download, install and checksum notes are left out: they are on each release page. Pre-releases (test versions) are marked.

## [5.4.0](https://github.com/usermaneGermane/SecretSpace-Browser/releases/tag/v5.4.0) - 2026-12-28

**SecretSpace for the browser 5.4.0:** a page can no longer trick you into filling a login you did not see.

- **A click counts only for what you could see.** A page could lay a picture over the SecretSpace icon and list and let your click through to them. The icon and the list must now have been in plain sight, in the same place, for a moment before a click or Enter counts: half a second for the list. A quicker pick says *Too quick: look at the list, then pick again.*
- **When it is not sure, nothing is filled**, and a note points to the SecretSpace button in the toolbar (Alt+Shift+L).
- **Fixed on the way:** the icon now works for logins in a site's own dialogs and popovers, and sits in the right place on zoomed pages.
- **A limit in Firefox:** when a login form is inside a frame, Firefox does not tell the extension what the page around it does. The login still goes only to the site of the frame.

The version number jumps from 5.2.1 to 5.4.0 to match the apps. No new permissions.

Works with SecretSpace 5.2.0 and later for Windows and Linux.

## [5.2.1](https://github.com/usermaneGermane/SecretSpace-Browser/releases/tag/v5.2.1) - 2026-12-16

**SecretSpace for the browser 5.2.1:** a typed login really expires after five minutes, and the extension is ready for the browser stores.

- **Five minutes, enforced.** A login you typed and that SecretSpace may offer to save is kept only in the browser's session memory, and is now deleted after five minutes even if you never open the toolbar window: an alarm wakes the extension to delete it (new permission `alarms`, no install warning). Before, it was never used after five minutes but could stay in memory until the tab closed. The page keeps the last sent login only for 5 seconds, to spot a repeat.
- **Store build:** `SecretSpace-Browser-5.2.1-chromium-store.zip` is the Chromium build without the fixed-ID key, for uploading to the Chrome Web Store and Edge Add-ons. To install by hand, keep using the `-chromium.zip`.
- **Privacy policy:** [PRIVACY.md](https://github.com/usermaneGermane/SecretSpace-Browser/blob/main/PRIVACY.md), written from the code.
- **Reproducible zips:** the same source always gives the same file.

Works with SecretSpace 5.2.0 and 5.2.1 for Windows and Linux (5.2.1 recommended: it never offers ssh://, sftp:// or rdp:// entries on web pages).

## [5.2.0](https://github.com/usermaneGermane/SecretSpace-Browser/releases/tag/v5.2.0) - 2026-12-15

**SecretSpace for the browser 5.2.0:** the first release. Autofill for Chrome, Edge, Brave and Firefox, filled from the SecretSpace app on your PC.

The extension talks only to SecretSpace 5.2.0 for Windows or Linux running on the same PC, through the browser's native messaging. There is no browser login, no account and no server: passwords never leave the PC.

- **Fill:** click the SecretSpace icon in a login field (or the toolbar button, or Alt+Shift+L). Nothing is filled on its own, on page load, or into hidden fields. Only that site's entries are offered.
- **2FA codes:** SecretSpace asks your master password every time a code is filled.
- **Save and update:** after you sign in somewhere new the toolbar button shows **+**; after a changed password it shows **↻**. SecretSpace confirms in its own window before anything is stored.
- **Pairing:** once per browser profile, with a 4-digit code shown in the app and in the extension. Every message is encrypted with that browser's key.
