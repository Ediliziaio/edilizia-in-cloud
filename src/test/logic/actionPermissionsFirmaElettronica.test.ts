import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';
import {firmaRifiutata} from '../../../supabase/functions/_shared/authorizationFirma';

// Dominio Firma elettronica: controllo per le edge function e letture.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const N='can_view_firma_elettronica';
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${N}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[`${N}.${id}`,{decision,scope:'company'}])))]);
 await db.exec('RESET ROLE');
};
const check=async()=>{await db.exec('RESET ROLE');const r:boolean[]=[];for(const a of[1,2,3,4,5])r.push(await val('SELECT public.authorization_firma_action_check($1,$2,$3)',[A,U,a]) as boolean);return r;};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290911${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false,can_view_firma_elettronica=false WHERE user_id=$1',[U]);
 await db.exec(readFileSync('supabase/migrations/20290914110000_action_permissions_firma_elettronica.sql','utf8'));
 await db.exec(`CREATE TABLE public.signature_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,status text);
  CREATE TABLE public.fea_audit_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,evento text);
  ALTER TABLE public.signature_requests ENABLE ROW LEVEL SECURITY;ALTER TABLE public.fea_audit_log ENABLE ROW LEVEL SECURITY;
  GRANT SELECT ON public.signature_requests,public.fea_audit_log TO authenticated;
  CREATE POLICY staff ON public.signature_requests FOR SELECT TO authenticated USING(company_id=public.get_my_company_id());
  CREATE POLICY staff ON public.fea_audit_log FOR SELECT TO authenticated USING(company_id=public.get_my_company_id());
  INSERT INTO public.signature_requests(company_id,status) VALUES('${A}','pending');
  INSERT INTO public.fea_audit_log(company_id,evento) VALUES('${A}','link_inviato');`);
 await db.exec(readFileSync('supabase/migrations/20290914111000_action_permissions_firma_elettronica_guards.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite le edge function decidono da sole: tutto consentito',run(async()=>{
 expect(await check()).toEqual([true,true,true,true,true]);
 await actor();expect(await val('SELECT count(*)::int FROM public.signature_requests')).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({'3':'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('ogni azione si nega da sola; senza l’area FEA un «consenti» non toglie niente',run(async()=>{
 await save({'3':'deny','5':'deny','4':'allow','2':'allow'});
 expect(await check()).toEqual([true,true,false,true,false]);
}));
it('consultare negato: niente pratiche né registro, e nessuna azione',run(async()=>{
 await save({'1':'deny'});
 expect(await check()).toEqual([false,false,false,false,false]);
 await actor();
 expect(await val('SELECT count(*)::int FROM public.signature_requests')).toBe(0);
 expect(await val('SELECT count(*)::int FROM public.fea_audit_log')).toBe(0);
}));
it('consultare consentito senza l’area: le firme restano visibili come oggi',run(async()=>{
 await save({'1':'allow'});
 await actor();expect(await val('SELECT count(*)::int FROM public.signature_requests')).toBe(1);
}));
it('sola lettura: inviare non si conferisce, e un «nega» resta un no',run(async()=>{
 await q('UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1',[U]);
 await db.exec('SAVEPOINT s');
 await expect(save({'3':'allow'})).rejects.toThrow();
 await db.exec('ROLLBACK TO s');
 await save({'3':'deny'});
 expect((await check())[2]).toBe(false);
}));
it('valori fuori posto: sempre no; il controllo è solo del service role',run(async()=>{
 await db.exec('RESET ROLE');
 for(const a of[0,6,null])expect(await val('SELECT public.authorization_firma_action_check($1,$2,$3)',[A,U,a])).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','public.authorization_firma_action_check(uuid,uuid,int)','EXECUTE')")).toBe(false);
 expect(await val("SELECT has_function_privilege('service_role','public.authorization_firma_action_check(uuid,uuid,int)','EXECUTE')")).toBe(true);
 expect(await val(`SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE '${N}.%' AND NOT binding_ready`)).toBe(5);
}));
it('il modulo delle edge function: via libera, 403 col motivo, 503 se il controllo non risponde',async()=>{
 const db=(data:unknown,error:unknown=null)=>({rpc:async()=>({data,error})});
 expect(await firmaRifiutata(db(true),A,U,[2,3],{})).toBeNull();
 const no=await firmaRifiutata(db(false),A,U,[3],{});
 expect(no?.status).toBe(403);expect((await no!.json()).error).toMatch(/inviare/);
 expect((await firmaRifiutata(db(null,{message:'x'}),A,U,[2],{}))?.status).toBe(503);
 expect((await firmaRifiutata({rpc:()=>{throw new Error('rete');}},A,U,[4],{}))?.status).toBe(503);
});
it('le quattro edge function chiamano il controllo dopo quello dell’azienda',()=>{
 for(const[f,azioni]of[['send-quote-signature','[2, 3]'],['fea-richiedi-firma','[2, 3]'],['generate-signature-token','[2]'],['fea-pdf-firmato','[4]']] as const){
  const s=readFileSync(`supabase/functions/${f}/index.ts`,'utf8');
  const i=s.indexOf(`firmaRifiutata(`),j=s.indexOf('requireCompanyAccess(supabaseAdmin');
  expect(i).toBeGreaterThan(j);expect(s).toContain(azioni);
 }
 expect(readFileSync('supabase/functions/send-quote-signature/index.ts','utf8')).toMatch(/if \(aperte\?\.length\)[\s\S]{0,120}\[5\]/);
});
