import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Chat del team, Silvio · assistente interno, Creazione corsi: solo il «nega».
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const DOMINI=['chat_team','silvio_interno','creazione_corsi','can_manage_portal'];
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE split_part(action_id,'.',1) IN(${DOMINI.map(d=>`'${d}'`).join(',')})`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string,args:unknown[]=[A])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[A])=>{await db.exec('SAVEPOINT p');try{await q(sql,args);}finally{await db.exec('ROLLBACK TO p');}};
const SILVIO='00000000-0000-0000-0000-000000000002',ALTRO='00000000-0000-0000-0000-0000000000b2';
const G='00000000-0000-0000-0000-0000000000c1',S='00000000-0000-0000-0000-0000000000c2',N='00000000-0000-0000-0000-0000000000c3';
const C:Record<string,string>={
 avvia:"INSERT INTO public.internal_chat_channels(company_id,name,type,created_by) VALUES($1,'Nuovo','group',$2)",
 scrive:`INSERT INTO public.internal_chat_messages(company_id,channel_id,sender_id,content) VALUES($1,'${G}',$2,'ciao')`,
 allegato:`INSERT INTO public.internal_chat_messages(company_id,channel_id,sender_id,content,attachment_url) VALUES($1,'${G}',$2,'f','x/y.pdf')`,
 rinomina:`UPDATE public.internal_chat_channels SET name='Altro' WHERE id='${G}' AND $1::uuid IS NOT NULL AND $2::uuid IS NOT NULL`,
 aggiunge:`INSERT INTO public.internal_chat_members(company_id,channel_id,user_id) SELECT $1,'${G}','${ALTRO}' WHERE $2::uuid IS NOT NULL`,
 silenzia:`UPDATE public.internal_chat_members SET is_muted=true WHERE channel_id='${G}' AND user_id=$2 AND $1::uuid IS NOT NULL`,
};
const SILVIO_SCRIVE=`INSERT INTO public.internal_chat_messages(company_id,channel_id,sender_id,content) VALUES($1,'${S}',$2,'ciao Silvio')`;
const LETTO=`UPDATE public.internal_chat_members SET last_read_at=now() WHERE channel_id='${G}' AND user_id=$2 AND $1::uuid IS NOT NULL`;
const BUMP=`UPDATE public.internal_chat_channels SET updated_at=now() WHERE id='${G}' AND $1::uuid IS NOT NULL AND $2::uuid IS NOT NULL`;
const attese=async(negate:string[])=>{for(const op of Object.keys(C)){if(negate.includes(op))await negato(C[op],[A,U]);else await passa(C[op],[A,U]);}};
const semina=async()=>{await db.exec('RESET ROLE');
 await q(`INSERT INTO public.internal_chat_channels(id,company_id,name,type,created_by) VALUES('${G}',$1,'Ufficio','group',$2)`,[A,AUTH_ADMIN]);
 await q(`INSERT INTO public.internal_chat_channels(id,company_id,name,type,is_dm,is_system,dm_user_ids,created_by) VALUES('${S}',$1,'silvio-ai','dm',true,true,ARRAY[$2::uuid,'${SILVIO}'::uuid],$2)`,[A,U]);
 await q(`INSERT INTO public.internal_chat_members(company_id,channel_id,user_id) VALUES($1,'${G}',$2),($1,'${S}',$2)`,[A,U]);
 await q(`INSERT INTO public.internal_chat_messages(company_id,channel_id,sender_id,content) VALUES($1,'${G}',$2,'primo')`,[A,AUTH_ADMIN]);
 await q("INSERT INTO public.portal_courses(company_id,id,title,status) VALUES($1,'c1','Sicurezza','bozza')",[A]);
 await actor();};
const CORSO={crea:"INSERT INTO public.portal_courses(company_id,id,title) VALUES($1,'nuovo','Nuovo')",
 modifica:"UPDATE public.portal_courses SET title='Altro' WHERE company_id=$1 AND id='c1'",
 pubblica:"UPDATE public.portal_courses SET status='pubblicato' WHERE company_id=$1 AND id='c1'"};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290901${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 await db.exec(`
  CREATE TABLE public.internal_chat_channels(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,name text,description text,type text,created_by uuid,is_dm boolean DEFAULT false,is_system boolean DEFAULT false,is_private boolean DEFAULT false,dm_user_ids uuid[],updated_at timestamptz DEFAULT now());
  CREATE TABLE public.internal_chat_members(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,channel_id uuid,user_id uuid,role text DEFAULT 'member',last_read_at timestamptz,is_muted boolean DEFAULT false,notification_pref text,is_pinned boolean DEFAULT false,UNIQUE(channel_id,user_id));
  CREATE TABLE public.internal_chat_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,channel_id uuid,sender_id uuid,content text,attachment_url text,reactions jsonb,is_pinned boolean DEFAULT false);
  CREATE TABLE public.portal_courses(id text,company_id uuid,title text,description text DEFAULT '',status text DEFAULT 'bozza',published_at timestamptz,enrolled_count int DEFAULT 0,completion_percent int DEFAULT 0,updated_at timestamptz,UNIQUE(company_id,id));
  CREATE TABLE public.portal_course_modules(id text,company_id uuid,course_id text,title text);
  CREATE TABLE public.portal_course_assets(id text,company_id uuid,course_id text,title text);
  CREATE TABLE public.portal_course_enrollments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,course_id text,user_id uuid,due_at timestamptz,assigned_by uuid,UNIQUE(company_id,course_id,user_id));
  DO $d$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['internal_chat_channels','internal_chat_members','internal_chat_messages','portal_courses','portal_course_modules','portal_course_assets','portal_course_enrollments'] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO authenticated;CREATE POLICY nativa ON public.%I FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id())',t,t,t);
  END LOOP;END $d$;`);
 await db.exec(readFileSync('supabase/migrations/20290904290000_action_permissions_portale.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20290904320000_action_permissions_chat_silvio_corsi.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('le tredici azioni sono conferibili, ambito azienda',run(async()=>{await db.exec('RESET ROLE');
 expect(await val(`SELECT count(*)::int FROM private.authorization_actions WHERE split_part(action_id,'.',1) IN('chat_team','silvio_interno','creazione_corsi') AND grant_check IS NOT NULL AND scope_options=ARRAY['company']`)).toBe(13);
}));
it('senza regole esplicite tutto passa',run(async()=>{await semina();await attese([]);await passa(SILVIO_SCRIVE,[A,U]);
 for(const sql of Object.values(CORSO))await passa(sql);}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({'chat_team.3':'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('chat: ogni azione ferma la sua scrittura, leggere e ritoccare resta libero',run(async()=>{await semina();
 await save({'chat_team.2':'deny'});await attese(['avvia']);
 await save({'chat_team.2':'inherit','chat_team.3':'deny'});await attese(['scrive','allegato']);await negato(BUMP,[A,U]);await passa(LETTO,[A,U]);
 await save({'chat_team.3':'inherit','chat_team.4':'deny'});await attese(['allegato']);
 await save({'chat_team.4':'inherit','chat_team.5':'deny'});await attese(['rinomina','aggiunge']);await passa(BUMP,[A,U]);
 await save({'chat_team.5':'inherit','chat_team.7':'deny'});await attese(['silenzia']);await passa(LETTO,[A,U]);
}));
it('chat: consultare negata ferma tutto, ma non Silvio',run(async()=>{await semina();await save({'chat_team.1':'deny'});
 await attese(Object.keys(C));await passa(SILVIO_SCRIVE,[A,U]);
}));
it('chat: avviare una conversazione propria e metterci i membri è «avviare»',run(async()=>{await semina();await save({'chat_team.5':'deny'});
 await passa(`WITH c AS (INSERT INTO public.internal_chat_channels(id,company_id,name,type,created_by) VALUES('${N}',$1,'Mia','group',$2) RETURNING id) SELECT 1`,[A,U]);
 await db.exec('SAVEPOINT x');
 await q(`INSERT INTO public.internal_chat_channels(id,company_id,name,type,created_by) VALUES('${N}',$1,'Mia','group',$2)`,[A,U]);
 await q(`INSERT INTO public.internal_chat_members(company_id,channel_id,user_id) VALUES($1,'${N}',$2),($1,'${N}','${ALTRO}')`,[A,U]);
 await q(`DELETE FROM public.internal_chat_channels WHERE id='${N}'`);
 await db.exec('ROLLBACK TO x');
}));
it('Silvio: conversare negato ferma i messaggi a Silvio, non la chat; la edge lo chiede alla funzione',run(async()=>{await semina();
 await save({'silvio_interno.2':'deny'});await negato(SILVIO_SCRIVE,[A,U]);await attese([]);
 await db.exec('RESET ROLE');
 expect(await val('SELECT public.authorization_silvio_interno_negata($1,$2,2)',[U,A])).toBe(true);
 expect(await val('SELECT public.authorization_silvio_interno_negata($1,$2,3)',[U,A])).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','public.authorization_silvio_interno_negata(uuid,uuid,int)','EXECUTE')")).toBe(false);
}));
it('Silvio: aprire negato ferma anche le azioni',run(async()=>{await semina();await save({'silvio_interno.1':'deny'});
 await negato(SILVIO_SCRIVE,[A,U]);await db.exec('RESET ROLE');
 expect(await val('SELECT public.authorization_silvio_interno_negata($1,$2,3)',[U,A])).toBe(true);
}));
it('Creazione corsi: creare, modificare, pubblicare valgono da sé',run(async()=>{await semina();
 for(const[n,op]of[[1,'crea'],[2,'modifica'],[3,'pubblica']]as const){
  await save({'creazione_corsi.1':'inherit','creazione_corsi.2':'inherit','creazione_corsi.3':'inherit',[`creazione_corsi.${n}`]:'deny'});
  for(const[k,sql]of Object.entries(CORSO)){if(k===op)await negato(sql);else await passa(sql);}
 }
}));
it('l’amministratore e il database passano',run(async()=>{await semina();await save({'chat_team.1':'deny','silvio_interno.1':'deny','creazione_corsi.1':'deny'});
 await actor(AUTH_ADMIN);await passa(CORSO.crea);await passa(C.rinomina,[A,U]);
 await db.exec('RESET ROLE');await passa(C.scrive,[A,U]);await passa(SILVIO_SCRIVE,[A,U]);
}));
