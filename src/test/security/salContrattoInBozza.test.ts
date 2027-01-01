/** Un SAL non si approva col contratto in bozza: la regola del database e quella dell'app, a confronto su ogni caso. */
import { PGlite } from "@electric-sql/pglite";
import { existsSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { contrattoDaFirmare } from "@/lib/subappaltatori/salDaContratto";

const NOME = "20300219090000_sal_solo_con_contratto_pronto.sql";
const sql = readFileSync([`supabase/migrations/${NOME}`, `supabase/migrations-pending/${NOME}`].find(existsSync)!, "utf8");
const A = "00000000-0000-4000-a000-000000000001", C = "00000000-0000-4000-a000-000000000002", U = "00000000-0000-4000-a000-000000000003";
let db: PGlite;
const contratto = (stato: string, firmato_il: string | null = null, senza_documento = false) =>
  db.query("update public.contratti_subappalto set stato=$1, firmato_il=$2, senza_documento=$3", [stato, firmato_il, senza_documento]);
const utente = (id: string) => db.query("select set_config('prova.utente',$1,false)", [id]);
const registra = (stato: string) => db.query("insert into public.sal_subappaltatori(company_id,contratto_id,stato) values($1,$2,$3)", [A, C, stato]);
const passa = (stato: string) => db.query("update public.sal_subappaltatori set stato=$1", [stato]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('prova.utente',true),'')::uuid$$;
    create table public.contratti_subappalto(id uuid primary key, company_id uuid, stato text, firmato_il timestamptz, senza_documento boolean not null default false);
    create table public.sal_subappaltatori(id uuid primary key default gen_random_uuid(), company_id uuid, contratto_id uuid, stato text, note text);
    insert into public.contratti_subappalto values('${C}','${A}','bozza',null,false);`);
  await db.exec(sql);
  await db.exec(sql); // si può rilanciare
}, 60_000);
afterAll(() => db.close());
beforeEach(async () => { await db.exec("truncate public.sal_subappaltatori"); await utente(U); await contratto("bozza"); });

it("app e database danno la stessa risposta su ogni contratto", async () => {
  for (const stato of ["bozza", "attivo", "sospeso", "completato", "risolto"])
    for (const firmato of [null, "2027-01-01T10:00:00Z"])
      for (const senza of [false, true]) {
        await db.exec("truncate public.sal_subappaltatori");
        await contratto(stato, firmato, senza);
        await registra("ricevuto");
        const bloccato = await passa("verificato").then(() => false, (e: Error) => { expect(e.message).toMatch(/ancora in bozza/); return true; });
        expect(bloccato, `${stato} ${firmato} ${senza}`).toBe(contrattoDaFirmare({ stato, firmato_il: firmato, senza_documento: senza }));
      }
});

it("in bozza non si registra nemmeno un SAL già verificato, ma uno da verificare o contestato sì", async () => {
  await expect(registra("verificato")).rejects.toThrow(/ancora in bozza/);
  await registra("ricevuto");
  await passa("contestato");
  await expect(passa("verificato")).rejects.toThrow(/ancora in bozza/);
});

it("lo storico non si tocca: i SAL già approvati si pagano, e si toglie il pagamento", async () => {
  await contratto("attivo"); await registra("verificato"); await contratto("bozza");
  await passa("verificato"); await passa("pagato"); await passa("verificato");
  await db.query("update public.sal_subappaltatori set note='x'");
});

it("importazioni senza utente passano; la funzione non si può chiamare dal browser", async () => {
  await utente(""); await registra("verificato");
  const r = await db.query<{ a: boolean; b: boolean }>("select has_function_privilege('anon','public.sal_sub_contratto_pronto()','execute') a, has_function_privilege('authenticated','public.sal_sub_contratto_pronto()','execute') b");
  expect(r.rows[0]).toEqual({ a: false, b: false });
});
