"""
A test SecretSpace for the extension's end-to-end test (run.mjs): a TEST
account in a temp folder, the app's real browser door and gate
(browser_access), and a script in place of the app's windows. Never the real
app, its data or its windows.

    py -3.13 lab_door.py --client <SecretSpace-Client-*/sourceFiles>
                         --data <temp folder> --events <file> --control <file>

Prints one JSON line when the door is open: {"ready": true, "manifest":
the Chromium host manifest it wrote, "otp_secret": the test entry's 2FA
secret}. Ends when its stdin closes.

The script for the app's windows: pairing is allowed after 1.5 s (time for
the test to read the code the extension shows); the master password asked
for a 2FA code is "typed" from the control file ({"password": ...}), so the
test can type a wrong one. The save window saves into the vault the control
file names ({"save_vault": "Work"}) under the suggested name; the update
window takes the entry the app pre-picked. A vault is written the app's way
(change log, then the file). Every ask, every fill-log line and every write
is written to the events file, one JSON object per line, never a secret (a
written entry's password only as the first 12 hex digits of its SHA-256).

--demo (for screenshots.mjs, the store screenshots): made-up logins of
bank.example, mail.example and shop.example instead, two of the bank in two
vaults; the control file's "pair_seconds" holds the pairing window open
longer.
"""

import argparse
import hashlib
import json
import os
import sys
import threading
import time

PASSWORD = "lab password, only for this test"
OTP_SECRET = "JBSWY3DPEHPK3PXP"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--client", required=True)
    p.add_argument("--data", required=True)
    p.add_argument("--events", required=True)
    p.add_argument("--control", required=True)
    p.add_argument("--demo", action="store_true")
    args = p.parse_args()
    os.environ["SECRETSPACE_DATA_DIR"] = os.path.join(args.data, "vault")
    sys.path.insert(0, args.client)

    import account_crypto
    import accounts
    import changelog
    import browser_access
    import browser_register
    import local_door
    import vault

    # Fast key stretching: a throwaway account.
    account_crypto.ARGON2_MEMORY_KIB, account_crypto.ARGON2_PASSES = 64, 1
    acc = accounts.prepare_account("lab", PASSWORD).save()
    browser_access.set_enabled(acc, True)
    mine = {"accounts": []}
    theirs = {"accounts": []}
    if args.demo:
        vault.add_account(mine, "Bank", "alice@mail.example", "demo-bank-1",
                          url="http://bank.example", totp=OTP_SECRET)
        vault.add_account(mine, "Mail", "alice@mail.example", "demo-mail-1",
                          url="http://mail.example")
        vault.add_account(mine, "Shop", "alice@mail.example", "demo-shop-1",
                          url="http://shop.example")
        vault.add_account(theirs, "Bank business", "alice@work.example",
                          "demo-bank-2", url="http://bank.example")
    else:
        vault.add_account(mine, "Bank", "alice@bank", "bank-secret-1",
                          url="http://bank.localhost", totp=OTP_SECRET)
        vault.add_account(mine, "Bank (old)", "old@bank", "old-secret",
                          url="http://bank.localhost")
        vault.archive_account(mine, mine["accounts"][1]["id"])
        vault.add_account(mine, "Mail", "alice@mail", "mail-secret",
                          url="http://mail.localhost")
    work = acc.create_vault("Work").hex
    vaults = {acc.personal_id: mine, work: theirs}
    for vault_id, data in vaults.items():
        acc.vault_file(vault_id).save(data)
    lock = threading.Lock()

    def event(**what):
        with lock, open(args.events, "a", encoding="utf-8") as f:
            f.write(json.dumps(dict(what, at=time.time())) + "\n")

    class LabUI:
        def current(self):
            return acc, vaults

        def on_main(self, work, seconds):
            return work()

        def wait_unlocked(self, username, why, seconds):
            event(ask="unlock", why=why)
            return True

        def ask_pairing(self, browser, code):
            event(ask="pair", browser=browser, code=code)
            time.sleep(float(self._control().get("pair_seconds", 1.5)))
            return True

        def ask_master_password(self, title, text):
            try:
                with open(args.control, encoding="utf-8") as f:
                    typed = json.load(f).get("password", "")
            except (OSError, ValueError):
                typed = ""
            right = acc.check_password(typed)
            event(ask="password", text=text, right=right)
            return right

        def _control(self):
            try:
                with open(args.control, encoding="utf-8") as f:
                    return json.load(f)
            except (OSError, ValueError):
                return {}

        def ask_save(self, browser, site, proposal):
            event(ask="save", browser=browser, site=site,
                  proposal={k: proposal[k] for k in ("name", "username",
                                                     "url", "twins")},
                  vaults=[name for _, name in proposal["vaults"]])
            wanted = self._control().get("save_vault")
            vault_id = next((v for v, name in proposal["vaults"]
                             if name == wanted), proposal["vault"])
            return {"vault": vault_id, "name": proposal["name"],
                    "username": proposal["username"]}

        def ask_update(self, browser, site, entries, preferred):
            event(ask="update", browser=browser, site=site,
                  entries=[[e["name"], e["username"], e["vault"]]
                           for e in entries],
                  preferred=next(e["name"] for e in entries
                                 if e["ref"] == preferred))
            return preferred

        def write(self, vault_id):
            file = acc.vault_file(vault_id)
            data = vaults[vault_id]
            before = file.load() if file.has_file else {"accounts": []}
            changelog.record(data, before, acc.username, acc.keyset,
                             file.hex, file.fmt)
            file.save(data)
            line = dict(changelog.lines_of(data)[-1])
            line.pop("sig", None)
            event(wrote=file.name, change=line, entries=[
                [e["site"], e["username"], e.get("url", ""),
                 hashlib.sha256(e["password"].encode()).hexdigest()[:12]]
                for e in vault.active_accounts(file.load())])
            return True

        def changed(self):
            lines = browser_access.read_log(acc)
            if lines:
                event(log=lines[-1])

    gate = browser_access.Gate(LabUI())
    gate.load(acc)
    door = local_door.Door(browser_access.session_path(), gate.answer,
                           "browser", closed_text=browser_access.GONE)
    where = browser_register.folder()
    program = browser_register.host_program(where)
    files = browser_register._write_manifests(where, program)
    print(json.dumps({"ready": True, "manifest": files["chromium"],
                      "firefox_manifest": files["firefox"],
                      "otp_secret": OTP_SECRET}), flush=True)
    try:
        sys.stdin.read()
    finally:
        door.close()
        time.sleep(0.2)


if __name__ == "__main__":
    main()
