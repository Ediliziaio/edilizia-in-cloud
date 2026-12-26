import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {createHmac} from 'node:crypto';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';
import {authorizationBomFixture} from '../fixtures/authorizationBom';
interface Db{exec(sql:string):Promise<unknown>;query<T extends Record<string,unknown>>(sql:string,args?:unknown[]):Promise<{rows:T[]}>;close():Promise<void>}
interface Client{connect():Promise<void>;end():Promise<void>;query(sql:string,args?:unknown[]):Promise<{rows:Record<string,unknown>[]}>}
let db:Db,control:Client|undefined;
const O='af250000-0000-4000-8000-000000000001',P='af250000-0000-4000-8000-000000000002',I='af250000-0000-4000-8000-000000000003',S='af250000-0000-4000-8000-000000000004';
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const reject=async(sql:string,args:unknown[]=[],code='42501')=>{await db.exec('SAVEPOINT denial');try{await expect(q(sql,args)).rejects.toMatchObject({code});}finally{await db.exec('ROLLBACK TO denial;RELEASE denial');}};
beforeAll(async()=>{
 if(process.env.EIC_AUTH_BOM_PG==='1'){
  if(process.env.EIC_AUTH_LOCAL_TEST!=='1')throw Error('Only isolated local PostgreSQL is accepted');
  const{Client:PgClient}=createRequire(import.meta.url)(resolve('scripts/fixtures/authorization-runtime/node_modules/pg'))as{Client:new(config:object)=>Client};
  const config={host:'127.0.0.1',port:Number(process.env.EIC_AUTH_BOM_PG_PORT??6556),user:'postgres',connectionTimeoutMillis:3000};
  control=new PgClient({...config,database:'postgres'});await control.connect();expect(Object.values((await control.query('SHOW server_version')).rows[0])[0]).toMatch(/^17\./);
  await control.query('CREATE DATABASE authorization_bom_fixture');const client=new PgClient({...config,database:'authorization_bom_fixture'});await client.connect();
  db={exec:sql=>client.query(sql),query:async<T extends Record<string,unknown>>(sql:string,args?:unknown[])=>await client.query(sql,args)as{rows:T[]},close:()=>client.end()};
 }else db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['000100','compatibility'],['000200','runtime'],['000300','delegation'],['000400','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20300131${v}_action_permissions_${name}.sql`,'utf8'));
 await db.exec(authorizationBomFixture);
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false,can_view_orders=true,can_edit_orders=true,can_validate_bom=true WHERE user_id=$1',[U]);
 await q('INSERT INTO orders(id,company_id,order_code) VALUES($1,$2,\'LAB\')',[O,A]);
 await q('INSERT INTO private.authorization_test_bom_source(order_id) VALUES($1)',[O]);
 await q('INSERT INTO order_work_phases(id,company_id,order_id,name) VALUES($1,$2,$3,\'Native phase\')',[P,A,O]);
 await q("INSERT INTO order_items(id,order_id,phase_id,name,quantity,unit_price,discount_percent,specifiche) VALUES($1,$2,$3,'Native material',1,100,15,'Original specifications')",[I,O,P]);
 await q("INSERT INTO scomposizioni_voce(id,company_id,nome,origine,attiva,parole_chiave) VALUES($1,$2,'Proposed decomposition','ai',false,ARRAY['sample'])",[S,A]);
 await db.exec(readFileSync('supabase/migrations/20300131020300_action_permissions_bom.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20300131020400_action_permissions_bom_commands.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20300131020500_action_permissions_bom_reads.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20300131020600_action_permissions_bom_native_fences.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20300131020700_action_permissions_bom_decomposition_reader.sql','utf8'));
 await db.exec("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_validate_bom.%'");
},60000);
afterAll(async()=>{await db?.close();if(control){await control.query('DROP DATABASE IF EXISTS authorization_bom_fixture');await control.end();}});
it('retains the actual inherited technical workflow, material locks, stamps and rejection note',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_bom_read_context()')).toBeNull();
 expect(await val("SELECT(public.materiali_fase_cambia_stato($1,'invia_validazione')).stato",[P])).toBe('da_validare');
 await q("SELECT public.materiali_tecnico_aggiorna($1,1.375,'Updated specifications')",[I]);
 expect(await val('SELECT quantity FROM order_items WHERE id=$1',[I])).toBe('1.3750');
 expect(await val("SELECT(public.materiali_fase_cambia_stato($1,'valida')).stato",[P])).toBe('validata');
 await reject('UPDATE order_items SET quantity=2 WHERE id=$1',[I]);
 await reject("SELECT public.materiali_fase_cambia_stato($1,'rimanda',' ')",[P],'22023');
 expect(await val("SELECT(public.materiali_fase_cambia_stato($1,'rimanda','Complete the specification')).stato",[P])).toBe('bozza');
 expect(await val('SELECT note_validazione FROM materiali_fasi_validazione WHERE phase_id=$1',[P])).toBe('Complete the specification');
}));
it('preserves the existing separate decomposition approval prerequisite',run(async()=>{
 await q('UPDATE staff_permissions SET can_validate_bom=false WHERE user_id=$1',[U]);await actor();
 await reject('UPDATE scomposizioni_voce SET attiva=true WHERE id=$1',[S]);
 await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET can_validate_bom=true WHERE user_id=$1',[U]);await actor();
 await q('UPDATE scomposizioni_voce SET attiva=true WHERE id=$1',[S]);
 expect(await val('SELECT approvata_da FROM scomposizioni_voce WHERE id=$1',[S])).toBe(U);
}));
it('confers individual finite actions through the real administration entrypoint without changing native flags',run(async()=>{
 await q('UPDATE staff_permissions SET can_validate_bom=false,can_edit_orders=false WHERE user_id=$1',[U]);await actor(AUTH_ADMIN);
 const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify({'can_validate_bom.2':{decision:'allow',scope:'company'},'can_validate_bom.3':{decision:'deny',scope:'company'}})]);await actor();
 await db.exec('RESET ROLE');
 expect(await val("SELECT private.authorization_bom_allowed(public.authorization_bom_read_context(),$1,'can_validate_bom.2')",[A])).toBe(true);
 expect(await val("SELECT private.authorization_bom_allowed(public.authorization_bom_read_context(),$1,'can_validate_bom.3')",[A])).toBe(false);
 await db.exec('RESET ROLE');expect(await val('SELECT can_validate_bom FROM staff_permissions WHERE user_id=$1',[U])).toBe(false);
 expect(await val("SELECT private.authorization_bom_read_eligible($1,$2,'company')",[B,U])).toBe(false);
}));
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>)=>{
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const version=async(kind:'phase'|'item'|'decomposition')=>{
 const sql=kind==='phase'?'SELECT updated_at::text FROM materiali_fasi_validazione WHERE phase_id=$1':kind==='item'?'SELECT updated_at::text FROM order_items WHERE id=$1':'SELECT updated_at::text FROM scomposizioni_voce WHERE id=$1';
 const result=(await q(sql,[kind==='phase'?P:kind==='item'?I:S])).rows;return result.length?Object.values(result[0])[0]:null;
};
const noFrames=async()=>{await db.exec('RESET ROLE');expect(await val('SELECT count(*)::int FROM private.authorization_bom_commands')).toBe(0);await actor();};
it('executes each actual technical command with its own grant and neither broad native write flag',run(async()=>{
 await q('UPDATE staff_permissions SET can_edit_orders=false,can_validate_bom=false WHERE user_id=$1',[U]);
 await save({'can_validate_bom.2':'allow','can_validate_bom.3':'allow','can_validate_bom.4':'allow','can_validate_bom.5':'allow'});
 expect(await val("SELECT public.has_permission_for_company($1,'can_validate_bom',$2)",[U,A])).toBe(false);
 expect(await val("SELECT public.has_permission_for_company($1,'can_edit_orders',$2)",[U,A])).toBe(false);
 await reject("SELECT public.materiali_fase_cambia_stato($1,'invia_validazione')",[P]);
 expect(await val("SELECT public.authorization_bom_command('phase',$1,'invia_validazione',NULL)",[P])).toEqual({id:P,stato:'da_validare'});await noFrames();
 expect(await val("SELECT public.authorization_bom_command('item',$1,'aggiorna',$2,'{\"quantita\":1.375,\"specifiche\":\"Authorized technical correction\"}')",[I,await version('item')])).toEqual({id:I,stato:null});await noFrames();
 expect(await val('SELECT quantity FROM order_items WHERE id=$1',[I])).toBe('1.3750');
 expect(await val("SELECT public.authorization_bom_command('phase',$1,'valida',$2)",[P,await version('phase')])).toEqual({id:P,stato:'validata'});await noFrames();
 await reject("SELECT public.authorization_bom_command('phase',$1,'rimanda',$2,'{\"nota\":\" \"}')",[P,await version('phase')],'22023');await noFrames();
 expect(await val("SELECT public.authorization_bom_command('phase',$1,'rimanda',$2,'{\"nota\":\"Technical correction required\"}')",[P,await version('phase')])).toEqual({id:P,stato:'bozza'});await noFrames();
 expect(await val("SELECT public.authorization_bom_command('decomposition',$1,'approva',$2)",[S,await version('decomposition')])).toEqual({id:S,stato:null});await noFrames();
 expect(await val('SELECT approvata_da FROM scomposizioni_voce WHERE id=$1',[S])).toBe(U);
}));
it('enforces explicit denials on the physical writes and old native APIs even for a mixed office editor',run(async()=>{
 await save({'can_validate_bom.2':'deny','can_validate_bom.3':'deny','can_validate_bom.4':'deny','can_validate_bom.5':'deny'});
 await reject('UPDATE order_items SET quantity=2 WHERE id=$1',[I]);
 await reject("SELECT public.materiali_tecnico_aggiorna($1,2,'Forbidden')",[I]);
 await q('UPDATE order_items SET quantity=quantity,specifiche=specifiche WHERE id=$1',[I]);
 await reject('UPDATE scomposizioni_voce SET attiva=true WHERE id=$1',[S]);
 await reject("UPDATE scomposizioni_voce SET origine='manuale' WHERE id=$1",[S]);
 // Sending to the technician is a distinct preparation action2; denied2 stops it.
 await reject("SELECT public.materiali_fase_cambia_stato($1,'invia_validazione')",[P]);
 await save({'can_validate_bom.2':'inherit'});
 await q("SELECT public.materiali_fase_cambia_stato($1,'invia_validazione')",[P]);
 await reject("SELECT public.materiali_fase_cambia_stato($1,'valida')",[P]);
 await reject("SELECT public.materiali_fase_cambia_stato($1,'rimanda','Native note')",[P]);await noFrames();
}));
it('retains version, source, field and in-purchase checks with full private proof rollback',run(async()=>{
 await q('UPDATE staff_permissions SET can_edit_orders=false,can_validate_bom=false WHERE user_id=$1',[U]);await save({'can_validate_bom.2':'allow','can_validate_bom.3':'allow','can_validate_bom.4':'allow','can_validate_bom.5':'allow'});
 await reject("SELECT public.authorization_bom_command('item',$1,'aggiorna','2000-01-01','{\"quantita\":2}')",[I],'PT409');await noFrames();
 await reject("SELECT public.authorization_bom_command('item',$1,'aggiorna',$2,'{\"quantita\":0}')",[I,await version('item')],'22023');await noFrames();
 await reject("SELECT public.authorization_bom_command('item',$1,'aggiorna',$2,'{\"quantita\":2,\"purchase_price\":999}')",[I,await version('item')],'22023');await noFrames();
 await db.exec('RESET ROLE');await q('UPDATE private.authorization_test_bom_source SET editable=false WHERE order_id=$1',[O]);await actor();
 await reject("SELECT public.authorization_bom_command('item',$1,'aggiorna',$2,'{\"quantita\":2}')",[I,await version('item')]);await noFrames();
 await db.exec('RESET ROLE');await q('UPDATE private.authorization_test_bom_source SET editable=true WHERE order_id=$1',[O]);await actor();
 await q("SELECT public.authorization_bom_command('phase',$1,'invia_validazione',NULL)",[P]);
 await q("SELECT public.authorization_bom_command('phase',$1,'valida',$2)",[P,await version('phase')]);
 await db.exec('RESET ROLE');await q('UPDATE order_items SET supplier_rfq_item_id=$2 WHERE id=$1',[I,S]);await actor();
 await reject("SELECT public.authorization_bom_command('phase',$1,'rimanda',$2,'{\"nota\":\"Cannot bypass existing purchase\"}')",[P,await version('phase')],'22023');await noFrames();
 expect(await val('SELECT stato FROM materiali_fasi_validazione WHERE phase_id=$1',[P])).toBe('validata');
 expect(await val('SELECT quantity FROM order_items WHERE id=$1',[I])).toBe('1.0000');
}));
it('cannot launder a denied proposal approval through a temporary company or origin change',run(async()=>{
 await save({'can_validate_bom.5':'deny'});await db.exec('RESET ROLE');
 await q("INSERT INTO multi_company_access(user_id,company_id,access_role,status) VALUES($1,$2,'company_staff','active')",[U,B]);
 await q('INSERT INTO staff_permissions(user_id,company_id,permessi_dettagliati,must_change_password,can_validate_bom) VALUES($1,$2,true,false,true)',[U,B]);
 await actor();expect(await val("SELECT public.has_permission_for_company($1,'can_validate_bom',$2)",[U,B])).toBe(true);
 await reject('UPDATE scomposizioni_voce SET company_id=$2,attiva=true WHERE id=$1',[S,B]);
 await reject("UPDATE scomposizioni_voce SET origine='manuale' WHERE id=$1",[S]);
 expect(await val('SELECT attiva FROM scomposizioni_voce WHERE id=$1',[S])).toBe(false);await noFrames();
}));
it('denies the full technical workspace on raw, old masked and new generic gateways without hiding labor rows',run(async()=>{
 const labor='af250000-0000-4000-8000-000000000005';await q("INSERT INTO order_items(id,order_id,name,natura_riga) VALUES($1,$2,'Independent labor','lavorazione')",[labor,O]);
 await save({'can_validate_bom.1':'deny'});
 for(const table of ['order_items','authorization_order_items','order_items_senza_prezzi','authorization_bom_order_items'])expect((await q(`SELECT id FROM public.${table} ORDER BY id`)).rows).toEqual([{id:labor}]);
 await reject("SELECT public.materiali_tecnico_aggiorna($1,2,'Forbidden under read denial')",[I]);
 await reject("SELECT public.materiali_fase_cambia_stato($1,'invia_validazione')",[P]);
}));
it('preserves the actual native purchasing reader for a purchasing-only actor and revokes that source after permission withdrawal',run(async()=>{
 await actor();await q("SELECT public.materiali_fase_cambia_stato($1,'invia_validazione')",[P]);await q("SELECT public.materiali_fase_cambia_stato($1,'valida')",[P]);await db.exec('RESET ROLE');
 await q('UPDATE staff_permissions SET can_view_orders=false,can_edit_orders=false,can_validate_bom=false,can_manage_purchasing=true WHERE user_id=$1',[U]);await actor(AUTH_ADMIN);
 const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await reject("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify({'can_validate_bom.1':{decision:'allow',scope:'company'}})],'22023');
 await save({'can_validate_bom.1':'deny'});
 expect((await q('SELECT id FROM public.acquisti_materiali_da_ordinare($1)',[A])).rows).toEqual([{id:I}]);
 expect((await q('SELECT id FROM public.authorization_bom_order_items')).rows).toEqual([]);
 await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET can_manage_purchasing=false WHERE user_id=$1',[U]);await actor();
 expect((await q('SELECT id FROM public.acquisti_materiali_da_ordinare($1)',[A])).rows).toEqual([]);await noFrames();
}));
it('allows only validated or legacy-purchasable materials as the independent purchasing source under a workspace denial',run(async()=>{
 const phase2='af250000-0000-4000-8000-000000000006',item2='af250000-0000-4000-8000-000000000007',legacy='af250000-0000-4000-8000-000000000008';
 await actor();await q("SELECT public.materiali_fase_cambia_stato($1,'invia_validazione')",[P]);await q("SELECT public.materiali_fase_cambia_stato($1,'valida')",[P]);await db.exec('RESET ROLE');
 await q("INSERT INTO order_work_phases(id,company_id,order_id,name) VALUES($1,$2,$3,'Unvalidated phase')",[phase2,A,O]);
 await q("INSERT INTO order_items(id,order_id,phase_id,name) VALUES($1,$2,$3,'Unvalidated material'),($4,$2,NULL,'Legacy purchasable material')",[item2,O,phase2,legacy]);
 await q("INSERT INTO materiali_fasi_validazione(company_id,order_id,phase_id,stato) VALUES($1,$2,$3,'bozza')",[A,O,phase2]);
 await q('UPDATE staff_permissions SET can_manage_purchasing=true WHERE user_id=$1',[U]);await save({'can_validate_bom.1':'deny'});
 expect((await q('SELECT id FROM order_items ORDER BY id')).rows).toEqual([{id:I},{id:legacy}]);
 expect((await q('SELECT id FROM authorization_order_items ORDER BY id')).rows).toEqual([{id:I},{id:legacy}]);
 expect((await q('SELECT id FROM public.acquisti_materiali_da_ordinare($1)',[A])).rows).toEqual([{id:I}]);
}));
it('grants a masked material reader with effective Orders1 while keeping native purchasing and money permissions false',run(async()=>{
 await db.exec("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['company','legacy'],grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure WHERE action_id='can_view_orders.1'");
 await q('UPDATE staff_permissions SET can_view_orders=false,can_edit_orders=false,can_validate_bom=false,can_manage_purchasing=false,can_view_costs=false,can_view_order_amounts=false WHERE user_id=$1',[U]);
 await save({'can_view_orders.1':'allow','can_validate_bom.1':'allow'});
 expect((await q('SELECT id,quantity,purchase_price,unit_price FROM public.authorization_bom_order_items')).rows).toEqual([{id:I,quantity:'1.0000',purchase_price:null,unit_price:null}]);
 expect((await q('SELECT id FROM public.acquisti_materiali_da_ordinare($1)',[A])).rows).toEqual([]);
 await save({'can_validate_bom.1':'inherit','can_validate_bom.2':'allow'});
 expect((await q('SELECT id,quantity,purchase_price,unit_price FROM public.authorization_bom_order_items')).rows).toEqual([{id:I,quantity:'1.0000',purchase_price:null,unit_price:null}]);
 await save({'can_validate_bom.2':'inherit','can_validate_bom.1':'deny'});expect((await q('SELECT id FROM public.authorization_bom_order_items')).rows).toEqual([]);
}));

it('fences the actual compound measurement, variation and drawing entrypoints before side effects while preserving their native prerequisites',run(async()=>{
 const variation='af250000-0000-4000-8000-000000000009';
 await q("UPDATE order_items SET measure_status='rilevato',misure_rilevate='{\"quantita\":2}',misure_preventivo='{\"quantita\":1}',misura_forma='pz',unita_misura='pz' WHERE id=$1",[I]);
 await q("INSERT INTO materiali_variazioni(id,company_id,order_id,order_item_id,variante_id,tipo,descrizione,quantita_dopo) VALUES($1,$2,$3,$4,$1,'cambia','Native variation',3)",[variation,A,O,I]);
 await save({'can_validate_bom.2':'deny','can_validate_bom.3':'deny'});
 await reject('SELECT public.riga_misure_salva($1,$2::jsonb,NULL,NULL)',[I,JSON.stringify({quantita:4})]);
 await reject('SELECT public.misure_conferma($1,ARRAY[$2]::uuid[])',[O,I]);
 await reject('SELECT public.materiali_variazioni_decidi($1,ARRAY[$2]::uuid[],true)',[O,variation]);
 await reject("SELECT public.materiale_quantita_da_tavola($1,$2,'[]',now(),'Native drawing')",[O,I]);
 expect(await val('SELECT quantity FROM order_items WHERE id=$1',[I])).toBe('1.0000');
 expect(await val('SELECT measure_status FROM order_items WHERE id=$1',[I])).toBe('rilevato');
 await db.exec('RESET ROLE');expect(await val('SELECT count(*)::int FROM order_item_misure_storico')).toBe(0);await actor();
 await save({'can_validate_bom.2':'inherit','can_validate_bom.3':'inherit'});
 expect(await val('SELECT public.misure_conferma($1,ARRAY[$2]::uuid[])',[O,I])).toMatchObject({confermate:1});
 expect(await val('SELECT quantity FROM order_items WHERE id=$1',[I])).toBe('2.0000');
 expect(await val('SELECT public.materiali_variazioni_decidi($1,ARRAY[$2]::uuid[],true)',[O,variation])).toBe(1);
 expect(await val('SELECT quantity FROM order_items WHERE id=$1',[I])).toBe('3.0000');
 await noFrames();
}));
it('corrects specifications with the finite technical command without changing quantity or granting any other item field',run(async()=>{
 await q('UPDATE staff_permissions SET can_edit_orders=false,can_validate_bom=false WHERE user_id=$1',[U]);await save({'can_validate_bom.2':'allow'});
 await q("SELECT public.authorization_bom_command('item',$1,'aggiorna',$2,'{\"specifiche\":\"Only technical specifications\"}')",[I,await version('item')]);
 expect((await q('SELECT quantity,specifiche FROM order_items WHERE id=$1',[I])).rows).toEqual([{quantity:'1.0000',specifiche:'Only technical specifications'}]);
 await reject("SELECT public.authorization_bom_command('item',$1,'aggiorna',$2,'{\"name\":\"Not a header grant\"}')",[I,await version('item')],'22023');await noFrames();
}));

it('keeps the real historical empty money context from exposing sales prices through a material-only grant',run(async()=>{
 await q('UPDATE staff_permissions SET can_view_order_amounts=false,can_view_costs=false,can_manage_purchasing=false WHERE user_id=$1',[U]);await save({'can_validate_bom.1':'allow'});
 expect(await val('SELECT public.authorization_order_money_read_context()')).toEqual({});
 const projected=(await q('SELECT unit_price,discount_percent FROM public.authorization_bom_order_items WHERE id=$1',[I])).rows;
 expect(projected,JSON.stringify(projected)).toEqual([{unit_price:null,discount_percent:null}]);
 await actor(AUTH_ADMIN);await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET can_view_order_amounts=true WHERE user_id=$1',[U]);await actor();
 expect(await val('SELECT unit_price=100 AND discount_percent=15 FROM public.authorization_bom_order_items WHERE id=$1',[I])).toBe(true);
 await db.exec('RESET ROLE');await db.exec("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['company','legacy'],grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure WHERE action_id='can_view_order_amounts.1'");await actor();
 await save({'can_view_order_amounts.1':'deny'});
 expect(await val('SELECT unit_price IS NULL AND discount_percent IS NULL FROM public.authorization_bom_order_items WHERE id=$1',[I])).toBe(true);
 await actor(AUTH_ADMIN);await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET can_view_order_amounts=false WHERE user_id=$1',[U]);await save({'can_view_order_amounts.1':'allow'});
 expect(await val('SELECT unit_price=100 AND discount_percent=15 FROM public.authorization_bom_order_items WHERE id=$1',[I])).toBe(true);await noFrames();
}));

it('confers standalone decomposition approval while Orders and the material workspace are explicitly denied',run(async()=>{
 await db.exec("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['company','legacy'],grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure WHERE action_id='can_view_orders.1'");
 await q('UPDATE staff_permissions SET can_view_orders=false,can_edit_orders=false,can_validate_bom=false,can_view_costs=false WHERE user_id=$1',[U]);
 await q("INSERT INTO scomposizioni_voce_componenti(company_id,scomposizione_id,descrizione,quantita_per_unita,prezzo_unitario) VALUES($1,$2,'Technical component',2,42)",[A,S]);
 await save({'can_view_orders.1':'deny','can_validate_bom.1':'deny','can_validate_bom.5':'allow'});
 const proposals=await val('SELECT jsonb_agg(p) FROM public.authorization_bom_decompositions($1)p',[A]);
 expect(proposals).toEqual([expect.objectContaining({id:S,componenti:[expect.objectContaining({descrizione:'Technical component',quantita_per_unita:2,prezzo_unitario:null})]})]);
 expect((await q('SELECT prezzo_unitario FROM scomposizioni_voce_componenti WHERE scomposizione_id=$1',[S])).rows).toEqual([]);
 await reject('SELECT * FROM public.authorization_bom_decompositions($1)',[B]);
 expect((await q('SELECT id FROM authorization_bom_order_items')).rows).toEqual([]);
 await q("SELECT public.authorization_bom_command('decomposition',$1,'approva',$2)",[S,await version('decomposition')]);
 expect(await val('SELECT approvata_da FROM scomposizioni_voce WHERE id=$1',[S])).toBe(U);await noFrames();
 await db.exec('RESET ROLE');expect(await val('SELECT prezzo_unitario=42 FROM scomposizioni_voce_componenti WHERE scomposizione_id=$1',[S])).toBe(true);await actor();
}));
it('rejects unusable positive technical combinations and preserves an unrelated or identical policy save',run(async()=>{
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await reject("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify({'can_validate_bom.1':{decision:'deny',scope:'company'},'can_validate_bom.2':{decision:'allow',scope:'company'}})],'22023');
 await save({'can_validate_bom.2':'allow'});await db.exec('RESET ROLE');
 await q('UPDATE staff_permissions SET updated_at=updated_at WHERE user_id=$1',[U]);
 await reject('UPDATE staff_permissions SET can_view_orders=false WHERE user_id=$1',[U],'22023');
 await actor();await noFrames();
}));

it.each([true,false])('executes the unchanged canonical denial RPC assertions with the direct target RLS-visible=%s',async visible=>run(async()=>{
 await actor();await q("SELECT public.materiali_fase_cambia_stato($1,'invia_validazione')",[P]);
 await save({'can_validate_bom.2':'deny','can_validate_bom.3':'deny','can_validate_bom.4':'deny','can_validate_bom.5':'deny'});
 await db.exec('RESET ROLE');await q('UPDATE private.authorization_test_bom_source SET visible=$1 WHERE order_id=$2',[visible,O]);
 const chain=readFileSync('scripts/fixtures/action-permissions-bom-chain.sql','utf8');
 const diagnostic=chain.match(/CREATE FUNCTION pg_temp\.bom_chain_diagnostic[\s\S]*?\$diag\$;/)![0];
 const block=chain.match(/DO \$denials\$[\s\S]*?END \$denials\$;/)![0].replaceAll('af260000-0000-4000-a000-000000000050',I).replaceAll('af260000-0000-4000-a000-000000000040',P);
 await db.exec(diagnostic);await actor();await db.exec(block);
 await db.exec('RESET ROLE');
 expect((await q('SELECT quantity,specifiche FROM public.order_items WHERE id=$1',[I])).rows).toEqual([{quantity:'1.0000',specifiche:'Original specifications'}]);
 expect(await val('SELECT stato FROM public.materiali_fasi_validazione WHERE phase_id=$1',[P])).toBe('da_validare');
 expect(await val('SELECT count(*)::int FROM private.authorization_bom_commands')).toBe(0);
})());

it('keeps native measurement derivation within the actual confirmed rows under a separate correction denial',run(async()=>{
 const other='af250000-0000-4000-8000-000000000011';
 await q("UPDATE order_items SET measure_status='rilevato',misure_rilevate='{\"quantita\":2}',misura_forma='pz' WHERE id=$1",[I]);
 await q("INSERT INTO order_items(id,order_id,name,quantity) VALUES($1,$2,'Unrelated material',1)",[other,O]);
 await save({'can_validate_bom.2':'deny'});
 await reject('UPDATE order_items SET misure_rilevate=$2::jsonb WHERE id=$1',[I,JSON.stringify({quantita:9})]);
 expect(await val('SELECT public.misure_conferma($1,ARRAY[$2]::uuid[])',[O,I])).toMatchObject({confermate:1});
 expect(await val('SELECT quantity FROM order_items WHERE id=$1',[I])).toBe('2.0000');await noFrames();
 await reject('UPDATE order_items SET quantity=7 WHERE id=$1',[I]);
 await actor(AUTH_ADMIN);await db.exec('RESET ROLE');await q("UPDATE order_items SET measure_status='rilevato',misure_rilevate='{\"quantita\":4}' WHERE id=$1",[I]);
 await db.exec(`CREATE FUNCTION private.bom_unrelated_callback() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN UPDATE public.order_items SET quantity=555 WHERE id='${other}';RETURN NEW;END$$;
 CREATE TRIGGER bom_unrelated_callback AFTER UPDATE OF measure_status ON public.order_items FOR EACH ROW WHEN(NEW.measure_status='confermato') EXECUTE FUNCTION private.bom_unrelated_callback();`);
 await actor();await reject('SELECT public.misure_conferma($1,ARRAY[$2]::uuid[])',[O,I]);await noFrames();
 expect(await val('SELECT quantity FROM order_items WHERE id=$1',[other])).toBe('1.0000');
 expect(await val('SELECT quantity FROM order_items WHERE id=$1',[I])).toBe('2.0000');
 expect(await val('SELECT measure_status FROM order_items WHERE id=$1',[I])).toBe('rilevato');
}));

it('executes the actual invoker copy with inherited native authority and enforces the same saved correction denial',run(async()=>{
 await actor();await q("SELECT private.commercial_rls_rpc_77002502($1,1.25,'Invoker native correction')",[I]);
 expect(await val('SELECT quantity FROM order_items WHERE id=$1',[I])).toBe('1.2500');await noFrames();
 await save({'can_validate_bom.2':'deny'});await reject("SELECT private.commercial_rls_rpc_77002502($1,9,'Forbidden invoker correction')",[I]);
 expect(await val('SELECT quantity FROM order_items WHERE id=$1',[I])).toBe('1.2500');
 expect(await val("SELECT has_function_privilege(current_user,'private.authorization_bom_measure_derivation(uuid,uuid,uuid,boolean)','EXECUTE')")).toBe(false);
 expect(await val("SELECT has_function_privilege(current_user,'private.authorization_bom_confirm_native(uuid,uuid[])','EXECUTE')")).toBe(false);
}));
it('confirms native measurements through the finite source/version command while preserving the compound native prerequisite',run(async()=>{
 await q("UPDATE order_items SET measure_status='rilevato',misure_rilevate='{\"quantita\":2}',misura_forma='pz' WHERE id=$1",[I]);
 await save({'can_validate_bom.2':'deny'});
 await reject('SELECT public.authorization_bom_confirm_measurements($1,$2)',[O,JSON.stringify([{id:I,version:'2000-01-01'}])],'PT409');await noFrames();
 expect(await val('SELECT public.authorization_bom_confirm_measurements($1,$2)',[O,JSON.stringify([{id:I,version:await version('item')}])])).toMatchObject({confermate:1});
 expect(await val('SELECT quantity FROM order_items WHERE id=$1',[I])).toBe('2.0000');await noFrames();await reject('UPDATE order_items SET quantity=7 WHERE id=$1',[I]);
 await actor(AUTH_ADMIN);await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET can_validate_bom=false WHERE user_id=$1',[U]);await save({'can_validate_bom.3':'allow'});
 await reject('SELECT public.authorization_bom_confirm_measurements($1,$2)',[O,JSON.stringify([{id:I,version:await version('item')}])]);await noFrames();
}));

it.skipIf(process.env.EIC_AUTH_BOM_REST!=='1')('uses real PostgREST material projection aliases, native FK hints, grant save and versioned corrections',async()=>{
 if(!control||process.env.EIC_AUTH_LOCAL_TEST!=='1')throw Error('Only isolated native REST is accepted');
 await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET can_edit_orders=false,can_validate_bom=false,can_view_costs=false,can_view_order_amounts=false WHERE user_id=$1',[U]);
 await db.exec('ALTER TABLE public.order_items ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY(order_id) REFERENCES public.orders(id);GRANT SELECT ON public.orders TO authenticated');
 await q("INSERT INTO scomposizioni_voce_componenti(company_id,scomposizione_id,descrizione,quantita_per_unita,prezzo_unitario) VALUES($1,$2,'HTTP technical component',2,42)",[A,S]);
 const directory=mkdtempSync(join(tmpdir(),'eic-bom-rest-')),secret='isolated-native-bom-http-proof-20261205-6559';
 const token=(id:string)=>{const enc=(value:object)=>Buffer.from(JSON.stringify(value)).toString('base64url'),body=enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:id,role:'authenticated',exp:Math.floor(Date.now()/1000)+300});return body+'.'+createHmac('sha256',secret).update(body).digest('base64url');};
 writeFileSync(join(directory,'postgrest.conf'),`db-uri = "postgresql://postgres@127.0.0.1:${process.env.EIC_AUTH_BOM_PG_PORT??6556}/authorization_bom_fixture"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${secret}"\nserver-host = "127.0.0.1"\nserver-port = 6559\nadmin-server-port = 6558\n`);
 const server=spawn(process.env.EIC_AUTH_PGRST_BIN??'/Users/andriciuc/outputs/implementazione-permessi-20261203/postgrest-16.6',[join(directory,'postgrest.conf')]);let logs='';
 server.stdout.on('data',chunk=>{logs+=String(chunk);});server.stderr.on('data',chunk=>{logs+=String(chunk);});
 const request=async(path:string,body?:Record<string,unknown>,id=U,expectedStatus=200)=>{const response=await fetch('http://127.0.0.1:6559/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token(id),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(3000)});const data:unknown=await response.json();expect({status:response.status,data},logs).toMatchObject({status:expectedStatus});return data;};
 // The actual revision is read immediately before each administration command.
 const saveHttp=async(rules:Record<string,'allow'|'deny'|'inherit'>)=>request('rpc/authorization_save_user',{_company:A,_target:U,_expected_revision:await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]),_legacy_patch:{},_action_changes:Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}]))},AUTH_ADMIN);
 try{
  let up=false;for(let attempt=0;attempt<60&&!up;attempt++){try{up=(await fetch('http://127.0.0.1:6558/ready',{signal:AbortSignal.timeout(250)})).status===200;}catch{/* Own listener starting. */}if(!up)await new Promise(resolve=>setTimeout(resolve,50));}expect(up,logs).toBe(true);
  await saveHttp({'can_validate_bom.1':'allow','can_validate_bom.2':'allow'});
  expect(await request(`authorization_bom_order_items?id=eq.${I}&select=id,parent:orders!order_items_order_id_fkey(id),purchase_price,unit_price`)).toEqual([{id:I,parent:{id:O},purchase_price:null,unit_price:null}]);
  expect(await request(`orders?id=eq.${O}&select=id,items:authorization_bom_order_items!order_items_order_id_fkey(id)`)).toEqual([{id:O,items:[{id:I}]}]);
  expect(await request('rpc/authorization_bom_command',{_kind:'item',_target:I,_action:'aggiorna',_version:await version('item'),_payload:{quantita:2.375,specifiche:'Actual HTTP correction'}})).toEqual({id:I,stato:null});
  expect(await val('SELECT quantity FROM order_items WHERE id=$1',[I])).toBe('2.3750');
  await saveHttp({'can_validate_bom.2':'inherit','can_validate_bom.1':'deny'});
  expect(await request(`authorization_bom_order_items?id=eq.${I}&select=id`)).toEqual([]);
  await request('rpc/authorization_bom_command',{_kind:'item',_target:I,_action:'aggiorna',_version:await version('item'),_payload:{quantita:99}},U,403);
  expect(await val('SELECT quantity FROM order_items WHERE id=$1',[I])).toBe('2.3750');expect(await val('SELECT count(*)::int FROM private.authorization_bom_commands')).toBe(0);
  await q('UPDATE staff_permissions SET can_view_orders=false WHERE user_id=$1',[U]);await saveHttp({'can_validate_bom.5':'allow'});
  expect(await request('rpc/authorization_bom_decompositions',{_company:A})).toEqual([expect.objectContaining({id:S,componenti:[expect.objectContaining({descrizione:'HTTP technical component',prezzo_unitario:null})]})]);
  expect(await request(`scomposizioni_voce_componenti?scomposizione_id=eq.${S}&select=prezzo_unitario`)).toEqual([]);
  expect(await request('rpc/authorization_bom_command',{_kind:'decomposition',_target:S,_action:'approva',_version:await version('decomposition'),_payload:{}})).toEqual({id:S,stato:null});
  expect(await val('SELECT prezzo_unitario=42 FROM scomposizioni_voce_componenti WHERE scomposizione_id=$1',[S])).toBe(true);
  await saveHttp({'can_validate_bom.5':'deny'});await request('rpc/authorization_bom_decompositions',{_company:A},U,403);
 }finally{
  if(server.exitCode===null){server.kill('SIGTERM');await new Promise<void>(resolve=>{server.once('exit',()=>resolve());setTimeout(()=>{if(server.exitCode===null)server.kill('SIGKILL');resolve();},3000).unref();});}
  rmSync(directory,{recursive:true,force:true});
 }
},15000);
