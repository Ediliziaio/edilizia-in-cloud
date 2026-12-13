// Avvio esclusivamente da listino-ditta-isolato.sh. Adattatore locale al posto di Auth/PostgREST.
import { verificaMobile } from "./listini-mobile.mjs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const socket = process.argv[2];
assert.match(socket, /^\/tmp\/eic-listini\.[a-zA-Z0-9]+$/);
const sql = (query, values = []) =>
  execFileSync(
    "psql",
    [
      "-XqAt",
      "-h",
      socket,
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      ...values.flatMap((v, i) => ["-v", "x" + i + "=" + v]),
    ],
    { input: "set role authenticated; " + query, encoding: "utf8" },
  ).trim();

await verificaMobile({
  socketSql: sql,
  companyId: "00000000-0000-0000-0000-000000000001",
  anagraficaId: "00000000-0000-0000-0000-000000000002",
});
