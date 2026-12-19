import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const sql = name => readFileSync(new URL("../supabase/migrations/" + name + ".sql", import.meta.url), "utf8");
const db = new PGlite();
const source = sql("20281016184304_cg_scadenze_commesse_riconciliazione");
const start = source.indexOf("CREATE OR REPLACE FUNCTION public.cg_get_marginalita_commesse(");
const fn = source.slice(start,source.indexOf("$function$;", start)+11).replace("BEGIN", "BEGIN\n  PERFORM public._cg_assert_lettura(p_company_id);");
try {
  await db.exec(`
    create schema private;
    create schema auth;
    create type app_role as enum ('super_admin');
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create function has_role(uuid,app_role) returns bool language sql as 'select false';
    create function get_my_company_id() returns uuid language sql as 'select md5(''demo'')::uuid';
    create function _cg_assert_lettura(uuid) returns void language sql as 'select 1';
    create table orders(id uuid,company_id uuid,status text,current_status_id uuid,fulfillment_status text,deleted_at date,created_at date,percentuale_avanzamento numeric);
    create table order_statuses(id uuid,company_id uuid,position integer,is_support_phase boolean);
    create table order_installments(order_id uuid,is_paid boolean,amount numeric);
    create table v_ordine_marginalita(id uuid,company_id uuid, order_code text,description text,cliente_nome text,work_start_date date,work_end_date date,preventivo_contratto numeric,preventivo_totale numeric,consuntivo numeric,costo_acquisti numeric,costo_errori numeric,variazioni_approvate numeric,margine numeric,margine_perc numeric,costo_manodopera numeric);
    insert into orders(id,company_id,created_at) select md5(i::text)::uuid,get_my_company_id(),'2026-01-01' from generate_series(1,3) i;
    insert into v_ordine_marginalita(id,company_id,costo_manodopera,preventivo_totale,consuntivo)
    select id,company_id,case when id=md5('1')::uuid then 250 when id=md5('2')::uuid then 0 end,500,300 from orders;
  `);
  await db.exec(sql("20290803090000_fattura_rpc_implementazioni").split("revoke all on function")[0]);
  await db.exec(fn);
  const read = async () => (await db.query("select cg_get_marginalita_commesse(null,2026,null) j")).rows[0].j;
  const before = await read();
  await db.exec(sql("20291215172500_cg_manodopera_commesse"));
  const after = await read();
  const costs = after.righe.map(r => r.costo_manodopera);
  if (costs.length !== 3 || ![250,0,null].every(v => costs.includes(v))) throw Error("Costi mancanti");
  const clean = rows => rows.map(({costo_manodopera, ...row}) => row).sort((a,b) => a.id.localeCompare(b.id));
  if (JSON.stringify(clean(after.righe)) !== JSON.stringify(clean(before.righe)) || JSON.stringify(after.kpi) !== JSON.stringify(before.kpi)) throw Error("Risultati modificati");
  console.log("Marginalità invariata. Valori mascherati, zero e importi distinti.");
} catch (error) {
  console.error(error.message, error.where);
  process.exitCode = 1;
} finally {
  await db.close();
}
