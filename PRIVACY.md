# SecretSpace browser extension: privacy policy

Last updated: 16 December 2026. Applies to the SecretSpace extension for
Chrome, Edge, Brave and Firefox, version 5.2.1 and later, until this page
says otherwise. The source code is public in this repository, so every
statement below can be checked against it (`src/`).

## In short

- The extension collects no data about you. It has no analytics, no
  tracking, no ads and no account.
- It connects to no server, ours or anyone else's. It makes no internet
  requests at all and loads no code from the internet.
- It talks only to the SecretSpace desktop app on the same computer,
  through the browser's *native messaging*.
- Nothing is sold, shared or given to anyone.

## Who it talks to

The extension sends messages to one place only: the SecretSpace app running
on your computer. The browser starts SecretSpace's small helper program
(`secretspace-cli`, registered as the native messaging host
`io.github.usermanegermane.secretspace`), and the helper passes the messages
on to the running app over a local connection. Nothing goes over the network.

Before the extension can ask the app anything, you pair them once per
browser profile: you press *Pair*, both show the same four-digit code, and
you press *Allow* in the app. After that every message between the extension
and the app is encrypted (X25519 key agreement, AES-GCM), so the helper in
between cannot read it.

What the extension sends to the app, and when. "The page address" is the
full address of the page or of the frame the form is in (with its path and
query), as the browser reports it; the app uses it to find that site's
logins.

| When | What is sent to the app on your computer |
| --- | --- |
| You pair | The extension's public key and the browser's name (for example "Chrome"), so the app can show which browser asks. |
| You open the toolbar window | A status question (is the app unlocked?). |
| You click the SecretSpace icon in a login field, or open the toolbar window on a page | The page address, to get the names and usernames of that site's logins. No passwords come back in this step. |
| You pick a login from the list | The page address and which login you picked. The app sends back that login's username and password (or its 2FA code, after asking your master password), and the extension fills them into the page. |
| You sign in on a page (you submit a form with a password), even without using SecretSpace | The page address, to ask which logins the app already has for that site (the `known` question), so the extension knows whether to offer saving. The app answers with names, usernames and a one-time check value per password, never a password. The extension compares locally; the password you typed is not sent in this step. |
| You press *Save* or *Update* in the extension's window | The page address, the username and the password you typed (and, for an update, which login to change). The app then asks you to confirm in its own window. |

Nothing is sent when a page loads, and nothing is filled without your click.
If the app is locked, the `known` question gets no answer and the app does
not ask you to unlock.

## What it keeps on your computer

**In the browser profile, on disk (the extension's IndexedDB):**

- the extension's own key pair for talking to the app (the browser does not
  let the private key be exported);
- after pairing: the pairing's id, the encryption key shared with the app
  (also not exportable), the app's public key, a message counter that only
  goes up (against replayed messages), the browser's name and the date and
  time of the pairing.

No password, username, page address or browsing history is stored there.
*Forget pairing* in the toolbar window deletes the pairing (the key pair
stays for the next pairing). Removing the extension deletes all of it.

The extension does not use `storage.local`, `storage.sync`, cookies or any
other storage on disk.

**In memory only (`storage.session`, which the browser keeps in memory and
clears when it closes, and which web pages and the extension's in-page part
cannot read):**

- a pending offer to save or update a login, after you sign in somewhere:
  the page address, the username, the password you typed, the time it was
  made and, for an update, which login it would change. It is deleted
  **at most five minutes after it was made**, even if you never open the
  extension's window: a browser alarm wakes the extension to delete it. It
  goes sooner when you press *Save*, *Update* or *Not now*, when you close
  the tab or when the browser closes, and a newer offer in the same tab
  replaces it. An expired offer is never used.
- after a fill: a SHA-256 value made from the site's address and the
  password just filled (not the password itself), so that signing in with
  that login does not offer to save it again. It is deleted the same way,
  at most five minutes after the fill, or sooner when you close the tab or
  the browser.

The alarm itself (kept by the browser) holds only its name and the time it
is due, no data.

**In the page, in memory:** when you sign in, the extension's part inside
the page keeps the username and password it just reported for five seconds,
so that the submit, the click and the Enter of one sign-in are reported
once; then it forgets them, and at once when you leave the page.

The extension never writes a password to disk. Passwords are stored only in
the SecretSpace app's own encrypted vault, and only when you confirm a save
or update there.

## What it never does

- It sends nothing to any server and has no analytics or crash reporting.
- It never reads or keeps your browsing history; a page's address is used
  only for the questions in the table above.
- It does not sell, share, rent or transfer any data to anyone, and does not
  use data for advertising, profiling, creditworthiness or any purpose other
  than filling and saving your logins.

The extension's use of data complies with the Chrome Web Store User Data
Policy, including its Limited Use requirements. In Firefox it declares that
it collects no data (`data_collection_permissions: none`).

## The SecretSpace app

The extension needs the free SecretSpace desktop app for Windows or Linux.
What the app keeps (for example its encrypted log of fills and saves, which
notes the site, the entry, the browser and the time, never a value) is
described in the app's own documentation:
[Windows](https://github.com/usermaneGermane/SecretSpace-Client-Windows#new-in-520-browser-autofill),
[Linux](https://github.com/usermaneGermane/SecretSpace-Client-Linux#new-in-520-browser-autofill).

## Changes and contact

Changes to this policy are made in this file; its history is in this
repository. Questions or concerns: open an issue at
<https://github.com/usermaneGermane/SecretSpace-Browser/issues>.
