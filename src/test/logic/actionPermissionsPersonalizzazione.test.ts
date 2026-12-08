import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Personalizzazione: sei «nega», ognuno per la sua tabella.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='can_view_settings_customization',P=S;
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${S}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string,args:unknown[]=[])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[])=>{const r=await q(sql,args);return r.affectedRows??r.rows.length;};
const TAB=['marketing_tags','marketing_custom_fields','lead_forms','sequenze'];

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290809${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 for(const t of TAB)await db.exec(`CREATE TABLE public.${t}(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,name text);
  ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.${t} TO authenticated;
  CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id());
  INSERT INTO public.${t}(company_id,name) VALUES('${A}','uno');`);
 await db.exec(readFileSync('supabase/migrations/20290816240000_action_permissions_personalizzazione.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite decide il nativo',run(async()=>{
 await actor();for(const t of TAB)expect(await passa(`UPDATE public.${t} SET name='x'`)).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({[`${S}.1`]:'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it.each(TAB.map((t,i)=>[i+1,t] as const))('il «nega» .%i ferma solo %s',(n,tab)=>run(async()=>{
 await save({[`${S}.${n}`]:'deny'});
 for(const t of TAB){
  if(t===tab){
   await negato(`UPDATE public.${t} SET name='x'`);
   await negato(`INSERT INTO public.${t}(company_id,name)VALUES($1,'due')`,[A]);
   await negato(`DELETE FROM public.${t}`);
  }else expect(await passa(`UPDATE public.${t} SET name='x'`)).toBe(1);
  // Le letture non cambiano.
  expect((await q(`SELECT 1 FROM public.${t}`)).rows.length).toBe(1);
 }
})());
it('calendari e AI negati non toccano le tabelle; l’amministratore resta',run(async()=>{
 await save({[`${S}.5`]:'deny',[`${S}.6`]:'deny'});
 for(const t of TAB)expect(await passa(`UPDATE public.${t} SET name='x'`)).toBe(1);
 await save({[`${S}.1`]:'deny'});
 await actor(AUTH_ADMIN);expect(await passa("UPDATE public.marketing_tags SET name='y'")).toBe(1);
}));
