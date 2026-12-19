// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const migration = (name:string) => readFileSync("supabase/migrations/"+name+".sql","utf8");
const original = migration("20290901150000_stipendi_scadenza_per_cedolino");
const fix = migration("20291213101000_hr_stipendi_acconti");
import { isFinancialQuery } from "@/lib/orders/financialRefresh";
it("aggiorna le viste dello stesso pagamento",()=>{
 for(const key of ["stipendi-pagati-dipendente","cedolini","f24-versamenti","prima-nota","scadenzario","contabilita-generale"])
   expect(isFinancialQuery([key,"azienda"])).toBe(true);
});
it("prima nota divisa, acconto e saldo, eccedenza e annullamento",async()=>{
 const patch=migration("20291214175000_stipendi_prima_nota_scadenza");
 const branch=migration("20290524150000_prima_nota_note_credito_ritenuta").split("ELSIF v_tipo = 'dipendente' THEN").at(-1)!.split("ELSE -- libera")[0];
 const db=new PGlite();
 try{
    await db.exec(`
      create schema private; create role authenticated; create role anon;
      create table employees(id uuid,first_name text,last_name text);
      create table hr_cedolini(id uuid primary key default gen_random_uuid(),company_id uuid,employee_id uuid,
        stato text,netto numeric,data_pagamento date,anno int,mese int);
      create table scadenze(id uuid primary key default gen_random_uuid(),company_id uuid,tipo text,description text,
        amount numeric,due_date date,status text,is_auto_generated boolean,auto_source text,notes text,paid_amount numeric,paid_date date);
      create function giorno_lavorativo_successivo(date) returns date language sql as $$select $1$$;
      ${original}
      insert into hr_cedolini(company_id,employee_id,stato,netto,anno,mese)
        values(gen_random_uuid(),gen_random_uuid(),'emesso',1800,2026,3);
      ${fix}
      alter table scadenze add column updated_at timestamptz, add column payment_method text;
      alter table employees add column company_id uuid;
      insert into employees(id,company_id) select employee_id,company_id from hr_cedolini;
      create schema auth;
      create function auth.uid() returns uuid language sql as $$select gen_random_uuid()$$;
      create table prima_nota_entries(id uuid default gen_random_uuid(),company_id uuid,direction text,category text,description text,amount numeric,entry_date date,payment_method text,
        reference_number text, account_label text,bank_account_id uuid,conto_liquidita_id uuid,notes text,attachment_url text,attachment_name text,is_auto boolean,
        created_by uuid,gruppo_id uuid,employee_id uuid,cedolino_id uuid,scadenza_id uuid,reversal_of uuid);
      create function private.prima_nota_divisa_scrivi(p_company uuid,p_testata jsonb,q jsonb) returns void language plpgsql as $$
      declare v_id uuid:=(q->>'id')::uuid;v_imp numeric:=(q->>'importo')::numeric;v_data date:=current_date;v_gruppo uuid:=gen_random_uuid();
        v_anno int;v_mese int;v_ced uuid;v_pn uuid;v_metodo text:='bonifico';v_rif text;v_conto text;v_banca uuid;v_liq uuid;v_note text;r record;
      begin ${branch} end $$;
      ${patch}
      ${patch}
    `);
    const paga=(n:number)=>db.query("select private.prima_nota_divisa_scrivi(company_id,'{}',jsonb_build_object('id',employee_id,'anno',2026,'mese',3,'importo',$1::numeric)) from hr_cedolini",[n]);
    const stato=async()=> (await db.query("select stato,status,paid_amount::int versato,(select count(*)::int from prima_nota_entries where scadenza_id=s.id) n from hr_cedolini h join scadenze s on s.id=h.scadenza_id")).rows[0];
    await paga(500);
    const acconto={stato:"emesso",status:"parziale",versato:500,n:1};
    expect(await stato()).toEqual(acconto);
    await expect(paga(1301)).rejects.toThrow(/eccedente/);
    await paga(1300);
    expect(await stato()).toEqual({stato:"pagato",status:"pagata",versato:1800,n:2});
    await expect(paga(1300)).rejects.toThrow(/saldato/);
    await db.exec("delete from prima_nota_entries where amount=1300");
    expect(await stato()).toEqual(acconto);
    await db.exec("delete from prima_nota_entries");
    expect(await stato()).toEqual({stato:"emesso",status:"da_pagare",versato:0,n:0});
 }finally{await db.close();}
},30000);
