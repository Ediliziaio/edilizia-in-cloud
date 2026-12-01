/** Owner-only Management API rollout. Default verifies; --backfill --execute enables derived writes. */
import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
export const searchRolloutPlanSQL=`select source,company_id,count(*)::integer documents from(
 select 'ricevute'::text source,company_id from public.fatture_ricevute
 union all select 'native',company_id from public.documenti_fiscali
 union all select 'importate',company_id from public.invoices
)s group by source,company_id order by company_id,source`;
export const searchRolloutVerificationSQL=`with authoritative as(
 select 'ricevute'::text source,id,company_id from public.fatture_ricevute
 union all select 'native',id,company_id from public.documenti_fiscali where deleted_at is null and tipo not in('ddt','preventivo','proforma')
 union all select 'importate',id,company_id from public.invoices where deleted_at is null and document_type<>'proforma'
), coverage as(
 select a.source,a.company_id,count(*)::int expected,count(u.document_id)::int indexed,
 count(*)filter(where u.document_id is null)::int missing
 from authoritative a left join search_private.invoice_units u on u.source=a.source and u.document_id=a.id and u.company_id=a.company_id and u.unit_key='document'
 group by a.source,a.company_id
) select jsonb_build_object(
 'coverage',coalesce((select jsonb_agg(to_jsonb(c)order by c.company_id,c.source)from coverage c),'[]'::jsonb),
 'expected_documents',(select count(*)from authoritative),
 'missing_documents',(select coalesce(sum(missing),0)from coverage),
 'orphan_document_units',(select count(*)from search_private.invoice_units u where u.unit_key='document'and not exists(select 1 from authoritative a where a.source=u.source and a.id=u.document_id and a.company_id=u.company_id)),
 'index_errors',(select count(*)from search_private.index_errors),
 'wrong_versions',(select count(*)from search_private.invoice_units where normalization_version<>1),
 'units',(select count(*)from search_private.invoice_units),
 'postings',(select count(*)from search_private.invoice_postings),
 'bytes',(select coalesce(sum(pg_total_relation_size(c.oid)),0)from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='search_private'and c.relkind='r'),
 'triggers_missing',(select count(*)from(
  select v.table_name,v.trigger_name from(values('fatture_ricevute','search_invoice_changed'),('documenti_fiscali','search_invoice_changed'),('invoices','search_invoice_changed'),('invoice_lines','search_invoice_line_changed'))v(table_name,trigger_name)
  union all select t,'search_extra_'||op from unnest(array['fattura_allegati','document_analysis_results','fattura_ddt','fattura_ricevuta_ordini','ddt_ricezione','ddt_righe','purchase_orders','purchase_order_items','documenti_fiscali'])t cross join unnest(array['insert','update','delete'])op
 )expected where not exists(select 1 from pg_trigger tg join pg_class c on c.oid=tg.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'and c.relname=expected.table_name and tg.tgname=expected.trigger_name and tg.tgenabled<>'D')),
 'rls_tables',(select count(*)from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='search_private'and c.relkind='r'and c.relrowsecurity),
 'rpc',to_regprocedure('public.search_invoice_documents(uuid,text,jsonb,integer,integer)')::text
 ) verification`;
export const searchTenantMarkersSQL="select company_id,failed_at::text observed_at from search_private.index_errors where source='extensions:tenant'order by company_id";
const uuid=value=>{if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value))throw Error('Invalid rollout UUID');return value;};
export function searchBackfillSQL(source,company,after=null,size=100){
 if(!['ricevute','native','importate'].includes(source)||!Number.isInteger(size)||size<1||size>250)throw Error('Invalid backfill source or batch size');
 return `select search_private.backfill('${source}','${uuid(company)}'::uuid,${after?`'${uuid(after)}'::uuid`:'null'},${size}) progress`;
}
export function acknowledgeSearchTenantRecoverySQL(company,observedAt){
 if(typeof observedAt!=='string'||!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(observedAt))throw Error('Invalid recovery marker timestamp');
 return `delete from search_private.index_errors e where e.source='extensions:tenant'and e.company_id='${uuid(company)}'::uuid and e.failed_at='${observedAt}'::timestamptz and not exists(select 1 from search_private.index_errors other where other.company_id=e.company_id and other.source<>'extensions:tenant')returning company_id`;
}
export function assertSearchCoverage(report){
 if(!report?.rpc||Number(report.missing_documents)!==0||Number(report.orphan_document_units)!==0||Number(report.index_errors)!==0||Number(report.wrong_versions)!==0||Number(report.triggers_missing)!==0||Number(report.rls_tables)!==4)throw Error('Search rollout is incomplete: inspect coverage/error counters before enabling the frontend');
 return report;
}
async function main(){
 const args=process.argv.slice(2),readArg=(name,fallback)=>{const i=args.indexOf(name);return i<0?fallback:args[i+1];};
 const project=readArg('--project',process.env.SUPABASE_PROJECT_REF);
 const token=process.env.SUPABASE_ACCESS_TOKEN;
 if(!project||!/^[a-z0-9]{20}$/.test(project)||!token)throw Error('Set SUPABASE_PROJECT_REF and SUPABASE_ACCESS_TOKEN; no credentials are printed');
 const size=Number(readArg('--batch','100'));
 if(!Number.isInteger(size)||size<1||size>250)throw Error('Batch size must be 1..250');
 const run=args.includes('--backfill');if(run&&!args.includes('--execute'))throw Error('Backfill requires explicit --execute');
 const output=new URL('../output/search-engine/rollout-progress.json',import.meta.url);
 const checkpoint={project,startedAt:new Date().toISOString(),batches:0,processed:0,entries:{}};
 if(run){try{const old=JSON.parse(await readFile(output,'utf8'));if(old.project!==project)throw Error('Rollout checkpoint belongs to another project');Object.assign(checkpoint,old);}catch(e){if(e.code!=='ENOENT')throw e;}}
 const sql=async query=>{
  const response=await fetch(`https://api.supabase.com/v1/projects/${project}/database/query`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({query}),signal:AbortSignal.timeout(60000)});
  if(!response.ok)throw Error(`Management SQL failed: HTTP ${response.status}; checkpoint preserved, no automatic retry`);
  const data=await response.json();if(!Array.isArray(data))throw Error('Unexpected Management SQL response');return data;
 };
 if(run){
  const plan=await sql(searchRolloutPlanSQL);
  const tenantMarkers=await sql(searchTenantMarkersSQL);
  // A tenant-wide purge requires all sources again, even if a prior checkpoint
  // had completed. Never clear a newer concurrent failure's marker.
  for(const marker of tenantMarkers)for(const entry of plan)if(entry.company_id===marker.company_id)delete checkpoint.entries[`${entry.source}|${entry.company_id}`];
  for(const entry of plan){
   const key=`${entry.source}|${entry.company_id}`;
   const state=checkpoint.entries[key]??{after:null,processed:0,completed:false};
   if(state.completed)continue;
   for(;;){
    const result=(await sql(searchBackfillSQL(entry.source,entry.company_id,state.after,size)))[0]?.progress;
    if(!result||!Number.isInteger(result.processed)||!Number.isInteger(result.failed)||!Number.isInteger(result.indexed))throw Error('Backfill response lacks explicit progress counters');
    if(result.failed!==0)throw Error(`Index errors in current batch for ${entry.source}/${entry.company_id}; stop and recover before advancing the checkpoint`);
    if(result.processed>0&&!result.last_id)throw Error('Backfill did not return its committed cursor');
    if(result.last_id)state.after=uuid(result.last_id);
    state.processed+=result.processed;state.completed=result.processed===0;
    checkpoint.entries[key]=state;checkpoint.batches++;checkpoint.processed+=result.processed;checkpoint.updatedAt=new Date().toISOString();
    await mkdir(new URL('../output/search-engine/',import.meta.url),{recursive:true});
    const temporary=new URL('./rollout-progress.json.tmp',output);
    await writeFile(temporary,JSON.stringify(checkpoint,null,2));await rename(temporary,output);
    console.log(JSON.stringify({source:entry.source,company:entry.company_id,...result,completed:state.completed}));
    if(state.completed)break;
   }
  }
  for(const marker of tenantMarkers){
   if(plan.filter(entry=>entry.company_id===marker.company_id).every(entry=>checkpoint.entries[`${entry.source}|${entry.company_id}`]?.completed))await sql(acknowledgeSearchTenantRecoverySQL(marker.company_id,marker.observed_at));
  }
 }
 const report=(await sql(searchRolloutVerificationSQL))[0]?.verification;
 await mkdir(new URL('../output/search-engine/',import.meta.url),{recursive:true});
 await writeFile(new URL('../output/search-engine/rollout-verification.json',import.meta.url),JSON.stringify(report,null,2));
 assertSearchCoverage(report);console.log(JSON.stringify(report,null,2));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(error=>{console.error(error.message);process.exitCode=1;});
