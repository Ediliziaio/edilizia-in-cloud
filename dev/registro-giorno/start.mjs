import { openSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
const log = openSync("work/registro-demo/server.log", "w", 0o600);
const child = spawn(process.execPath, ["dev/registro-giorno/server.mjs"], {
  detached: true,
  stdio: ["ignore", log, log],
});
child.unref();
writeFileSync("work/registro-demo/server.pid", String(child.pid));
