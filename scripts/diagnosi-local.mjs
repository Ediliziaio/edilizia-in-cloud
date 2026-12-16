import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const a = "d2000000-0000-4000-a000-000000000002";
try {
  await db.exec(`create schema private;create schema auth;create role authenticated;create role anon;
create function auth.uid() returns uuid language sql as $$select null::uuid$$;
create function public.has_role(uuid,text) returns boolean language sql as $$select false$$;
create table companies(id uuid primary key);
create table orders(id uuid,company_id uuid,deleted_at timestamptz,created_at timestamptz);
create table private.office_order_economics_base(id uuid,company_id uuid,preventivo_totale numeric,consuntivo numeric,margine numeric,movimenti_magazzino_senza_costo bigint);
create table marketing_opportunities(source text,company_id uuid,deleted_at timestamptz,status text,won_at timestamptz,lost_at timestamptz);
create table scadenze(company_id uuid,direction text,due_date date,amount numeric,paid_amount numeric,status text,is_previsionale boolean);
create table order_work_phases(company_id uuid,order_id uuid,end_date date,status text,completata_il date);
create table purchase_orders(company_id uuid,status text,expected_delivery_date date,actual_delivery_date date);
create table hr_giornate(company_id uuid,data date,anomalia boolean);
create table customer_complaints(company_id uuid,created_at timestamptz,resolved_at timestamptz);
create table company_costs(company_id uuid,created_at timestamptz,annullato_il date,order_id uuid);
insert into companies values ('${a}');insert into companies select gen_random_uuid() from generate_series(1,24);
insert into orders select gen_random_uuid(),'${a}',null,now()-interval '50 days' from generate_series(1,12);
insert into private.office_order_economics_base select id,company_id,100,60,40,0 from orders;
insert into scadenze values ('${a}','entrata',current_date-55,100,20,'parziale',false);`);
  await db.exec(
    readFileSync(
      "supabase/migrations/20291215190000_diagnosi_giornaliera.sql",
      "utf8",
    ).split("select cron.schedule")[0],
  );
  for (let i = 0; i < 6; i++)
    await db.exec(
      `update private.office_order_economics_base set consuntivo=60+${i * 5},margine=40-${i * 5};select private.diagnosi_rileva('${a}',(now() at time zone 'Europe/Rome')::date-${35 - i * 7});`,
    );
  await db.exec(
    "select private.diagnosi_batch();select private.diagnosi_batch();select private.diagnosi_batch()",
  );
  const q = async (sql) => (await db.query(sql)).rows;
  assert.equal(
    (await q("select * from private.diagnosi_giornaliera")).length,
    90,
  );
  const rows = await q(
    "select valori from private.diagnosi_giornaliera where azienda='" +
      a +
      "' and periodo=365 order by giorno",
  );
  assert.deepEqual(
    rows.map((r) => r.valori.margin),
    [40, 35, 30, 25, 20, 15],
  );
  assert.equal(rows[5].valori.credit, 8000);
  assert.equal(
    (
      await q(
        "select * from private.diagnosi_giornaliera where azienda<>'" +
          a +
          "' and valori->>'credit'<>'0'",
      )
    ).length,
    0,
  );
  await assert.rejects(
    q("select public.admin_diagnosi_storico('" + a + "',365)"),
    (e) => e.code === "42501",
  );
  console.log(
    "25 aziende, 6 settimane demo, 90 righe, isolamento e accesso OK",
  );
} catch (e) {
  console.error(e.message, e.where);
  process.exitCode = 1;
} finally {
  await db.close();
}
