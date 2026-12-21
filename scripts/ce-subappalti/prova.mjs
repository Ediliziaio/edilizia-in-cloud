import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const sql = readFileSync("scripts/ce-subappalti/prova.sh", "utf8")
  .split("<<'SQL'\n")[1]
  .split("\nSQL")[0]
  .replace(/^\\i (.*)$/gm, (_, path) => readFileSync(path, "utf8"));
const db = new PGlite();
try {
  await db.exec(sql);
  console.log("OK · migrazione, isolamento, ruoli, versioni e duplicati");
} catch (e) {
  console.error(e.message, e.detail, e.where);
  process.exitCode = 1;
} finally {
  await db.close();
}
