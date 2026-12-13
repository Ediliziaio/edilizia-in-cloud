import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const sql = name => readFile(new URL("../../supabase/migrations/" + name, import.meta.url), "utf8");
const base = await sql("20290826160000_moduli_cantiere_libreria_proposta.sql");
const tabella = base.match(/create table if not exists public\.moduli_cantiere_libreria \([\s\S]*?\n\);/i);
assert(tabella);
const migrazione = await sql("20291213214000_modelli_rapportino_interventi.sql");
const db = new PGlite();
try {
  await db.exec("create schema auth; create table auth.users(id uuid primary key);" + tabella[0]);
  const leggi = async () => (await db.query("select * from public.moduli_cantiere_libreria order by codice")).rows;
  await db.exec("begin;" + migrazione + " rollback;");
  assert.deepEqual(await leggi(), []);
  await db.exec(migrazione);
  const righe = await leggi();
  assert.deepEqual(righe.map(r => r.codice), ["manutenzioni", "trasporti"]);
  assert(righe.every(r => r.tipo === "rapportino" && r.di_sistema && r.schema.formato === 1));
  await db.exec("update public.moduli_cantiere_libreria set attivo=false, nome='Personalizzato' where codice='trasporti'");
  const prima = await leggi();
  await db.exec(migrazione);
  assert.deepEqual(await leggi(), prima);
  console.log("PASS modelli interventi, rollback, riapplicazione e personalizzazione conservata");
} finally {
  await db.close();
}
