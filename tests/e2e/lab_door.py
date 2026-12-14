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
test can type a wrong one. Every ask and every fill-log line is written to
the events file, one JSON object per line, never a secret.
"""

import argparse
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
    args = p.parse_args()
    os.environ["SECRETSPACE_DATA_DIR"] = os.path.join(args.data, "vault")
    sys.path.insert(0, args.client)

    import account_crypto
    import accounts
    import browser_access
    import browser_register
    import local_door
    import vault

    # Fast key stretching: a throwaway account.
    account_crypto.ARGON2_MEMORY_KIB, account_crypto.ARGON2_PASSES = 64, 1
    acc = accounts.prepare_account("lab", PASSWORD).save()
    browser_access.set_enabled(acc, True)
    mine = {"accounts": []}
    vault.add_account(mine, "Bank", "alice@bank", "bank-secret-1",
                      url="http://bank.localhost", totp=OTP_SECRET)
    vault.add_account(mine, "Bank (old)", "old@bank", "old-secret",
                      url="http://bank.localhost")
    vault.archive_account(mine, mine["accounts"][1]["id"])
    vault.add_account(mine, "Mail", "alice@mail", "mail-secret",
                      url="http://mail.localhost")
    vaults = {acc.personal_id: mine}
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
            time.sleep(1.5)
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
