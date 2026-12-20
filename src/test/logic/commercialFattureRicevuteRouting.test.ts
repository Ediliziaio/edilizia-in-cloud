import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
const id=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const A=id(1),B=id(2),U=id(10),F=id(21),FB=id(22),O=id(31),OB=id(32);
const history=readFileSync('supabase/migrations/20290801124900_commercial_privileged_rpc_boundary.sql','utf8');
const resolver=history.slice(history.indexOf('CREATE FUNCTION private.commercial_rpc_restricted('),history.indexOf('-- Views are evaluated'));
const migration=readFileSync('supabase/migrations/20290808110000_risoluzione_azienda_fatture_ricevute.sql','utf8');
const functions=readFileSync('supabase/migrations/20281201100000_super_admin_dentro_registra_i_costi.sql','utf8');
function native(name:string){const start=functions.indexOf('create or replace function public.'+name+'(');const tail=functions.slice(start);const tag=tail.match(/as\s+(\$\w*\$)/i)!;const end=tail.indexOf(tag[1],tag.index!+tag[0].length);return tail.slice(0,end+tag[1].length)+';';}
let db:PGlite;
const link=(quote=[{order_id:O,importo:100}],warehouse=0)=>db.query<{r:{company_cost_id:string}}>('select public.fattura_collega_commesse($1,$2::jsonb,$3,null)r',[F,JSON.stringify(quote),warehouse]);
async function apply(){await db.exec('reset role');await db.exec(migration);await db.exec('set role authenticated');}
async function costs(){await db.exec('reset role');const rows=(await db.query<{amount:number;order_id:string|null;quota_magazzino:number|null}>('select amount,order_id,quota_magazzino from public.company_costs')).rows;await db.exec('set role authenticated');return rows;}
beforeAll(async()=>{
 db=new PGlite();await db.exec(readFileSync('src/test/fixtures/commercial-fatture-ricevute-routing.sql','utf8'));await db.exec(resolver);
 // Trasformazione canonica20290417140000_regola_unica_costi_funzioni.sql:
 // Gestione acquisti era già ammessa; questo fix non inventa un nuovo diritto.
 const rule=native('puo_registrare_costi').replace("public.aziende_con_permesso('can_view_costs')","public.aziende_con_uno_dei_permessi(array['can_view_costs','can_manage_purchasing'])");await db.exec(rule);
 await db.exec(native('fattura_collega_commesse'));await db.exec(native('commessa_collega_fattura_ricevuta'));
 const source=(await db.query<{d:string}>("select pg_get_functiondef('public.fattura_collega_commesse(uuid,jsonb,numeric,jsonb)'::regprocedure)d")).rows[0].d;
 await db.exec(source.replace('public.fattura_collega_commesse','private.commercial_raw_rpc_9001'));
 await db.exec(source.replace('public.fattura_collega_commesse','private.commercial_rls_rpc_9001').replace('SECURITY DEFINER','SECURITY INVOKER'));
 await db.exec(readFileSync('src/test/fixtures/commercial-fatture-ricevute-dispatch.sql','utf8'));
},30_000);
beforeEach(async()=>{
 await db.exec(`reset role;set "test.user"='${U}';set test.company='${A}';set test.admin='true';set test.costs='true';set test.purchasing='false';set test.readonly='false';truncate public.company_costs,public.fatture_ricevute,public.orders,public.commercial_resource_policies;`);
 await db.exec(resolver.replaceAll('CREATE FUNCTION','CREATE OR REPLACE FUNCTION'));
 await db.query('insert into public.companies values($1),($2)on conflict do nothing',[A,B]);await db.query('insert into public.commercial_resource_policies values($1)',[B]);
 await db.query('insert into public.orders(id,company_id)values($1,$2),($3,$4)',[O,A,OB,B]);
 await db.query("insert into public.fatture_ricevute(id,company_id,numero_fattura,imponibile_totale,totale_documento,iva_totale,data_fattura)values($1,$2,'SINT-1',100,122,22,current_date),($3,$4,'SINT-2',100,122,22,current_date)",[F,A,FB,B]);await db.exec('set role authenticated');
});
afterAll(async()=>db?.close());
it('riesecuzione non cambia ACL, firma, defaults, search_path o i corpi nativi',async()=>{
 const metadata=async()=>(await db.query("select p.oid,p.proacl,p.proconfig,p.prosecdef,p.proowner,p.prorettype,p.proargtypes,pg_get_function_arguments(p.oid)args from pg_proc p where p.oid='private.commercial_rpc_restricted(uuid,uuid[])'::regprocedure")).rows;
 const bodies=async()=>(await db.query("select p.proname,md5(p.prosrc)body from pg_proc p where p.proname in('fattura_collega_commesse','commercial_raw_rpc_9001','commercial_rls_rpc_9001','contabilizza_fattura_ricevuta','commercial_raw_rpc_578032','commercial_rls_rpc_578032')order by p.proname")).rows;
 const before=await metadata(),nativeBefore=await bodies();await apply();await apply();expect(await metadata()).toEqual(before);expect(await bodies()).toEqual(nativeBefore);
});
it('sorgente inattesa fallisce chiusa senza essere sovrascritta',async()=>{
 await db.exec('reset role');await db.exec(resolver.replaceAll('CREATE FUNCTION','CREATE OR REPLACE FUNCTION').replace('IF seen THEN RETURN false;END IF;','IF seen THEN RETURN false;END IF; -- variante inattesa'));
 const hash=async()=>(await db.query<{h:string}>("select md5(prosrc)h from pg_proc where oid='private.commercial_rpc_restricted(uuid,uuid[])'::regprocedure")).rows[0].h;
 const before=await hash();await expect(db.exec(migration)).rejects.toMatchObject({code:'55000'});await db.exec('rollback');expect(await hash()).toBe(before);
});
it('riproduce il rientro dal definer alla contabilizzazione pubblica e lo corregge',async()=>{
 await expect(db.query('select public.commessa_collega_fattura_ricevuta($1,$2)',[F,O])).rejects.toMatchObject({code:'42501',message:'Authenticated resource-aware reader required'});
 expect(await costs()).toHaveLength(0);await apply();await db.query('select public.commessa_collega_fattura_ricevuta($1,$2)',[F,O]);expect(await costs()).toHaveLength(1);
});
it('azienda configurata con staff non amministratore mantiene RLS e nessuna scrittura',async()=>{
 await apply();await db.exec('reset role');await db.query('insert into public.commercial_resource_policies values($1)',[A]);await db.exec("set test.admin='false';set role authenticated");
 await expect(link()).rejects.toMatchObject({code:'42501'});expect(await costs()).toHaveLength(0);
});
it('target sconosciuto conserva il fallback globale protetto',async()=>{
 await apply();expect((await db.query<{r:boolean}>('select private.commercial_rpc_restricted(null,array[$1::uuid])r',[id(99)])).rows[0].r).toBe(true);
});
it('collega i55euro sintetici del caso segnalato creando un solo costo',async()=>{
 await db.exec('reset role');await db.query('update public.fatture_ricevute set imponibile_totale=55,iva_totale=12.10,totale_documento=67.10 where id=$1',[F]);await db.exec('set role authenticated');
 await expect(link([{order_id:O,importo:55}])).rejects.toMatchObject({code:'42501'});await apply();await link([{order_id:O,importo:55}]);expect(await costs()).toEqual([{amount:'55',order_id:O,quota_magazzino:null}]);
});
it('riproduce il42501 originale; la migrazione riabilita collega e contabilizza innestata senza duplicare costi',async()=>{
 await expect(link()).rejects.toMatchObject({code:'42501'});expect(await costs()).toHaveLength(0);
 await apply();expect((await link()).rows[0].r.company_cost_id).toBeTruthy();expect(await costs()).toEqual([{amount:'100',order_id:O,quota_magazzino:null}]);
 await link();expect(await costs()).toHaveLength(1);
});
it('Gestione acquisti conserva il diritto nativo di collegare senza aprire le colonne finanziarie delle commesse',async()=>{
 await apply();await db.exec("set test.admin='false';set test.costs='false';set test.purchasing='true'");await link();expect(await costs()).toHaveLength(1);
 await expect(db.query('select total_amount from public.orders')).rejects.toMatchObject({code:'42501'});
});
it.each(['readonly','noRights'])('%s resta negato senza alcun costo creato',async(mode)=>{
 await apply();await db.exec(mode==='readonly'?"set test.readonly='true'":"set test.costs='false';set test.purchasing='false';set test.admin='false'");
 await expect(link()).rejects.toMatchObject({code:'42501'});expect(await costs()).toHaveLength(0);
});
it('documento o commessa di altra azienda restano esclusi',async()=>{
 await apply();await expect(db.query('select public.fattura_collega_commesse($1,$2::jsonb)',[FB,JSON.stringify([{order_id:OB,importo:100}])])).rejects.toMatchObject({code:'42501'});
 await expect(link([{order_id:OB,importo:100}])).rejects.toMatchObject({code:'42501'});expect(await costs()).toHaveLength(0);
});

it('applica due volte la ripartizione netta senza sostituire i controlli di accesso', async () => {
  const net = readFileSync('supabase/migrations/20290901870000_ripartizione_netto_nota_credito.sql','utf8');
  await apply();
  await db.exec(`reset role;
    alter table note_credito_storni add column company_id uuid, add column fattura_id uuid, add column company_cost_id uuid;
    create function public.e_nota_credito_ricevuta(text) returns boolean language sql as $$select $1='TD04'$$;`);
  const metadata = () => db.query(`select oid,proacl,prosecdef,proconfig,
    case when proname='fattura_collega_commesse' then prosrc end as dispatcher
    from pg_proc where proname in ('fattura_collega_commesse','commercial_raw_rpc_9001','commercial_rls_rpc_9001') order by oid`);
  const before = await metadata();
  await db.exec(net);
  await db.exec(net);
  const cent=readFileSync('supabase/migrations/20291224202000_quote_centesimi.sql','utf8');
  await db.exec(cent);
  await db.exec(cent);
  expect((await metadata()).rows).toEqual(before.rows);
  await db.exec('set role authenticated');
  await expect(link([{order_id:OB,importo:100}])).rejects.toMatchObject({code:'42501'});
  await expect(link([{order_id:O,importo:100.01}])).rejects.toMatchObject({code:'22023'});
  await expect(link([{order_id:O,importo:0.005}])).rejects.toMatchObject({code:'22023'});
  await db.exec('reset role');
  await db.query("insert into orders(id,company_id)values($1,$3),($2,$3)",[id(33),id(34),A]);
  await db.exec('set role authenticated');
  const quote = [O,id(33),id(34)].map((order_id,i)=>({order_id,importo:[33.33,33.33,33.34][i],righe:[1]}));
  const condiviso=(await link(quote)).rows[0].r.company_cost_id;
  expect((await link(quote)).rows[0].r.company_cost_id).toBe(condiviso);
  await db.exec('reset role');
  expect((await db.query('select allocations from company_costs where id=$1',[condiviso])).rows[0]).toMatchObject({allocations:expect.arrayContaining(quote.map(q=>expect.objectContaining(q)))});
  await db.exec('set role authenticated');
  const partial = (await link([{order_id:O,importo:99.99}])).rows[0].r.company_cost_id;
  await db.exec('reset role');
  expect((await db.query('select order_id, allocations from company_costs where id=$1',[partial])).rows[0]).toMatchObject({order_id:null,allocations:[{importo:99.99}]});
  await db.exec('set role authenticated');
  const cost = (await link()).rows[0].r.company_cost_id;
  await db.exec('reset role');
  await db.query('update company_costs set amount=80 where id=$1',[cost]);
  await db.query("insert into fatture_ricevute(id,company_id,company_cost_id,tipo_documento) values($1,$2,$3,'TD04')",[id(95),A,cost]);
  await db.query('insert into note_credito_storni(nota_id,company_id,fattura_id,company_cost_id) values($1,$2,$3,$4)',[id(95),A,F,cost]);
  await db.exec('set role authenticated');
  await expect(link()).rejects.toMatchObject({code:'22023'});
  expect((await link([{order_id:O,importo:80}])).rows[0].r.company_cost_id).toBe(cost);
});
