import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Profilo azienda: i «nega» sulle colonne di companies scritte dal browser.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='can_view_settings_profile',P=S;
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${S}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string)=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,[A])).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string)=>{const r=await q(sql,[A]);return r.affectedRows??r.rows.length;};
const SET:{[n:number]:string}={2:"business_name='Nuova'",3:"brand_primary_color='#000'",4:"vat_number='IT1'",5:'customer_portal_enabled=true'};
const upd=(n:number)=>`UPDATE public.companies SET ${SET[n]} WHERE id=$1`;

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290901${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 await db.exec(`ALTER TABLE public.companies ADD COLUMN business_name text,ADD COLUMN brand_primary_color text,ADD COLUMN logo_url text,
  ADD COLUMN vat_number text,ADD COLUMN customer_portal_enabled boolean DEFAULT false,ADD COLUMN sal_auto_enabled boolean DEFAULT false;
  ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;GRANT SELECT,UPDATE ON public.companies TO authenticated;
  DROP POLICY IF EXISTS nativa ON public.companies;
  CREATE POLICY nativa ON public.companies FOR ALL TO authenticated USING(id=public.get_my_company_id()) WITH CHECK(id=public.get_my_company_id());`);
 await db.exec(readFileSync('supabase/migrations/20290904250000_action_permissions_profilo.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite decide il nativo',run(async()=>{
 await actor();for(const n of[2,3,4,5])expect(await passa(upd(n))).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({[`${S}.2`]:'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it.each([2,3,4,5])('il «nega» .%i ferma solo le sue colonne',n=>run(async()=>{
 await save({[`${S}.${n}`]:'deny'});
 for(const m of[2,3,4,5]){if(m===n)await negato(upd(m));else expect(await passa(upd(m))).toBe(1);}
 expect(await passa('UPDATE public.companies SET sal_auto_enabled=true WHERE id=$1')).toBe(1);
})());
it('il logo è branding',run(async()=>{
 await save({[`${S}.3`]:'deny'});await negato("UPDATE public.companies SET logo_url='x' WHERE id=$1");
}));
it('consultare negata ferma il profilo, non le altre impostazioni né la lettura',run(async()=>{
 await save({[`${S}.1`]:'deny'});
 for(const n of[2,3,4,5])await negato(upd(n));
 expect(await passa('UPDATE public.companies SET sal_auto_enabled=true WHERE id=$1')).toBe(1);
 expect((await q('SELECT 1 FROM public.companies WHERE id=$1',[A])).rows.length).toBe(1);
}));
it('le funzioni del database e l’amministratore passano',run(async()=>{
 await save({[`${S}.1`]:'deny'});
 await actor(AUTH_ADMIN);expect(await passa(upd(2))).toBe(1);
 await db.exec('RESET ROLE');expect(await passa(upd(4))).toBe(1);
}));
