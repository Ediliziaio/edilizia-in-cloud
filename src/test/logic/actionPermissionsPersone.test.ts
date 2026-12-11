import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Impostazioni → Persone: contano solo i «nega».
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='can_view_settings_people',P=S;
const T='e4000000-0000-4000-8000-000000000001';
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${S}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string,args:unknown[]=[])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[])=>{const r=await q(sql,args);return r.affectedRows??r.rows.length;};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290911${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 // La regola nativa qui lascia scrivere tutta l'azienda: si prova solo lo strato dei «nega».
 const tab=(t:string,cols:string)=>`CREATE TABLE public.${t}(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,${cols});
  ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.${t} TO authenticated;
  CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id());`;
 await db.exec(tab('teams','name text,round_robin_index int DEFAULT 0,updated_at timestamptz')+tab('team_members','team_id uuid,user_id uuid')
  +tab('user_notification_preferences','user_id uuid,appointment_new_email boolean DEFAULT true')
  +`INSERT INTO public.teams(id,company_id,name) VALUES('${T}','${A}','Vendite');
  INSERT INTO public.team_members(company_id,team_id,user_id) VALUES('${A}','${T}','${U}');
  INSERT INTO public.user_notification_preferences(company_id,user_id) VALUES('${A}','${U}'),('${A}','${AUTH_ADMIN}');`);
 await db.exec(readFileSync('supabase/migrations/20290914230000_action_permissions_persone.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite decide il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_persone_has_rules()')).toBe(false);
 expect(await passa("UPDATE public.teams SET name='x'")).toBe(1);
 expect(await passa("UPDATE public.user_notification_preferences SET appointment_new_email=false")).toBe(2);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({[`${S}.2`]:'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('gestire team negato: squadre e membri fermi, il turno dei lead no',run(async()=>{
 await save({[`${S}.2`]:'deny'});
 await negato("UPDATE public.teams SET name='x'");
 await negato("INSERT INTO public.teams(company_id,name)VALUES($1,'Nuova')",[A]);
 await negato("DELETE FROM public.team_members");
 await negato("INSERT INTO public.team_members(company_id,team_id,user_id)VALUES($1,$2,$3)",[A,T,AUTH_ADMIN]);
 expect(await passa("UPDATE public.teams SET round_robin_index=round_robin_index+1,updated_at=now()")).toBe(1);
 expect(await passa("UPDATE public.user_notification_preferences SET appointment_new_email=false WHERE user_id<>$1",[U])).toBe(1);
}));
it('notifiche dei colleghi negate: le altrui ferme, le proprie no',run(async()=>{
 await save({[`${S}.3`]:'deny'});
 await negato("UPDATE public.user_notification_preferences SET appointment_new_email=false WHERE user_id=$1",[AUTH_ADMIN]);
 await negato("INSERT INTO public.user_notification_preferences(company_id,user_id)VALUES($1,gen_random_uuid())",[A]);
 expect(await passa("UPDATE public.user_notification_preferences SET appointment_new_email=false WHERE user_id=$1",[U])).toBe(1);
 expect(await passa("UPDATE public.teams SET name='x'")).toBe(1);
}));
it('consultare negata: si vedono solo le proprie preferenze, e niente gestione',run(async()=>{
 await save({[`${S}.1`]:'deny'});
 expect((await q('SELECT user_id FROM public.user_notification_preferences')).rows).toEqual([{user_id:U}]);
 expect((await q('SELECT 1 FROM public.teams')).rows.length).toBe(1);
 await negato("UPDATE public.teams SET name='x'");
 expect(await passa("UPDATE public.user_notification_preferences SET appointment_new_email=false WHERE user_id=$1",[U])).toBe(1);
}));
it('l’amministratore non è toccato',run(async()=>{
 await save({[`${S}.1`]:'deny',[`${S}.2`]:'deny',[`${S}.3`]:'deny'});
 await actor(AUTH_ADMIN);
 expect(await passa("UPDATE public.teams SET name='y'")).toBe(1);
 expect((await q('SELECT 1 FROM public.user_notification_preferences')).rows.length).toBe(2);
}));
