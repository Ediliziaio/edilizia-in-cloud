import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const migration = readFileSync("supabase/migrations/20290808200000_fattura_correzioni_prima_sdi.sql", "utf8");
const bloccoReinvio = readFileSync("supabase/migrations/20290808220000_sdi_reinvio_blocca_modifiche.sql", "utf8");
const azienda = "10000000-0000-4000-8000-000000000001";
const altra = "20000000-0000-4000-8000-000000000001";
const documento = "10000000-0000-4000-8000-000000000002";
function funzione(file: string, nome: string) {
  const source = readFileSync("supabase/migrations/" + file, "utf8");
  const start = source.search(new RegExp("create or replace function public\\." + nome + "\\(", "i"));
  if (start < 0) throw new Error(nome);
  return source.slice(start, source.indexOf("$function$;", source.indexOf("$function$", start) + 10) + 11);
}
async function setup(wrapped = false) {
  const db = new PGlite();
  await db.exec(`
    create schema auth; create schema private; create role authenticated; create role service_role;
    create function auth.uid() returns uuid language sql stable as $$select '${documento}'::uuid$$;
    create function auth.role() returns text language sql stable as $$select 'authenticated'::text$$;
    create table documenti_fiscali(id uuid primary key default gen_random_uuid(), company_id uuid, tipo text default 'fattura',
      numero text default 'DEMO-1', numero_progressivo integer default 1, anno integer default 2026, serie text default 'DEMO',
      data_emissione date default '2026-12-01', created_at timestamptz default now(), updated_at timestamptz default now(),
      stato text default 'emessa', data_scadenza date, scadenze_pagamento jsonb default '[{"numero_rata":1,"importo":100,"pagato":false,"data_scadenza":"2027-01-10"}]',
      sdi_stato text, sdi_id_trasmissione text, sdi_identificativo text, sdi_notifica_tipo text, sdi_data_consegna timestamptz,
      importo_pagato numeric default 0, pagato_at timestamptz, deleted_at timestamptz, documento_correlato_id uuid,
      totale_documento numeric default 100, totale_da_pagare numeric default 100, imponibile_totale numeric default 100,
      cliente_snapshot jsonb default '{}', righe jsonb default '[]', ordine_id uuid);
    create table documenti_fiscali_storico(documento_id uuid, company_id uuid, operazione text, esito text,
      stato_prima text, stato_dopo text, campi text[], differenze jsonb);
    create table billing_sync_log(company_id uuid,provider text,status text,documento_fiscale_id uuid,invoice_id uuid);
    create table email_delivery_log(company_id uuid,template_type text,metadata jsonb,status text);
    create table private.documento_email_richieste(company_id uuid,documento_id uuid,stato text);
    create table scadenze(id uuid primary key default gen_random_uuid(),company_id uuid,tipo text,description text,amount numeric,due_date date,
      status text,order_id uuid,is_auto_generated boolean,auto_source text,notes text,rata_numero integer,created_at timestamptz,updated_at timestamptz,paid_amount numeric default 0);
    create table prima_nota_entries(id uuid primary key default gen_random_uuid(),company_id uuid,documento_fiscale_id uuid,
      is_auto boolean,auto_source text,amount numeric,direction text,category text,description text,entry_date date,account_label text,
      order_id uuid,scadenza_id uuid,created_by uuid,created_at timestamptz default now());
    create function documento_stornato_totale(uuid) returns numeric language sql as $$select 0::numeric$$;
    create function num_da_json(text) returns numeric language sql immutable as $$select nullif($1,'')::numeric$$;
  `);
  await db.exec(funzione("20280904020000_fattura_emessa_immutabile.sql", "documento_fiscale_e_immutabile"));
  await db.exec(funzione("20280904020000_fattura_emessa_immutabile.sql", "documento_fiscale_campi_modificabili"));
  await db.exec(funzione("20290611100000_annulla_fattura_mai_uscita.sql", "documento_fattura_mai_uscita"));
  let guard = funzione("20290611100000_annulla_fattura_mai_uscita.sql", "documenti_fiscali_proteggi_emessi");
  if (wrapped) {
    await db.exec(`create function private.commercial_raw_rpc_1425278(p_doc documenti_fiscali) returns boolean language sql security definer as $$select public.documento_fattura_mai_uscita($1)$$`);
  }
  guard = guard.replace("public.documento_fattura_mai_uscita(OLD)", "case when OLD.tipo='ddt' then false else " + (wrapped ? "private.commercial_raw_rpc_1425278" : "public.documento_fattura_mai_uscita") + "(OLD) end");
  await db.exec(guard);
  await db.exec(funzione("20290131100000_scadenze_fattura_per_rata.sql", "sync_scadenza_da_documento_fiscale"));
  await db.exec(`
    revoke all on function documenti_fiscali_proteggi_emessi() from public;
    grant execute on function documenti_fiscali_proteggi_emessi() to service_role;
    create trigger proteggi before update or delete on documenti_fiscali for each row execute function documenti_fiscali_proteggi_emessi();
    create trigger trg_scadenza_da_documento_fiscale after insert or update of stato, totale_da_pagare, data_scadenza, pagato_at
      on documenti_fiscali for each row execute function sync_scadenza_da_documento_fiscale();
    alter table documenti_fiscali enable row level security;
    create policy tenant on documenti_fiscali to authenticated using(company_id='${azienda}')
      with check(company_id='${azienda}' and coalesce(current_setting('test.readonly',true),'no')<>'yes');
    grant select,update,delete on documenti_fiscali to authenticated;
    grant select on scadenze,prima_nota_entries,documenti_fiscali_storico to authenticated;
    insert into documenti_fiscali(id,company_id) values('${documento}','${azienda}');
    insert into billing_sync_log values('${azienda}','email','success','${documento}',null);
    insert into email_delivery_log values('${azienda}','documento_send','{"documento_id":"${documento}"}','delivered');
    insert into private.documento_email_richieste values('${azienda}','${documento}','inviato');
  `);
  return db;
}
const cambiaData = (db: PGlite) => db.exec(`update documenti_fiscali set scadenze_pagamento=jsonb_set(scadenze_pagamento,'{0,data_scadenza}','"2027-02-20"') where id='${documento}'`);

it.each([false, true])("riproduce il rifiuto dopo email e corregge contenuto e scadenza senza SDI, con audit e scadenzario (dispatcher %s)", async wrapped => {
  const db = await setup(wrapped);
  try {
    await expect(cambiaData(db)).rejects.toThrow("scadenze_pagamento");
    const meta = await db.query("select proacl,prosecdef,proowner,proconfig from pg_proc where oid='documenti_fiscali_proteggi_emessi()'::regprocedure");
    await db.exec(migration); await db.exec(migration);
    expect((await db.query("select proacl,prosecdef,proowner,proconfig from pg_proc where oid='documenti_fiscali_proteggi_emessi()'::regprocedure")).rows).toEqual(meta.rows);
    await db.exec("set role authenticated");
    await cambiaData(db);
    await cambiaData(db);
    await db.exec(`update documenti_fiscali set righe='[{"descrizione":"Correzione prima dello SDI"}]' where id='${documento}'`);
    expect((await db.query("select due_date::text,amount from scadenze")).rows).toEqual([{ due_date: "2027-02-20", amount: "100" }]);
    expect((await db.query("select * from prima_nota_entries")).rows).toHaveLength(0);
    expect((await db.query("select campi from documenti_fiscali_storico")).rows).toHaveLength(2);
    await expect(db.exec(`update documenti_fiscali set numero='CAMBIATO' where id='${documento}'`)).rejects.toThrow("numero e data di emissione");
    await expect(db.exec(`update documenti_fiscali set data_emissione='2026-12-02' where id='${documento}'`)).rejects.toThrow("numero e data di emissione");
    await expect(db.exec(`update documenti_fiscali set sdi_stato='NS' where id='${documento}'`)).rejects.toThrow("lo aggiorna il sistema");
    await expect(db.exec(`delete from documenti_fiscali where id='${documento}'`)).rejects.toThrow();
  } finally { await db.close(); }
}, 30000);

it("mantiene bloccati invii in corso/consegnati, ricevute, incassi e documenti collegati", async () => {
  const db = await setup();
  try {
    await db.exec(migration); await db.exec(bloccoReinvio); await db.exec(bloccoReinvio);
    for (const patch of ["stato='in_invio'", "sdi_id_trasmissione='provider-id'", "sdi_identificativo='sdi-id'", "sdi_stato='RC'",
      "sdi_notifica_tipo='RC'", "sdi_data_consegna=now()", "importo_pagato=1", "pagato_at=now()", "stato='pagata'", "stato='annullata'", "stato='in_invio',sdi_stato='NS'"]) {
      await db.exec("begin; drop trigger proteggi on documenti_fiscali; alter table documenti_fiscali disable trigger trg_scadenza_da_documento_fiscale;");
      await db.exec(`update documenti_fiscali set ${patch} where id='${documento}'`);
      await db.exec("create trigger proteggi before update or delete on documenti_fiscali for each row execute function documenti_fiscali_proteggi_emessi();");
      await expect(cambiaData(db)).rejects.toThrow();
      await db.exec("rollback;");
    }
    await db.exec(`insert into documenti_fiscali(company_id,tipo,stato,documento_correlato_id) values('${azienda}','nota_credito','bozza','${documento}')`);
    await expect(cambiaData(db)).rejects.toThrow();
  } finally { await db.close(); }
}, 30000);

it("non amplia le autorizzazioni e aggiorna tutte le rate senza creare doppioni", async () => {
  const db = await setup(true);
  try {
    await db.exec(migration);
    await db.exec(`insert into documenti_fiscali(company_id) values('${altra}');set role authenticated;`);
    expect((await db.query(`update documenti_fiscali set data_scadenza='2027-02-20' where company_id='${altra}' returning id`)).rows).toHaveLength(0);
    await expect(db.exec(`update documenti_fiscali set company_id='${altra}' where id='${documento}'`)).rejects.toThrow();
    await db.exec("select set_config('test.readonly','yes',false)");
    await expect(cambiaData(db)).rejects.toThrow();
    await db.exec("select set_config('test.readonly','no',false)");
    await db.exec(`update documenti_fiscali set scadenze_pagamento='[{"importo":40,"data_scadenza":"2027-02-20"},{"importo":60,"data_scadenza":"2027-03-20"}]' where id='${documento}'`);
    await cambiaData(db);
    expect((await db.query(`select due_date::text,amount from scadenze where company_id='${azienda}' order by due_date`)).rows).toEqual([{ due_date:"2027-02-20",amount:"40" }, { due_date:"2027-03-20",amount:"60" }]);
  } finally { await db.close(); }
}, 30000);
