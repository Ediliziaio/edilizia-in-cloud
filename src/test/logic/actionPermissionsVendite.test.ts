import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Vendite: clienti, preventivi, opportunità e attività commerciali (20290914370000). Solo il
// «nega», con trigger che guardano chi agisce. Gli inserimenti con RETURNING, come dal browser.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const DOMINI=['can_view_customers','can_view_preventivi','can_view_marketing_opportunities','can_view_marketing_activities'];
const save=async(rules:Record<string,'deny'|'inherit'>)=>{
 await db.exec('RESET ROLE');await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE split_part(action_id,'.',1) IN(${DOMINI.map(d=>`'${d}'`).join(',')})`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string)=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,[A,U])).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string)=>{await db.exec('SAVEPOINT p');try{await q(sql,[A,U]);}finally{await db.exec('ROLLBACK TO p');}};
const CLI='00000000-0000-0000-0000-0000000000c1',Q='00000000-0000-0000-0000-0000000000c2',OPP='00000000-0000-0000-0000-0000000000c3',
 ATT='00000000-0000-0000-0000-0000000000c4',CONT='00000000-0000-0000-0000-0000000000c5',ATT_COMM='00000000-0000-0000-0000-0000000000c6',
 ORD='00000000-0000-0000-0000-0000000000c7',ALTRO='00000000-0000-0000-0000-0000000000c8';
const dove=(id:string)=>`WHERE id='${id}' AND company_id=$1 AND $2::uuid IS NOT NULL`;
const ins=(t:string,c:string,v:string)=>`INSERT INTO public.${t}(company_id,${c}) SELECT $1,${v} WHERE $2::uuid IS NOT NULL RETURNING id`;
// operazione → [dominio, azione, sql]
const OP:Record<string,[string,number,string]>={
 cliente_modifica:['can_view_customers',3,`UPDATE public.profiles SET first_name='Mario' ${dove(CLI)}`],
 cliente_archivia:['can_view_customers',4,`UPDATE public.profiles SET deleted_at=now() ${dove(CLI)}`],
 preventivo_nuovo:['can_view_preventivi',2,ins('quotes','created_by,title','$2,\'Bagno\'')],
 preventivo_bozza:['can_view_preventivi',3,`UPDATE public.quotes SET title='Cucina' ${dove(Q)}`],
 preventivo_riga:['can_view_preventivi',3,ins('quote_items','quote_id',`'${Q}'`)],
 preventivo_invia:['can_view_preventivi',4,`UPDATE public.quotes SET status='inviata',sent_at=now() ${dove(Q)}`],
 preventivo_firma:['can_view_preventivi',5,`UPDATE public.quotes SET signature_token=gen_random_uuid() ${dove(Q)}`],
 preventivo_accetta:['can_view_preventivi',6,`UPDATE public.quotes SET status='accettata' ${dove(Q)}`],
 preventivo_revisione:['can_view_preventivi',7,ins('quotes','parent_quote_id',`'${Q}'`)],
 preventivo_converti:['can_view_preventivi',8,`UPDATE public.quotes SET status='convertita' ${dove(Q)}`],
 opp_nuova:['can_view_marketing_opportunities',2,ins('marketing_opportunities','name',"'Villa'")],
 opp_modifica:['can_view_marketing_opportunities',3,`UPDATE public.marketing_opportunities SET value=1000 ${dove(OPP)}`],
 opp_nota:['can_view_marketing_opportunities',3,ins('marketing_opportunity_notes','opportunity_id',`'${OPP}'`)],
 opp_sposta:['can_view_marketing_opportunities',4,`UPDATE public.marketing_opportunities SET stage_id=gen_random_uuid() ${dove(OPP)}`],
 opp_vinta:['can_view_marketing_opportunities',4,`UPDATE public.marketing_opportunities SET status='won' ${dove(OPP)}`],
 opp_assegna:['can_view_marketing_opportunities',5,`UPDATE public.marketing_opportunities SET assigned_to='${ALTRO}' ${dove(OPP)}`],
 opp_abbandona:['can_view_marketing_opportunities',6,`UPDATE public.marketing_opportunities SET status='abandoned' ${dove(OPP)}`],
 opp_elimina:['can_view_marketing_opportunities',7,`UPDATE public.marketing_opportunities SET deleted_at=now() ${dove(OPP)}`],
 attivita_nuova:['can_view_marketing_activities',2,ins('tasks','title,contact_id',`'Richiamare','${CONT}'`)],
 attivita_modifica:['can_view_marketing_activities',3,`UPDATE public.tasks SET title='Richiamare domani' ${dove(ATT_COMM)}`],
 attivita_assegna:['can_view_marketing_activities',4,`UPDATE public.tasks SET assigned_to='${ALTRO}' ${dove(ATT_COMM)}`],
 attivita_completa:['can_view_marketing_activities',5,`UPDATE public.tasks SET status='completata',completed_at=now() ${dove(ATT_COMM)}`],
};
const vietata=(negata:[string,number],d:string,n:number)=>d===negata[0]&&(negata[1]===n||negata[1]===1);
const attese=async(negata?:[string,number])=>{for(const[nome,[d,n,sql]]of Object.entries(OP)){
 try{if(negata&&vietata(negata,d,n))await negato(sql);else await passa(sql);}catch(e){throw new Error(`${nome}: ${(e as Error).message}`,{cause:e});}}};
const semina=async()=>{await db.exec('RESET ROLE');
 await q(`INSERT INTO public.profiles(id,company_id) VALUES('${CLI}',$1)`,[A]);
 await q(`INSERT INTO public.user_roles VALUES('${CLI}','customer')`);
 await q(`INSERT INTO public.quotes(id,company_id,status,created_by,created_at) VALUES('${Q}',$1,'bozza','${ALTRO}',now()-interval '1 day')`,[A]);
 await q(`INSERT INTO public.marketing_opportunities(id,company_id,status,name) VALUES('${OPP}',$1,'open','Casa')`,[A]);
 await q(`INSERT INTO public.tasks(id,company_id,title,status,contact_id,order_id) VALUES('${ATT_COMM}',$1,'Richiamare','da_fare','${CONT}',NULL),('${ATT}',$1,'Ordinare','da_fare',NULL,'${ORD}')`,[A]);
 await actor();};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290911${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 const base='id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid';
 const tabelle:Record<string,string>={
  quotes:base+`,status text DEFAULT 'bozza',title text,created_by uuid,created_at timestamptz DEFAULT now(),parent_quote_id uuid,sent_at timestamptz,
   signature_token uuid,signed_at timestamptz,viewed_at timestamptz,deleted_at timestamptz,ai_close_probability_pct numeric`,
  quote_items:base+',quote_id uuid,name text',
  marketing_opportunities:base+`,name text,value numeric,status text DEFAULT 'open',stage_id uuid,pipeline_id uuid,assigned_to uuid,deleted_at timestamptz,last_activity_at timestamptz`,
  marketing_opportunity_notes:base+',opportunity_id uuid,content text',
  tasks:base+`,title text,status text DEFAULT 'da_fare',assigned_to uuid,contact_id uuid,opportunity_id uuid,commercial_opportunity_id uuid,order_id uuid,completed_at timestamptz,sort_order int`,
 };
 const field='id uuid PRIMARY KEY DEFAULT gen_random_uuid(),opportunity_id uuid,value text';
 // Tabelle che 20290914320000 e 20290914330000 proteggono (stesse colonne del loro test).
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
 for(const[t,c]of Object.entries(tabelle)){
  const azienda=c.includes('company_id')?'company_id=public.get_my_company_id()':'true';
  await db.exec(`DROP TABLE IF EXISTS public.${t};CREATE TABLE public.${t}(${c});ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON public.${t} TO authenticated;CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(${azienda}) WITH CHECK(${azienda})`);
 }
 await db.exec(`CREATE TABLE public.marketing_opportunity_field_values(${field});GRANT ALL ON public.marketing_opportunity_field_values TO authenticated`);
 await db.exec(`ALTER TABLE public.profiles ADD COLUMN first_name text,ADD COLUMN deleted_at timestamptz,ADD COLUMN lingua text;GRANT SELECT,UPDATE ON public.profiles TO authenticated`);
 for(const f of['20290914320000_action_permissions_chat_silvio_corsi','20290914330000_action_permissions_commerciali','20290914370000_action_permissions_vendite'])
  await db.exec(readFileSync(`supabase/migrations/${f}.sql`,'utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('le 26 azioni sono conferibili, ambito azienda, non delegabili',run(async()=>{await db.exec('RESET ROLE');
 const r=(await q(`SELECT count(*)::int n,bool_and(scope_options=ARRAY['company']) azienda,bool_or(delegable) delega FROM private.authorization_actions WHERE grant_check='private.authorization_vendite_eligible(uuid,uuid,text)'::regprocedure`)).rows[0];
 expect(r).toEqual({n:26,azienda:true,delega:false});
}));
it('senza regole esplicite tutto passa',run(async()=>{await semina();await attese();}));
const casi=[...new Set(Object.values(OP).map(([d,n])=>`${d}.${n}`))];
it.each(casi)('%s negata ferma solo la sua scrittura',id=>run(async()=>{await semina();await save({[id]:'deny'});
 const[d,n]=id.split('.');await attese([d,Number(n)]);})());
it.each(DOMINI)('%s.1 negata ferma tutto il dominio',d=>run(async()=>{await semina();await save({[`${d}.1`]:'deny'});await attese([d,1]);})());
it('profilo proprio, profili interni, attività di commessa e colonne di sistema restano liberi',run(async()=>{await semina();
 await save(Object.fromEntries(DOMINI.map(d=>[`${d}.1`,'deny'])));
 await passa(`UPDATE public.profiles SET lingua='en' WHERE id=$2 AND $1::uuid IS NOT NULL`);
 await passa(`UPDATE public.profiles SET first_name='Collega' WHERE id='${AUTH_ADMIN}' AND $1::uuid IS NOT NULL AND $2::uuid IS NOT NULL`);
 await passa(`UPDATE public.tasks SET title='Ordinare oggi' ${dove(ATT)}`);
 await passa(`UPDATE public.quotes SET viewed_at=now(),ai_close_probability_pct=40 ${dove(Q)}`);
 await passa(`UPDATE public.marketing_opportunities SET last_activity_at=now() ${dove(OPP)}`);
 await passa(`UPDATE public.tasks SET sort_order=3 ${dove(ATT_COMM)}`);
}));
it('le righe di un preventivo appena creato sono la sua creazione',run(async()=>{await semina();await save({'can_view_preventivi.3':'deny'});
 const nuovo=(await q(ins('quotes','created_by,title','$2,\'Bagno\''),[A,U])).rows[0].id as string;
 await passa(ins('quote_items','quote_id',`'${nuovo}'`));
 await negato(ins('quote_items','quote_id',`'${Q}'`));
}));
it('la edge create-customer legge il «nega» di Creare cliente',run(async()=>{await semina();
 const negata=()=>val('SELECT public.authorization_vendite_negata($1,$2,$3,2)',[U,A,'can_view_customers']);
 await db.exec('RESET ROLE');expect(await negata()).toBe(false);
 await save({'can_view_customers.2':'deny'});await db.exec('RESET ROLE');expect(await negata()).toBe(true);
 expect(await val("SELECT public.authorization_vendite_negata($1,$2,'can_view_billing',2)",[U,A])).toBe(false);
 expect(await val('SELECT public.authorization_vendite_negata($1,$2,$3,2)',[AUTH_ADMIN,A,'can_view_customers'])).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','public.authorization_vendite_negata(uuid,uuid,text,int)','EXECUTE')")).toBe(false);
}));
it('l’amministratore e il database passano',run(async()=>{await semina();
 await save(Object.fromEntries(DOMINI.map(d=>[`${d}.1`,'deny'])));
 await actor(AUTH_ADMIN);await attese();await db.exec('RESET ROLE');await attese();
}));
