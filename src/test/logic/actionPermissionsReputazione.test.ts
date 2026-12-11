import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Dominio Reputazione: contano solo i «nega».
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const N='can_view_reputazione',R='c1000000-0000-4000-8000-000000000001';
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${N}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[`${N}.${id}`,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string,args:unknown[]=[])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[])=>{const r=await q(sql,args);return r.affectedRows??r.rows.length;};
const TAB=['reputation_reviews','reputation_campaigns','reputation_automation_settings','reputation_public_links','reputation_events'];

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290911${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 const tab=(t:string,cols:string)=>`CREATE TABLE public.${t}(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,${cols},updated_at timestamptz DEFAULT now());
  ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.${t} TO authenticated;
  CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id());`;
 await db.exec(tab('reputation_reviews',"author text,status text DEFAULT 'da_rispondere',body text,ai_reply text,replied_at timestamptz")
  +tab('reputation_campaigns','name text')+tab('reputation_automation_settings','enabled boolean')+tab('reputation_public_links','public_slug text')+tab('reputation_events','title text')
  +`INSERT INTO public.reputation_reviews(id,company_id,author,body) VALUES('${R}','${A}','Mario','Ottimo lavoro');
  INSERT INTO public.reputation_campaigns(company_id,name) VALUES('${A}','Fine lavori');
  INSERT INTO public.reputation_automation_settings(company_id,enabled) VALUES('${A}',true);
  INSERT INTO public.reputation_public_links(company_id,public_slug) VALUES('${A}','impresa');
  INSERT INTO public.reputation_events(company_id,title) VALUES('${A}','Creata');`);
 await db.exec(readFileSync('supabase/migrations/20290914170000_action_permissions_reputazione.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite decide il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_reputazione_has_rules()')).toBe(false);
 expect(await passa("UPDATE public.reputation_reviews SET ai_reply='Grazie' WHERE id=$1",[R])).toBe(1);
 expect(await passa("UPDATE public.reputation_reviews SET status='risposta',replied_at=now() WHERE id=$1",[R])).toBe(1);
 expect(await passa("UPDATE public.reputation_campaigns SET name='x'")).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({'2':'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('preparare negato: la bozza è ferma, pubblicare resta',run(async()=>{
 await save({'2':'deny'});
 await negato("UPDATE public.reputation_reviews SET ai_reply='Grazie' WHERE id=$1",[R]);
 await negato("UPDATE public.reputation_reviews SET status='risposta',ai_reply='Grazie' WHERE id=$1",[R]);
 await negato("INSERT INTO public.reputation_reviews(company_id,author)VALUES($1,'x')",[A]);
 expect(await passa("UPDATE public.reputation_reviews SET status='risposta',replied_at=now() WHERE id=$1",[R])).toBe(1);
}));
it('pubblicare negato: stato «risposta» e data ferme, la bozza resta',run(async()=>{
 await save({'3':'deny'});
 await negato("UPDATE public.reputation_reviews SET status='risposta',replied_at=now() WHERE id=$1",[R]);
 await negato("UPDATE public.reputation_reviews SET status='pubblicata' WHERE id=$1",[R]);
 await negato("UPDATE public.reputation_reviews SET replied_at=now() WHERE id=$1",[R]);
 expect(await passa("UPDATE public.reputation_reviews SET ai_reply='Grazie' WHERE id=$1",[R])).toBe(1);
}));
it('gestire richieste negato: campagne, automazione e link fermi',run(async()=>{
 await save({'4':'deny'});
 await negato("UPDATE public.reputation_campaigns SET name='x'");
 await negato("INSERT INTO public.reputation_campaigns(company_id,name)VALUES($1,'x')",[A]);
 await negato("UPDATE public.reputation_automation_settings SET enabled=false");
 await negato("UPDATE public.reputation_public_links SET public_slug='altro'");
 expect(await passa("INSERT INTO public.reputation_events(company_id,title)VALUES($1,'x')",[A])).toBe(1);
 expect(await passa("UPDATE public.reputation_reviews SET ai_reply='Grazie' WHERE id=$1",[R])).toBe(1);
}));
it('consultare negato: niente reputazione e nessuna scrittura; l’amministratore vede',run(async()=>{
 await save({'1':'deny'});
 for(const t of TAB)expect(await val(`SELECT count(*)::int FROM public.${t}`)).toBe(0);
 await negato("INSERT INTO public.reputation_events(company_id,title)VALUES($1,'x')",[A]);
 await negato("INSERT INTO public.reputation_reviews(company_id,author)VALUES($1,'x')",[A]);
 // Le righe nascoste non si toccano: l'aggiornamento non trova niente.
 expect(await passa("UPDATE public.reputation_reviews SET ai_reply='Grazie' WHERE id=$1",[R])).toBe(0);
 await actor(AUTH_ADMIN);for(const t of TAB)expect(await val(`SELECT count(*)::int FROM public.${t}`)).toBe(1);
}));
it('un «consenti» non aggiunge e non toglie',run(async()=>{
 await save({'3':'allow','4':'allow'});
 expect(await passa("UPDATE public.reputation_campaigns SET name='x'")).toBe(1);
 expect(await val('SELECT count(*)::int FROM public.reputation_reviews')).toBe(1);
}));
it('funzioni chiuse ad anon; azioni spente',run(async()=>{
 await db.exec('RESET ROLE');
 for(const f of['public.authorization_reputazione_read_allowed(uuid)','public.authorization_reputazione_has_rules()'])
  expect(await val("SELECT has_function_privilege('anon',$1,'EXECUTE')",[f])).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','private.authorization_reputazione_policy(uuid,uuid)','EXECUTE')")).toBe(false);
 expect(await val(`SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE '${N}.%' AND NOT binding_ready`)).toBe(4);
}));
