import { PGlite } from "@electric-sql/pglite";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

/** In attesa del sì sta in migrations-pending; pubblicata, passa in migrations. */
const file = ["supabase/migrations", "supabase/migrations-pending"].filter(existsSync)
  .flatMap((d) => readdirSync(d).filter((f) => f.endsWith("_scadenzario_ricerca_candidati.sql")).map((f) => `${d}/${f}`))[0];

it("la ricerca trova le stesse righe, con le regole di accesso di chi cerca", async () => {
  const db = new PGlite();
  const a = "10000000-0000-4000-8000-000000000001";
  const b = "10000000-0000-4000-8000-000000000002";
  const c = "10000000-0000-4000-8000-000000000003";
  try {
    await db.exec(`
      create role authenticated; create role anon; create role service_role;
      create schema auth; create schema private;
      create type public.app_role as enum ('super_admin');
      create function auth.uid() returns uuid language sql as $f$ select nullif(current_setting('test.uid',true),'')::uuid $f$;
      create function private.commercial_member(uuid,uuid) returns boolean language sql as $f$ select $1=$2 $f$;
      create function public.user_can_read_accountant_company(uuid) returns boolean language sql as 'select false';
      create function public.has_role(uuid,public.app_role) returns boolean language sql as 'select false';
      create table scadenze(company_id uuid, description text, cost_id uuid, fattura_ricevuta_id uuid,
        invoice_id uuid, supplier_id uuid, notes text);
      create table fatture_ricevute(company_id uuid,id uuid,company_cost_id uuid,numero_fattura text,cedente_ragione_sociale text);
      create table invoices(company_id uuid,id uuid,invoice_number text,client_company_name text);
      create table suppliers(company_id uuid,id uuid,name text);
      create table company_costs(company_id uuid,id uuid,documento_riferimento text);
      create table documenti_fiscali(company_id uuid,id uuid,numero text);
      create function scadenzario_fonti(uuid) returns setof scadenze language sql as 'select * from public.scadenze where company_id=$1';
      create function scadenzario_fonti_cartella(uuid,text) returns setof scadenze language sql as 'select * from public.scadenze where company_id=$1 and description=$2';
      insert into scadenze values ('${a}','Affitto','${a}',null,null,null,null), ('${a}','Vendita',null,null,'${b}',null,null),
        ('${a}','Riservata','${c}',null,null,null,null);
      insert into company_costs values ('${a}','${a}','PG-001'), ('${a}','${c}','PG-002');
      insert into invoices values ('${a}','${b}','FT/25','Cliente');
      alter table company_costs enable row level security;
      create policy demo on company_costs for select using(documento_riferimento <> 'PG-002');
      grant select on all tables in schema public to authenticated;
      grant usage on schema private, auth to authenticated;
    `);
    const sql = readFileSync(file, "utf8");
    await db.exec(sql);
    await db.exec(sql);
    await db.exec(`set test.uid='${a}'; set role authenticated`);
    const trova = async (q: string) => (await db.query<{ description: string }>(
      "select description from scadenzario_ricerca_documenti($1,$2)", [a, q])).rows.map((r) => r.description);
    expect(await trova(" pg-001 ")).toEqual(["Affitto"]);
    expect(await trova("cliente")).toEqual(["Vendita"]);
    expect(await trova("PG-002")).toEqual([]);
    for (const q of ["%", "_", ""]) expect(await trova(q)).toEqual([]);
    // Chi non è dell'azienda non riceve nemmeno gli identificativi.
    await db.exec(`set test.uid='${b}'`);
    expect((await db.query("select * from private.scadenzario_ricerca_candidati($1,'pg')", [a])).rows).toEqual([{ costi: [], fatture: [] }]);
  } finally { await db.close(); }
});
