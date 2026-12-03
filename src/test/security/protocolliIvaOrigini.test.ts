import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

const pg = new PGlite();
const company = "00000000-0000-4000-8000-000000000001";
const documento = "00000000-0000-4000-8000-000000000002";
let sezionale: string;
beforeAll(async () => {
  await pg.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private;
    create function auth.uid() returns uuid language sql stable as $$select '${company}'::uuid$$;
    create function utente_bloccato() returns boolean language sql stable as $$select false$$;
    create function utente_e_cliente_esterno() returns boolean language sql stable as $$select false$$;
    create function get_my_company_id() returns uuid language sql stable as $$select '${company}'::uuid$$;
    create function user_can_access_company(uuid) returns boolean language sql stable as $$select $1='${company}'::uuid$$;
    create function puo_gestire_documento_fiscale(uuid,text) returns boolean language sql stable as $$select public.user_can_access_company($1)$$;
    create function user_can_read_accountant_company(uuid) returns boolean language sql stable as $$select false$$;
    create function contabilita_puo_scrivere(uuid) returns boolean language sql stable as $$select public.user_can_access_company($1)$$;
    create function contabilita_puo_leggere(uuid) returns boolean language sql stable as $$select public.user_can_access_company($1)$$;
    create table companies(id uuid primary key); insert into companies values('${company}');
    create table invoices(id uuid primary key,company_id uuid);
    create table documenti_fiscali(id uuid primary key,company_id uuid,sdi_stato text);
    create table test_vendite(id uuid,company_id uuid,deleted_at timestamptz,stato text,tipo text);
    create view fatture_vendite_iva as select * from test_vendite;
    create view private.cg_fatture_vendite_iva_fonti as select * from public.test_vendite;
    create table private.fattura_protocollo_fonti_ambigue(company_id uuid,id uuid,primary key(company_id,id));
    create table private.fattura_collisioni_candidati(archivio text,id uuid,revisione bigint);
    create table private.fattura_collisioni_segnalazioni(company_id uuid,archivio_a text,id_a uuid,archivio_b text,id_b uuid);
    create table private.fattura_collisioni_decisioni(company_id uuid,archivio_a text,id_a uuid,archivio_b text,id_b uuid,versione_a bigint,versione_b bigint,decisione text);
    create table fatture_ricevute(id uuid,company_id uuid,stato text);
    create table contabilita_esercizi(company_id uuid,anno int,chiuso_il timestamptz,stampato_fino_al date);`);
  await pg.exec(await readFile("supabase/migrations/20290421181000_iva_sezionali_protocolli.sql", "utf8"));
  await pg.exec(await readFile("supabase/migrations/20290803090000_fattura_rpc_implementazioni.sql", "utf8"));
  const sql = await readFile("supabase/migrations/20290803092100_fattura_collisioni_da_verificare.sql", "utf8");
  const helpers = sql.slice(sql.indexOf("create schema if not exists fatture_verifica_accesso;"), sql.indexOf("create function public.fattura_iva_documenti_protetti("));
  await pg.exec(helpers);
  await pg.exec(sql.slice(sql.indexOf("-- Modifica le implementazioni effettive conservando dispatcher, ACL e RLS."), sql.indexOf("-- Registro e controllo annuale leggono sotto la RLS.")));
  const result = await pg.query<{ id: string }>(`select public.iva_crea_sezionale('${company}','vendite','V','Vendite') id`);
  sezionale = result.rows[0].id;
  await pg.exec(`insert into invoices values('${documento}','${company}');
    insert into test_vendite values('${documento}','${company}',null,'emessa','fattura');`);
}, 30000);
afterAll(() => pg.close());

it("mantiene idempotente il protocollo di una vendita con fonte univoca", async () => {
  const query = `select (public.iva_assegna_protocollo('${sezionale}','${documento}','2026-03-01')).id id`;
  const a = await pg.query<{ id: string }>(query), b = await pg.query<{ id: string }>(query);
  expect(a.rows[0].id).toBe(b.rows[0].id);
});
it("una seconda fonte impedisce di attribuire anche un protocollo già esistente", async () => {
  await pg.exec(`insert into documenti_fiscali values('${documento}','${company}',null)`);
  await expect(pg.query(`select public.iva_assegna_protocollo('${sezionale}','${documento}','2026-03-01')`)).rejects.toThrow("Protocollo da verificare");
  expect((await pg.query<{ n: number }>("select count(*)::int n from iva_protocolli")).rows[0].n).toBe(1);
});
it("il confronto non è richiamabile dallo schema tecnico e nega aziende estranee", async () => {
  const result = await pg.query<{ accesso: boolean }>(`select has_schema_privilege('authenticated','fatture_verifica_accesso','USAGE') accesso`);
  expect(result.rows[0].accesso).toBe(false);
  await expect(pg.query(`select private.fattura_protocollo_ambiguo('00000000-0000-4000-8000-000000000099','${documento}')`)).rejects.toThrow("Accesso negato");
});


it("l’eleggibilità aggiornata non sopprime la fonte che la vecchia vista nascondeva", async () => {
  const id = "00000000-0000-4000-8000-000000000004";
  await pg.exec(`create or replace view public.fatture_vendite_iva as select * from test_vendite where id<>'${id}'::uuid;
    insert into invoices values('${id}','${company}');
    insert into test_vendite values('${id}','${company}',null,'issued','fattura');`);
  const result = await pg.query<{ id: string }>(`select (public.iva_assegna_protocollo('${sezionale}','${id}','2026-03-01')).id id`);
  expect(result.rows[0].id).toBeTruthy();
});
it("una nativa pagata ma scartata con spazi non riceve un protocollo", async () => {
  const id = "00000000-0000-4000-8000-000000000003";
  await pg.exec(`insert into documenti_fiscali values('${id}','${company}',' NS ');
    insert into test_vendite values('${id}','${company}',null,'pagata','fattura');`);
  await expect(pg.query(`select public.iva_assegna_protocollo('${sezionale}','${id}','2026-03-01')`)).rejects.toThrow("Documento di vendita non disponibile");
});
it("l’evidenza storica sospende il vecchio protocollo anche dopo la rimozione della controparte", async () => {
  await pg.exec(`insert into private.fattura_protocollo_fonti_ambigue values('${company}','${documento}'); delete from invoices where id='${documento}';`);
  const result = await pg.query<{ ambiguo: boolean }>(`select private.fattura_protocollo_ambiguo('${company}','${documento}') ambiguo`);
  expect(result.rows[0].ambiguo).toBe(true);
  await expect(pg.query(`select public.iva_assegna_protocollo('${sezionale}','${documento}','2026-03-01')`)).rejects.toThrow("Protocollo da verificare");
});


it("una collisione estranea non blocca il protocollo, mentre una coppia del documento richiede Distinti", async () => {
  const id = "00000000-0000-4000-8000-000000000005";
  const a = "00000000-0000-4000-8000-000000000010", b = "00000000-0000-4000-8000-000000000011";
  await pg.exec(`insert into private.fattura_collisioni_candidati values ('invoices','${a}',10),('documenti_fiscali','${b}',11),('invoices','${id}',12);
    insert into private.fattura_collisioni_segnalazioni values ('${company}','invoices','${a}','documenti_fiscali','${b}');
    insert into invoices values('${id}','${company}');
    insert into test_vendite values('${id}','${company}',null,'issued','fattura');`);
  const query = `select public.iva_assegna_protocollo('${sezionale}','${id}','2026-03-01')`;
  await expect(pg.query(query)).resolves.toBeTruthy();
  await pg.exec(`insert into private.fattura_collisioni_segnalazioni values('${company}','invoices','${id}','documenti_fiscali','${b}')`);
  await expect(pg.query(query)).rejects.toThrow("Documenti potenzialmente sovrapposti");
  await pg.exec(`insert into private.fattura_collisioni_decisioni values('${company}','invoices','${id}','documenti_fiscali','${b}',12,11,'distinti')`);
  await expect(pg.query(query)).resolves.toBeTruthy();
});
