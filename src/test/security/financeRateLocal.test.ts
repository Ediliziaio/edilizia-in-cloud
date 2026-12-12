// @vitest-environment node
/// <reference types="node" />
import {it,expect} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";

const sql=(name:string)=>readFileSync("supabase/migrations/"+name+".sql","utf8");
const id="00000000-0000-0000-0000-000000000001";
it("rate reali SQL, isolamento, storni, esclusione delle prove duplicate e marcature manuali",async()=>{
 const pg=new PGlite();
 try {
  await pg.exec(readFileSync("scripts/finance/fixture.sql","utf8"));
  for (const f of ["20290902090000_distyra_finestra_completa","20290902091000_fatture_rate_aperte","20290902092000_rate_prove_reversibili","20290902094000_partitari_identita"]) await pg.exec(sql(f));
  await pg.exec(sql("20290902093000_scadenzario_quote_miste"));
  expect((await pg.query("select * from scadenzario_rate_fornitori(gen_random_uuid())")).rows).toHaveLength(0);
  const sincronizza = sql("20281119100000_nota_credito_riduce_debito");
  await pg.exec(sincronizza.slice(sincronizza.indexOf("create or replace function public.rate_fornitori_allinea_costo()"),sincronizza.indexOf("create or replace function public.costo_allinea_rate_fornitori()")));
  await pg.exec(`
    alter table company_costs add due_date date,add updated_at timestamptz;
    create trigger da_rata after insert or update of stato,pagata_il,scadenza or delete on rate_fornitori
      for each row execute function rate_fornitori_allinea_costo();
    create trigger da_costo after update of is_paid on company_costs
      for each row execute function costo_allinea_rate_fornitori();
  `);
  const saldo=async(residuo:number,stato="da_pagare")=>{
    const row=(await pg.query(`select scoperto::float8 residuo,stato,private.fornitore_residuo_rata(r)::float8 comando from private.rate_costo_copertura('${id}') k join rate_fornitori r on r.id=k.rata_id where numero=1`)).rows[0];
    const calendario=(await pg.query<{residuo:number}>(`select residuo::float8 from scadenzario_rate_fornitori('${id}') where numero=1`)).rows[0];
    expect(calendario.residuo).toBe(stato==="pagata"?0:residuo);
    expect(row).toEqual({residuo,stato,comando:residuo});
  };
  await pg.exec("select versa(1,3000)");
  await saldo(9200);
  await pg.exec(sql("20290902100000_rate_compensazioni"));
  await pg.exec("insert into private.compensazioni_anticipi_fornitori select gen_random_uuid(),id,gen_random_uuid(),current_date,9200 from company_costs");
  await saldo(9200);
  await pg.exec("insert into private.compensazioni_anticipi_fornitori select company_id,id,md5('anticipo')::uuid,current_date,9199.99 from company_costs");
  await saldo(0.01);
  await pg.exec("update private.compensazioni_anticipi_fornitori set importo=9200 where company_id=get_my_company_id()");
  await saldo(0,"pagata");
  await pg.exec("insert into contabilita_scritture(company_id,id,storno_di,data_registrazione) values(get_my_company_id(),gen_random_uuid(),md5('anticipo')::uuid,current_date)");
  await saldo(9200);
  await pg.exec("delete from private.compensazioni_anticipi_fornitori; delete from contabilita_scritture where storno_di=md5('anticipo')::uuid");
  await saldo(9200);
  await pg.exec("insert into prima_nota_entries select company_id,id,null,current_date,'uscita',3000 from company_costs");
  await saldo(6200);
  await pg.exec("update prima_nota_entries set bank_transaction_id=md5('1')::uuid");
  await saldo(9200);
  await pg.exec("update prima_nota_entries set amount=4500");
  await saldo(7700);
  await pg.exec("insert into prima_nota_entries select company_id,id,md5('1')::uuid,current_date,'uscita',500 from company_costs");
  await saldo(7200);
  await pg.exec("delete from prima_nota_entries; select versa(2,4000)");
  await saldo(5200);
  await pg.exec("select versa(3,5200)");
  await saldo(0,"pagata");
  expect((await pg.query("select is_paid from company_costs")).rows).toEqual([{is_paid:true}]);
  await pg.exec("update bank_reconciliations set unmatched_at=current_date where matched_amount=4000");
  await saldo(4000);
  expect((await pg.query("select is_paid from company_costs")).rows).toEqual([{is_paid:false}]);
  const confronto=await pg.exec(readFileSync("scripts/finance/confronto.sql","utf8"));
  expect(confronto[1].rows).toMatchObject([{proposta:"pagamento parziale",scoperto:"4000.00"}]);
  expect((await pg.query<{pagata_il:string|null}>("select pagata_il from fatture_ricevute")).rows[0].pagata_il).toBeNull();
  await pg.exec("update bank_reconciliations set matched_amount=3500, unmatched_at=null where matched_amount=4000");
  await saldo(500);
  await pg.exec("select versa(4,499.99)");
  await saldo(0.01);
  await pg.exec("delete from bank_reconciliations;select versa(1,3000,false);insert into prima_nota_entries select company_id,id,null,current_date,'uscita',4000 from company_costs");
  await saldo(5200);
  await pg.exec("update fatture_ricevute set pagata_il=current_date; insert into prima_nota_entries select gen_random_uuid(),id,null,current_date,'uscita',5200 from company_costs");
  await saldo(5200);
  expect((await pg.query<{pagata_il:string|null}>("select pagata_il from fatture_ricevute_pagamento")).rows[0].pagata_il).toBeNull();
  await pg.exec("update rate_fornitori set stato='pagata',pagata_il=current_date; delete from prima_nota_entries");
  await saldo(9200,"pagata");
  await pg.exec(`
    delete from bank_reconciliations;
    update rate_fornitori set importo=2000,stato='avvisata',pagata_il=null;
    insert into rate_fornitori select md5('rata2')::uuid,company_id,company_cost_id,fattura_ricevuta_id,2,10200,'2026-12-30','da_pagare' from rate_fornitori;
    select versa(1,3000,false);
    select versa(2,1500,false);
  `);
  const piano=async()=> (await pg.query(`select stato,residuo::float8 from scadenzario_rate_fornitori('${id}') order by numero`)).rows;
  expect(await piano()).toEqual([{stato:"pagata",residuo:0},{stato:"da_pagare",residuo:7700}]);
  await pg.exec("update bank_reconciliations set unmatched_at=current_date where matched_amount=3000");
  expect(await piano()).toEqual([{stato:"avvisata",residuo:500},{stato:"da_pagare",residuo:10200}]);
  await pg.exec(`
    alter table bank_accounts add company_id uuid,add opening_balance numeric,add current_balance numeric,add is_manual boolean,add balance_updated_at timestamptz;
    alter table bank_transactions add account_id uuid,add amount numeric;
    insert into bank_accounts(id,company_id,opening_balance,is_manual) values ('${id}','${id}',0,true);
    update bank_transactions set account_id='${id}',amount=-25;
  `);
  await pg.exec(sql("20290423122700_tesoreria_saldo_manuale_serializzato"));
  await pg.exec("update bank_accounts set opening_balance=500");
  expect((await pg.query("select current_balance::float8 saldo from bank_accounts")).rows).toEqual([{saldo:400}]);
  await pg.exec("alter table bank_accounts add check(current_balance>=0)");
  await expect(pg.exec("update bank_accounts set opening_balance=50")).rejects.toThrow();
  expect((await pg.query("select current_balance::float8 saldo,opening_balance::float8 apertura from bank_accounts")).rows).toEqual([{saldo:400,apertura:500}]);
 }finally{await pg.close()}
},30000);

it("giornale, testate vuote, conto estraneo, arrotondamento, stampa definitiva e chiusura", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(readFileSync("scripts/finance/fixture.sql","utf8"));
    const base=sql("20290210100000_contabilita_partita_doppia");
    const periodo=sql("20290312150000_contabilita_correzioni_lotto2");
    const revisione=sql("20290421180000_contabilita_revisioni_provvisorie");
    await pg.exec(base.slice(base.indexOf("CREATE OR REPLACE FUNCTION public.contabilita_controlla_quadratura"),base.indexOf("CREATE OR REPLACE FUNCTION public.contabilita_puo_leggere")));
    for(const [testo,nome] of [[periodo,"contabilita_periodo_chiuso"],[revisione,"contabilita_immutabile"]]){
      const da=testo.indexOf("CREATE OR REPLACE FUNCTION public."+nome+"(");
      await pg.exec(testo.slice(da,testo.indexOf(";",testo.indexOf("END $",da))+1));
    }
    await pg.exec("create trigger periodo before insert on contabilita_scritture for each row execute function contabilita_periodo_chiuso()");
    await pg.exec(sql("20290902095000_giornale_integrita"));
    await pg.exec(`insert into contabilita_conti values ('${id}','${id}'),(md5('altro')::uuid,gen_random_uuid())`);
    const titolo=`insert into contabilita_scritture(company_id,id,esercizio) values ('${id}','${id}',2026);`;
    const righe=`insert into contabilita_righe values ('${id}','${id}','${id}',100,0),('${id}','${id}','${id}',0,100);`;
    await expect(pg.exec(titolo)).rejects.toThrow(/vuota/);
    await expect(pg.exec(titolo+righe.replace("0,100)","0,99.99)"))).rejects.toThrow(/quadra/);
    await expect(pg.exec(titolo+righe.replace(`'${id}',100,0`,"md5('altro')::uuid,100,0"))).rejects.toThrow(/coerente/);
    await pg.exec(titolo+righe);
    await pg.exec(`insert into contabilita_esercizi values ('${id}',2026,null,'2026-03-31')`);
    await expect(pg.exec("delete from contabilita_righe")).rejects.toThrow(/definitiva/);
    const altra=titolo.replace(`'${id}',2026`,"gen_random_uuid(),2026");
    await expect(pg.exec(altra)).rejects.toThrow(/definitivo/);
    await pg.exec("update contabilita_esercizi set chiuso_il=current_date,stampato_fino_al=null");
    await expect(pg.exec(altra)).rejects.toThrow(/chiuso/);
    expect((await pg.query("select * from contabilita_righe")).rows).toHaveLength(2);
  } finally {await pg.close()}
},30000);
