// Firefox in un contenitore senza rete. Il browser usa la stessa demo della prova Chromium.
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";
delete process.env.DOCKER_CONTEXT;
process.env.DOCKER_HOST = "unix://" + process.env.HOME + "/.colima/ce22/docker.sock";
const docker = (...cmd) => execFileSync("docker", cmd, { encoding: "utf8" }).trim();
const id = docker(
  "create",
  "--network",
  "none",
  "--shm-size=512m",
  "--pull=never",
  "-w",
  "/tmp/prova",
  "mcr.microsoft.com/playwright:v1.60.0-noble",
  "node",
  "-e",
  'require("./playwright-core").firefox.launchServer({host:"127.0.0.1",port:17777,timeout:30000}).then(b=>console.log(b.wsEndpoint()))',
);
assert.match(id, /^[a-f0-9]{64}$/);
let proxy;
try {
  docker("cp", "node_modules/playwright-core/.", id + ":/tmp/prova/playwright-core");
  const app = spawn("docker", ["start", "-a", id], { stdio: ["ignore", "pipe", "inherit"] });
  const output = createInterface({ input: app.stdout });
  const [addr] = await once(output, "line", { signal: AbortSignal.timeout(45000) });
  const url = new URL(addr);
  assert.equal(url.port, "17777");
  proxy = createServer((socket) => {
    const child = spawn("docker", [
      "exec",
      "-i",
      id,
      "node",
      "-e",
      'const s=require("net").connect(17777,"127.0.0.1");process.stdin.pipe(s).pipe(process.stdout);s.on("close",()=>process.exit())',
    ]);
    child.stdin.on("error", () => socket.destroy());
    socket.on("error", () => child.kill());
    socket.pipe(child.stdin);
    child.stdout.pipe(socket);
    child.on("exit", () => socket.destroy());
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  process.env.CE_FIREFOX_WS = "ws://127.0.0.1:" + proxy.address().port + url.pathname;
  await import("./verifica-locale.mjs");
} finally {
  proxy?.close();
  docker("rm", "-f", id);
}
