import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Impostazioni commesse, integrazioni e persone (20300131025700): solo il «nega», con trigger
// propri che guardano chi agisce — anche dentro le RPC definer che salvano le impostazioni.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const DOMINI=['can_view_settings_orders','can_view_settings_integrations','can_view_persone'];
const save=async(rules:Record<string,'deny'|'inherit'>)=>{
 await db.exec('RESET ROLE');await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE split_part(action_id,'.',1) IN(${DOMINI.map(d=>`'${d}'`).join(',')})`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string)=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,[A,U])).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string)=>{await db.exec('SAVEPOINT p');try{await q(sql,[A,U]);}finally{await db.exec('ROLLBACK TO p');}};
const ALTRO='00000000-0000-0000-0000-0000000000e1',MIO='00000000-0000-0000-0000-0000000000e2',RIC='00000000-0000-0000-0000-0000000000e3',
 RIC_ALTRO='00000000-0000-0000-0000-0000000000e4';
const ins=(t:string,extra='')=>`INSERT INTO public.${t}(company_id${extra?','+extra.split('=')[0]:''}) SELECT $1${extra?','+extra.split('=')[1]:''} WHERE $2::uuid IS NOT NULL`;
// operazione → [dominio, azione, sql]
const OP:Record<string,[string,number,string]>={
 stati:['can_view_settings_orders',1,ins('order_statuses')],
 playbook:['can_view_settings_orders',1,ins('order_task_template')],
 fasi:['can_view_settings_orders',2,ins('work_phase_templates')],
 fasi_impostazioni:['can_view_settings_orders',2,ins('company_fasi_settings')],
 pagamenti:['can_view_settings_orders',3,ins('payment_plan_template_rows')],
 cartelle:['can_view_settings_orders',4,ins('order_document_folders')],
 rapportini:['can_view_settings_orders',5,ins('campo_regole_azienda')],
 voci_rapportino:['can_view_settings_orders',5,ins('rapportino_voci_modello')],
 squadre:['can_view_settings_orders',6,ins('external_teams')],
 integrazione:['can_view_settings_integrations',2,ins('meta_lead_forms')],
 casella_altrui:['can_view_settings_integrations',2,ins('email_oauth_connections',`user_id='${ALTRO}'`)],
 webhook:['can_view_settings_integrations',3,ins('webhooks')],
 chiavi:['can_view_settings_integrations',4,ins('api_keys')],
 telefonia:['can_view_settings_integrations',5,ins('virtual_phone_numbers')],
 firma:['can_view_settings_integrations',6,ins('fea_configurazione')],
 timbratura_altrui:['can_view_persone',2,ins('hr_timbrature',`profilo_id='${ALTRO}'`)],
 ore_registro:['can_view_persone',2,ins('hr_personale_registro',`tipo,profilo_id='giornata_hr','${ALTRO}'`)],
 richiesta_altrui:['can_view_persone',3,`UPDATE public.hr_richieste SET stato='approvata' WHERE id='${RIC_ALTRO}' AND company_id=$1 AND $2::uuid IS NOT NULL`],
 festivita:['can_view_persone',3,ins('hr_festivita')],
 documento:['can_view_persone',5,ins('hr_documenti',`hr_profilo_id='${ALTRO}'`)],
 documento_registro:['can_view_persone',5,ins('hr_personale_registro',`tipo,profilo_id='documento','${ALTRO}'`)],
 candidato:['can_view_persone',6,ins('hr_candidati')],
 colloquio:['can_view_persone',6,ins('hr_candidati_colloqui')],
 profilo_nuovo:['can_view_persone',7,ins('hr_profili')],
 mansione_altrui:['can_view_persone',7,`UPDATE public.hr_profili SET mansione='Capo' WHERE id='${ALTRO}' AND company_id=$1 AND $2::uuid IS NOT NULL`],
 ufficio:['can_view_persone',7,ins('company_uffici')],
};
// .1 cascata solo dove è la consultazione.
const vietata=(negata:[string,number],d:string,n:number)=>d===negata[0]&&(negata[1]===n||negata[1]===1&&d!=='can_view_settings_orders');
const attese=async(negata?:[string,number])=>{for(const[nome,[d,n,sql]]of Object.entries(OP)){
 try{if(negata&&vietata(negata,d,n))await negato(sql);else await passa(sql);}catch(e){throw new Error(`${nome}: ${(e as Error).message}`,{cause:e});}}};
const semina=async()=>{await db.exec('RESET ROLE');
 await q(`INSERT INTO public.hr_profili(id,company_id,user_id) VALUES('${ALTRO}',$1,NULL),('${MIO}',$1,$2)`,[A,U]);
 await q(`INSERT INTO public.hr_richieste(id,company_id,profilo_id,user_id,stato) VALUES('${RIC}',$1,'${MIO}',$2,'in_attesa'),('${RIC_ALTRO}',$1,'${ALTRO}',NULL,'in_attesa')`,[A,U]);
 await actor();};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['000100','compatibility'],['000200','runtime'],['000300','delegation'],['000400','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20300131${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 const base='id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid';
 const tabelle:Record<string,string>=Object.fromEntries(['order_statuses','order_task_template','work_phase_templates','work_phase_template_phases',
  'work_phase_template_subphases','company_fasi_settings','payment_plan_templates','payment_plan_template_rows','company_pagamenti_settings',
  'order_document_folders','commesse_generali_documenti','commesse_generali_documenti_voci','company_commesse_generali_settings',
  'campo_regole_azienda','campo_avvisi_azienda','rapportino_voci_modello','rapportino_voci_impostazioni','external_teams','company_calendar_links',
  'integrations','meta_assets','meta_lead_forms','integration_field_mappings','webhooks','api_keys','virtual_phone_numbers',
  'company_telephony_compliance','fea_configurazione','hr_festivita','hr_candidati','hr_candidati_colloqui','hr_candidatura_forms',
  'hr_selezione_fasi','hr_mansioni','company_uffici','ufficio_membri'].map(t=>[t,base]));
 // Tabelle che 20300131025400 e 20300131025500 proteggono (stesse colonne del loro test).
 Object.assign(tabelle,{
  internal_chat_channels:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,created_by uuid,dm_user_ids uuid[]',
  internal_chat_members:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,channel_id uuid,user_id uuid',
  internal_chat_messages:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,channel_id uuid,attachment_url text',
  portal_courses:'id text,company_id uuid,status text',portal_course_modules:'id text,company_id uuid',portal_course_assets:'id text,company_id uuid',
  portal_course_enrollments:'id uuid,company_id uuid,course_id text,user_id uuid,due_at timestamptz,assigned_by uuid',
  surveys:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,status text,technician_id uuid,scheduled_at timestamptz,appointment_id uuid,estimate_id uuid,header_data jsonb,notes text,started_at timestamptz,completed_at timestamptz,reviewed_at timestamptz,updated_at timestamptz',
  survey_areas:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),survey_id uuid,name text',
  survey_elements:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),survey_id uuid',survey_media:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),survey_id uuid',
  survey_assignees:'survey_id uuid,user_id uuid',
  appointments:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,appointment_type text,title text,status text,assigned_to uuid,cancelled_at timestamptz,cancelled_by uuid,cancelled_reason text,updated_at timestamptz',
  orders:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,title text,work_start_date date,work_end_date date,work_start_time time,work_end_time time,expected_date date',
  automation_flows:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,name text,status text DEFAULT \'draft\',version int,created_by uuid,created_at timestamptz DEFAULT now(),deleted_at timestamptz,updated_at timestamptz',
  automation_nodes:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,flow_id uuid',automation_connections:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,flow_id uuid',
  automation_flow_versions:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,flow_id uuid',automation_folders:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid',
  automation_enrollments:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,flow_id uuid,status text',
  ai_agents_v2:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,nome text,stato text',ai_knowledge_base_v2:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid',
  ai_phone_numbers_v2:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,agent_id uuid',
 });
 Object.assign(tabelle,{
  email_oauth_connections:base+',user_id uuid',mcp_oauth_grants:base+',user_id uuid',
  hr_profili:base+',user_id uuid,employee_id uuid,mansione text,ferie_residue numeric,updated_at timestamptz',
  hr_timbrature:base+',profilo_id uuid',hr_personale_registro:base+',profilo_id uuid,tipo text',
  hr_richieste:base+',profilo_id uuid,user_id uuid,stato text,note text',hr_assenze:base+',employee_id uuid,status text',
  hr_assenze_eventi:base+',hr_profilo_id uuid',hr_documenti:base+',hr_profilo_id uuid',
  // Impostazioni → Persone (20300131024500): ha già un authorization_persone_guard suo.
  teams:base+',name text,round_robin_index int,updated_at timestamptz',team_members:base+',team_id uuid,user_id uuid',
  user_notification_preferences:base+',user_id uuid',
 });
 for(const[t,c]of Object.entries(tabelle)){
  const azienda=c.includes('company_id')?'company_id=public.get_my_company_id()':'true';
  await db.exec(`DROP TABLE IF EXISTS public.${t};CREATE TABLE public.${t}(${c});ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON public.${t} TO authenticated;CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(${azienda}) WITH CHECK(${azienda})`);
 }
 // Una RPC definer che salva gli stati, come save_order_statuses / salva_modello_fasi.
 await db.exec(`CREATE FUNCTION public.salva_stati_prova(_company uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS 'INSERT INTO public.order_statuses(company_id) VALUES(_company)';GRANT EXECUTE ON FUNCTION public.salva_stati_prova(uuid) TO authenticated`);
 for(const f of['20300131024500_action_permissions_persone','20300131025400_action_permissions_chat_silvio_corsi','20300131025500_action_permissions_commerciali','20300131025700_action_permissions_impostazioni_persone'])
  await db.exec(readFileSync(`supabase/migrations/${f}.sql`,'utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('le 19 azioni sono conferibili, ambito azienda, non delegabili',run(async()=>{await db.exec('RESET ROLE');
 const r=(await q(`SELECT count(*)::int n,bool_and(scope_options=ARRAY['company']) azienda,bool_or(delegable) delega FROM private.authorization_actions WHERE grant_check='private.authorization_impostazioni_persone_eligible(uuid,uuid,text)'::regprocedure`)).rows[0];
 expect(r).toEqual({n:19,azienda:true,delega:false});
 expect(await val("SELECT grant_check::text FROM private.authorization_actions WHERE action_id='can_view_settings_orders.7'")).not.toBe('private.authorization_impostazioni_persone_eligible(uuid,uuid,text)');
}));
it('senza regole esplicite tutto passa',run(async()=>{await semina();await attese();}));
const casi=[...new Set(Object.values(OP).map(([d,n])=>`${d}.${n}`))];
it.each(casi)('%s negata ferma solo la sua scrittura',id=>run(async()=>{await semina();await save({[id]:'deny'});
 const[d,n]=id.split('.');await attese([d,Number(n)]);})());
it.each(DOMINI)('%s.1 negata: cascata solo dove la .1 è la consultazione',d=>run(async()=>{await semina();await save({[`${d}.1`]:'deny'});await attese([d,1]);})());
it('la RPC definer che salva le impostazioni è fermata per chi agisce',run(async()=>{await semina();
 await passa('SELECT public.salva_stati_prova($1) WHERE $2::uuid IS NOT NULL');
 await save({'can_view_settings_orders.1':'deny'});
 await negato('SELECT public.salva_stati_prova($1) WHERE $2::uuid IS NOT NULL');
}));
it('le righe proprie restano libere, finché non se ne cambia lo stato',run(async()=>{await semina();
 await save({'can_view_persone.2':'deny','can_view_persone.3':'deny','can_view_persone.5':'deny','can_view_settings_integrations.2':'deny','can_view_settings_integrations.4':'deny'});
 await passa(ins('hr_timbrature',`profilo_id='${MIO}'`));
 await passa(ins('hr_richieste',`profilo_id,user_id='${MIO}',$2`));
 await passa(`UPDATE public.hr_richieste SET note='domani' WHERE id='${RIC}' AND company_id=$1 AND $2::uuid IS NOT NULL`);
 await negato(`UPDATE public.hr_richieste SET stato='approvata' WHERE id='${RIC}' AND company_id=$1 AND $2::uuid IS NOT NULL`);
 await passa(ins('hr_documenti',`hr_profilo_id='${MIO}'`));
 await passa(ins('email_oauth_connections','user_id=$2'));
 await passa(ins('mcp_oauth_grants','user_id=$2'));
 await negato(ins('mcp_oauth_grants',`user_id='${ALTRO}'`));
}));
it('organigramma: solo le colonne dell’assegnazione sono .7',run(async()=>{await semina();await save({'can_view_persone.7':'deny'});
 await passa(`UPDATE public.hr_profili SET ferie_residue=3 WHERE id='${ALTRO}' AND company_id=$1 AND $2::uuid IS NOT NULL`);
 await negato(`UPDATE public.hr_profili SET mansione='Capo' WHERE id='${MIO}' AND company_id=$1 AND $2::uuid IS NOT NULL`);
 await negato(`DELETE FROM public.hr_profili WHERE id='${ALTRO}' AND company_id=$1 AND $2::uuid IS NOT NULL`);
}));
it('l’amministratore e il database passano',run(async()=>{await semina();
 await save(Object.fromEntries(DOMINI.map(d=>[`${d}.1`,'deny'])));
 await actor(AUTH_ADMIN);await attese();await db.exec('RESET ROLE');await attese();
}));
it('le due guardie del personale convivono: impostazioni persone (230000) e personale (350000)',run(async()=>{await db.exec('RESET ROLE');
 const r=(await q(`SELECT c.relname,p.proname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_proc p ON p.oid=t.tgfoid
  WHERE c.relname IN('teams','hr_profili') AND NOT t.tgisinternal AND p.proname LIKE 'authorization_person%' ORDER BY 1`)).rows;
 expect(r).toEqual([{relname:'hr_profili',proname:'authorization_personale_guard'},{relname:'teams',proname:'authorization_persone_guard'}]);
}));
