// Schema sintetico e risolutori dei permessi simulati, in memoria. Nessuna connessione esterna.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const sql = readFileSync(new URL("./urban-generale-fixture.sql",import.meta.url),"utf8")
  .replace(/^\\i (.*)$/gm,(_,path)=>readFileSync(new URL("../"+path,import.meta.url),"utf8"));
const db = new PGlite();
try {
  await db.exec(sql);
  console.log("OK · quattro profili, due aziende, acconto, fotografia manuale e rollback");
} finally {
  await db.close();
}
