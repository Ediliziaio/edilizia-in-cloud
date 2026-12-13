import{scadenzeCanonicheForecast}from'@/lib/finance/scadenzeCanonicheForecast';
import{PGlite}from'@electric-sql/pglite';import{readFileSync}from'node:fs';import{beforeAll,beforeEach,afterAll,it,expect}from'vitest';
import{buildForecastLedger,emptyForecastSources,type DeadlineRow,type InvoiceRow}from'@/lib/finance/forecastLedger';
import{fatturaCanonicaForecast}from'@/lib/finance/fatturaCanonicaForecast';
const C='10000000-0000-4000-a000-000000000001',O='10000000-0000-4000-a000-000000000002',I='30000000-0000-4000-a000-000000000001';let db:PGlite;
const id=(n:number)=>`40000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const views=JSON.parse(readFileSync('src/test/fixtures/incassi-importati/views-live-metadata.json','utf8'))as{signature:string;definition:string}[];
const snapshot=JSON.parse(readFileSync('src/test/fixtures/incassi-importati/scadenze-live-metadata.json','utf8'))as{function:{definition:string;acl:string};schema:{metadata:{columns:{name:string;type:string}[]}}};
const migration=readFileSync('supabase/migrations/20290811170000_scadenze_incassi_canonici.sql','utf8');
beforeAll(async()=>{db=new PGlite();await db.exec(readFileSync('src/test/fixtures/incassi-importati/views-schema.sql','utf8'));
 for(const row of views){await db.exec('create view public.'+row.signature+' with(security_invoker=true)as '+row.definition);await db.exec('grant all on public.'+row.signature+' to authenticated,service_role');}
 await db.exec(readFileSync('supabase/migrations/20290811150000_importate_incassi_proiezione_canonica.sql','utf8'));
 await db.exec('create table public.scadenze('+snapshot.schema.metadata.columns.map(c=>`"${c.name}" ${c.type}`).join(',')+');alter table public.scadenze enable row level security;create policy own on scadenze to authenticated using(company_id=\''+C+'\'::uuid);grant select on scadenze to authenticated,service_role;');
 await db.exec(snapshot.function.definition);await db.exec('revoke all on function public.scadenzario_fonti(uuid)from public,anon;grant execute on function public.scadenzario_fonti(uuid)to authenticated,service_role');
 await db.exec(migration);
},30000);
beforeEach(async()=>{await db.exec(`reset role;truncate scadenze,invoices,invoice_payments,documenti_fiscali;insert into invoices(id,company_id,total,paid_amount,status,document_type,external_provider,invoice_number,issue_date,due_date)values('${I}','${C}',1000,0,'issued','invoice','fattureincloud','QA','2026-01-01','2026-02-28');`);});afterAll(async()=>db?.close());
async function seed(closed=false,existing=0){for(const[n,amount]of[[1,300],[2,700]])await db.query("insert into scadenze(id,company_id,invoice_id,direction,description,amount,paid_amount,status,due_date,rata_numero)values($1,$2,$3,'entrata','QA',$4,$5,$6,$7,$8)",[id(n),C,I,amount,n===1?existing:0,n===1&&closed?'pagata':'da_pagare',n===1?'2026-01-31':'2026-02-28',n]);}
async function pay(n:number){await db.query('insert into invoice_payments values(gen_random_uuid(),$1,$2,$3,$4)',[C,I,n,'2026-01-03']);}
async function rows(){return(await db.query<{id:string;paid_amount:number;amount:number;status:string;invoice_id:string;due_date:string;direction:string;description:string;piano_nc_da_verificare:boolean;credit_note_applied:boolean}>('select id,paid_amount::float8,amount::float8,status,invoice_id,due_date::text,direction,description,piano_nc_da_verificare,credit_note_applied from scadenze_incassi_canonici order by id')).rows;}
async function forecast(){const s=emptyForecastSources();s.deadlines=await rows()as DeadlineRow[];s.invoices=(await db.query<InvoiceRow>('select id,totale_documento::float8 total,importo_pagato::float8 paid_amount,data_scadenza::text due_date,stato status,tipo document_type,documento_correlato_id credited_invoice_id from documenti_fiscali_elenco_con_importate')).rows.map(fatturaCanonicaForecast);Object.assign(s,scadenzeCanonicheForecast(s.deadlines,s.invoices));return buildForecastLedger(s,'2026-01-04').movements.filter(m=>m.direction==='in').reduce((n,m)=>n+m.cents,0);}
it.each([100,300])('rata marcata pagata senza quantità non duplica incasso%d e conserva fisici',async n=>{await seed(true);await pay(n);const r=await rows();expect(r.map(x=>x.paid_amount)).toEqual([n,0]);expect(await forecast()).toBe((1000-n)*100);expect((await db.query<{n:number}>('select paid_amount::float8 n from scadenze where id=$1',[id(1)])).rows[0].n).toBe(0);});
it('rate300+700 e incasso300 allocano300 una sola volta, mirror fisico fa delta0',async()=>{await seed();await pay(300);expect((await rows()).map(x=>x.paid_amount)).toEqual([300,0]);expect(await forecast()).toBe(70000);await db.exec('update scadenze set paid_amount=300,status=\'pagata\' where rata_numero=1');expect((await rows()).map(x=>x.paid_amount)).toEqual([300,0]);expect(await forecast()).toBe(70000);});
it('XML speculare non raddoppia e la nota credito riduce il cashflow una sola volta',async()=>{await seed();await pay(300);await db.exec("update invoices set paid_amount=300,external_provider='xml_import'");await db.query("insert into invoices(id,company_id,total,paid_amount,status,document_type,external_provider,credited_invoice_id)values(gen_random_uuid(),$1,200,0,'issued','credit_note','xml_import',$2)",[C,I]);expect((await rows()).map(x=>x.paid_amount)).toEqual([300,0]);expect(await forecast()).toBe(50000);expect((await rows()).reduce((n,r)=>n+Math.max(r.amount-r.paid_amount,0),0)).toBe(500);});
it('ordine temporale è stabile e pagamento tardivo va alla prossima rata aperta',async()=>{await seed(false,300);await pay(500);expect((await rows()).map(x=>x.paid_amount)).toEqual([300,200]);expect(await forecast()).toBe(50000);});
it('storico invoice paid con residuo non viene riaperto e nativa/uscita restano immutate',async()=>{await seed(true);await db.exec("update invoices set status='paid'");expect((await rows())[0].status).toBe('pagata');await db.exec("update invoices set status='issued';insert into documenti_fiscali(id,company_id)values('"+I+"','"+C+"')");await pay(300);expect((await rows()).map(x=>x.paid_amount)).toEqual([0,0]);});
it('34colonne inordine e isolamento sotto ruolo authenticated',async()=>{await seed();await pay(300);await db.query("insert into scadenze(id,company_id,direction,amount,paid_amount,status)values($1,$2,'entrata',9999,0,'da_pagare')",[id(99),O]);await db.exec('set role authenticated');expect(await rows()).toHaveLength(2);const cols=(await db.query<{attname:string}>("select attname from pg_attribute where attrelid='public.scadenze_incassi_canonici'::regclass and attnum>0 and not attisdropped order by attnum")).rows.map(x=>x.attname);expect(cols.slice(0,34)).toEqual(snapshot.schema.metadata.columns.map(c=>c.name));expect(cols.slice(34)).toEqual(['piano_nc_da_verificare','credit_note_applied']);});
it('riapply e owner privilegiato diverso conservano ACL e funzione invoker',async()=>{await db.exec('create role qa_projection_owner nologin bypassrls;alter function public.scadenzario_fonti(uuid)owner to qa_projection_owner;alter view public.scadenze_incassi_canonici owner to qa_projection_owner');await db.exec(migration);const r=(await db.query<{owner:string;definer:boolean}>("select pg_get_userbyid(proowner)owner,prosecdef definer from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure")).rows[0];expect(r).toEqual({owner:'qa_projection_owner',definer:false});expect((await db.query<{owner:string}>("select pg_get_userbyid(relowner)owner from pg_class where oid='public.scadenze_incassi_canonici'::regclass")).rows[0].owner).toBe('qa_projection_owner');});

it('ACL extra, fonte alterata e owner assumibile dal client vengono rifiutati',async()=>{
 await db.exec('grant select on scadenze_incassi_canonici to anon');await expect(db.exec(migration)).rejects.toThrow(/attribute=acl/);await db.exec('rollback;revoke select on scadenze_incassi_canonici from anon');
 await db.exec('grant qa_projection_owner to authenticated');await expect(db.exec(migration)).rejects.toThrow(/owner_privileges/);await db.exec('rollback;revoke qa_projection_owner from authenticated');
 await db.exec("create role unsafe_projection_owner nologin;alter function public.scadenzario_fonti(uuid)owner to unsafe_projection_owner");await expect(db.exec(migration)).rejects.toThrow(/owner_privileges/);await db.exec('rollback;alter function public.scadenzario_fonti(uuid)owner to qa_projection_owner');
});

it('NC totale certa annulla solo la proiezione della rata, senza cambiare denaro o creare rimborsi',async()=>{
 await seed();await pay(300);const originali=(await db.query('select amount::float8,paid_amount::float8 from scadenze order by id')).rows;
 await db.query("insert into invoices(id,company_id,total,paid_amount,status,document_type,external_provider,credited_invoice_id)values(gen_random_uuid(),$1,1000,0,'issued','credit_note','xml_import',$2)",[C,I]);
 const r=await rows();expect(r.every(x=>x.status==='annullata')).toBe(true);expect(r.map(x=>({amount:x.amount,paid_amount:x.paid_amount}))).toEqual(originali);
 expect((await db.query('select amount::float8,paid_amount::float8 from scadenze order by id')).rows).toEqual(originali);
 expect(await forecast()).toBe(0);expect((await db.query<{n:number}>('select sum(amount)::float8 paid,count(*)::int n from invoice_payments')).rows[0]).toEqual({paid:300,n:1});
});

it('default ACL Supabase distingue EXECUTE della fonte e otto privilegi tecnici della vista',async()=>{
 const fun='public.scadenzario_fonti(uuid)',view='public.scadenze_incassi_canonici';
 const priorFun=(await db.query<{owner:string;acl:string}>('select pg_get_userbyid(proowner)owner,proacl::text acl from pg_proc where oid=$1::regprocedure',[fun])).rows[0];
 const priorView=(await db.query<{owner:string;acl:string}>('select pg_get_userbyid(relowner)owner,relacl::text acl from pg_class where oid=$1::regclass',[view])).rows[0];
 await db.exec('create role supabase_admin nologin superuser bypassrls;create role qa_extra_grantor nologin;grant usage,create on schema public to supabase_admin');
 const rejects=async(pattern:RegExp)=>{await expect(db.exec(migration)).rejects.toThrow(pattern);await db.exec('rollback');};
 try{
  await db.exec(`alter function ${fun} owner to supabase_admin;alter view ${view} owner to supabase_admin;
   alter default privileges for role supabase_admin in schema public grant execute on functions to postgres;
   alter default privileges for role supabase_admin in schema public grant all on tables to postgres;
   grant execute on function ${fun} to postgres;grant all on ${view} to postgres`);
  const acl=(await db.query<{acl:string}>('select proacl::text acl from pg_proc where oid=$1::regprocedure',[fun])).rows[0].acl;
  await db.exec(migration);await db.exec(migration);
  expect((await db.query<{acl:string}>('select proacl::text acl from pg_proc where oid=$1::regprocedure',[fun])).rows[0].acl).toBe(acl);
  await db.exec('grant postgres to authenticated');await rejects(/attribute=acl/);await db.exec('revoke postgres from authenticated');
  await db.exec(`grant execute on function ${fun} to postgres with grant option`);await rejects(/attribute=acl/);await db.exec(`revoke grant option for execute on function ${fun} from postgres`);
  await db.exec('alter role supabase_admin nosuperuser nobypassrls');await rejects(/owner_privileges/);await db.exec('alter role supabase_admin superuser bypassrls');
  await db.query('update pg_proc set proacl=$2::aclitem[]where oid=$1::regprocedure',[fun,acl.replaceAll('/supabase_admin','/qa_extra_grantor')]);await rejects(/attribute=acl/);await db.query('update pg_proc set proacl=$2::aclitem[]where oid=$1::regprocedure',[fun,acl]);
  await db.exec(`grant select on ${view} to anon`);await rejects(/VIEW_GUARD .*attribute=acl/);await db.exec(`revoke select on ${view} from anon`);
  await db.exec('alter default privileges for role supabase_admin in schema public revoke execute on functions from postgres');await rejects(/PROJECTION_GUARD .*attribute=acl/);await db.exec('alter default privileges for role supabase_admin in schema public grant execute on functions to postgres');
  await db.exec('alter default privileges for role supabase_admin in schema public revoke maintain on tables from postgres');await rejects(/VIEW_GUARD .*attribute=acl/);await db.exec('alter default privileges for role supabase_admin in schema public grant all on tables to postgres');
  await db.exec(migration);
 }finally{
  await db.exec('rollback;revoke postgres from authenticated;alter role supabase_admin superuser bypassrls');
  await db.exec(`alter function ${fun} owner to ${priorFun.owner};alter view ${view} owner to ${priorView.owner}`);
  await db.query('update pg_proc set proacl=$2::aclitem[]where oid=$1::regprocedure',[fun,priorFun.acl]);await db.query('update pg_class set relacl=$2::aclitem[]where oid=$1::regclass',[view,priorView.acl]);
  await db.exec('drop owned by supabase_admin;drop role supabase_admin;drop owned by qa_extra_grantor;drop role qa_extra_grantor');
 }
 await db.exec(migration);
});
it('storia ricostruita esatta differisce dal live solo per commenti e resta idempotente',async()=>{
 const history=JSON.parse(readFileSync('src/test/fixtures/incassi-importati/scadenzario-history-source.json','utf8'))as{body:string;body_md5:string;after_md5:string};
 const native=snapshot.function.definition.split('$function$')[1];
 const executable=(s:string)=>s.split('\n').filter(l=>!l.trimStart().startsWith('--')).join('\n');
 expect(executable(history.body)).toBe(executable(native));
 const definition=snapshot.function.definition.replace(native,()=>history.body);await db.exec(definition);
 expect((await db.query<{h:string}>('select md5(prosrc)h from pg_proc where oid=\'public.scadenzario_fonti(uuid)\'::regprocedure')).rows[0].h).toBe(history.body_md5);
 await db.exec(migration);await db.exec(migration);expect((await db.query<{h:string}>('select md5(prosrc)h from pg_proc where oid=\'public.scadenzario_fonti(uuid)\'::regprocedure')).rows[0].h).toBe(history.after_md5);
 // No generic comment stripping in the guard: an unreviewed body still fails.
 await db.exec(definition.replace(history.body,()=>history.body+'\n-- unreviewed variation\n'));await expect(db.exec(migration)).rejects.toThrow(/attribute=body body_md5=[a-f0-9]{32}/);await db.exec('rollback');await db.exec(snapshot.function.definition);await db.exec(migration);
});
it.each([true,false])('NC parziale prima del pagamento=%s riduce ultima rata e conserva fisici e paid',async before=>{
 await seed();const physical=(await db.query('select amount::float8,paid_amount::float8 from scadenze order by id')).rows;
 const nc=()=>db.query("insert into invoices(id,company_id,total,paid_amount,status,document_type,external_provider,credited_invoice_id)values(gen_random_uuid(),$1,200,0,'issued','credit_note','xml_import',$2)",[C,I]);
 if(before)await nc();await pay(300);if(!before)await nc();
 const r=await rows();expect(r.map(x=>x.amount)).toEqual([300,500]);expect(r.map(x=>x.paid_amount)).toEqual([300,0]);expect(r.reduce((n,x)=>n+Math.max(0,x.amount-x.paid_amount),0)).toBe(500);expect(await forecast()).toBe(50000);
 expect((await db.query('select amount::float8,paid_amount::float8 from scadenze order by id')).rows).toEqual(physical);
});
it('NC e pagamento fisico speculare non inventano versamenti né rimborsi per eccedenza',async()=>{
 await seed(false,300);await pay(900);await db.query("insert into invoices(id,company_id,total,paid_amount,status,document_type,external_provider,credited_invoice_id)values(gen_random_uuid(),$1,200,0,'issued','credit_note','xml_import',$2)",[C,I]);
 const r=await rows();expect(r.map(x=>x.amount)).toEqual([300,500]);expect(r.map(x=>x.paid_amount)).toEqual([300,600]);expect(r.reduce((n,x)=>n+Math.max(0,x.amount-x.paid_amount),0)).toBe(0);expect(r.reduce((n,x)=>n+Math.max(0,x.paid_amount-x.amount),0)).toBe(100);
 expect((await db.query<{n:number}>('select sum(amount)::float8 n from invoice_payments')).rows[0].n).toBe(900);expect((await db.query<{n:number}>('select sum(amount)::float8 n from scadenze')).rows[0].n).toBe(1000);
});
it('piano fisico incompleto non viene arbitrariamente ridotto dalla NC',async()=>{
 await seed();await db.exec('delete from scadenze where rata_numero=2');await pay(100);await db.query("insert into invoices(id,company_id,total,paid_amount,status,document_type,external_provider,credited_invoice_id)values(gen_random_uuid(),$1,200,0,'issued','credit_note','xml_import',$2)",[C,I]);
 expect((await rows()).map(x=>x.amount)).toEqual([300]);expect((await rows()).map(x=>x.paid_amount)).toEqual([100]);expect(await forecast()).toBe(70000);
});

it('collisione con documento nativo esclude anche rettifica parziale NC',async()=>{
 await seed();await pay(300);await db.exec("insert into documenti_fiscali(id,company_id)values('"+I+"','"+C+"')");await db.query("insert into invoices(id,company_id,total,paid_amount,status,document_type,external_provider,credited_invoice_id)values(gen_random_uuid(),$1,200,0,'issued','credit_note','xml_import',$2)",[C,I]);
 expect((await rows()).map(x=>x.amount)).toEqual([300,700]);expect((await rows()).map(x=>x.paid_amount)).toEqual([0,0]);
});
it('adapter canonico marca la quadratura netta, vecchi fetcher mantengono formula storica',()=>{
 const s=emptyForecastSources();s.invoices=[{id:I,total:1000,paid_amount:300,status:'issued',due_date:'2026-02-28'},{id:id(77),total:200,paid_amount:0,status:'issued',document_type:'credit_note',credited_invoice_id:I,due_date:null}];
 s.deadlines=[{id:id(1),invoice_id:I,amount:300,paid_amount:300,status:'pagata',due_date:'2026-01-31',direction:'entrata',description:'QA',rata_numero:1},{id:id(2),invoice_id:I,amount:500,paid_amount:0,status:'da_pagare',due_date:'2026-02-28',direction:'entrata',description:'QA',rata_numero:2}];
 const canonical=s.deadlines.map(d=>({...d,credit_note_applied:true,piano_nc_da_verificare:false}));const native=scadenzeCanonicheForecast(canonical,s.invoices);expect(native.deadlines.every(d=>d.credit_note_applied)).toBe(true);expect(s.deadlines.every(d=>d.credit_note_applied===undefined)).toBe(true);
 expect(buildForecastLedger({...s,...native},'2026-01-04').movements.reduce((n,m)=>n+m.cents,0)).toBe(50000);
 const old={...s,deadlines:s.deadlines.map(d=>({...d,amount:d.id===id(2)?700:d.amount}))};expect(buildForecastLedger(old,'2026-01-04').movements.reduce((n,m)=>n+m.cents,0)).toBe(50000);
 const incomplete=scadenzeCanonicheForecast(s.deadlines.slice(0,1).map(d=>({...d,piano_nc_da_verificare:true})),s.invoices);const result=buildForecastLedger({...s,...incomplete},'2026-01-04');expect(result.movements).toHaveLength(1);expect(result.movements[0]).toMatchObject({cents:50000,date:null});expect(result.warnings.some(w=>w.includes('Piano rate'))).toBe(true);
});

it.each([400,800])('NC%d con denaro reale sull’ultima rata conserva residuo globale e eccedenze',async nc=>{
 await seed();await db.exec('update scadenze set amount=500,paid_amount=case when rata_numero=2 then 300 else 0 end');await pay(300);
 await db.query("insert into invoices(id,company_id,total,paid_amount,status,document_type,external_provider,credited_invoice_id)values(gen_random_uuid(),$1,$3,0,'issued','credit_note','xml_import',$2)",[C,I,nc]);
 const r=await rows();expect(r.reduce((n,x)=>n+x.amount,0)).toBe(1000-nc);expect(r.map(x=>x.paid_amount)).toEqual([0,300]);
 expect(r.reduce((n,x)=>n+Math.max(0,x.amount-x.paid_amount),0)).toBe(Math.max(0,1000-nc-300));expect(r.reduce((n,x)=>n+Math.max(0,x.paid_amount-x.amount),0)).toBe(Math.max(0,300-(1000-nc)));expect(await forecast()).toBe(Math.max(0,1000-nc-300)*100);
});
it('piano fisico800 coincide col netto800 ma rimane incompleto e non certifica NC già ripartita',async()=>{
 await seed();await db.exec('update scadenze set amount=500 where rata_numero=2');await pay(300);await db.query("insert into invoices(id,company_id,total,paid_amount,status,document_type,external_provider,credited_invoice_id)values(gen_random_uuid(),$1,200,0,'issued','credit_note','xml_import',$2)",[C,I]);
 const r=await rows();expect(r.every(x=>x.piano_nc_da_verificare)).toBe(true);expect(r.every(x=>!x.credit_note_applied)).toBe(true);expect(r.map(x=>x.amount)).toEqual([300,500]);expect(await forecast()).toBe(50000);
});
