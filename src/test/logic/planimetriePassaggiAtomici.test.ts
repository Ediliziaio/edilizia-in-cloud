import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [azienda, pianta, voce, computo, preventivo, utente] = [1,2,3,4,5,6].map(id);
let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql as $$select '${utente}'::uuid$$;
    create function public.puo_modificare_computo(uuid) returns boolean language sql as $$select true$$;
    create table planimetrie(id uuid primary key, company_id uuid, versione_corrente integer, quote_id uuid, contact_id uuid, deleted_at timestamp);
    create table planimetrie_versioni(planimetria_id uuid, company_id uuid, numero int, quantita jsonb);
    create table computo_uploads(id uuid primary key,company_id uuid,stato text,totale_calcolato numeric);
    create table computo_voci_estratte(id uuid primary key, company_id uuid, computo_upload_id uuid, quantita numeric,
      prezzo_unitario_computo numeric,unita_misura text,is_detrazione boolean,importo_computo numeric,is_modified boolean);
    create table computo_voci_misure(company_id uuid,voce_id uuid,ordine integer,descrizione text,quantita numeric,
      planimetria_id uuid,planimetria_versione int,planimetria_chiavi text[]);
    create table quotes(id uuid primary key,company_id uuid,quote_number text,status text,title text,contact_id uuid,created_by uuid,
      deleted_at timestamp,signed_at timestamp);
    create table quote_items(quote_id uuid, items jsonb);
    create function public.generate_quote_number(uuid) returns text language sql as $$select 'P-1'::text$$;
    create function public.save_quote_items_atomic(uuid,uuid,jsonb) returns jsonb language plpgsql as $$
    begin
      insert into public.quote_items values($1,$3);
      return jsonb_build_object('ok',true,'inserted',case when $3->0->>'name'='errore' then 0 else jsonb_array_length($3) end);
    end;$$;
    grant select,insert,update on all tables in schema public to authenticated;
    alter table quotes enable row level security;
    create policy propria on quotes for all to authenticated using (company_id='${azienda}');
  `);
  const sql = readFileSync("supabase/migrations/20300202111000_planimetria_passaggi_atomici.sql", "utf8");
  await db.exec(sql);
  await db.exec(sql);
}, 60000);
afterAll(async () => db.close());
beforeEach(async () => {
  await db.exec(`
    reset role;
    truncate planimetrie, planimetrie_versioni, computo_uploads, computo_voci_estratte, computo_voci_misure, quotes, quote_items;
    insert into planimetrie values ('${pianta}','${azienda}',2,null,null,null);
    insert into planimetrie_versioni values ('${pianta}','${azienda}',2,'{"a":{"valore":2.005,"unita":"mq"},"b":{"valore":3,"unita":"mq"}}');
    insert into computo_uploads values ('${computo}','${azienda}','bozza',10);
    insert into computo_voci_estratte values ('${voce}','${azienda}','${computo}',1,10,'m²',false,10,false);
    set role authenticated;
  `);
});
const misura = { chiave: "a", descrizione: "Sala", quantita: 2.01 };
const attesa = { quantita: 1, prezzo: 10, unita: "m²", detrazione: false };
const aggiungi = (righe = [misura], voceAttesa = attesa, versione = 2) => db.query(
  "select planimetria_inserisci_misure($1,$2,$3,$4,$5,$6,$7)",
  [azienda,computo,voce,pianta,versione,JSON.stringify(voceAttesa),JSON.stringify(righe)]);
const crea = (nome = "Posa", versione = 2, aziendaId = azienda) => db.query(
  "select planimetria_crea_preventivo($1,$2,$3,$4,'Lavori',null,$5) as esito",
  [aziendaId,pianta,versione,preventivo,JSON.stringify([{name:nome,quantity:3,unit_price:8}])]);
const stato = async () => (await db.query(`select (select count(*)::int from computo_voci_misure) misure,
  (select totale_calcolato::float from computo_uploads) totale, (select count(*)::int from quotes) bozze,
  (select count(*)::int from quote_items) righe, (select quote_id from planimetrie) collegamento`)).rows[0];

it("preserva la parte manuale e blocca una seconda importazione", async () => {
  await aggiungi();
  await expect(aggiungi([misura], {...attesa, quantita:3.01})).rejects.toThrow(/già presente/);
  expect(await stato()).toMatchObject({misure:1, totale:30.1});
});
it("non lascia la prima misura se la seconda è cambiata", async () => {
  await expect(aggiungi([misura,{...misura,chiave:"b"}])).rejects.toThrow(/diversa/);
  expect(await stato()).toMatchObject({misure:0, totale:10});
});
it("blocca versione vecchia, prezzo mutato e computo contrattuale", async () => {
  await expect(aggiungi([misura],attesa,1)).rejects.toThrow(/Pianta cambiata/);
  await expect(aggiungi([misura],{...attesa,prezzo:12})).rejects.toThrow(/Voce modificata/);
  await db.exec("update computo_uploads set stato='contrattuale'");
  await expect(aggiungi()).rejects.toThrow(/non modificabile/);
  expect(await stato()).toMatchObject({misure:0, totale:10});
});
it("verifica il segno delle detrazioni", async () => {
  await db.exec("update computo_voci_estratte set is_detrazione=true,quantita=-1");
  const negativa = {...attesa,quantita:-1,detrazione:true};
  await expect(aggiungi([misura],negativa)).rejects.toThrow(/diversa/);
  await aggiungi([{...misura,quantita:-2.01}],negativa);
  expect(await stato()).toMatchObject({misure:1, totale:-30.1});
});
it("annulla creazione e righe se il conteggio non torna", async () => {
  await expect(crea("errore")).rejects.toThrow(/incompleto/);
  expect(await stato()).toMatchObject({bozze:0,righe:0,collegamento:null});
});
it("recupera la risposta persa senza duplicare la bozza", async () => {
  await crea();
  expect((await crea()).rows[0]).toMatchObject({esito:{recuperato:true,id:preventivo}});
  expect(await stato()).toMatchObject({bozze:1,righe:1,collegamento:preventivo});
});
it("non sostituisce un collegamento precedente", async () => {
  await db.exec(`update planimetrie set quote_id='${id(9)}'`);
  expect((await crea()).rows[0]).toMatchObject({esito:{collegato:false}});
  expect(await stato()).toMatchObject({bozze:1,righe:1,collegamento:id(9)});
});
it("blocca preventivi con azienda o versione errata", async () => {
  await expect(crea("Posa",1)).rejects.toThrow(/Versione/);
  await expect(crea("Posa",2,id(9))).rejects.toThrow(/non disponibile/);
  expect(await stato()).toMatchObject({bozze:0,righe:0});
});
