import { readFile } from 'node:fs/promises';
import { afterEach,beforeEach,expect,it } from 'vitest';
import { quoteDatabase,company,order } from '@/test/helpers/quoteFatturaDatabase';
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
 await db.exec('revoke all on function public.cliente_rate_commesse(uuid) from public,anon; grant execute on function public.cliente_rate_commesse(uuid) to authenticated,service_role');
 // Queste fixture isolano i permessi e il piano; la classificazione fattura reale
 // è verificata separatamente sullo schema completo.
 await db.exec(`create function private.fattura_quota_stato(c uuid,d uuid,o uuid)
 returns table(stato text,importo numeric) language sql stable as $$
 select 'intera'::text,null::numeric from public.documenti_fiscali f
 where f.company_id=c and f.id=d and f.ordine_id=o $$;`);
 await db.exec((await readFile('supabase/migrations/20290803091500_rate_piano_da_verificare.sql','utf8')).split('-- Segnala solo')[0]);
 await db.exec(await readFile('supabase/migrations/20290803091700_cliente_rate_piani_da_verificare.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20290803091800_cliente_rate_legacy_protetta.sql','utf8'));
 await db.exec("grant usage on schema public, private to authenticated, anon, service_role");
},30000);
afterEach(async()=>{await db?.close()});

it('la vecchia RPC segnala esplicitamente i piani incerti; la nuova restituisce anche i piani sani',async()=>{
 const uncertain='20000000-0000-4000-a000-000000000098',doc='30000000-0000-4000-a000-000000000098',rata='40000000-0000-4000-a000-000000000098';
 await db.query('insert into public.orders(id,company_id,customer_id,total_amount,vat_rate) values($1,$2,$3,100,0),($4,$2,$5,200,0)',[uncertain,company,cliente,otherOrder,altro]);
 await db.query("insert into public.documenti_fiscali(id,company_id,ordine_id,numero,totale_documento,totale_da_pagare) values($1,$2,$3,'INCERTA',100,100)",[doc,company,uncertain]);
 await db.query("insert into public.order_installments(id,order_id,position,label,amount,documento_fiscale_id,documento_quota_lorda,documento_quota_offset) values($1,$2,0,'Incerta',100,$3,50,0)",[rata,uncertain,doc]);
 await db.exec('set role authenticated');
 await expect(db.query('select * from public.cliente_rate_commesse(null)')).rejects.toThrow('Piano rate da verificare');
 expect((await db.query<{order_id:string}>('select * from public.cliente_rate_commesse($1)',[order])).rows.some(x=>x.order_id===order)).toBe(true);
 expect((await db.query('select * from public.cliente_rate_commesse($1)',[otherOrder])).rows).toEqual([]);
 const result=await db.query<{x:{rate:Array<{order_id:string}>,piani:Array<{order_id:string,da_verificare:boolean}>}}>('select public.cliente_rate_con_verifica(null) x');
 expect(result.rows[0].x.piani).toEqual(expect.arrayContaining([{order_id:uncertain,company_id:company,da_verificare:true}]));
 expect(result.rows[0].x.rate.some(x=>x.order_id===uncertain || x.order_id===otherOrder)).toBe(false);
 expect(result.rows[0].x.rate.some(x=>x.order_id===order)).toBe(true);
 expect((await db.query<{definer:boolean}>("select prosecdef as definer from pg_proc where oid='public.cliente_rate_con_verifica(uuid)'::regprocedure")).rows[0].definer).toBe(false);
});
it('rifiuta utenti bloccati, accessi anonimi e accessi senza sessione',async()=>{
 await db.exec("select set_config('test.blocked','yes',false); set role authenticated");
 await expect(db.query('select * from public.cliente_rate_commesse(null)')).rejects.toThrow('Accesso richiesto');
 await db.exec('reset role; set role anon');
 await expect(db.query('select * from public.cliente_rate_commesse(null)')).rejects.toThrow(/permission denied/);
 await db.exec('reset role; set role service_role');
 await db.exec("select set_config('test.blocked','no',false); reset role; create or replace function auth.uid() returns uuid language sql as $$select null::uuid$$; set role service_role");
 await expect(db.query('select * from public.cliente_rate_commesse(null)')).rejects.toThrow('Accesso richiesto');
});
it('non espone dati di aziende non autorizzate o commesse eliminate e richiede una sessione',async()=>{
 await db.exec('set role authenticated');
 await db.exec("select set_config('test.company','10000000-0000-4000-a000-000000000002',false)");
 expect((await db.query('select * from public.cliente_rate_commesse(null)')).rows).toEqual([]);
 await db.exec('reset role');
 await db.query('update public.orders set deleted_at=now() where id=$1',[order]);
 await db.exec(`select set_config('test.company','${company}',false); set role authenticated`);
 expect((await db.query('select * from public.cliente_rate_commesse(null)')).rows).toEqual([]);
 await db.exec('reset role; create or replace function auth.uid() returns uuid language sql as $$select null::uuid$$; set role authenticated');
 await expect(db.query('select * from public.cliente_rate_commesse(null)')).rejects.toThrow('Accesso richiesto');
});
it('riesegue la migrazione senza duplicare il controllo del piano',async()=>{
 await db.exec(await readFile('supabase/migrations/20290803091800_cliente_rate_legacy_protetta.sql','utf8'));
 await db.exec('set role authenticated');
 expect((await db.query('select * from public.cliente_rate_commesse(null)')).rows.length).toBeGreaterThan(0);
});

it('esclude una commessa propria con valori commerciali riservati da piani, rate legacy e JSON',async()=>{
 const riservata='20000000-0000-4000-a000-000000000075';
 await db.query('insert into public.orders(id,company_id,customer_id,total_amount,vat_rate) values($1,$2,$3,100,0)',[riservata,company,cliente]);
 await db.exec(`create function private.commercial_ancestor_allowed(actor uuid,azienda uuid,riga jsonb,azione text,profondita int default 0,visitati text[] default '{}')
   returns boolean language sql stable as $$select azione<>'view_values' or riga->>'id'<>'${riservata}'$$`);
 await db.exec('set role authenticated');
 expect((await db.query('select * from public.cliente_rate_piani_da_verificare($1)',[riservata])).rows).toEqual([]);
 expect((await db.query('select * from public.cliente_rate_commesse($1)',[riservata])).rows).toEqual([]);
 const result=await db.query<{x:{rate:Array<{order_id:string}>,piani:Array<{order_id:string}>}}>('select public.cliente_rate_con_verifica(null) x');
 expect(result.rows[0].x.piani.map(piano=>piano.order_id)).toEqual([order]);
 expect(result.rows[0].x.rate.length).toBeGreaterThan(0);
 expect(result.rows[0].x.rate.every(rata=>rata.order_id===order)).toBe(true);
});

it('segnala il piano visibile come incerto se una rata ha importi commerciali riservati',async()=>{
 const rataRiservata='40000000-0000-4000-a000-000000000075';
 await db.query('insert into public.order_installments(id,order_id,position,amount) values($1,$2,4,50)',[rataRiservata,order]);
 await db.exec(`create function private.commercial_ancestor_allowed(actor uuid,azienda uuid,riga jsonb,azione text,profondita int default 0,visitati text[] default '{}')
   returns boolean language sql stable as $$select azione<>'view_values' or riga->>'id'<>'${rataRiservata}'$$`);
 await db.exec('set role authenticated');
 const result=await db.query<{x:unknown}>('select public.cliente_rate_con_verifica(null) x');
 expect(result.rows[0].x).toEqual({piani:[{company_id:company,order_id:order,da_verificare:true}],rate:[]});
 await expect(db.query('select * from public.cliente_rate_commesse($1)',[order])).rejects.toThrow('Piano rate da verificare');
});
