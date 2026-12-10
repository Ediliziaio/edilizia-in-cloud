// @vitest-environment node
import { readFileSync } from 'node:fs';
import { beforeAll, afterAll, expect, it } from 'vitest';
import { quoteDatabase, company, order } from '../helpers/quoteFatturaDatabase';
let db: Awaited<ReturnType<typeof quoteDatabase>>;
const misura='20000000-0000-4000-a000-000000000099';
beforeAll(async()=>{
 db=await quoteDatabase();
 await db.exec(`ALTER TABLE orders ADD COLUMN deposit_amount numeric,ADD COLUMN deposit_paid boolean,ADD COLUMN deposit_paid_date date,ADD COLUMN deposit_expected_date date,
 ADD COLUMN deposit_2_amount numeric,ADD COLUMN deposit_2_paid boolean,ADD COLUMN deposit_2_paid_date date,ADD COLUMN deposit_2_expected_date date,
 ADD COLUMN financing_amount numeric,ADD COLUMN financing_paid boolean,ADD COLUMN financing_paid_date date,ADD COLUMN financing_expected_date date,
 ADD COLUMN balance_amount numeric,ADD COLUMN balance_paid boolean,ADD COLUMN balance_paid_date date,ADD COLUMN balance_expected_date date;
 ALTER TABLE ordini_variazione ADD COLUMN offline_signed_on date,ADD COLUMN firmato_il date,ADD COLUMN approval_recorded_at date,ADD COLUMN richiesto_il date,ADD COLUMN created_at date;
 ALTER TABLE documenti_fiscali ADD COLUMN sdi_stato text,ADD COLUMN data_scadenza date;
 CREATE TABLE test_crediti(order_id uuid,documento_id uuid,invoice_id uuid,numero text,da_pagare_originale numeric,credito_lordo numeric,pagato_lordo numeric,pagato_il date,scadenza date);
 DROP FUNCTION public.commessa_documenti_credito(uuid);
 CREATE FUNCTION public.commessa_documenti_credito(p_company uuid) RETURNS SETOF test_crediti LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Scansione non limitata delle fatture';END$$;
 CREATE FUNCTION private.fattura_crediti_per_commessa_scope(p_company uuid,p_ordini uuid[],p_documento uuid) RETURNS SETOF test_crediti LANGUAGE plpgsql AS $$BEGIN
 IF p_ordini IS NULL OR EXISTS(SELECT 1 FROM public.orders o WHERE o.id=ANY(p_ordini) AND (o.company_id<>p_company OR o.order_type<>'appaltatore_lavoro' OR o.valorizzazione<>'a_misura' OR o.deleted_at IS NOT NULL)) THEN RAISE EXCEPTION 'Ambito non limitato';END IF;
 RETURN QUERY SELECT t.* FROM public.test_crediti t JOIN public.orders o ON o.id=t.order_id WHERE o.company_id=p_company AND o.id=ANY(p_ordini);
 END$$;`);
 await db.exec("DROP FUNCTION public.rate_importi(uuid)");
 const source=readFileSync('supabase/migrations/20290313155500_commesse_storico_dipendenze.sql','utf8');
 for(const name of ['rate_importi','rate_incassi','rate_da_incassare']){
  const match=source.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(p_company uuid\\)[\\s\\S]*?\\$function\\$;`));
  if(!match)throw Error(name);await db.exec(match[0]);
 }
 await db.query(`INSERT INTO orders(id,company_id,total_amount,vat_rate,order_type,valorizzazione)VALUES($1,$2,1000,0,'appaltatore_lavoro','a_misura')`,[misura,company]);
 await db.query("INSERT INTO test_crediti VALUES($1,null,null,'FT',1000,900,200,'2026-12-01','2026-12-30')",[misura]);
},30000);
afterAll(async()=>{await db?.close()});
it('limits document projection before execution and preserves ordinary and measured-work amounts',async()=>{
 await expect(db.query('SELECT * FROM rate_importi($1)',[company])).rejects.toThrow('Scansione non limitata');
 const migration=readFileSync('supabase/migrations/20290810005000_scadenzario_rate_crediti_limitati.sql','utf8');
 await db.exec(migration);await db.exec(migration);
 const piani=readFileSync('supabase/migrations/20290810007000_scadenzario_piani_calcolo_stabili.sql','utf8');
 await db.exec(piani);await db.exec(piani);
 expect((await db.query<{proconfig:string[]}>("select proconfig from pg_proc where oid='private.fattura_crediti_per_commessa_scope(uuid,uuid[],uuid)'::regprocedure")).rows[0].proconfig).toContain('plan_cache_mode=force_custom_plan');
 const installments=(await db.query<{order_id:string;importo:string}>('SELECT * FROM rate_importi($1)',[company])).rows;
 expect(installments.filter(x=>x.order_id===order).map(x=>Number(x.importo))).toEqual([300,400,300]);
 expect(installments.find(x=>x.order_id===misura)).toMatchObject({importo:'900'});
 const due=(await db.query<{order_id:string;residuo:string}>('SELECT * FROM rate_da_incassare($1)',[company])).rows;
 expect(due.find(x=>x.order_id===misura)).toMatchObject({residuo:'700'});
 expect(due.filter(x=>x.order_id===order).reduce((s,x)=>s+Number(x.residuo),0)).toBe(1000);
 const paid=(await db.query<{order_id:string;importo:string}>('SELECT * FROM rate_incassi($1)',[company])).rows;
 expect(paid.find(x=>x.order_id===misura)).toMatchObject({importo:'200'});
 const grants=(await db.query<{allowed:boolean}>("SELECT has_function_privilege('authenticated','private.scadenzario_crediti_a_misura(uuid)','EXECUTE') allowed")).rows;
 expect(grants[0].allowed).toBe(false);
});
