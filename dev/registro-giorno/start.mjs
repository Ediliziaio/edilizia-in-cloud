import { openSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
const prefix = "work/registro-demo/server" + (process.env.REGISTRO_PORT || "");
const log = openSync(prefix + ".log", "w", 0o600);
const child = spawn(process.execPath, ["dev/registro-giorno/server.mjs"], {
  detached: true,
  stdio: ["ignore", log, log],
});
child.unref();
writeFileSync(prefix + ".pid", String(child.pid));
