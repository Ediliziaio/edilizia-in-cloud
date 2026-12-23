import { afterAll, beforeAll, beforeEach, it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
const collega = "dddddddd-dddd-4ddd-dddd-dddddddddddd", assistenza = "eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee";
const pg = new PGlite();
const company = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa",
  other = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb",
  invoice = "cccccccc-cccc-4ccc-cccc-cccccccccccc";
let storia: { user_id: string }[] = [];
beforeAll(async () => {
  await pg.exec(`create role anon;create role authenticated;create schema auth;create schema private;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
 create function utente_bloccato() returns boolean language sql stable as $$select coalesce(current_setting('test.blocked',true),'')='true'$$;
 create table fatture_ricevute(id uuid primary key,company_id uuid,stato text,company_cost_id uuid,pagata_il date,note_interne text);
 alter table fatture_ricevute enable row level security;
 create policy tenant on fatture_ricevute for all to authenticated using(company_id=current_setting('test.company')::uuid) with check(company_id=current_setting('test.company')::uuid);
 grant usage on schema public,auth to authenticated;grant select,update on fatture_ricevute to authenticated;
 create role service_role;create type app_role as enum('super_admin','staff');
 create table auth.users(id uuid primary key);create table companies(id uuid primary key);
 create table profiles(id uuid primary key,first_name text,last_name text);
 create table user_action_log(id bigserial,company_id uuid,user_id uuid,azione text,tabella text,record_id text,campi_modificati text[],created_at timestamptz);
 insert into auth.users values('${invoice}'),('${collega}'),('${assistenza}');insert into companies values('${company}'),('${other}');
 insert into profiles values('${invoice}','Daniela','Prova'),('${collega}','Chiara','Prova');
 create function has_role(p_user uuid,p_role app_role) returns boolean language sql stable as $$select p_user='${assistenza}' and p_role='super_admin'$$;
 create function get_my_company_id() returns uuid language sql stable as $$select current_setting('test.company')::uuid$$;
 create function puo_vedere_documenti_fornitore() returns boolean language sql stable as $$select coalesce(current_setting('test.documenti',true),'')<>'no'$$;`);
  await pg.exec(
    await readFile(
      "supabase/migrations/20290317103000_fatture_ricevute_stato_lettura.sql",
      "utf8",
    ),
  );
  const conservaLettura = await readFile("supabase/migrations/20290423108000_conserva_lettura_fatture_contabilizzate.sql", "utf8");
  await pg.exec(conservaLettura);
  await pg.exec(conservaLettura);
  await pg.exec(
    await readFile(
      "supabase/migrations/20290317103000_fatture_ricevute_stato_lettura.sql",
      "utf8",
    ),
  );
  // Storia nel registro: conta l'apertura, non la contabilizzazione né l'assistenza.
  await pg.exec(`insert into fatture_ricevute(id,company_id,stato,da_leggere) values('${invoice}','${company}','letta',false);
    insert into user_action_log(company_id,user_id,azione,tabella,record_id,campi_modificati,created_at) values
    ('${company}','${invoice}','update','fatture_ricevute','${invoice}','{da_leggere,stato}','2026-12-10'),
    ('${company}','${collega}','update','fatture_ricevute','${invoice}','{company_cost_id,da_leggere}','2026-12-11'),
    ('${company}','${assistenza}','update','fatture_ricevute','${invoice}','{da_leggere,stato}','2026-12-12');`);
  const chiHaAperto = await readFile("supabase/migrations/20300118100000_fatture_ricevute_chi_ha_aperto.sql", "utf8");
  await pg.exec(`begin;${chiHaAperto};commit;`);
  storia = (await pg.query<{ user_id: string }>("select user_id from fatture_ricevute_letture")).rows;
  await pg.exec(`begin;${chiHaAperto};commit;`);
});
beforeEach(async () => {
  await pg.exec(
    `reset role;truncate fatture_ricevute cascade;insert into fatture_ricevute values('${invoice}','${company}','non_letta',null,null,'Nota già presente',null);select set_config('test.user','${invoice}',false);select set_config('test.company','${company}',false);select set_config('test.blocked','false',false);select set_config('test.documenti','',false);set role authenticated;`,
  );
});
afterAll(() => pg.close());
async function mark(unread: boolean, co = company) {
  return (
    await pg.query<{ r: { stato: string; da_leggere: boolean } }>(
      "select fattura_ricevuta_lettura($1,$2,$3) r",
      [co, invoice, unread],
    )
  ).rows[0].r;
}
it("aprire segna letta; la scelta manuale può rimettere non letta e poi una nuova apertura la rilegge", async () => {
  expect(await mark(false)).toMatchObject({
    stato: "letta",
    da_leggere: false,
  });
  expect(await mark(true)).toMatchObject({
    stato: "non_letta",
    da_leggere: true,
  });
  expect(await mark(false)).toMatchObject({
    stato: "letta",
    da_leggere: false,
  });
});
it("contabilizzazione, rifiuto, pagamento e note non cambiano marcando la lettura", async () => {
  for (const state of ["contabilizzata", "rifiutata"]) {
    await pg.exec(
      `reset role;update fatture_ricevute set stato='${state}',company_cost_id='${other}',pagata_il='2026-11-12';set role authenticated;`,
    );
    expect((await mark(true)).stato).toBe(state);
    expect((await mark(false)).stato).toBe(state);
    const row = (
      await pg.query<{
        company_cost_id: string;
        pagata_il: string;
        note_interne: string;
      }>("select company_cost_id,pagata_il,note_interne from fatture_ricevute")
    ).rows[0];
    expect(row.company_cost_id).toBe(other);
    expect(row.note_interne).toBe("Nota già presente");
  }
});
it("non sovrascrive una contabilizzazione effettuata dopo la lettura della lista", async () => {
  await pg.exec(
    "reset role;update fatture_ricevute set stato='contabilizzata';set role authenticated;",
  );
  expect((await mark(false)).stato).toBe("contabilizzata");
});
it("una fattura mai letta resta da leggere quando viene contabilizzata", async () => {
  await pg.exec(`update fatture_ricevute set stato='contabilizzata',company_cost_id='${other}'`);
  const row = (await pg.query<{stato:string;da_leggere:boolean;company_cost_id:string}>("select stato,da_leggere,company_cost_id from fatture_ricevute")).rows[0];
  expect(row).toEqual({stato:'contabilizzata',da_leggere:true,company_cost_id:other});
  expect(await mark(false)).toEqual({id:invoice,stato:'contabilizzata',da_leggere:false});
});
it("preserva sia una lettura precedente sia la scelta esplicita di rimettere non letta", async () => {
  await mark(false);
  await pg.exec("update fatture_ricevute set stato='contabilizzata'");
  expect((await pg.query<{da_leggere:boolean}>("select da_leggere from fatture_ricevute")).rows[0].da_leggere).toBe(false);
  await mark(true);
  expect((await pg.query<{stato:string;da_leggere:boolean}>("select stato,da_leggere from fatture_ricevute")).rows[0]).toEqual({stato:'contabilizzata',da_leggere:true});
});
it("rispetta azienda, RLS e blocco utente", async () => {
  await expect(mark(false, other)).rejects.toThrow(/non disponibile/);
  await pg.exec("select set_config('test.blocked','true',false)");
  await expect(mark(false)).rejects.toThrow(/non autorizzata/);
});

const persona = (id: string) => pg.exec(`select set_config('test.user','${id}',false)`);
const apri = async (co = company) => (await pg.query<{ r: { id: string; stato: string; da_leggere: boolean } }>("select fattura_ricevuta_aperta($1,$2) r", [co, invoice])).rows[0].r;
const lettori = async () => ((await pg.query<{ r: Record<string, { id: string; nome: string }[]> }>("select fatture_ricevute_lettori($1) r", [company])).rows[0].r[invoice] ?? []).map((l) => l.nome);

it("dal registro ricostruisce solo chi ha aperto davvero", () => {
  expect(storia).toEqual([{ user_id: invoice }]);
});
it("l'assistenza guarda la fattura senza segnarla letta", async () => {
  await persona(assistenza);
  expect(await apri()).toEqual({ id: invoice, stato: "non_letta", da_leggere: true });
  expect(await lettori()).toEqual([]);
  await mark(false);
  expect(await lettori()).toEqual([]);
});
it("resta il nome di ognuno, anche di chi apre una fattura già letta, una volta sola", async () => {
  expect(await apri()).toEqual({ id: invoice, stato: "letta", da_leggere: false });
  await persona(collega);
  await apri(); await apri();
  expect(await lettori()).toEqual(["Daniela Prova", "Chiara Prova"]);
});
it("il segno a mano registra chi l'ha messo, e «non letta» azzera i nomi", async () => {
  await mark(false);
  expect(await lettori()).toEqual(["Daniela Prova"]);
  await mark(true);
  expect(await lettori()).toEqual([]);
});
it("contabilizzare una fattura mai aperta non registra nessun lettore", async () => {
  await pg.exec("update fatture_ricevute set stato='contabilizzata'");
  expect(await lettori()).toEqual([]);
  expect(await apri()).toEqual({ id: invoice, stato: "contabilizzata", da_leggere: false });
});
it("aprire ed elencare rispettano azienda, permesso e blocco; la tabella non si scrive a mano", async () => {
  await expect(apri(other)).rejects.toThrow(/non disponibile/);
  await expect(pg.exec(`insert into fatture_ricevute_letture values('${invoice}','${collega}','${company}')`)).rejects.toThrow(/permission denied/);
  await pg.exec("select set_config('test.documenti','no',false)");
  await expect(apri()).rejects.toThrow(/non disponibile/);
  await expect(lettori()).rejects.toThrow(/non disponibili/);
  await pg.exec("select set_config('test.documenti','',false);select set_config('test.blocked','true',false)");
  await expect(apri()).rejects.toThrow(/non disponibile/);
});
