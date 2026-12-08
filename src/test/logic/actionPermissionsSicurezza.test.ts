import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Sicurezza e privacy: tre «nega» per la edge function, uno sul registro.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='can_view_settings_security',P=S;
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${S}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negate=async(utente=U)=>{await db.exec('RESET ROLE');const r:boolean[]=[];for(const n of[1,2,3,4])r.push(await val('SELECT public.authorization_sicurezza_negata($1,$2,$3)',[utente,A,n]) as boolean);return r;};
const archivio=()=>q("SELECT public.registra_esportazione_crm($1,'archivio_azienda')",[A]);

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290809${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 await db.exec(`CREATE TABLE public.user_audit_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,actor_id uuid,action text,details jsonb);
  CREATE FUNCTION public.registra_esportazione_crm(p_company_id uuid,p_oggetto text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $f$
  DECLARE _id uuid;BEGIN
   INSERT INTO public.user_audit_log(company_id,actor_id,action,details)
   VALUES(p_company_id,private.authorization_request_actor(),'crm_exported',jsonb_build_object('oggetto',p_oggetto)) RETURNING id INTO _id;RETURN _id;END$f$;
  GRANT EXECUTE ON FUNCTION public.registra_esportazione_crm(uuid,text) TO authenticated;`);
 await db.exec(readFileSync('supabase/migrations/20290904260000_action_permissions_sicurezza.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite niente è negato',run(async()=>{
 expect(await negate()).toEqual([false,false,false,false]);
 await actor();await archivio();
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({[`${S}.2`]:'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('consensi negati: solo .2',run(async()=>{
 await save({[`${S}.2`]:'deny'});expect(await negate()).toEqual([false,true,false,false]);
}));
it('consultare negata ferma anche consensi ed esportazione personale, non l’archivio',run(async()=>{
 await save({[`${S}.1`]:'deny'});expect(await negate()).toEqual([true,true,true,false]);
 await actor();await archivio();
}));
it('archivio negato: il registro rifiuta l’archivio, non le altre esportazioni',run(async()=>{
 await save({[`${S}.4`]:'deny'});
 await db.exec('SAVEPOINT n');await expect(archivio()).rejects.toMatchObject({code:'42501'});await db.exec('ROLLBACK TO n');
 await q("SELECT public.registra_esportazione_crm($1,'contatti')",[A]);
}));
it('l’amministratore e un’azienda mancante non sono negati; authenticated non chiama la funzione',run(async()=>{
 await save({[`${S}.1`]:'deny'});
 expect(await negate(AUTH_ADMIN)).toEqual([false,false,false,false]);
 expect(await val('SELECT public.authorization_sicurezza_negata($1,NULL,1)',[U])).toBe(false);
 await actor();await db.exec('SAVEPOINT n');
 await expect(q('SELECT public.authorization_sicurezza_negata($1,$2,1)',[U,A])).rejects.toMatchObject({code:'42501'});
 await db.exec('ROLLBACK TO n');
}));
