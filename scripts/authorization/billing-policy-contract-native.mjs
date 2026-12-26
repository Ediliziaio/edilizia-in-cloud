/** Native17 integration: original1122 policy/view contract and both exact
 * Billing overlays. Permission actors are synthetic; policies/views are real. */
import assert from'node:assert/strict';
import{mkdtempSync,readFileSync}from'node:fs';
import{tmpdir}from'node:os';
import{join,resolve,dirname}from'node:path';
import{fileURLToPath}from'node:url';
import{spawnSync}from'node:child_process';
import{createRequire}from'node:module';
import{prepareScadenzeReadQa,C22 as C,U22 as U}from'../scadenza-saldi-operativi-qa-schema.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const folder=mkdtempSync(join(tmpdir(),'eic-billing-contract-')),data=join(folder,'data'),bin=process.env.EIC_QA_PG_BIN||'/opt/homebrew/opt/postgresql@17/bin';
const run=(name,args)=>{const r=spawnSync(join(bin,name),args,{encoding:'utf8',timeout:30000});if(r.status!==0)throw Error(r.stderr||r.stdout||r.error);};
const{Client}=createRequire(import.meta.url)(resolve(root,'scripts/fixtures/authorization-runtime/node_modules/pg'));let client;let started=false;let passed=0;
try{
 run('initdb',['-D',data,'-U','postgres','--no-locale','-E','UTF8','--auth-local=trust','--auth-host=trust','--set=dynamic_shared_memory_type=mmap','--set=shared_memory_type=mmap']);
 run('pg_ctl',['-D',data,'-l',join(folder,'server.log'),'-o',`-h 127.0.0.1 -p6557 -k ${folder}`,'-w','start']);started=true;
 client=new Client({host:'127.0.0.1',port:6557,user:'postgres',database:'postgres',connectionTimeoutMillis:3000});await client.connect();
 const a={exec:sql=>client.query(sql),query:(sql,args=[])=>client.query(sql,args)};
 await prepareScadenzeReadQa(a);await a.exec(readFileSync(join(root,'supabase/migrations/20290811220000_scadenze_saldi_operativi_finiti.sql'),'utf8'));
 await a.exec(`CREATE FUNCTION public.authorization_billing_context()RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT '{}'::jsonb$$;
 CREATE FUNCTION public.authorization_billing_other_read(uuid,text,uuid,uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
 CREATE FUNCTION public.commercial_ancestor_access(uuid,jsonb,text)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.commercial_ancestor_access($1,$2)$$;
 CREATE FUNCTION public.authorization_billing_invoice_source(uuid,uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT true$$;`);
 if(process.argv[2]==='metadata'){
  console.log(JSON.stringify((await a.query("SELECT polname,pg_get_expr(polqual,polrelid)qual FROM pg_policy WHERE polrelid='public.invoices'::regclass AND polname LIKE 'authorization_billing_%'ORDER BY polname")).rows,null,2));
 }else{
  const migration=readFileSync(join(root,'supabase/migrations/20300131020800_action_permissions_scadenze_policy_contract.sql'),'utf8');
  // The migration itself creates both overlays, in the same transaction that
  // extends the contract: before it the native contract holds with none of them.
  const overlays=async()=>(await a.query("SELECT count(*)::int n FROM pg_policy WHERE polrelid='public.invoices'::regclass AND polname IN('authorization_billing_imported_read','authorization_billing_imported_positive_read')")).rows[0].n;
  assert.equal(await overlays(),0);await a.query('SELECT private.scadenze_saldi_policy_contract()');passed++;
  // One overlay without the extended contract must still be refused.
  await a.exec('BEGIN');try{await a.exec('CREATE POLICY authorization_billing_imported_read ON public.invoices AS RESTRICTIVE FOR SELECT TO authenticated USING(true)');
   await assert.rejects(()=>a.query('SELECT private.scadenze_saldi_policy_contract()'),/EIC_SCADENZE_FINITE_POLICY count/);}finally{await a.exec('ROLLBACK');}passed++;
  const originalDefinition=(await a.query("SELECT pg_get_functiondef('private.scadenze_saldi_policy_contract()'::regprocedure)definition")).rows[0].definition;
  const meta=()=>a.query("SELECT proowner,proacl::text acl,proconfig,prosecdef,provolatile,proisstrict,proleakproof,proparallel,procost,prorows,proargtypes::text args,prorettype,proretset FROM pg_proc WHERE oid='private.scadenze_saldi_policy_contract()'::regprocedure");
  const before=(await meta()).rows;await a.exec(migration);assert.equal(await overlays(),2);assert.deepEqual((await meta()).rows,before);await a.query('SELECT private.scadenze_saldi_policy_contract()');passed++;
  await a.exec(migration);assert.deepEqual((await meta()).rows,before);passed++;
  const ddl=migration.replace('\nBEGIN;\n','\n').replace(/\nCOMMIT;\s*$/,'');
  const identity=async()=>{await a.exec('RESET ROLE');await a.query("SELECT set_config('app.uid',$1,false)",[U]);await a.exec('SET ROLE authenticated');};
  const owner=()=>a.exec('RESET ROLE');
  const I='30000000-0000-4000-a000-000000000001',S='40000000-0000-4000-a000-000000000001';
  await a.query("INSERT INTO public.invoices(id,company_id,total,paid_amount,status,document_type,external_provider,invoice_number,issue_date)VALUES($1,$2,1000,0,'issued','invoice','fattureincloud','Protected header','2026-01-01')",[I,C]);
  await a.query("INSERT INTO public.invoices(id,company_id,total,paid_amount,status,document_type,external_provider,credited_invoice_id)VALUES('30000000-0000-4000-a000-000000000002',$1,200,0,'issued','credit_note','fattureincloud',$2)",[C,I]);
  await a.query("INSERT INTO public.invoice_payments(company_id,invoice_id,amount,payment_date)VALUES($1,$2,300,'2026-01-03')",[C,I]);
  await a.query("INSERT INTO public.scadenze(id,company_id,invoice_id,direction,description,amount,paid_amount,status,due_date)VALUES($1,$2,$3,'entrata','Visible schedule',1000,0,'da_pagare','2026-01-31')",[S,C,I]);
  await identity();assert.equal((await a.query('SELECT count(*)::int n FROM public.invoices WHERE id=$1',[I])).rows[0].n,0);
  assert.deepEqual((await a.query('SELECT amount::text amount,paid_amount::text paid,fattura_netto_canonico::text net,fattura_incassato_canonico::text received FROM public.scadenze_saldi_per_id($1,$2)',[C,[S]])).rows,[{amount:'800.00',paid:'300.00',net:'800.00',received:'300'}]);passed++;
  const runtime=()=>a.query('SELECT * FROM public.scadenze_saldi_per_id($1,$2)',[C,[S]]);
  async function changed(sql,pattern){await owner();await a.exec('BEGIN');try{await a.exec(sql);await identity();await assert.rejects(runtime,pattern);}finally{await a.exec('ROLLBACK;RESET ROLE');}passed++;}
  await changed('ALTER POLICY authorization_billing_imported_positive_read ON public.invoices USING(true)',/EIC_SCADENZE_FINITE_POLICY billing_definition/);
  await changed('ALTER POLICY authorization_billing_imported_read ON public.invoices TO service_role',/EIC_SCADENZE_FINITE_POLICY billing_definition/);
  const expression=(await a.query("SELECT pg_get_expr(polqual,polrelid)qual FROM pg_policy WHERE polrelid='public.invoices'::regclass AND polname='authorization_billing_imported_positive_read'")).rows[0].qual;
  await changed('DROP POLICY authorization_billing_imported_positive_read ON public.invoices;CREATE POLICY authorization_billing_imported_positive_read ON public.invoices AS RESTRICTIVE FOR SELECT TO authenticated USING('+expression+')',/EIC_SCADENZE_FINITE_POLICY billing_definition/);
  await changed('DROP POLICY authorization_billing_imported_positive_read ON public.invoices;CREATE POLICY authorization_billing_imported_positive_read ON public.invoices FOR ALL TO authenticated USING('+expression+')WITH CHECK('+expression+')',/EIC_SCADENZE_FINITE_POLICY billing_definition/);
  await changed('CREATE POLICY unexpected_read ON public.invoices FOR SELECT TO authenticated USING(false)',/EIC_SCADENZE_FINITE_POLICY count/);
  await changed('DROP POLICY authorization_billing_imported_read ON public.invoices',/EIC_SCADENZE_FINITE_POLICY count/);
  await changed('DROP POLICY authorization_billing_imported_read ON public.invoices;CREATE POLICY unknown_replacement ON public.invoices FOR SELECT TO authenticated USING(false)',/EIC_SCADENZE_FINITE_POLICY billing_missing/);
  await changed('ALTER POLICY scadenze_lettura ON public.scadenze USING(true)',/EIC_SCADENZE_FINITE_POLICY definition/);
  await changed('ALTER TABLE public.invoices FORCE ROW LEVEL SECURITY',/EIC_SCADENZE_FINITE_POLICY rls/);
  await changed("CREATE OR REPLACE VIEW public.scadenze_incassi_canonici WITH(security_invoker=true)AS SELECT raw.*,NULL::boolean piano_nc_da_verificare,false credit_note_applied FROM public.scadenze raw",/EIC_SCADENZE_FINITE_POLICY source/);
  await owner();await a.exec('BEGIN');try{
   const old="'( SELECT has_role(( SELECT auth.uid() AS uid), ''super_admin''::app_role) AS has_role)'",replacement="'has_role(( SELECT auth.uid() AS uid), ''super_admin''::app_role)'";
   assert.ok(originalDefinition.includes(old));await a.exec(originalDefinition.replace(old,replacement));
   await a.exec("ALTER POLICY scadenze_super_admin ON public.scadenze USING(has_role((SELECT auth.uid()),'super_admin'::app_role))");
   await a.exec(ddl);assert.deepEqual((await meta()).rows,before);await a.query('SELECT private.scadenze_saldi_policy_contract()');
  }finally{await a.exec('ROLLBACK');}passed++;
  for(const sql of ['GRANT EXECUTE ON FUNCTION private.scadenze_saldi_policy_contract()TO authenticated',"DO $$DECLARE d text;BEGIN d:=pg_get_functiondef('private.scadenze_saldi_policy_contract()'::regprocedure);EXECUTE replace(d,E'end\\n$function$',E'end\\n--unrecognized\\n$function$');END$$;"]){
   await a.exec('BEGIN');try{await a.exec(sql);await assert.rejects(()=>a.exec(ddl),/EIC_SCADENZE_BILLING_COMPAT (boundary|body)/);}finally{await a.exec('ROLLBACK');}passed++;
  }
  await identity();await assert.rejects(()=>a.query('SELECT private.scadenze_saldi_policy_contract()'),e=>e.code==='42501');await owner();passed++;
  assert.deepEqual((await meta()).rows,before);

 }
 console.log(JSON.stringify({passed,postgres17:true,production:false}));
}catch(error){try{console.error(readFileSync(join(folder,'server.log'),'utf8').slice(-4000));}catch{}throw error;}
finally{await client?.end();if(started)run('pg_ctl',['-D',data,'-m','fast','-w','stop']);}
