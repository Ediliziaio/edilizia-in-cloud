// @vitest-environment node
import {it,expect} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";

const sql=(name:string)=>readFileSync("supabase/migrations/"+name+".sql","utf8");
const id="00000000-0000-0000-0000-000000000001";
it("funzioni di comando su rata, doppio invio, eccedenza, storno intermedio e saldo successivo",async()=>{
  const pg=new PGlite();
  try {
    await pg.exec(readFileSync("scripts/finance/fixture.sql","utf8"));
    await pg.exec(`
      alter table company_costs add due_date date,add updated_at timestamptz;
      alter table rate_fornitori add stato_cambiato_il timestamptz default now();
      alter table fatture_ricevute add pagamento_segnato_da uuid,add tipo_documento text default 'TD01',add stato text default 'contabilizzata';
      alter table bank_reconciliations add match_type text,add matched_at timestamptz,add matched_by uuid,add notes text,add ripartita boolean,add unmatch_reason text;
      create table scadenze(company_id uuid,cost_id uuid,direction text,status text,is_previsionale boolean);
      create function e_nota_credito_ricevuta(text) returns boolean language sql as $$select $1='TD04'$$;
      create function e_autofattura_ricevuta(text) returns boolean language sql as $$select $1='TD17'$$;
    `);
    for(const f of ["20290902091000_fatture_rate_aperte","20290902092000_rate_prove_reversibili","20290902093000_scadenzario_quote_miste"]) await pg.exec(sql(f));
    const rate=sql("20281119100000_nota_credito_riduce_debito");
    await pg.exec(rate.slice(rate.indexOf("create or replace function public.rate_fornitori_allinea_costo()"),rate.indexOf("create or replace function public.costo_allinea_rate_fornitori()")));
    await pg.exec(`
      create trigger da_rata after insert or update of stato,pagata_il,scadenza or delete on rate_fornitori
        for each row execute function rate_fornitori_allinea_costo();
      create trigger da_costo after update of is_paid on company_costs
        for each row execute function costo_allinea_rate_fornitori();
    `);
    const registra=sql("20290628140000_riconciliazione_riapre_rata_segnata_da_sola");
    await pg.exec(registra.slice(registra.indexOf("create or replace function private.fornitore_registra_quota_banca("),registra.indexOf("end\n$function$;")+15));
    const revoca=sql("20290504093000_acconti_fornitori_da_banca");
    await pg.exec(revoca.slice(revoca.indexOf("create or replace function private.fornitore_scollega_quota_banca("),revoca.indexOf("do $ripartizione$")));
    const versa=(tx:number,n:number)=>pg.exec(`select private.fornitore_registra_quota_banca('${id}',md5('${tx}')::uuid,'rata_fornitore','${id}',${n},'2026-11-0${tx}',null)`);
    const verifica=async(residuo:number)=>{
      const r=await pg.query(`select s.residuo::float8 aperto,c.is_paid pagato,f.pagata_il is not null saldata,
        private.fornitore_residuo_rata(r)::float8 comando
        from scadenzario_rate_fornitori('${id}') s join rate_fornitori r on r.id=s.id
        join company_costs c on c.id=r.company_cost_id join fatture_ricevute_pagamento f on f.id=r.fattura_ricevuta_id`);
      expect(r.rows).toEqual([{aperto:residuo,comando:residuo,pagato:residuo===0,saldata:residuo===0}]);
    };
    await versa(1,3000);
    await verifica(9200);
    await expect(versa(1,3000)).rejects.toThrow(/già/);
    await versa(2,4000);
    await verifica(5200);
    await expect(versa(3,5200.01)).rejects.toThrow(/residuo/);
    await versa(3,5200);
    await verifica(0);
    await pg.exec("select private.fornitore_scollega_quota_banca(b) from bank_reconciliations b where b.matched_amount=4000");
    await verifica(4000);
    await versa(4,4000);
    await verifica(0);
  } finally { await pg.close(); }
},30000);
