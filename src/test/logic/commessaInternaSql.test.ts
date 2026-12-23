// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const u = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const FILE = "20291231220000_commessa_interna.sql";
const sql = () => {
  for (const cartella of ["migrations-pending", "migrations"]) {
    try { return readFileSync(`supabase/${cartella}/${FILE}`, "utf8"); } catch { /* spostata */ }
  }
  throw new Error(`${FILE} non trovata`);
};
const AZIENDA = u(9), ALTRA = u(10), UTENTE = u(7), CLIENTE = u(21), VENDUTA = u(50), STATO = u(60);
let db: PGlite;
const righe = async <T,>(q: string) => (await db.query<T>(q)).rows;
const salva = async (resto: string) => (await righe<{ id: string }>(`select commessa_interna_salva('${AZIENDA}', ${resto}) id`))[0].id;
const comeUtente = async <T,>(q: string) => {
  await db.exec("set role authenticated");
  try { return await righe<T>(q); } finally { await db.exec("reset role"); }
};
const VISTA = `select id, company_id, total_amount, order_type, customer_id, deleted_at from orders o where deleted_at is null`;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema private; create schema auth;
    grant usage on schema private, auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
    create table companies(id uuid primary key); create table permessi(user_id uuid, permesso text, company_id uuid);
    create function has_permission_for_company(a uuid, b text, c uuid) returns boolean language sql stable security definer as $f$
      select exists(select 1 from permessi p where p.user_id=a and p.permesso=b and p.company_id=c) $f$;
    create function utente_bloccato() returns boolean language sql stable as $f$ select false $f$;
    create function private.commercial_rpc_restricted(uuid, uuid[]) returns boolean language sql as $f$ select false $f$;
    create table orders(id uuid primary key default gen_random_uuid(), company_id uuid not null, created_by uuid, description text not null,
      workflow_kind text not null default 'commessa', total_amount numeric not null default 0, order_type text not null default 'cliente',
      order_code text, customer_id uuid, work_address text, commessa_generale_id uuid, quote_id uuid, opportunity_id uuid, current_status_id uuid,
      weekly_report_enabled boolean not null default true, percentuale_avanzamento numeric, status text default 'confermato',
      di_manutenzione boolean not null default false, deleted_at timestamptz, created_at timestamptz default now(),
      constraint orders_order_type_check check (order_type in ('cliente','appaltatore_lavoro')));
    create table order_statuses(id uuid, company_id uuid, position int);
    create table order_installments(id uuid primary key default gen_random_uuid(), order_id uuid, amount numeric);
    create table ordini_variazione(id uuid primary key default gen_random_uuid(), order_id uuid, impatto_economico numeric);
    create table company_commesse_generali_settings(company_id uuid primary key, modelli_attivi text[] not null default '{}',
      commessa_cliente_attiva boolean not null default true, updated_by uuid, updated_at timestamptz,
      constraint company_commesse_generali_un_modo_di_creare check (commessa_cliente_attiva or coalesce(array_length(modelli_attivi,1),0) > 0));
    create function private.office_visible_order(p uuid) returns boolean language sql stable security definer as $f$ select true $f$;
    create function private.office_company_rights(p uuid) returns jsonb language sql stable security definer as $f$
      select jsonb_build_object('costs', public.has_permission_for_company(auth.uid(), 'costi', p)) $f$;
    create function private.office_order_rights(p uuid) returns jsonb language sql stable security definer as $f$
      select private.office_company_rights(o.company_id) from public.orders o where o.id = p $f$;
    grant execute on all functions in schema private to authenticated;
    create table partito(chi text, ordine uuid);
    ${["trigger_automation_on_order", "trigger_internal_automations", "trigger_internal_auto_order_status", "fire_order_automation",
      "trg_applica_flusso_su_commessa_nuova", "fn_enqueue_sal_raggiunto", "_trg_onboarding_first_order", "private.global_webhook_record_event"]
      .map((f) => `create function ${f}() returns trigger language plpgsql security definer set search_path = public as $f$ begin insert into partito values(tg_name, new.id); return new; end $f$;`).join("\n")}
    create view commesse_valore_pattuito with (security_invoker = true) as ${VISTA};
    create function get_metric(p uuid) returns numeric language sql as $f$ select count(*) from (select * from public.orders where deleted_at is null) o where o.company_id = p $f$;
    create function agenzia_percorso(p uuid) returns bigint language sql as $f$ select count(*) from public.orders r where r.company_id = p
      AND r.opportunity_id IS NULL AND r.quote_id IS NULL $f$;
    create function bot_report_mattino_dati(p uuid) returns bigint language sql as $f$ select count(*) from public.orders o where o.company_id = p
      and o.status in ('active','in_corso','confermato') and o.deleted_at is null and not o.di_manutenzione $f$;
    -- Il numero nel nome delle versioni interne è l'OID della funzione pubblica, diverso in ogni database.
    create function cruscotto_indicatori(p uuid) returns bigint language sql as $f$ select 0::bigint $f$;
    create function commesse_da_completare(p uuid, o uuid, n integer) returns bigint language sql as $f$ select 0::bigint $f$;
    create function cg_get_marginalita_commesse(p uuid, a integer, s text) returns bigint language sql as $f$ select 0::bigint $f$;
    do $crea$ declare v text; begin foreach v in array array['raw','rls'] loop
      execute format('create function private.commercial_%s_rpc_%s(p uuid) returns bigint language sql as $f$ select count(*) from public.orders o where o.company_id = p and o.workflow_kind <> ''generale'' $f$', v, 'public.cruscotto_indicatori(uuid)'::regprocedure::oid);
      execute format('create function private.commercial_%s_rpc_%s(p uuid) returns bigint language sql as $f$ select count(*) from public.orders o where o.company_id = p
      and coalesce(o.status, '''') not in (''completato'', ''annullato'') $f$', v, 'public.commesse_da_completare(uuid,uuid,integer)'::regprocedure::oid);
      execute format('create function private.commercial_%s_rpc_%s(v_company_id uuid) returns bigint language sql as $f$ select count(*) from public.orders v JOIN public.orders o ON o.id = v.id
    WHERE v.company_id = v_company_id
      AND o.deleted_at IS NULL $f$', v, 'public.cg_get_marginalita_commesse(uuid,integer,text)'::regprocedure::oid);
    end loop; end $crea$;
    -- Il registro delle impronte: una funzione cambiata senza riallinearlo blocca l'accesso commerciale di tutti.
    create table private.commessa_importi_lettori_verificati(funzione text primary key, body_md5 text, verificato_il date, motivo text);
    insert into private.commessa_importi_lettori_verificati select 'private.' || proname, md5(prosrc), now()::date, 'prima' from pg_proc
      where proname in ('commercial_rls_rpc_' || 'public.cruscotto_indicatori(uuid)'::regprocedure::oid, 'commercial_rls_rpc_' || 'public.commesse_da_completare(uuid,uuid,integer)'::regprocedure::oid);
    create view private.commessa_importi_lettori_scoperti as select v.funzione from private.commessa_importi_lettori_verificati v
      join pg_proc p on v.funzione = 'private.' || p.proname where v.body_md5 <> md5(p.prosrc);
    insert into companies values('${AZIENDA}'), ('${ALTRA}');
    insert into order_statuses values('${u(61)}','${AZIENDA}',2), ('${STATO}','${AZIENDA}',1);
    insert into orders(id,company_id,description,customer_id,total_amount) values('${VENDUTA}','${AZIENDA}','Bagno Rossi','${CLIENTE}',10000);`);
  await db.exec(sql());
  await db.exec(sql()); // idempotente
  await db.exec("grant select, insert, update on orders, order_installments, ordini_variazione to authenticated; grant select on companies, commesse_valore_pattuito to authenticated;");
}, 30000);
afterAll(() => db.close());
beforeEach(async () => {
  await db.exec(`delete from orders where order_type = 'interna'; delete from partito; delete from company_commesse_generali_settings; delete from permessi;
    insert into permessi values('${UTENTE}','can_edit_orders','${AZIENDA}'), ('${UTENTE}','costi','${AZIENDA}'), ('${UTENTE}','can_edit_settings_orders','${AZIENDA}');
    select set_config('test.uid','${UTENTE}',false); select commessa_interna_impostazione_salva('${AZIENDA}', true);`);
});

it("spenta finché non la si accende, e da sola non basta a togliere la commessa cliente", async () => {
  await db.exec(`select commessa_interna_impostazione_salva('${AZIENDA}', false)`);
  await expect(salva("'Capannone'")).rejects.toThrow("non sono attive");
  await db.exec(`select commessa_interna_impostazione_salva('${AZIENDA}', true)`);
  await expect(db.exec("update company_commesse_generali_settings set commessa_cliente_attiva = false")).rejects.toThrow("un_modo_di_creare");
  await db.exec("delete from permessi where permesso = 'can_edit_settings_orders'");
  await expect(db.exec(`select commessa_interna_impostazione_salva('${AZIENDA}', false)`)).rejects.toThrow("permesso");
});

it("50.000 € di lavoro interno non spostano di un euro venduto, media e conteggi", async () => {
  const oid = async (f: string) => (await righe<{ o: number }>(`select '${f}'::regprocedure::oid::int o`))[0].o;
  const margini = await oid("public.cg_get_marginalita_commesse(uuid,integer,text)"), indicatori = await oid("public.cruscotto_indicatori(uuid)"), incomplete = await oid("public.commesse_da_completare(uuid,uuid,integer)");
  const numeri = async () => (await righe(`select (select sum(total_amount) from commesse_valore_pattuito) venduto, (select avg(total_amount) from commesse_valore_pattuito) media,
    get_metric('${AZIENDA}') metrica, agenzia_percorso('${AZIENDA}') senza_origine, bot_report_mattino_dati('${AZIENDA}') mattino,
    private.commercial_raw_rpc_${margini}('${AZIENDA}') ma, private.commercial_rls_rpc_${margini}('${AZIENDA}') mb,
    private.commercial_raw_rpc_${indicatori}('${AZIENDA}') a, private.commercial_rls_rpc_${indicatori}('${AZIENDA}') b,
    private.commercial_raw_rpc_${incomplete}('${AZIENDA}') c, private.commercial_rls_rpc_${incomplete}('${AZIENDA}') d`))[0];
  const prima = await numeri();
  const id = await salva("'  Rifacimento capannone ', null, 50000, true");
  expect(await numeri()).toEqual(prima);
  expect((await righe("select description, order_type, total_amount::int importo, customer_id, current_status_id stato, weekly_report_enabled from orders where order_type='interna'"))[0])
    .toEqual({ description: "Rifacimento capannone", order_type: "interna", importo: 0, customer_id: null, stato: STATO, weekly_report_enabled: false });
  expect(await comeUtente(`select budget::int from commesse_interne where order_id='${id}'`)).toEqual([{ budget: 50000 }]);
});

it("nessuna automazione, webhook o fase; su una commessa cliente partono ancora", async () => {
  const id = await salva("'Showroom'");
  await db.exec(`update orders set percentuale_avanzamento = 100 where id = '${id}'`);
  expect(await righe("select * from partito")).toEqual([]);
  await db.exec(`update orders set percentuale_avanzamento = 50 where id = '${VENDUTA}'`);
  expect((await righe<{ chi: string }>("select chi from partito order by 1")).map((r) => r.chi))
    .toEqual(["automation_on_order_update", "global_webhook_record_event", "ia_order_status", "trg_fire_order_automation", "trg_orders_sal_raggiunto"]);
});

it("resta senza cliente, prezzo, rate e lavori extra", async () => {
  const id = await salva("'Magazzino'");
  for (const campo of [`customer_id = '${CLIENTE}'`, "total_amount = 100", `quote_id = '${u(1)}'`, `commessa_generale_id = '${u(1)}'`, "di_manutenzione = true"]) {
    await expect(db.exec(`update orders set ${campo} where id = '${id}'`)).rejects.toThrow("orders_interna_forma");
  }
  await expect(db.exec(`insert into order_installments(order_id, amount) values('${id}', 10)`)).rejects.toThrow("niente rate");
  await expect(db.exec(`insert into ordini_variazione(order_id, impatto_economico) values('${id}', 10)`)).rejects.toThrow("niente rate");
  await db.exec(`insert into order_installments(order_id, amount) values('${VENDUTA}', 10)`);
});

it("dal browser non si cambia tipo, in nessuno dei due versi", async () => {
  const id = await salva("'Officina'");
  await expect(comeUtente(`update orders set order_type='cliente' where id='${id}'`)).rejects.toThrow("non cambia tipo");
  await expect(comeUtente(`update orders set order_type='interna', customer_id=null, total_amount=0 where id='${VENDUTA}'`)).rejects.toThrow("non cambia tipo");
  await expect(comeUtente(`insert into orders(company_id, description, order_type) values('${AZIENDA}','x','interna')`)).rejects.toThrow("non cambia tipo");
  await comeUtente(`update orders set description='Officina 2' where id='${id}'`); // il resto si modifica
});

it("si modifica nome, indirizzo e budget; chi non vede i costi non tocca il budget", async () => {
  const id = await salva("'Ufficio', null, 1000, true");
  await salva(`'Ufficio nuovo', '${id}', null, true, 'Via Roma 1'`);
  expect((await righe(`select description, work_address, budget from orders o join commesse_interne c on c.order_id=o.id`))[0])
    .toEqual({ description: "Ufficio nuovo", work_address: "Via Roma 1", budget: null });
  await salva(`'Ufficio', '${id}', 2000, true`);
  await db.exec("delete from permessi where permesso = 'costi'");
  await expect(salva(`'Ufficio', '${id}', 5, true`)).rejects.toThrow("vedere i costi");
  await salva(`'Ufficio 3', '${id}'`); // solo il nome
  expect((await righe<{ b: number }>("select budget::int b from commesse_interne"))[0].b).toBe(2000);
  expect(await comeUtente("select * from commesse_interne")).toEqual([]);
  await expect(comeUtente(`update commesse_interne set budget = 1`)).rejects.toThrow("permission denied");
});

it("rifiuta nome vuoto, budget negativo, commesse di altri e chi non può modificare", async () => {
  await expect(salva("'  '")).rejects.toThrow("Scrivi il nome");
  await expect(salva("'x', null, -1, true")).rejects.toThrow("negativo");
  await expect(salva(`'x', '${VENDUTA}'`)).rejects.toThrow("non è disponibile"); // non trasforma una commessa cliente
  await expect(righe(`select commessa_interna_salva('${ALTRA}', 'x')`)).rejects.toThrow("permesso");
  await db.exec("delete from permessi where permesso = 'can_edit_orders'");
  await expect(salva("'x'")).rejects.toThrow("permesso");
});

it("le impronte delle funzioni cambiate restano allineate", async () => {
  expect(await righe("select * from private.commessa_importi_lettori_scoperti")).toEqual([]);
  expect((await righe<{ n: number }>("select count(*)::int n from private.commessa_importi_lettori_verificati where motivo like 'Riallineato%'"))[0].n).toBe(2);
});
