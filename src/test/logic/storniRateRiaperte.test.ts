// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
const read = (file:string) => readFileSync(file,"utf8");
it("riduce le rate riaperte una volta sola e impedisce quote oltre il netto", async () => {
 const db=new PGlite();
 try {
  await db.exec(read("src/test/helpers/saldoBonificoIntegrale.sql"));
  const body=read("supabase/migrations/20281119100000_nota_credito_riduce_debito.sql").split("create or replace function public.nota_credito_riduci_rate")[1].split("revoke all")[0];
  await db.exec(`create role anon; create role authenticated;
    alter table note_credito_storni add id uuid default gen_random_uuid(), add credito_residuo numeric, add rate_ridotte jsonb default '[]', add created_at timestamptz;
    alter table rate_fornitori add metodo text, add scadenza date, add numero integer;
    create function private.fatture_ricevute_calcola_saldi(uuid,integer,uuid) returns table(dovuto numeric) language sql as 'select 60::numeric';
    create or replace function public.nota_credito_riduci_rate${body}
    insert into note_credito_storni(company_id,fattura_id,importo,credito_residuo) select a,f,40,40 from prova where k in (2,3,4);
    update rate_fornitori set scoperto=100 where stato='pagata';
    update rate_fornitori set importo=60,scoperto=60 where id=(select r from prova where k=3);
    update rate_fornitori set scoperto=50 where id=(select r from prova where k=4);
    begin;${read("supabase/migrations/20291214150000_storni_rate_riaperte.sql")}commit;`);
  for(let n=0;n<2;n++){
   await db.exec("update rate_fornitori set stato='da_pagare'; update rate_fornitori set stato='pagata'");
   const result=await db.query("select importo::int a from rate_fornitori join prova on r=id where k<=4 order by k");
   expect(result.rows).toEqual([{a:100},{a:60},{a:60},{a:100}]);
  }
  const insert=(amt:number)=>db.exec(`insert into bank_reconciliations(id,company_id,fattura_ricevuta_id,rata_fornitore_id,matched_amount,payment_source)
    select gen_random_uuid(),a,f,r,${amt},'{"tipo":"quota_fornitore"}' from prova where k=2`);
  await expect(insert(100)).rejects.toThrow(/supera il netto/);
  await insert(45);
  await expect(insert(16)).rejects.toThrow(/supera il netto/);
  await insert(15);
 } finally {await db.close();}
},30000);
