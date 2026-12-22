import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const sql = readFileSync(
  "supabase/migrations/20290219110000_costo_nome_parte_azienda.sql",
  "utf8",
);
const migrazione = readFileSync(
  "supabase/migrations/20291224205000_ce_conti_righe_miste.sql",
  "utf8",
);
try {
  await db.exec(`
create role anon;
create role authenticated;
create role service_role;
create table public.orders(id uuid primary key, company_id uuid);
create table public.company_costs(id uuid primary key, company_id uuid, amount numeric, category text, allocations jsonb, order_id uuid, conto_generale_id uuid, annullato_il timestamptz);
create table public.fatture_ricevute(company_cost_id uuid, company_id uuid, righe jsonb, conti_righe jsonb, imponibile_totale numeric, conto_generale_id uuid);
create table public.contabilita_conti(id uuid,company_id uuid,descrizione text,codice text);
create function public.puo_vedere_costi(uuid) returns boolean language sql as $$select $1=md5(current_setting('app.tenant'))::uuid$$;
grant select on all tables in schema public to authenticated;
${sql.slice(sql.indexOf("CREATE OR REPLACE"), sql.indexOf("TO authenticated, service_role;", sql.indexOf("GRANT EXECUTE ON FUNCTION public.costo_ripartizione_da_righe")) + "TO authenticated, service_role;".length)}
${migrazione}
insert into orders values(md5('A')::uuid,md5('T')::uuid),(md5('B')::uuid,md5('T')::uuid);
insert into company_costs(id,company_id,amount,category,allocations) values(md5('F')::uuid,md5('T')::uuid,1000,'altro',
jsonb_build_array(jsonb_build_object('order_id',md5('A')::uuid,'importo',700,'righe',array[1]),
jsonb_build_object('order_id',md5('B')::uuid,'importo',300,'righe',array[2])));
insert into fatture_ricevute(company_cost_id,company_id,righe,conti_righe) values(md5('F')::uuid,md5('T')::uuid,'[{"imponibile":700},{"imponibile":300}]','{"1":"infissi","2":"trasporto"}');
set role authenticated;
set app.tenant='T';
`);
  const leggi = async (k) =>
    (
      await db.query(
        "select parti from public.parti_costi_commessa(md5($1)::uuid,array[md5('F')::uuid])",
        [k],
      )
    ).rows;
  assert.deepEqual(await leggi("A"), [
    { parti: [{ categoria: "infissi", importo: 700 }] },
  ]);
  assert.deepEqual(await leggi("B"), [
    { parti: [{ categoria: "trasporto", importo: 300 }] },
  ]);
  await db.exec(`
    reset role;
    update company_costs set order_id=md5('A')::uuid, allocations=null, category='infissi',amount=950;
    update fatture_ricevute set imponibile_totale=950;
    set role authenticated;
  `);
  assert.deepEqual(await leggi("A"), [{parti:[{categoria:"infissi",importo:650},{categoria:"trasporto",importo:300}]}]);
  await db.exec("reset role; update company_costs set amount=-950; set role authenticated");
  assert.deepEqual(await leggi("A"), [{parti:[{categoria:"infissi",importo:-650},{categoria:"trasporto",importo:-300}]}]);
  await db.exec("set app.tenant='X'");
  assert.deepEqual(await leggi("A"), []);
  await db.exec(
    "reset role; insert into fatture_ricevute select * from fatture_ricevute; set app.tenant='T';set role authenticated;",
  );
  assert.deepEqual(await leggi("A"), []);
  console.log(
    "OK · 700 materiali A, 300 trasporto B, sconto su testata e storno, altra azienda e fonte ambigua escluse",
  );
} catch (e) {
  console.error(e.message, e.detail, e.where);
  process.exitCode = 1;
} finally {
  await db.close();
}
