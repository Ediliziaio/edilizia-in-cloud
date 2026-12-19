import {readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
const helpers=['auth.uid()','public.get_effective_company_id()','public.get_my_company_id()','public.e_amministratore_di(uuid)','public.utente_bloccato()','public.utente_sola_lettura(uuid)','public.user_can_access_company(uuid)','public.has_permission_for_company(uuid,text,uuid)','public.campo_lavoro_su_commessa(uuid)','public.campo_mio_ruolo(uuid)'];
const tables=['profiles','user_roles','multi_company_access','staff_permissions','orders','tasks','automation_flows','automation_nodes','automation_enrollments','automation_queue','campo_rapportini'];
const protectedColumns=[['campo_rapportini','costo_manodopera'],['campo_rapportini','presenze_registrate'],['order_work_phases','importo_venduto'],['order_work_phase_voci','importo'],['order_work_phase_voci','costo_manodopera'],['order_work_phase_voci','costo_materiali']];
const literal=s=>"'"+s.replaceAll("'","''")+"'";
/** Metadata only: callers still need the independent positive/negative runtime matrix. */
export const nativeReadinessSql=`SELECT jsonb_build_object(
 'helpers',(SELECT jsonb_agg(jsonb_build_object('signature',signature,'present',p.oid IS NOT NULL,'synthetic',coalesce(p.prosrc ~* 'current_setting\\s*\\(\\s*''test\\.',false),'body_md5',md5(p.prosrc))) FROM unnest(ARRAY[${helpers.map(literal)}])signature LEFT JOIN pg_proc p ON p.oid=to_regprocedure(signature)),
 'tables',(SELECT jsonb_agg(jsonb_build_object('name',name,'present',c.oid IS NOT NULL,'rls',coalesce(c.relrowsecurity,false)))FROM unnest(ARRAY[${tables.map(literal)}])name LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||name)),
 'protected_columns',(SELECT jsonb_agg(jsonb_build_object('table',table_name,'column',column_name,'present',a.attnum IS NOT NULL,'authenticated_select',CASE WHEN a.attnum IS NULL THEN false ELSE has_column_privilege('authenticated',c.oid,a.attnum,'SELECT')END))FROM(values ${protectedColumns.map(([t,c])=>`(${literal(t)},${literal(c)})`).join(',')}) cols(table_name,column_name)LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||table_name)LEFT JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname=column_name AND a.attnum>0 AND NOT a.attisdropped),
 'auth_sessions',to_regclass('auth.sessions')IS NOT NULL,
 'migration_history',to_regclass('supabase_migrations.schema_migrations')IS NOT NULL
) AS metadata`;
export const nativeHistorySql="SELECT count(*)::integer AS count,md5(string_agg(version,',' ORDER BY version)) AS versions_md5 FROM supabase_migrations.schema_migrations";
export function expectedMigrationHistory(){const versions=readdirSync(new URL('../../supabase/migrations/',import.meta.url)).filter(p=>p.endsWith('.sql')).map(p=>p.split('_')[0]).sort();if(new Set(versions).size!==versions.length)throw new Error('Duplicate canonical migration versions');return{count:versions.length,versions_md5:createHash('md5').update(versions.join(',')).digest('hex')};}
export function evaluateNativeReadiness(metadata,history){
 const blockers=[];const expected=expectedMigrationHistory();
 for(const row of metadata.helpers??[])if(row.present!==true||row.synthetic!==false)blockers.push({kind:row.synthetic?'synthetic_helper':'missing_helper',target:row.signature});
 for(const row of metadata.tables??[])if(row.present!==true||row.rls!==true)blockers.push({kind:!row.present?'missing_table':'rls_disabled',target:row.name});
 for(const row of metadata.protected_columns??[])if(row.present!==true||row.authenticated_select!==false)blockers.push({kind:!row.present?'missing_column':'raw_sensitive_column_granted',target:row.table+'.'+row.column});
 if(metadata.auth_sessions!==true)blockers.push({kind:'missing_native_auth_sessions'});
 if(metadata.migration_history!==true||!history||history.count!==expected.count||history.versions_md5!==expected.versions_md5)blockers.push({kind:'canonical_history_mismatch',expected,actual:history??null});
 // A malformed/partial transport reply must never become a ready backend.
 if(!Array.isArray(metadata.helpers)||metadata.helpers.length!==helpers.length||!Array.isArray(metadata.tables)||metadata.tables.length!==tables.length||!Array.isArray(metadata.protected_columns)||metadata.protected_columns.length!==protectedColumns.length)blockers.push({kind:'incomplete_metadata'});
 return{metadata_ready:blockers.length===0,permissions_certified:false,full_policy_runtime_matrix_required:true,blockers,expected_history:expected};
}
