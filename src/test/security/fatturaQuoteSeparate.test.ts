import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';

const c='10000000-0000-4000-a000-000000000001', c2='10000000-0000-4000-a000-000000000002';
const d='20000000-0000-4000-a000-000000000001', a='30000000-0000-4000-a000-000000000001', b='30000000-0000-4000-a000-000000000002';
let db:PGlite;
async function setup(){
 db=new PGlite(); await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema private;
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create function public.utente_bloccato() returns boolean language sql as $$select coalesce(current_setting('test.bloccato',true),'no')='yes'$$;
 create function public.utente_e_cliente_esterno() returns boolean language sql as $$select coalesce(current_setting('test.esterno',true),'no')='yes'$$;
 create function public.user_can_access_company(c uuid) returns boolean language sql as $$select c::text=current_setting('test.company',true)$$;
 create function public.puo_gestire_documento_fiscale(c uuid,t text) returns boolean language sql as $$select public.user_can_access_company(c) and coalesce(current_setting('test.billing',true),'yes')='yes'$$;
 create function private.office_visible_order(o uuid) returns boolean language sql as $$select o::text<>coalesce(current_setting('test.hidden',true),'')$$;
 create function private.office_order_rights(o uuid) returns jsonb language sql as $$select jsonb_build_object('amounts',true)$$;
 create table public.orders(id uuid primary key,company_id uuid not null,deleted_at timestamptz);
 create table public.documenti_fiscali(id uuid primary key,company_id uuid not null,ordine_id uuid,tipo text not null default 'fattura',stato text not null default 'emessa',totale_documento numeric,totale_da_pagare numeric,importo_pagato numeric,documento_correlato_id uuid,sdi_stato text,updated_at timestamptz default now(),deleted_at timestamptz);
 create table public.fattura_ordine(id uuid primary key default gen_random_uuid(),company_id uuid not null,fattura_id uuid not null,ordine_id uuid not null,importo_associato numeric,unique(fattura_id,ordine_id));
 create table public.lp_certificati_pagamento(id uuid primary key default gen_random_uuid(),company_id uuid not null,order_id uuid not null,documento_fiscale_id uuid);
 create table public.order_installments(id uuid primary key default gen_random_uuid(),order_id uuid not null,documento_fiscale_id uuid);
 create table public.movimenti_cassa_native(id uuid primary key default gen_random_uuid(),documento_id uuid,tipo text);
 insert into orders(id,company_id) values('${a}','${c}'),('${b}','${c}');
 insert into documenti_fiscali(id,company_id,ordine_id,totale_documento,totale_da_pagare) values('${d}','${c}','${a}',1220,1000);
 select set_config('test.uid','90000000-0000-4000-a000-000000000001',false);select set_config('test.company','${c}',false);`);
 await db.exec(await readFile('supabase/migrations/20290801170000_fattura_rpc_implementazioni.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20290801171000_fattura_quote_commessa_separate.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20290801171300_fattura_quote_guardie_rate.sql','utf8'));
}
afterEach(async()=>{if(db)await db.close()});
async function read(){return (await db.query<{x:any}>('select public.fattura_quote_leggi($1,$2) x',[c,d])).rows[0].x}
async function save(version:string,quote:unknown){return (await db.query<{x:any}>('select public.fattura_quote_salva($1,$2,$3,$4::jsonb) x',[c,d,version,JSON.stringify(quote)])).rows[0].x}
async function stato(o:string){return (await db.query<{stato:string,importo:string|null}>('select stato,importo from public.fattura_quote_per_commessa($1,$2) where fattura_id=$3',[c,o,d])).rows[0]}

describe('Quote economiche della fattura separate dai riferimenti PA',()=>{
 it('segnala storico multiplo ambiguo e mantiene PA intatto dopo una ripartizione',async()=>{await setup();await db.exec(`insert into fattura_ordine(company_id,fattura_id,ordine_id) values('${c}','${d}','${b}')`);
 expect(await stato(a)).toEqual({stato:'da_verificare',importo:null});expect(await stato(b)).toEqual({stato:'da_verificare',importo:null});
 const before=await read();const after=await save(before.versione,[{ordine_id:a,importo:610},{ordine_id:b,importo:610}]);
 expect(after.quote).toHaveLength(2);expect(after.totale).toBe(1220);expect(after.versione).not.toBe(before.versione);
 expect(await stato(a)).toEqual({stato:'quota',importo:'610.00'});expect(await stato(b)).toEqual({stato:'quota',importo:'610.00'});
 expect((await db.query('select * from fattura_ordine')).rows).toHaveLength(1);
 });
 it('rifiuta duplicati, quantità eccedenti, commesse nascoste e versioni obsolete senza cambiare dati',async()=>{await setup();const snap=await read();
 await expect(save(snap.versione,[{ordine_id:a,importo:800},{ordine_id:b,importo:500}])).rejects.toThrow();
 await expect(save(snap.versione,[{ordine_id:a,importo:1},{ordine_id:a,importo:1}])).rejects.toThrow();
 await db.exec(`select set_config('test.hidden','${b}',false)`);await expect(save(snap.versione,[{ordine_id:b,importo:10}])).rejects.toThrow();await db.exec("select set_config('test.hidden','',false)");
 await db.exec(`insert into fattura_ordine(company_id,fattura_id,ordine_id) values('${c}','${d}','${b}')`);
 await expect(save(snap.versione,[{ordine_id:a,importo:1}])).rejects.toMatchObject({code:'PT409'});expect((await read()).quote).toHaveLength(0);
 });
 it('mantiene riferimento PA non economico e impedisce sovrascritture legacy',async()=>{await setup();const snap=await read();await save(snap.versione,[{ordine_id:a,importo:610}]);
 await db.exec(`insert into fattura_ordine(company_id,fattura_id,ordine_id) values('${c}','${d}','${b}')`);
 expect(await stato(b)).toEqual({stato:'riferimento',importo:null});
 await expect(db.exec(`update fattura_ordine set importo_associato=10 where fattura_id='${d}'`)).rejects.toThrow();
 await expect(db.exec(`update documenti_fiscali set totale_documento=100 where id='${d}'`)).rejects.toThrow();
 });
 it('nega richieste di altre aziende, utenti bloccati o con commesse nascoste',async()=>{await setup();await expect(db.query('select public.fattura_quote_leggi($1,$2)',[c2,d])).rejects.toThrow();
 await db.exec("select set_config('test.bloccato','yes',false)");await expect(read()).rejects.toThrow();await db.exec("select set_config('test.bloccato','no',false)");
 await db.exec(`select set_config('test.hidden','${a}',false)`);await expect(stato(a)).rejects.toThrow();
 });
 it('conserva il segno delle note di credito fuori dalla quota e rifiuta importi con tre decimali',async()=>{await setup();await db.exec(`update documenti_fiscali set tipo='nota_credito',totale_documento=-1220 where id='${d}'`);const snap=await read();
 await expect(save(snap.versione,[{ordine_id:a,importo:12.345}])).rejects.toThrow();const done=await save(snap.versione,[{ordine_id:a,importo:610}]);expect(done.quote[0].importo).toBe(610);expect(await stato(a)).toEqual({stato:'quota',importo:'610.00'});
 });
 it('protegge il certificato senza impedire la normale associazione intera',async()=>{await setup();
 await db.exec(`insert into lp_certificati_pagamento(company_id,order_id,documento_fiscale_id) values('${c}','${a}','${d}')`);
 const snap=await read();await expect(save(snap.versione,[{ordine_id:a,importo:610},{ordine_id:b,importo:610}])).rejects.toThrow();
 await save(snap.versione,[{ordine_id:a,importo:1220}]);
 await expect(db.exec(`insert into lp_certificati_pagamento(company_id,order_id,documento_fiscale_id) values('${c}','${b}','${d}')`)).rejects.toThrow();
 });

 it('mantiene DDT documentali e revoca accesso diretto alla tabella privata',async()=>{await setup();
 await db.exec(`update documenti_fiscali set tipo='ddt',totale_documento=null where id='${d}'; insert into fattura_ordine(company_id,fattura_id,ordine_id,importo_associato) values('${c}','${d}','${a}',100)`);
 expect(await stato(a)).toEqual({stato:'riferimento',importo:null});
 await db.exec('set role authenticated');await expect(db.query('select * from private.fattura_commessa_quote')).rejects.toThrow();
 await db.exec('reset role');
 });

 it('distingue importo zero da totale mancante e nega accesso senza sessione',async()=>{await setup();
 await db.exec(`update documenti_fiscali set totale_documento=null where id='${d}'`);expect(await stato(a)).toEqual({stato:'da_verificare',importo:null});
 await db.exec(`update documenti_fiscali set totale_documento=0 where id='${d}'`);expect(await stato(a)).toEqual({stato:'intera',importo:null});
 await db.exec("select set_config('test.uid','',false)");await expect(read()).rejects.toThrow();
 });

 it('un riferimento PA singolo senza commessa diretta non diventa ricavo certo',async()=>{await setup();
 await db.exec(`update documenti_fiscali set ordine_id=null where id='${d}'; insert into fattura_ordine(company_id,fattura_id,ordine_id) values('${c}','${d}','${a}')`);
 expect(await stato(a)).toEqual({stato:'da_verificare',importo:null});
 });

 it('rata intera consolida la quota, preserva riferimenti PA e impedisce successiva divisione',async()=>{await setup();
 const rate=await db.query<{id:string}>(`insert into order_installments(order_id) values('${a}') returning id`);
 await db.query('update order_installments set documento_fiscale_id=$1 where id=$2',[d,rate.rows[0].id]);
 expect(await stato(a)).toEqual({stato:'quota',importo:'1220.00'});
 await db.exec(`insert into fattura_ordine(company_id,fattura_id,ordine_id) values('${c}','${d}','${b}')`);
 expect(await stato(b)).toEqual({stato:'riferimento',importo:null});const snap=await read();
 await expect(save(snap.versione,[{ordine_id:a,importo:610},{ordine_id:b,importo:610}])).rejects.toThrow();
 expect((await read()).quote).toHaveLength(1);
 await expect(db.exec(`update documenti_fiscali set totale_documento=1400 where id='${d}'`)).rejects.toThrow();
 await expect(db.exec(`insert into order_installments(order_id,documento_fiscale_id) values('${b}','${d}')`)).rejects.toThrow();
 });

 it('ripartizione vuota confermata non riattiva riferimenti storici e blocca quote legacy',async()=>{await setup();
 await db.exec(`insert into fattura_ordine(company_id,fattura_id,ordine_id) values('${c}','${d}','${b}')`);
 const before=await read();expect(before.configurata).toBe(false);expect(await stato(a)).toEqual({stato:'da_verificare',importo:null});
 const after=await save(before.versione,[]);expect(after.configurata).toBe(true);expect(after.quote).toEqual([]);expect(after.versione).not.toBe(before.versione);
 expect(await stato(a)).toEqual({stato:'riferimento',importo:null});expect(await stato(b)).toEqual({stato:'riferimento',importo:null});
 await expect(db.exec(`update fattura_ordine set importo_associato=1 where fattura_id='${d}'`)).rejects.toThrow();
 });
 it('non cancella la ripartizione finché una rata la richiede',async()=>{await setup();
 await db.exec(`insert into order_installments(order_id,documento_fiscale_id) values('${a}','${d}')`);
 const snap=await read();expect(snap.configurata).toBe(true);await expect(save(snap.versione,[])).rejects.toThrow();
 expect((await read()).quote).toHaveLength(1);
 });

 it('impedisce cestino ed eliminazione se esiste una quota economica, senza cancellarla',async()=>{await setup();
 const snap=await read();await save(snap.versione,[{ordine_id:a,importo:610},{ordine_id:b,importo:610}]);
 await expect(db.exec(`update orders set deleted_at=now() where id='${b}'`)).rejects.toThrow(/quote di fatture collegate/);
 await expect(db.exec(`delete from orders where id='${b}'`)).rejects.toThrow(/quote di fatture collegate/);
 expect((await read()).quote).toHaveLength(2);
 });

 it('non cancella quote mai configurate quando esiste una rata legacy collegata',async()=>{await setup();
 await db.exec(`alter table order_installments disable trigger fattura_quota_rata; insert into order_installments(order_id,documento_fiscale_id) values('${a}','${d}'); alter table order_installments enable trigger fattura_quota_rata`);
 const snap=await read();expect(snap.configurata).toBe(false);await expect(save(snap.versione,[])).rejects.toThrow(/collegata a una rata/);
 expect((await read()).configurata).toBe(false);
 });

 it('impedisce di cambiare quote dopo un incasso o una nota collegata',async()=>{await setup();
 const first=await read();await save(first.versione,[{ordine_id:a,importo:610},{ordine_id:b,importo:610}]);
 await db.exec(`insert into movimenti_cassa_native(documento_id,tipo) values('${d}','incasso')`);
 let snap=await read();await expect(save(snap.versione,[{ordine_id:a,importo:1220}])).rejects.toThrow('incassi o note di credito');
 await db.exec('delete from movimenti_cassa_native');
 await db.exec(`insert into documenti_fiscali(id,company_id,tipo,documento_correlato_id) values('40000000-0000-4000-a000-000000000001','${c}','nota_credito','${d}')`);
 snap=await read();await expect(save(snap.versione,[{ordine_id:a,importo:1220}])).rejects.toThrow('incassi o note di credito');
 expect((await read()).quote).toHaveLength(2);
 });
 it('impedisce di cambiare la quota della nota se la fattura originaria ha incassi',async()=>{await setup();
 const nc='40000000-0000-4000-a000-000000000001';
 await db.exec(`insert into documenti_fiscali(id,company_id,tipo,documento_correlato_id,totale_documento) values('${nc}','${c}','nota_credito','${d}',100); update documenti_fiscali set importo_pagato=1 where id='${d}'`);
 const res=await db.query<{x:any}>('select public.fattura_quote_leggi($1,$2) x',[c,nc]);
 await expect(db.query('select public.fattura_quote_salva($1,$2,$3,$4::jsonb)',[c,nc,res.rows[0].x.versione,JSON.stringify([{ordine_id:a,importo:100}])])).rejects.toThrow('incassi o note di credito');
 });

 it('blocca emissione, modifica e cancellazione di note dopo incassi della fattura',async()=>{await setup();
 const nc='40000000-0000-4000-a000-000000000001';
 const first=await read();await save(first.versione,[{ordine_id:a,importo:610},{ordine_id:b,importo:610}]);
 await db.exec(`insert into documenti_fiscali(id,company_id,tipo,documento_correlato_id,totale_documento) values('${nc}','${c}','nota_credito','${d}',100); update documenti_fiscali set importo_pagato=1 where id='${d}'`);
 await expect(db.exec(`update documenti_fiscali set stato='emessa' where id='${nc}'`)).rejects.toThrow('fattura originaria ha incassi');
 await expect(db.exec(`update documenti_fiscali set totale_documento=50 where id='${nc}'`)).rejects.toThrow('fattura originaria ha incassi');
 await expect(db.exec(`delete from documenti_fiscali where id='${nc}'`)).rejects.toThrow('fattura originaria ha incassi');
 await expect(db.exec(`insert into documenti_fiscali(company_id,tipo,documento_correlato_id) values('${c}','nota_credito','${d}')`)).rejects.toThrow('fattura originaria ha incassi');
 });

 it('consente note su una fattura certamente intera per una sola commessa anche dopo incasso',async()=>{await setup();
 await db.exec(`update documenti_fiscali set importo_pagato=1 where id='${d}'; insert into documenti_fiscali(id,company_id,tipo,documento_correlato_id,totale_documento) values('40000000-0000-4000-a000-000000000002','${c}','nota_credito','${d}',100)`);
 await db.exec("update documenti_fiscali set totale_documento=50 where id='40000000-0000-4000-a000-000000000002'");
 });

});
