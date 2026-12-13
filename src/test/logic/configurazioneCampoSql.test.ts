/// <reference types="node" />
// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

const db = new PGlite();
const sql = (nome:string) => readFileSync("supabase/migrations/"+nome+".sql","utf8");
const azienda = "00000000-0000-4000-8000-000000000001";
const regole = {chiCompila:"capo", oreDalle:"timbrature"};
const rapporto = {tipo:"rapportino", nome:"Squadra", attivo:true, schema:{campi:[] as unknown[]}};
const verbale = {...rapporto,tipo:"verbale",nome:"Consegna"};
const salva = (modelli:unknown[], id=azienda, scelte:unknown=regole) => db.query<{esito:{modelli:Record<string,string>}}>(
  "select campo_configurazione_salva($1,$2,$3) esito", [id,scelte === null ? null : JSON.stringify(scelte),JSON.stringify(modelli)]);
const conteggi = async () => (await db.query("select (select count(*)::int from campo_regole_azienda) regole, count(*)::int modelli from moduli_cantiere")).rows[0];

beforeAll(async () => {
  const reg = sql("20290822200000_campo_cantieri_non_assegnati");
  const mod = sql("20290825100000_moduli_cantiere_multipli");
  const permessi = mod.slice(mod.indexOf("create or replace function private.moduli_cantiere_assert_config("),mod.indexOf("revoke all on function private.moduli_cantiere_assert_config("));
  await db.exec(`
    create role anon; create role authenticated; create schema auth; create schema private;
    create function auth.uid() returns uuid language sql as $$select '${azienda}'::uuid$$;
    create function get_my_company_id() returns uuid language sql as $$select '${azienda}'::uuid$$;
    create function user_can_access_company(uuid) returns boolean language sql as $$select $1=public.get_my_company_id()$$;
    create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $3=public.get_my_company_id()$$;
    create function campo_e_ufficio(uuid) returns boolean language sql as $$select true$$;
    create function utente_bloccato() returns boolean language sql as $$select false$$;
    create function utente_sola_lettura(uuid) returns boolean language sql as $$select coalesce(current_setting('test.lettura',true),'')='si'$$;
    create function assert_company_access(uuid) returns void language plpgsql as $$begin
      if not public.user_can_access_company($1) then raise insufficient_privilege; end if;
    end$$;
    ${permessi}
    create function moduli_cantiere_conta_uso(uuid,text) returns jsonb language sql as $$select '{}'::jsonb$$;
    create table campo_regole_azienda(company_id uuid primary key,chi_compila text,ore_dalle text,avviso_scostamento_minuti integer,
      giorni_indietro_rapportino integer,cantieri_non_assegnati text,autoassegnazione_chi text,aggiornato_il timestamptz,aggiornato_da uuid);
    create table moduli_cantiere(id uuid primary key default gen_random_uuid(),company_id uuid,tipo text,nome text,schema jsonb,
      attivo boolean,predefinito boolean,aggiornato_il timestamptz,aggiornato_da uuid,deleted_at timestamptz);
    grant usage on schema auth to authenticated;
    grant select on moduli_cantiere,campo_regole_azienda to authenticated;
    ${reg.slice(reg.indexOf("create or replace function public.campo_regole_azienda_leggi("),reg.indexOf("revoke all on function public.campo_regole_azienda_salva("))}
    ${mod.slice(mod.indexOf("create or replace function public.moduli_cantiere_salva("),mod.indexOf("revoke all on function public.moduli_cantiere_salva("))}
    ${sql("20291213150100_salva_configurazione_campo")}
  `);
});
beforeEach(async () => { await db.exec("reset role; truncate moduli_cantiere,campo_regole_azienda; set role authenticated;"); });
afterAll(async () => { await db.close(); });

it("salva entrambe le categorie con le regole e modifica senza duplicare", async () => {
  const ids = (await salva([verbale,rapporto])).rows[0].esito.modelli;
  expect(Object.keys(ids).sort()).toEqual(["rapportino","verbale"]);
  await salva([{...rapporto,id:ids.rapportino,nome:"Modificato"}], azienda, null);
  expect(await conteggi()).toEqual({regole:1,modelli:2});
  expect((await db.query("select nome from moduli_cantiere where tipo='rapportino'")).rows[0]).toEqual({nome:"Modificato"});
});
it("il secondo modello invalido annulla tutte le scritture",async () => {
  await expect(salva([rapporto,{...verbale,nome:" "}])).rejects.toMatchObject({code:"22023"});
  expect(await conteggi()).toEqual({regole:0,modelli:0});
});
it("rifiuta la ripetizione dopo risposta persa e conserva le regole originali",async () => {
  await salva([rapporto]);
  await expect(salva([rapporto],azienda,{...regole,chiCompila:"ognuno"})).rejects.toMatchObject({code:"22023"});
  expect((await db.query("select chi_compila from campo_regole_azienda")).rows).toEqual([{chi_compila:"capo"}]);
  expect(await conteggi()).toEqual({regole:1,modelli:1});
});
it("rifiuta due bozze dello stesso tipo",async () => {
  await expect(salva([rapporto,{...rapporto,nome:"Altro"}])).rejects.toMatchObject({code:"22023"});
  expect(await conteggi()).toEqual({regole:0,modelli:0});
});
it("rifiuta azienda diversa e ruolo anonimo",async () => {
  await expect(salva([rapporto],azienda.slice(0,-1)+"2")).rejects.toMatchObject({code:"42501"});
  expect(await conteggi()).toEqual({regole:0,modelli:0});
  await db.exec("reset role; set role anon");
  await expect(salva([rapporto])).rejects.toMatchObject({code:"42501"});
});
it("il vincolo di sola lettura impedisce anche la scrittura parziale delle regole",async () => {
  await db.exec("set test.lettura='si'");
  try {
    await expect(salva([rapporto])).rejects.toMatchObject({code:"42501"});
    expect(await conteggi()).toEqual({regole:0,modelli:0});
  } finally { await db.exec("reset test.lettura"); }
});
