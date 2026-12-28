// The way from the test browser's extension to the app's real helper.
//
// Browsers on Windows find a native messaging host only through the registry
// (HKCU\Software\...\NativeMessagingHosts\<name>), and the entry there may be
// that of the SecretSpace installed on this PC. The tests never touch it: in
// their own copy of the extension, connectNative goes to this bridge instead,
// a server on 127.0.0.1 behind a random path. It starts the helper as the
// browser would, one process per connection, the same framing on its stdin
// and stdout. On Linux the tests use the browser's own native messaging: the
// manifest lies in the test profile there.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import fs from "node:fs";
import path from "node:path";

function askHelper(program, caller, body) {
  return new Promise((resolve, reject) => {
    const helper = spawn("cmd.exe", ["/d", "/c", program, ...caller], { stdio: ["pipe", "pipe", "ignore"] });
    let out = Buffer.alloc(0);
    helper.stdout.on("data", (d) => {
      out = Buffer.concat([out, d]);
      if (out.length < 4 || out.length < 4 + out.readUInt32LE(0)) return;
      resolve(out.subarray(4, 4 + out.readUInt32LE(0)));
      helper.stdin.end();
    });
    helper.on("error", reject);
    helper.on("close", () => reject(new Error("the helper ended without an answer")));
    helper.stdin.on("error", () => { /* it ended: "close" says so */ });
    const size = Buffer.alloc(4);
    size.writeUInt32LE(body.length);
    helper.stdin.write(Buffer.concat([size, body]));
  });
}

// manifest: the host manifest lab_door.py wrote; caller: the arguments the
// browser gives a host; extension: the test's own copy of the built one.
export async function bridgeTo(manifest, caller, extension) {
  const program = JSON.parse(fs.readFileSync(manifest, "utf8")).path;
  const secret = `/${randomUUID()}`;
  const server = createServer(async (req, res) => {
    if (req.url !== secret || req.method !== "POST") { res.writeHead(404); res.end(); return; }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    try {
      const answer = await askHelper(program, caller, Buffer.concat(chunks));
      res.writeHead(200, { "access-control-allow-origin": "*" });
      res.end(answer);
    } catch (e) {
      res.writeHead(502);
      res.end();
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  server.unref();
  const file = path.join(extension, "background.js");
  const before = fs.readFileSync(file, "utf8");
  const call = "api.runtime.connectNative(HOST)";
  if (before.split(call).length !== 2) throw new Error("background.js: connectNative is not where it was");
  fs.writeFileSync(file, `${before.replace(call, "bridge()")}
function bridge() {
  const heard = [], gone = [];
  return {
    onMessage: { addListener: (f) => heard.push(f) },
    onDisconnect: { addListener: (f) => gone.push(f) },
    disconnect() {},
    postMessage(m) {
      fetch("http://127.0.0.1:${server.address().port}${secret}", { method: "POST", body: JSON.stringify(m) })
        .then((r) => r.json())
        .then((answer) => heard.forEach((f) => f(answer)), (e) => gone.forEach((f) => f({ error: e })));
    },
  };
}
`);
  return server;
}
