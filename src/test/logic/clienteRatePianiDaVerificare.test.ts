import { readFile } from 'node:fs/promises';
import { afterEach,beforeEach,expect,it } from 'vitest';
import { quoteDatabase,company,order,invoice,rateIds } from '@/test/helpers/quoteFatturaDatabase';
let db:Awaited<ReturnType<typeof quoteDatabase>>;
const cliente='90000000-0000-4000-a000-000000000001',altro='90000000-0000-4000-a000-000000000002',otherOrder='20000000-0000-4000-a000-000000000099';
beforeEach(async()=>{
 db=await quoteDatabase();
 await db.exec(`alter table public.orders add column customer_id uuid, add column order_code text, add column description text;
 create function public.utente_bloccato() returns boolean language sql as $$select coalesce(current_setting('test.blocked',true),'')='yes'$$;
 update public.orders set customer_id='${cliente}' where id='${order}';`);
 const legacy = await readFile('supabase/migrations/20281107090000_crea_commessa_preventivo_alias_famiglia.sql','utf8');
 const funzione = legacy.match(/CREATE OR REPLACE FUNCTION public\.cliente_rate_commesse\(p_order_id uuid DEFAULT NULL::uuid\)[\s\S]*?\$function\$;/)?.[0];
 if (!funzione) throw new Error('Funzione cliente non trovata');
 await db.exec(funzione);
 // Queste fixture isolano i permessi e il piano; la classificazione fattura reale
 // è verificata separatamente sullo schema completo.
 await db.exec(`create function private.fattura_quota_stato(c uuid,d uuid,o uuid)
 returns table(stato text,importo numeric) language sql stable as $$
 select 'intera'::text,null::numeric from public.documenti_fiscali f
 where f.company_id=c and f.id=d and f.ordine_id=o $$;`);
 await db.exec((await readFile('supabase/migrations/20290801136000_rate_piano_da_verificare.sql','utf8')).split('-- Segnala solo')[0]);
 await db.exec(await readFile('supabase/migrations/20290801138000_cliente_rate_piani_da_verificare.sql','utf8'));
},30000);
afterEach(async()=>{await db?.close()});
const piani=async()=>(await db.query<{order_id:string,company_id:string,da_verificare:boolean}>('select * from public.cliente_rate_piani_da_verificare(null)')).rows;
it('segnala il proprio piano sano e quello incerto, senza rivelare commesse di altri clienti',async()=>{
 await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])',[order,invoice,rateIds]);
 await db.query('insert into public.orders(id,company_id,customer_id,total_amount,vat_rate) values($1,$2,$3,1000,0)',[otherOrder,company,altro]);
 expect(await piani()).toEqual([{order_id:order,company_id:company,da_verificare:false}]);
 await db.query('update public.order_installments set documento_quota_lorda=100 where id=$1',[rateIds[0]]);
 expect(await piani()).toEqual([{order_id:order,company_id:company,da_verificare:true}]);
 expect((await db.query('select * from public.cliente_rate_piani_da_verificare($1)',[otherOrder])).rows).toEqual([]);
});
it('non rivela commesse di aziende non autorizzate o eliminate',async()=>{
 await db.query('insert into public.orders(id,company_id,customer_id,total_amount,vat_rate) values($1,$2,$3,1000,0)',[otherOrder,'10000000-0000-4000-a000-000000000002',cliente]);
 expect(await piani()).toHaveLength(1);
 await db.query('update public.orders set deleted_at=now() where id=$1',[order]);
 expect(await piani()).toEqual([]);
});
it('rifiuta cliente bloccato e ruolo anonimo',async()=>{
 await db.exec("select set_config('test.blocked','yes',false)");await expect(piani()).rejects.toThrow('Accesso richiesto');
 await db.exec("select set_config('test.blocked','no',false);set role anon");await expect(piani()).rejects.toThrow(/permission denied/);
});
it('non confonde un UUID di rata sintetica appartenente ad altra commessa',async()=>{
 await db.query('select public.collega_fattura_rate($1,$2,$3::uuid[])',[order,invoice,rateIds]);
 await db.exec(`create or replace function public.rate_importi(c uuid)
 returns table(installment_id uuid,order_id uuid,type text,importo numeric,is_paid boolean,paid_date date,expected_date date,documento_fiscale_id uuid,invoice_id uuid)
 language sql stable set search_path=public as $$
 select i.id,i.order_id,i.type,i.amount,i.is_paid,i.paid_date,i.expected_date,i.documento_fiscale_id,i.invoice_id from order_installments i join orders o on o.id=i.order_id where o.company_id=c
 union all select '${rateIds[0]}'::uuid,'${otherOrder}'::uuid,'balance'::text,999::numeric,false,null::date,null::date,null::uuid,null::uuid $$;`);
 expect(await piani()).toEqual([{order_id:order,company_id:company,da_verificare:false}]);
});
it('RPC unica restituisce nello stesso risultato un piano sano e uno incerto del cliente, senza altre commesse',async()=>{
 const uncertain='20000000-0000-4000-a000-000000000098',doc='30000000-0000-4000-a000-000000000098',rata='40000000-0000-4000-a000-000000000098';
 await db.query('insert into public.orders(id,company_id,customer_id,total_amount,vat_rate) values($1,$2,$3,100,0),($4,$2,$5,200,0)',[uncertain,company,cliente,otherOrder,altro]);
 await db.query("insert into public.documenti_fiscali(id,company_id,ordine_id,numero,totale_documento,totale_da_pagare) values($1,$2,$3,'INCERTA',100,100)",[doc,company,uncertain]);
 await db.query("insert into public.order_installments(id,order_id,position,label,amount,documento_fiscale_id,documento_quota_lorda,documento_quota_offset) values($1,$2,0,'Incerta',100,$3,50,0)",[rata,uncertain,doc]);
 const result=await db.query<{x:{rate:Array<{order_id:string}>,piani:Array<{order_id:string,da_verificare:boolean}>}}>('select public.cliente_rate_con_verifica(null) x');
 const value=result.rows[0].x;
 expect(value.piani).toEqual(expect.arrayContaining([{order_id:order,company_id:company,da_verificare:false},{order_id:uncertain,company_id:company,da_verificare:true}]));
 expect(value.piani.some(x=>x.order_id===otherOrder)).toBe(false);
 expect(value.rate.some(x=>x.order_id===order)).toBe(true);
 expect(value.rate.some(x=>x.order_id===uncertain)).toBe(false);
 expect(value.rate.some(x=>x.order_id===otherOrder)).toBe(false);
});
