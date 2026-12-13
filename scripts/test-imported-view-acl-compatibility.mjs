import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {startQaCluster} from './test-ciclo-passivo-pg-driver.mjs';
import {prepareScadenzeReadQa} from './scadenza-saldi-operativi-qa-schema.mjs';
const embedded=process.env.EIC_QA_PGLITE==='1';
const pg=embedded?new(await import('@electric-sql/pglite')).PGlite():null;
const cluster=embedded?{connect:()=>pg}:startQaCluster();
const db=cluster.connect();let passed=0;
const projections=readFileSync('supabase/migrations/20290811150000_importate_incassi_proiezione_canonica.sql','utf8');
const finite=readFileSync('supabase/migrations/20290811220000_scadenze_saldi_operativi_finiti.sql','utf8');
const names=['documenti_fiscali_elenco_con_importate','documenti_fiscali_elenco_operativo'];
const snapshot=async()=> (await db.query("select jsonb_agg(jsonb_build_object('name',relname,'owner',relowner,'acl',relacl,'options',reloptions)order by relname)value from pg_class where oid in('public.documenti_fiscali_elenco_con_importate'::regclass,'public.documenti_fiscali_elenco_operativo'::regclass)")).rows[0].value;
try{
  await prepareScadenzeReadQa(db,{restrictedImportedViews:true});
  const before=await snapshot();
  for(const name of names)for(const role of ['authenticated','service_role']){
    const r=(await db.query(`select has_table_privilege($1,$2,'SELECT')r,has_table_privilege($1,$2,'INSERT')i,has_table_privilege($1,$2,'UPDATE')u,has_table_privilege($1,$2,'DELETE')d`,[role,'public.'+name])).rows[0];
    assert.deepEqual(r,{r:true,i:false,u:false,d:false});passed++;
  }
  for(const sql of [projections,finite,projections,finite]){
    await db.exec(sql);assert.deepEqual(await snapshot(),before);passed++;
  }
  const mutations=[
    ['grant select on public.documenti_fiscali_elenco_con_importate to anon','revoke select on public.documenti_fiscali_elenco_con_importate from anon'],
    ['grant insert on public.documenti_fiscali_elenco_con_importate to authenticated','revoke insert on public.documenti_fiscali_elenco_con_importate from authenticated'],
    ['grant update on public.documenti_fiscali_elenco_con_importate to service_role','revoke update on public.documenti_fiscali_elenco_con_importate from service_role'],
    ['grant select on public.documenti_fiscali_elenco_con_importate to authenticated with grant option','revoke grant option for select on public.documenti_fiscali_elenco_con_importate from authenticated'],
    ['revoke select on public.documenti_fiscali_elenco_con_importate from authenticated','grant select on public.documenti_fiscali_elenco_con_importate to authenticated'],
    ['alter view public.documenti_fiscali_elenco_con_importate reset(security_invoker)','alter view public.documenti_fiscali_elenco_con_importate set(security_invoker=true)'],
  ];
  for(const[change,restore]of mutations)for(const sql of [projections,finite]){
    await db.exec(change);
    await assert.rejects(()=>db.exec(sql),e=>/EIC_(IMPORTATE_PROJECTION|SCADENZE_FINITE)_GUARD/.test(e.message));passed++;
    await db.exec('rollback');await db.exec(restore);
    assert.deepEqual(await snapshot(),before);
  }
  // The operative list has the same exact narrow state, independently guarded.
  await db.exec('grant insert on public.documenti_fiscali_elenco_operativo to authenticated');
  await assert.rejects(()=>db.exec(projections),/EIC_IMPORTATE_PROJECTION_GUARD/);passed++;
  await db.exec('rollback;revoke insert on public.documenti_fiscali_elenco_operativo from authenticated');
  await db.exec(projections);await db.exec(finite);
  assert.deepEqual(await snapshot(),before);passed++;
  console.log(JSON.stringify({result:'PASS',tests:passed,mode:embedded?'PGlite':'PostgreSQL17',productionWrites:false}));
}finally{if(pg)await pg.close();else{await db.close();cluster.stop();}}
