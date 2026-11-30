import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
const uuid = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [azienda, altra, fornitore, estraneo, utente] = [1, 2, 3, 4, 5].map(uuid);
let db: PGlite;
const salva = (company = azienda, supplier = fornitore, campo = "codice_articolo", corretto = "BOX") =>
  db.query<{ id: string }>("select public.ocr_correzione_salva($1,$2,$3,'B0X',$4) as id", [company, supplier, campo, corretto]);
const elenca = (company = azienda, supplier = fornitore) => db.query("select * from public.ocr_correzioni_elenca($1,$2)", [company, supplier]);
const togli = (id: string, company = azienda, supplier = fornitore) => db.query<{ tolta: boolean }>("select public.ocr_correzione_togli($1,$2,$3) as tolta", [company, supplier, id]);

beforeAll(async () => {
  db = new PGlite(); await db.waitReady;
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user',true),'')::uuid $$;
    create table public.companies(id uuid primary key);
    create table public.suppliers(id uuid primary key,company_id uuid references public.companies);
    create function public.user_can_access_company(c uuid) returns boolean language sql stable as $$ select c::text=current_setting('test.company',true) $$;
    create function public.utente_bloccato() returns boolean language sql stable as $$ select current_setting('test.blocked',true)='true' $$;
    create function public.utente_e_cliente_esterno() returns boolean language sql stable as $$ select current_setting('test.external',true)='true' $$;
    create function public.utente_sola_lettura(c uuid) returns boolean language sql stable as $$ select current_setting('test.readonly',true)='true' $$;
    create function public.aziende_con_permesso(p text) returns uuid[] language sql stable as $$ select case when current_setting('test.purchasing',true)='true' then array[current_setting('test.company',true)::uuid] else array[]::uuid[] end $$;
    create function public.puo_registrare_costi(c uuid) returns boolean language sql stable as $$ select current_setting('test.costs',true)='true' and public.user_can_access_company(c) $$;
    create function public.e_super_admin_dentro(c uuid) returns boolean language sql stable as $$ select false $$;
    grant usage on schema public,auth to authenticated,anon;
    grant select on public.suppliers to authenticated;
  `);
  await db.exec(readFileSync("supabase/migrations/20290709100000_ocr_memoria_correzioni_fornitore.sql", "utf8"));
}, 60000);
beforeEach(async () => {
  await db.exec(`reset role; truncate companies cascade;
    insert into companies values('${azienda}'),('${altra}');
    insert into suppliers values('${fornitore}','${azienda}'),('${estraneo}','${altra}');
    select set_config('test.user','${utente}',false),set_config('test.company','${azienda}',false),set_config('test.purchasing','true',false),set_config('test.costs','false',false),set_config('test.blocked','false',false),set_config('test.external','false',false),set_config('test.readonly','false',false);
    set role authenticated;`);
});
afterAll(async () => { await db?.close(); });

it("RPC invoker: salva, aggiorna senza duplicati e rimuove una regola autorizzata", async () => {
  const id = (await salva()).rows[0].id;
  expect((await salva(azienda, fornitore, "codice_articolo", "BOX-2")).rows[0].id).toBe(id);
  expect((await elenca()).rows).toMatchObject([{ corretto: "BOX-2", created_by: utente }]);
  expect((await togli(id)).rows[0].tolta).toBe(true);
  expect((await elenca()).rows).toEqual([]);
});
it("isola aziende e fornitori su RPC e accesso diretto alla tabella", async () => {
  const id = (await salva()).rows[0].id;
  await expect(salva(altra, estraneo)).rejects.toThrow(/row-level security/);
  await expect(salva(azienda, estraneo)).rejects.toThrow(/row-level security/);
  expect((await elenca(altra, estraneo)).rows).toEqual([]);
  expect((await togli(id, azienda, estraneo)).rows[0].tolta).toBe(false);
  await db.exec(`select set_config('test.company','${altra}',false)`);
  expect((await db.query("select * from public.ocr_correzioni_fornitore")).rows).toEqual([]);
  expect((await togli(id)).rows[0].tolta).toBe(false);
});
it("sola lettura può consultare ma non cambiare né cancellare", async () => {
  const id = (await salva()).rows[0].id;
  await db.exec("select set_config('test.readonly','true',false)");
  expect((await elenca()).rows).toHaveLength(1);
  await expect(salva()).rejects.toThrow(/row-level security/);
  expect((await togli(id)).rows[0].tolta).toBe(false);
});
it.each(["blocked", "external"])("un account %s non accede anche se ha permessi acquisti", async flag => {
  await salva(); await db.exec(`select set_config('test.${flag}','true',false)`);
  expect((await elenca()).rows).toEqual([]);
  await expect(salva()).rejects.toThrow(/row-level security/);
});
it("richiede permessi acquisti oppure registrazione costi", async () => {
  await db.exec("select set_config('test.purchasing','false',false)");
  await expect(salva()).rejects.toThrow(/row-level security/);
  await db.exec("select set_config('test.costs','true',false)");
  await salva(); expect((await elenca()).rows).toHaveLength(1);
});
it.each(["quantita", "prezzo_unitario", "data", "partita_iva", "importo"])("rifiuta il campo %s anche via RPC", async campo => {
  await expect(salva(azienda, fornitore, campo)).rejects.toThrow(/deve essere letto dal documento/);
  await expect(db.query("insert into ocr_correzioni_fornitore(company_id,supplier_id,campo,originale,corretto) values($1,$2,$3,'1','2')", [azienda, fornitore, campo])).rejects.toThrow(/check constraint/);
});
it("non consente di falsificare l'autore né l'esecuzione anonima", async () => {
  await expect(db.query("insert into ocr_correzioni_fornitore(company_id,supplier_id,campo,originale,corretto,created_by) values($1,$2,'descrizione','x','y',$3)", [azienda, fornitore, uuid(99)])).rejects.toThrow(/row-level security/);
  await db.exec("set role anon");
  await expect(elenca()).rejects.toThrow(/permission denied/);
  await expect(salva()).rejects.toThrow(/permission denied/);
  await expect(db.query("select * from ocr_correzioni_fornitore")).rejects.toThrow(/permission denied/);
});
it("normalizza spazi e maiuscole senza creare regole doppie", async () => {
  await salva();
  await db.query("select public.ocr_correzione_salva($1,$2,'codice_articolo',' b0x ','BOX-3')", [azienda, fornitore]);
  expect((await elenca()).rows).toHaveLength(1);
});
