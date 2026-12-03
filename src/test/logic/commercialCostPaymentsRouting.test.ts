import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
const A='a0000000-0000-4000-a000-000000000001',B='b0000000-0000-4000-a000-000000000001';
const id=(n:number)=>`c0000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const C=id(1),FOREIGN=id(2);
const history=readFileSync('supabase/migrations/20290801124900_commercial_privileged_rpc_boundary.sql','utf8');
const resolver=history.slice(history.indexOf('CREATE FUNCTION private.commercial_rpc_restricted('),history.indexOf('-- Views are evaluated'));
const invoiceFix=readFileSync('supabase/migrations/20290808110000_risoluzione_azienda_fatture_ricevute.sql','utf8');
const fix=readFileSync('supabase/migrations/20290808130000_risoluzione_azienda_costi_pagamenti.sql','utf8');
const paymentRule=readFileSync('supabase/migrations/20290627101000_registra_pagamenti_permessi_staff.sql','utf8');
let db:PGlite;
type Detail={totale:number;pagato:number;residuo:number;puo_registrare_pagamento:boolean;puo_togliere_pagamento:boolean;movimenti:unknown[]};
const detail=(cost=C)=>db.query<{r:Detail}>('select public.dettaglio_pagamento_costo($1)r',[cost]);
async function apply(){await db.exec('reset role');await db.exec(fix);await db.exec('set role authenticated');}
async function restricted(target=C){return(await db.query<{r:boolean}>('select private.commercial_rpc_restricted(null,array[$1::uuid])r',[target])).rows[0].r;}
beforeAll(async()=>{
 db=new PGlite();await db.exec(readFileSync('src/test/fixtures/commercial-cost-payment-routing.sql','utf8'));
 await db.exec(resolver);
 await db.exec(paymentRule.slice(paymentRule.indexOf('create or replace function private.puo_gestire_pagamenti_costi('),paymentRule.indexOf('create or replace function private.registra_pagamento_costo_con_conto_autorizzato(')));
 await db.exec(readFileSync('src/test/fixtures/commercial-cost-payment-dispatch.sql','utf8'));
},30_000);
beforeEach(async()=>{
 await db.exec(`reset role;set test.persona='${id(999)}';set test.admin='yes';set test.blocked='no';set test.costs='yes';set test.purchasing='no';set test.manage='yes';set test.ledger='no';set test.readonly='no';truncate public.company_costs,public.prima_nota_entries,public.commercial_resource_policies cascade;`);
 await db.exec(resolver.replaceAll('CREATE FUNCTION','CREATE OR REPLACE FUNCTION'));await db.exec(invoiceFix);
 await db.query('insert into public.commercial_resource_policies values($1)',[B]);
 await db.query("insert into public.company_costs(id,company_id,name,amount,vat_rate)values($1,$2,'SINT55',55,0),($3,$4,'FOREIGN',99,0)",[C,A,FOREIGN,B]);await db.exec('set role authenticated');
});
afterAll(async()=>db?.close());
it('riproduce il42501 bank_reconciliations dopo il fix fatture; il routing del costo riabilita il dettaglio reale da55euro',async()=>{
 expect(await restricted()).toBe(true);
 await expect(detail()).rejects.toMatchObject({code:'42501',message:'permission denied for table bank_reconciliations'});
 await apply();expect(await restricted()).toBe(false);
 expect((await detail()).rows[0].r).toMatchObject({totale:55,pagato:0,residuo:55,puo_registrare_pagamento:true,puo_togliere_pagamento:true,movimenti:[]});
 // This is a read operation: no synthetic ledger entries or bank privileges are added.
 expect((await db.query('select * from public.prima_nota_entries')).rows).toHaveLength(0);
 await expect(db.query('select * from public.bank_reconciliations')).rejects.toMatchObject({code:'42501'});
});
it('risolve il costo anche nel rientro da una funzione definer a un dispatcher invoker',async()=>{
 await db.exec(`reset role;create or replace function public.test_nested_cost_reader(uuid)returns jsonb language sql security definer set search_path='' as $$select public.dettaglio_pagamento_costo($1)$$;set role authenticated`);
 await expect(db.query('select public.test_nested_cost_reader($1)',[C])).rejects.toMatchObject({code:'42501',message:'Authenticated resource-aware reader required'});
 await apply();expect((await db.query<{r:Detail}>('select public.test_nested_cost_reader($1)r',[C])).rows[0].r.residuo).toBe(55);
});
it('Costi senza Gestione pagamenti o Prima nota mantiene entrambi i comandi disabilitati',async()=>{
 await apply();await db.exec("set test.admin='no';set test.manage='no';set test.ledger='no'");
 expect((await detail()).rows[0].r).toMatchObject({puo_registrare_pagamento:false,puo_togliere_pagamento:false});
});
it('la sola compatibilità Prima nota consente registrare ma non estende lo storno',async()=>{
 await apply();await db.exec("set test.admin='no';set test.manage='no';set test.ledger='yes'");
 expect((await detail()).rows[0].r).toMatchObject({puo_registrare_pagamento:true,puo_togliere_pagamento:false});
});
it('sola lettura mantiene il riepilogo ma non permette registrazioni o storni',async()=>{
 await apply();await db.exec("set test.readonly='yes'");expect((await detail()).rows[0].r).toMatchObject({residuo:55,puo_registrare_pagamento:false,puo_togliere_pagamento:false});
});
it.each(['noRights','foreign','blocked'])('%s rimane escluso dal dettaglio nativo',async(mode)=>{
 await apply();if(mode==='noRights')await db.exec("set test.costs='no';set test.admin='no';set test.manage='no'");if(mode==='blocked')await db.exec("set test.blocked='yes'");
 await expect(detail(mode==='foreign'?FOREIGN:C)).rejects.toMatchObject({code:'42501',message:'Costo non disponibile'});
});
// Gestione acquisti include la lettura costi secondo 20290417140000; il
// pagamento resta una capacità distinta, valutata dal helper nativo.
it('solo Gestione acquisti vede il dettaglio ma non riceve il diritto di pagare',async()=>{
 await apply();await db.exec("set test.costs='no';set test.purchasing='yes';set test.admin='no';set test.manage='no';set test.ledger='no'");
 expect((await detail()).rows[0].r).toMatchObject({residuo:55,puo_registrare_pagamento:false,puo_togliere_pagamento:false});
});
it('Gestione acquisti con diritto pagamenti preesistente mantiene i comandi senza accesso diretto alla banca',async()=>{
 await apply();await db.exec("set test.costs='no';set test.purchasing='yes';set test.admin='no';set test.manage='yes';set test.ledger='no'");
 expect((await detail()).rows[0].r).toMatchObject({puo_registrare_pagamento:true,puo_togliere_pagamento:true});
 await expect(db.query('select * from public.bank_reconciliations')).rejects.toMatchObject({code:'42501'});
});
it('azienda configurata con staff non amministratore continua a scegliere il percorso RLS',async()=>{
 await apply();await db.exec('reset role');await db.query('insert into public.commercial_resource_policies values($1)',[A]);await db.exec("set test.admin='no';set role authenticated");expect(await restricted()).toBe(true);await expect(detail()).rejects.toMatchObject({code:'42501'});
});
it('UUID sconosciuto o di azienda estranea non sceglie un definer privilegiato',async()=>{
 await apply();expect(await restricted(id(99))).toBe(true);expect(await restricted(FOREIGN)).toBe(true);
});
it('riesecuzione preserva metadata e tutti i corpi del dettaglio, modifica soltanto il resolver',async()=>{
 const metadata=async()=>(await db.query("select p.proacl,p.proconfig,p.prosecdef,p.proowner,p.prorettype,p.proargtypes,pg_get_function_arguments(p.oid)args from pg_proc p where p.oid='private.commercial_rpc_restricted(uuid,uuid[])'::regprocedure")).rows;
 const bodies=async()=>(await db.query("select proname,md5(prosrc)body,prosecdef,proacl from pg_proc where proname in('dettaglio_pagamento_costo','commercial_raw_rpc_1025040','commercial_rls_rpc_1025040','commercial_guard_rpc_1025040','puo_gestire_pagamenti_costi')order by proname")).rows;
 const before=await metadata(),nativeBefore=await bodies();await apply();await apply();expect(await metadata()).toEqual(before);expect(await bodies()).toEqual(nativeBefore);
});
