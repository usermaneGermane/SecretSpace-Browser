# Store screenshots: the list to make

Not made yet. Size **1280x800** (PNG or JPEG), which Chrome, Edge and AMO
all take; Chrome shows at most 5, so numbers 1 to 5 come first. The same
set serves all three stores (check each dashboard's current limits when
uploading).

Make them in a test profile with a test SecretSpace account and made-up
sites and logins (no real names, addresses or passwords), in a
**Chromium-family browser loaded from `dist/chromium`** (its ID is the one
the app accepts) and one in Firefox. Keep the browser chrome (toolbar,
address bar) in the picture so the toolbar button shows, crop or scale to
1280x800. The toolbar window follows the system's dark or light setting
(the list in the page is always dark): use one theme for the whole set.

| # | Screenshot | Caption |
| --- | --- | --- |
| 1 | A login page (e.g. `https://bank.example`) with the SecretSpace icon in the username field and its list open: two logins of that site (name, username, vault). | Click the SecretSpace icon in a login field and pick a login. Nothing is filled until you do. |
| 2 | The toolbar window open on the same page: "Logins for bank.example", the entries, a *2FA* button on one. | Or press the toolbar button (Alt+Shift+L): only this site's logins are listed. |
| 3 | A 2FA field with the icon's list showing "2FA code — asks your master password", and the SecretSpace app's master-password prompt beside it. | 2FA codes too, and the app asks your master password for every code. |
| 4 | After a sign-in with a new login: the toolbar button with the green **+** badge and its window "Save this login for shop.example?" with *Not now* / *Save*. | A new login? The toolbar button offers to save it, never a prompt inside the page. |
| 5 | The SecretSpace app's own save window (vault, name, username; password not shown) after *Save*. | Nothing is stored until you confirm it in the SecretSpace app. |
| 6 | Pairing: the toolbar window showing a four-digit code, and the app's window "Chrome wants to fill from SecretSpace" with the same code and *Allow*. | Pair each browser once: allow it only if both show the same code. |
| 7 (optional) | An update offer: the **↻** badge and "Update the password of “Shop”?". | Changed a password? SecretSpace offers to update the login. |

Also needed besides screenshots:

- Store icon: `src/icons/icon-128.png` (Chrome 128x128; Edge asks for a
  square logo, 300x300 recommended: scale from the same artwork).
- Chrome small promo tile 440x280 (the dashboard may require it before
  publishing): the icon and "SecretSpace: fill your logins from the app on
  this PC".
