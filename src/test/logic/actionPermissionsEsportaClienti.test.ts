import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Esporta clienti: un «nega» per ciò che esce.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='can_export_clients',P=S;
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${S}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const esporta=(oggetto:string)=>q("SELECT public.registra_esportazione_crm($1,$2)",[A,oggetto]);
const negato=async(oggetto:string)=>{await db.exec('SAVEPOINT n');try{await expect(esporta(oggetto)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(oggetto:string)=>{await esporta(oggetto);return true;};
const TUTTI=['clienti','contatti','contatti_sms','destinatari_campagna','lead_migliori','opportunita','opportunita_ferme','preventivi','archivio_azienda'];

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290911${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 // Il registro e la funzione che ci scrive, ridotti all'osso: la vera ricontrolla anche il permesso nativo.
 await db.exec(`CREATE TABLE public.user_audit_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,actor_id uuid,action text,details jsonb);
  CREATE FUNCTION public.registra_esportazione_crm(p_company_id uuid,p_oggetto text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $f$
  DECLARE _id uuid;BEGIN
   INSERT INTO public.user_audit_log(company_id,actor_id,action,details)
   VALUES(p_company_id,private.authorization_request_actor(),'crm_exported',jsonb_build_object('oggetto',p_oggetto)) RETURNING id INTO _id;RETURN _id;END$f$;
  GRANT EXECUTE ON FUNCTION public.registra_esportazione_crm(uuid,text) TO authenticated;`);
 await db.exec(readFileSync('supabase/migrations/20290914220000_action_permissions_esporta_clienti.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite ogni esportazione passa',run(async()=>{
 await actor();for(const o of TUTTI)expect(await passa(o)).toBe(true);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({[`${S}.1`]:'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it.each([
 [1,['clienti']],
 [2,['contatti','contatti_sms','destinatari_campagna','lead_migliori']],
 [3,['opportunita','opportunita_ferme']],
 [4,['preventivi']],
])('il «nega» .%i ferma solo i suoi file',(n,suoi)=>run(async()=>{
 await save({[`${S}.${n}`]:'deny'});
 for(const o of TUTTI){if(suoi.includes(o))await negato(o);else expect(await passa(o)).toBe(true);}
 // Il file rifiutato non lascia righe nel registro.
 await db.exec('RESET ROLE');
 expect(Number(await val("SELECT count(*) FROM public.user_audit_log WHERE details->>'oggetto'=ANY($1)",[suoi]))).toBe(0);
})());
it('l’amministratore non è toccato dai «nega»',run(async()=>{
 await save({[`${S}.1`]:'deny',[`${S}.2`]:'deny'});
 await actor(AUTH_ADMIN);expect(await passa('clienti')).toBe(true);expect(await passa('contatti')).toBe(true);
}));
it('le altre righe del registro non passano dal controllo',run(async()=>{
 await save({[`${S}.1`]:'deny'});
 await db.exec('RESET ROLE');
 await q("INSERT INTO public.user_audit_log(company_id,actor_id,action,details) VALUES($1,$2,'login','{\"oggetto\":\"clienti\"}')",[A,U]);
}));
