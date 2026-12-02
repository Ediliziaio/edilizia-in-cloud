import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
let db: any;
const contract=readFileSync('scripts/fixtures/migration-final-contracts.sql','utf8');
const base=['src/test/fixtures/commercial-integration-database.sql','supabase/migrations/20290311160000_team_calendars_atomic_booking.sql','supabase/migrations/20290801123100_commercial_resource_access.sql','supabase/migrations/20290801123200_commercial_booking_configuration.sql','supabase/migrations/20290801123300_commercial_workflow_isolation.sql','supabase/migrations/20290801123400_commercial_reporting_integrity.sql','supabase/migrations/20290801123500_commercial_messaging_scope.sql','supabase/migrations/20290801123600_commercial_automation_data_scope.sql'];
const q=async(sql:string,args:unknown[]=[]) => (await db.query(sql,args)).rows;
beforeAll(async()=>{
 if(process.env.COMMERCIAL_NATIVE_PG==='1'){
  const pg=(await import(/* @vite-ignore */pathToFileURL(resolve('work/commercial-access/postgres-tool/node_modules/pg/lib/index.js')).href)).default;
  const options={host:'127.0.0.1',port:6545,user:'postgres',password:'isolated-fixture-only'};
  const admin=new pg.Client({...options,database:'postgres'});await admin.connect();const name='eic_final_wrapper_'+Date.now();await admin.query('CREATE DATABASE '+name);
  const client=new pg.Client({...options,database:name});await client.connect();db={exec:(s:string)=>client.query(s),query:(s:string,a:unknown[])=>client.query(s,a),close:async()=>{await client.end();await admin.query('DROP DATABASE '+name);await admin.end()}};
 }else db=new PGlite();
 for(const file of base)await db.exec(readFileSync(file,'utf8'));
 // Minimal historical source markers, with real boundary dispatch and ACLs.
 for(const [name,marker] of [
  ['salva_piano_mezzo_operativo','v.computo_upload_id = c.id'],
  ['email_scadenza_conferma','company_id, tipo, description'],
  ['fish_assistance_ticket',"(CASE WHEN p_urgent THEN 'urgente' ELSE 'normale' END)::public.ticket_priority"],
  ['silvio_tool_optimize_route_nearest_neighbor','FROM unnest(v_remaining) AS u'],
 ])await db.exec(`CREATE FUNCTION public.${name}() RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$ -- ${marker}\n SELECT count(*)::int FROM public.marketing_contacts $$`);
 await db.exec(`CREATE FUNCTION private.riferimenti_rotti() RETURNS TABLE(schema_funzione text,funzione text,riferimento text) LANGUAGE sql AS $$SELECT NULL::text,NULL::text,NULL::text WHERE false$$;
 CREATE FUNCTION private.costo_orario_listino_manodopera(uuid,date) RETURNS numeric LANGUAGE sql AS $$SELECT NULL::numeric$$;
 CREATE FUNCTION private.office_rapportino_economia_raw() RETURNS numeric LANGUAGE sql AS $$SELECT private.costo_orario_listino_manodopera(NULL,current_date)+private.costo_orario_listino_manodopera(NULL,current_date)$$;`);
 await db.exec(contract); // The unchanged contract still accepts unwrapped routines.
 await db.exec(readFileSync('supabase/migrations/20290801124900_commercial_privileged_rpc_boundary.sql','utf8'));
},60000);
afterAll(async()=>db?.close());
it('accepts both real boundary implementations and retains the unwrapped fallback',async()=>{
 await db.exec(contract);
 expect((await q("SELECT count(*)::int n FROM private.commercial_rpc_versions WHERE signature IN ('salva_piano_mezzo_operativo()','email_scadenza_conferma()','fish_assistance_ticket()','silvio_tool_optimize_route_nearest_neighbor()')"))[0].n).toBe(4);
});
async function rejectsMutation(mutate:()=>Promise<unknown>){
 await db.exec('BEGIN');try{await mutate();await expect(db.exec(contract)).rejects.toThrow(/EIC_FINAL_CONTRACT_MISMATCH public.salva_piano_mezzo_operativo/);}finally{await db.exec('ROLLBACK');}
}
for(const kind of ['raw','rls'])it(`rejects a damaged ${kind} copy while the other copy remains correct`,async()=>{
 await rejectsMutation(async()=>{
  const row=(await q("SELECT pg_get_functiondef(p.oid) definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private' AND p.proname=$1||to_regprocedure('public.salva_piano_mezzo_operativo()')::oid",[`commercial_${kind}_rpc_`]))[0];
  await db.exec(row.definition.replace('v.computo_upload_id = c.id','v.computo_id = c.id'));
 });
});
it('rejects a public execution grant on the invoker copy',async()=>{
 await rejectsMutation(async()=>{const row=(await q("SELECT to_regprocedure('public.salva_piano_mezzo_operativo()')::oid id"))[0];await db.exec(`GRANT EXECUTE ON FUNCTION private.commercial_rls_rpc_${row.id}() TO PUBLIC`);});
});
it('rejects a definer entrypoint in place of the verified invoker wrapper',async()=>{
 await rejectsMutation(()=>db.exec('ALTER FUNCTION public.salva_piano_mezzo_operativo() SECURITY DEFINER'));
});
it('rejects an incorrect raw-copy execution mode',async()=>{
 await rejectsMutation(async()=>{const row=(await q("SELECT to_regprocedure('public.salva_piano_mezzo_operativo()')::oid id"))[0];await db.exec(`ALTER FUNCTION private.commercial_raw_rpc_${row.id}() SECURITY INVOKER`);});
});
it('rejects a missing registry signature instead of trusting an uncensused wrapper',async()=>{
 await rejectsMutation(()=>db.exec("DELETE FROM private.commercial_rpc_versions WHERE signature='salva_piano_mezzo_operativo()'"));
});

it('rejects a missing invoker implementation rather than accepting only the raw copy',async()=>{
 await rejectsMutation(async()=>{const row=(await q("SELECT to_regprocedure('public.salva_piano_mezzo_operativo()')::oid id"))[0];await db.exec(`DROP FUNCTION private.commercial_rls_rpc_${row.id}()`);});
});

describe('native catalog scan and diagnostic generated-name prefixes',()=>{
 let catalog:PGlite;
 const scanner=readFileSync('supabase/migrations/20290704500000_guardia_anche_le_funzioni_chiamate.sql','utf8')
  .match(/create or replace function private\.riferimenti_rotti\(\)[\s\S]*?\$\$;/i)?.[0];
 const nativeGuard=readFileSync('supabase/migrations/20290801170000_commessa_importi_per_colonna.sql','utf8')
  .match(/create or replace function private\.commessa_importi_guardia\(\)[\s\S]*?\$g\$;/i)?.[0];
 beforeAll(async()=>{
  if(!scanner||!nativeGuard)throw new Error('Native catalog scanner or source guard not found');
  catalog=new PGlite();
  await catalog.exec(`CREATE SCHEMA private;
   CREATE VIEW private.commessa_importi_lettori_scoperti AS SELECT NULL::text funzione WHERE false;
   CREATE FUNCTION private.ordine_riga_reale(uuid) RETURNS integer LANGUAGE sql AS $$SELECT NULL::integer$$;
   CREATE FUNCTION private.costo_orario_listino_manodopera(uuid,date) RETURNS numeric LANGUAGE sql AS $$SELECT NULL::numeric$$;
   CREATE FUNCTION private.office_rapportino_economia_raw() RETURNS numeric LANGUAGE sql AS $$SELECT private.costo_orario_listino_manodopera(NULL,current_date)+private.costo_orario_listino_manodopera(NULL,current_date)$$;`);
  for(const [name,marker] of [
   ['salva_piano_mezzo_operativo','v.computo_upload_id = c.id'],
   ['email_scadenza_conferma','company_id, tipo, description'],
   ['fish_assistance_ticket',"(CASE WHEN p_urgent THEN 'urgente' ELSE 'normale' END)::public.ticket_priority"],
   ['silvio_tool_optimize_route_nearest_neighbor','FROM unnest(v_remaining) AS u'],
  ])await catalog.exec(`CREATE FUNCTION public.${name}() RETURNS integer LANGUAGE sql AS $$ -- ${marker}\n SELECT 1 $$`);
  await catalog.exec(scanner);
  await catalog.exec(nativeGuard);
 },30_000);
 afterAll(async()=>catalog?.close());

 it('reproduces the native scanner false positive but accepts the exact wildcard HINT without changing schema',async()=>{
  expect((await catalog.query('SELECT * FROM private.riferimenti_rotti()')).rows).toEqual([
   {schema_funzione:'private',funzione:'commessa_importi_guardia',riferimento:'private.commercial_rls_rpc_'},
  ]);
  const definition=(await catalog.query<{definition:string}>("SELECT pg_get_functiondef('private.commessa_importi_guardia()'::regprocedure) definition")).rows[0].definition;
  await catalog.exec(contract);await catalog.exec(contract);
  expect((await catalog.query<{definition:string}>("SELECT pg_get_functiondef('private.commessa_importi_guardia()'::regprocedure) definition")).rows[0].definition).toBe(definition);
 });

 async function rejectsReference(sql:string,reference:string){
  await catalog.exec('BEGIN');
  try{
   await catalog.exec(sql);
   await expect(catalog.exec(contract)).rejects.toThrow(`private.commessa_importi_guardia → ${reference}`);
  }finally{await catalog.exec('ROLLBACK');}
 }
 const withStatement=(sql:string)=>nativeGuard!.replace('begin\n','begin\n  '+sql+';\n');
 it('keeps a real call to the exact prefix missing, even alongside the known wildcard HINT',async()=>{
  await rejectsReference(withStatement('perform private.commercial_rls_rpc_()'),'private.commercial_rls_rpc_');
 });
 it('keeps a nonexistent concrete generated function missing',async()=>{
  await rejectsReference(withStatement('perform private.commercial_rls_rpc_987654321()'),'private.commercial_rls_rpc_987654321');
 });
 it('rejects a nonexistent name calculated by SQL concatenation instead of excusing its prefix',async()=>{
  await rejectsReference(withStatement("execute 'select private.commercial_rls_rpc_' || '987654321()'"),'private.commercial_rls_rpc_');
 });
 it('does not let the clean overload hide a calculated missing name in another overload',async()=>{
  await rejectsReference("CREATE FUNCTION private.commessa_importi_guardia(integer) RETURNS void LANGUAGE plpgsql AS $$BEGIN EXECUTE 'select private.commercial_rls_rpc_' || '987654321()'; END$$",'private.commercial_rls_rpc_');
 });
 it('does not exempt a diagnostic reference without the wildcard',async()=>{
  await rejectsReference(nativeGuard!.replace('private.commercial_rls_rpc_*','private.commercial_rls_rpc_'),'private.commercial_rls_rpc_');
 });
 it('removes only the wildcard reference, never a concrete missing name in that same HINT',async()=>{
  await rejectsReference(nativeGuard!.replace('private.commercial_rls_rpc_*','private.commercial_rls_rpc_* e private.commercial_rls_rpc_()'),'private.commercial_rls_rpc_');
 });
 it('preserves checks for unrelated static dependencies in the same guard',async()=>{
  await rejectsReference(withStatement('perform public.qa_catalog_reference_missing()'),'public.qa_catalog_reference_missing');
 });
});
