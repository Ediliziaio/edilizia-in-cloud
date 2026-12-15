import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("cerca documenti senza duplicare rate, rispetta azienda, cartella e RLS", async () => {
  const db = new PGlite();
  const a = "10000000-0000-4000-8000-000000000001";
  const b = "10000000-0000-4000-8000-000000000002";
  try {
    await db.exec(`
      create role authenticated; create role anon; create role service_role;
      create table scadenze(company_id uuid, description text, cost_id uuid, fattura_ricevuta_id uuid,
        invoice_id uuid, supplier_id uuid, notes text);
      create table fatture_ricevute(company_id uuid,id uuid,company_cost_id uuid,numero_fattura text,cedente_ragione_sociale text);
      create table invoices(company_id uuid,id uuid,invoice_number text,client_company_name text);
      create table suppliers(company_id uuid,id uuid,name text);
      create table company_costs(company_id uuid,id uuid,documento_riferimento text);
      create table documenti_fiscali(company_id uuid,id uuid,numero text);
      create function scadenzario_fonti(uuid) returns setof scadenze language sql as 'select * from public.scadenze where company_id=$1';
      create function scadenzario_fonti_cartella(uuid,text) returns setof scadenze language sql as 'select * from public.scadenze where company_id=$1 and description=$2';
      insert into scadenze values ('${a}','Polizza','${a}',null,null,null,null),
        ('${a}','Vendita',null,null,'${b}',null,null), ('${b}','Altro','${b}',null,null,null,null);
      insert into fatture_ricevute values ('${a}','${a}','${a}','DEMO-183/A','Flotta'),
        ('${a}','${b}','${a}','DEMO-183/B','Flotta'), ('${b}','${b}','${a}','ESTERNA','Terzi'),
        ('${a}','${b}','${a}','RISERVATA','Terzi');
      insert into invoices values ('${a}','${b}','FT/25','Cliente');
      alter table fatture_ricevute enable row level security;
      create policy demo on fatture_ricevute for select using(numero_fattura <> 'RISERVATA');
      grant select on all tables in schema public to authenticated;
    `);
    const sql = readFileSync("supabase/migrations/20291215182500_scadenzario_ricerca_documenti.sql","utf8");
    await db.exec(sql);
    await db.exec(sql);
    await db.exec("set role authenticated");
    const find = async (term:string,folder:string|null=null) =>
      (await db.query("select description from scadenzario_ricerca_documenti($1,$2,$3)", [a,term,folder])).rows;
    for (const term of ["demo-183"," 183/a ","Flotta","polizza"]) expect(await find(term)).toEqual([{description:"Polizza"}]);
    expect(await find("FT/25")).toEqual([{description:"Vendita"}]);
    expect(await find("183","Vendita")).toEqual([]);
    for (const term of ["ESTERNA","RISERVATA","%","_"]) expect(await find(term)).toEqual([]);
    await db.exec("set role anon");
    await expect(find("183")).rejects.toThrow(/permission denied/);
  } finally { await db.close(); }
}, 30000);
