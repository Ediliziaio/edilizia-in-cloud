import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const root = process.cwd(),
  gateway = resolve(root, "work/local-openwa-gateway");
const secret = JSON.parse(
  readFileSync("work/company-openwa-local-data/secrets.json", "utf8"),
);
if (typeof secret.gateway !== "string" || secret.gateway.length < 32) {
  throw new Error("Start the local API first");
}
const child = spawn(process.execPath, [
  "--env-file=.env",
  "--require",
  resolve(root, "dev/company-openwa-local/gateway-loopback.cjs"),
  "dist/main.js",
], {
  cwd: gateway,
  stdio: "inherit",
  env: {
    ...process.env,
    API_MASTER_KEY: secret.gateway,
    ENGINE_TYPE: "baileys",
    AUTO_START_SESSIONS: "false",
    WEBHOOK_SSRF_PROTECT: "true",
    SSRF_ALLOWED_HOSTS: "localhost,127.0.0.1",
  },
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code) => process.exit(code ?? 0));
