import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Sopralluoghi, Calendario lavori, Appuntamenti, Automazioni, Agente AI: solo il «nega»,
// con trigger propri accanto al recinto commerciale.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const DOMINI=['can_view_sopralluoghi','can_view_calendar','can_view_marketing_appointments','can_view_automazioni','can_view_marketing_ai_agent','can_view_team_tasks'];
const save=async(rules:Record<string,'deny'|'inherit'>)=>{
 await db.exec('RESET ROLE');await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE split_part(action_id,'.',1) IN(${DOMINI.map(d=>`'${d}'`).join(',')})`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string)=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,[A,U])).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string)=>{await db.exec('SAVEPOINT p');try{await q(sql,[A,U]);}finally{await db.exec('ROLLBACK TO p');}};
const SV='00000000-0000-0000-0000-0000000000d1',AP='00000000-0000-0000-0000-0000000000d2',OR='00000000-0000-0000-0000-0000000000d3',
 FL='00000000-0000-0000-0000-0000000000d4',OR2='00000000-0000-0000-0000-0000000000d6',AG='00000000-0000-0000-0000-0000000000d5',AL='00000000-0000-0000-0000-0000000000b9';
const w=(sql:string)=>sql+(sql.includes('$1')?'':' AND $1::uuid IS NOT NULL')+(sql.includes('$2')?'':' AND $2::uuid IS NOT NULL');
// operazione → [dominio, azione attesa]
const OP:Record<string,[string,number,string]>={
 sopr_crea:['can_view_sopralluoghi',2,"INSERT INTO public.surveys(company_id,status) SELECT $1,'draft' WHERE $2::uuid IS NOT NULL"],
 sopr_modifica:['can_view_sopralluoghi',3,w(`UPDATE public.surveys SET estimate_id=gen_random_uuid() WHERE id='${SV}'`)],
 sopr_tecnico:['can_view_sopralluoghi',4,`UPDATE public.surveys SET technician_id=$2 WHERE id='${SV}' AND company_id=$1`],
 sopr_rilievo:['can_view_sopralluoghi',5,w(`INSERT INTO public.survey_areas(survey_id,name) SELECT '${SV}','Cucina' WHERE $1::uuid IS NOT NULL`)],
 sopr_esito:['can_view_sopralluoghi',6,w(`UPDATE public.surveys SET status='reviewed' WHERE id='${SV}' AND company_id=$1`)],
 app_crea:['can_view_marketing_appointments',2,"INSERT INTO public.appointments(company_id,appointment_type,assigned_to) VALUES($1,'generico',$2)"],
 app_modifica:['can_view_marketing_appointments',3,w(`UPDATE public.appointments SET title='Altro' WHERE id='${AP}' AND company_id=$1`)],
 app_assegna:['can_view_marketing_appointments',4,w(`UPDATE public.appointments SET assigned_to='${AL}' WHERE id='${AP}' AND company_id=$1`)],
 app_annulla:['can_view_marketing_appointments',5,w(`UPDATE public.appointments SET status='annullato' WHERE id='${AP}' AND company_id=$1`)],
 cal_pianifica:['can_view_calendar',2,w(`UPDATE public.orders SET work_start_date='2027-01-10' WHERE id='${OR2}' AND company_id=$1`)],
 cal_sposta:['can_view_calendar',3,w(`UPDATE public.orders SET expected_date='2027-02-01' WHERE id='${OR}' AND company_id=$1`)],
 cal_rimuovi:['can_view_calendar',5,w(`UPDATE public.orders SET expected_date=NULL WHERE id='${OR}' AND company_id=$1`)],
 cal_inizio:['can_view_calendar',2,"INSERT INTO public.appointments(company_id,appointment_type,assigned_to) VALUES($1,'inizio_lavori',$2)"],
 aut_crea:['can_view_automazioni',2,"INSERT INTO public.automation_flows(company_id,name,created_by) VALUES($1,'Nuovo',$2)"],
 aut_modifica:['can_view_automazioni',3,w(`UPDATE public.automation_flows SET name='Altro' WHERE id='${FL}' AND company_id=$1`)],
 aut_nodo:['can_view_automazioni',3,`INSERT INTO public.automation_nodes(company_id,flow_id) SELECT $1,'${FL}' WHERE $2::uuid IS NOT NULL`],
 aut_attiva:['can_view_automazioni',4,w(`UPDATE public.automation_flows SET status='published' WHERE id='${FL}' AND company_id=$1`)],
 ag_configura:['can_view_marketing_ai_agent',2,w(`UPDATE public.ai_agents_v2 SET nome='Altro' WHERE id='${AG}' AND company_id=$1`)],
 ag_attiva:['can_view_marketing_ai_agent',3,w(`UPDATE public.ai_agents_v2 SET stato='attivo' WHERE id='${AG}' AND company_id=$1`)],
};
const attese=async(negata?:[string,number])=>{for(const[nome,[d,n,sql]]of Object.entries(OP)){
 const vietata=negata&&d===negata[0]&&(negata[1]===1||negata[1]===n);
 try{if(vietata)await negato(sql);else await passa(sql);}catch(e){throw new Error(`${nome}: ${(e as Error).message}`,{cause:e});}}};
const semina=async()=>{await db.exec('RESET ROLE');
 await q(`INSERT INTO public.surveys(id,company_id,status) VALUES('${SV}',$1,'in_progress')`,[A]);
 await q(`INSERT INTO public.appointments(id,company_id,appointment_type,title,status,assigned_to) VALUES('${AP}',$1,'generico','Visita','confermato',$2)`,[A,U]);
 await q(`INSERT INTO public.orders(id,company_id,expected_date) VALUES('${OR}',$1,'2027-01-01'),('${OR2}',$1,NULL)`,[A]);
 await q(`INSERT INTO public.automation_flows(id,company_id,name,status,created_by,created_at) VALUES('${FL}',$1,'Flusso','draft',$2,now()-interval '1 day')`,[A,AUTH_ADMIN]);
 await q(`INSERT INTO public.ai_agents_v2(id,company_id,nome,stato) VALUES('${AG}',$1,'Agente','bozza')`,[A]);
 await actor();};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['000100','compatibility'],['000200','runtime'],['000300','delegation'],['000400','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20300131${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 const tabelle:Record<string,string>={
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
 };
 for(const[t,c]of Object.entries(tabelle)){
  const azienda=c.includes('company_id')?'company_id=public.get_my_company_id()':'true';
  await db.exec(`DROP TABLE IF EXISTS public.${t};CREATE TABLE public.${t}(${c});ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON public.${t} TO authenticated;CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(${azienda}) WITH CHECK(${azienda});`);
 }
 for(const f of['20300131025100_action_permissions_portale','20300131025400_action_permissions_chat_silvio_corsi','20300131025500_action_permissions_commerciali'])
  await db.exec(readFileSync(`supabase/migrations/${f}.sql`,'utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('le 28 azioni sono conferibili, ambito azienda',run(async()=>{await db.exec('RESET ROLE');
 expect(await val(`SELECT count(*)::int FROM private.authorization_actions WHERE split_part(action_id,'.',1) IN(${DOMINI.map(d=>`'${d}'`).join(',')}) AND grant_check IS NOT NULL AND scope_options=ARRAY['company']`)).toBe(28);
}));
it('senza regole esplicite tutto passa',run(async()=>{await semina();await attese();}));
const casi=[...new Set(Object.values(OP).map(([d,n])=>`${d}.${n}`))];
it.each(casi)('%s negata ferma solo la sua scrittura',id=>run(async()=>{await semina();await save({[id]:'deny'});
 const[d,n]=id.split('.');await attese([d,Number(n)]);})());
it.each(DOMINI.filter(d=>d!=='can_view_team_tasks'))('%s.1 negata ferma tutto il dominio',d=>run(async()=>{await semina();await save({[`${d}.1`]:'deny'});await attese([d,1]);})());
it('appuntamenti: il tipo decide il dominio, e un appuntamento a sé non è «assegnare»',run(async()=>{await semina();
 await save({'can_view_marketing_appointments.2':'deny'});
 await passa("INSERT INTO public.appointments(company_id,appointment_type,assigned_to) VALUES($1,'sopralluogo',$2)");
 await passa("INSERT INTO public.appointments(company_id,appointment_type,assigned_to) VALUES($1,'fine_lavori',$2)");
 await save({'can_view_marketing_appointments.2':'inherit','can_view_marketing_appointments.4':'deny'});
 await passa("INSERT INTO public.appointments(company_id,appointment_type,assigned_to) VALUES($1,'generico',$2)");
 await negato(`INSERT INTO public.appointments(company_id,appointment_type,assigned_to) SELECT $1,'generico','${AL}' WHERE $2::uuid IS NOT NULL`);
}));
it('automazioni: i nodi di un flusso appena creato sono la sua creazione',run(async()=>{await semina();await save({'can_view_automazioni.3':'deny'});
 await db.exec('SAVEPOINT x');
 const id=await val("INSERT INTO public.automation_flows(company_id,name,created_by) VALUES($1,'Mio',$2) RETURNING id",[A,U]);
 await q('INSERT INTO public.automation_nodes(company_id,flow_id) VALUES($1,$2)',[A,id]);
 await q('DELETE FROM public.automation_flows WHERE id=$1',[id]);
 await db.exec('ROLLBACK TO x');
}));
it('sopralluoghi: annullare l’appuntamento del sopralluogo è «modificare»',run(async()=>{await semina();
 await db.exec('RESET ROLE');await q(`UPDATE public.appointments SET appointment_type='sopralluogo' WHERE id='${AP}'`);await actor();
 await save({'can_view_sopralluoghi.3':'deny'});
 await negato(w(`UPDATE public.appointments SET status='annullato' WHERE id='${AP}' AND company_id=$1`));
 await passa(w(`UPDATE public.appointments SET title='x' WHERE id='${AP}' AND company_id=$1`));
}));
it('l’amministratore e il database passano',run(async()=>{await semina();
 await save(Object.fromEntries(DOMINI.filter(d=>d!=='can_view_team_tasks').map(d=>[`${d}.1`,'deny'])));
 await actor(AUTH_ADMIN);await attese();await db.exec('RESET ROLE');await attese();
}));
