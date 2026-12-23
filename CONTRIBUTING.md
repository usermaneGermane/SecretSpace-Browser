# Contributing to SecretSpace

Thank you for your interest in SecretSpace. Questions, bug reports, ideas and
code are all welcome. SecretSpace is a one-person project, so answers can take
a while; please be patient.

By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Questions

Ask in this repository's **Discussions** tab. Each SecretSpace app has its own
Discussions, so ask in the repository of the app you use.

## Bugs and ideas

Open an **issue** with one of the templates (bug report or feature request).
Search the existing issues first; adding to one that is already there helps
more than a new one.

## Never share real secrets

SecretSpace holds passwords, so please be careful in everything you post:

- **Never** paste real passwords, 2FA secrets, Secret Keys, recovery phrases,
  vault files, account folders, server stores, tokens or certificates' private
  keys, yours or anyone else's.
- Use a test account with made-up entries to show a problem.
- Check screenshots and logs before you post them. Remove usernames, server
  addresses and anything personal you do not want to be public.

## Security problems

Do **not** report a security problem in an issue, a discussion or a pull
request. Follow [SECURITY.md](SECURITY.md): report it privately through the
repository's **Security** tab.

## Pull requests

1. **Fork** the repository and make a **branch** for your change.
2. Keep to **one change per pull request**. A small, focused pull request is
   much easier to review than a large one.
3. For a larger change, open an issue or a discussion first, so we can agree
   on the approach before you spend time on it.
4. Add or update **tests** for what you change. **All tests must pass**, on
   your machine and in the pull request's checks.
5. Update the README if your change affects what users see or do.
6. Describe in the pull request what you changed and why, and how you tested
   it.

**Licence.** This repository is under the GNU General Public License (see
[LICENSE](LICENSE)). By sending a pull request you agree that your
contribution is published under the same licence.

## Style

- Match the code around your change: its naming, its layout, its way of
  writing comments and messages.
- User-facing text is plain English with short sentences.
- Do not add a dependency without a good reason. Each new library is more code
  to trust in a password manager.
- Do not weaken a security check to make something work. If a check is in your
  way, explain why in the pull request.

## Versions across the apps

The SecretSpace apps (Windows, Linux, Android, iPhone) and the servers
(Windows, Linux) share **one version number** (5.x). Apps and a server with the
same major and minor version (x.y) always work together; the Compatibility
section of each README says which other combinations do. The browser extension has its
own version and talks only to the desktop app. A change to a shared format or to
the sync protocol usually needs matching changes in the other repositories;
say so in your pull request, and the maintainer will coordinate it.

## This repository

The browser extension (Manifest V3) for Chrome, Edge, Brave and Firefox, in
plain JavaScript. You need Node.js (CI uses 24) and Python 3.

```bash
npm ci                       # the test tools (playwright-core, puppeteer-core, web-ext)
python build.py              # dist/chromium, dist/firefox, dist/chromium-store
npm test                     # the sealing against the app's vectors, the 5-minute expiry
npm run test:build           # the build's own tests
npm run lint:firefox         # web-ext lint of dist/firefox
```

- Load `dist/chromium` with "Load unpacked", or `dist/firefox` as a temporary
  add-on. It talks only to the SecretSpace desktop app (Windows or Linux),
  which must be installed and have Browser autofill turned on.
- `tests/vectors.json` comes from the desktop app's code:
  `python tests/make_vectors.py <path to SecretSpace-Client-Windows>/sourceFiles`.
- End-to-end tests drive a real browser against the desktop app:
  `node tests/e2e/run.mjs --client <path to SecretSpace-Client-Windows>`.
- The extension makes no network requests. Please keep it that way, and keep
  `PRIVACY.md` true.
