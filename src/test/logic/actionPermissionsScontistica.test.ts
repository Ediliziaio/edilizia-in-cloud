import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Scontistica e approvazione sconti: contano solo i «nega».
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='can_view_settings_scontistica',P='can_approve_discounts';
const FASCIA='d1000000-0000-4000-8000-000000000001',VEND='d1000000-0000-4000-8000-000000000002',APPR='d1000000-0000-4000-8000-000000000003';
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${S}.%' OR action_id LIKE '${P}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string,args:unknown[]=[])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[])=>{const r=await q(sql,args);return r.affectedRows??r.rows.length;};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290901${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 const tab=(t:string,cols:string)=>`CREATE TABLE public.${t}(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,${cols});
  ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.${t} TO authenticated;
  CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id());`;
 await db.exec(tab('discount_rules','name text,salesperson_id uuid,sconto_max_pct numeric')+tab('quote_approvals','requested_by uuid,sconto_richiesto_pct numeric,decision text,decided_at timestamptz')
  +`INSERT INTO public.discount_rules(id,company_id,name,sconto_max_pct) VALUES('${FASCIA}','${A}','Fascia base',5);
  INSERT INTO public.discount_rules(id,company_id,name,salesperson_id,sconto_max_pct) VALUES('${VEND}','${A}','Limite Rossi','${U}',8);
  INSERT INTO public.quote_approvals(id,company_id,sconto_richiesto_pct) VALUES('${APPR}','${A}',12);`);
 await db.exec(readFileSync('supabase/migrations/20290904180000_action_permissions_scontistica.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite decide il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_scontistica_has_rules()')).toBe(false);
 expect(await passa("UPDATE public.discount_rules SET sconto_max_pct=6")).toBe(2);
 expect(await passa("UPDATE public.quote_approvals SET decision='approvata' WHERE id=$1",[APPR])).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({[`${S}.2`]:'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('fasce negate: le fasce sono ferme, i limiti dei venditori no',run(async()=>{
 await save({[`${S}.2`]:'deny'});
 await negato("UPDATE public.discount_rules SET sconto_max_pct=6 WHERE id=$1",[FASCIA]);
 await negato("INSERT INTO public.discount_rules(company_id,name)VALUES($1,'Nuova')",[A]);
 await negato("UPDATE public.discount_rules SET salesperson_id=NULL WHERE id=$1",[VEND]);
 expect(await passa("UPDATE public.discount_rules SET sconto_max_pct=9 WHERE id=$1",[VEND])).toBe(1);
}));
it('limiti dei venditori negati: le regole personali sono ferme, anche crearle da una fascia',run(async()=>{
 await save({[`${S}.3`]:'deny'});
 await negato("UPDATE public.discount_rules SET sconto_max_pct=9 WHERE id=$1",[VEND]);
 await negato("UPDATE public.discount_rules SET salesperson_id=$2 WHERE id=$1",[FASCIA,U]);
 await negato("DELETE FROM public.discount_rules WHERE id=$1",[VEND]);
 expect(await passa("UPDATE public.discount_rules SET sconto_max_pct=6 WHERE id=$1",[FASCIA])).toBe(1);
}));
it('consultare negata: niente regole e nessuna scrittura; l’amministratore vede',run(async()=>{
 await save({[`${S}.1`]:'deny'});
 expect(await val('SELECT count(*)::int FROM public.discount_rules')).toBe(0);
 await negato("INSERT INTO public.discount_rules(company_id,name)VALUES($1,'Nuova')",[A]);
 await actor(AUTH_ADMIN);expect(await val('SELECT count(*)::int FROM public.discount_rules')).toBe(2);
}));
it('approvare negato: niente decisione né cancellazione; chiedere resta',run(async()=>{
 await save({[`${P}.1`]:'deny'});
 await negato("UPDATE public.quote_approvals SET decision='approvata' WHERE id=$1",[APPR]);
 await negato("DELETE FROM public.quote_approvals WHERE id=$1",[APPR]);
 expect(await passa("INSERT INTO public.quote_approvals(company_id,sconto_richiesto_pct)VALUES($1,15)",[A])).toBe(1);
 expect(await passa("UPDATE public.discount_rules SET sconto_max_pct=6 WHERE id=$1",[FASCIA])).toBe(1);
}));
it('un «consenti» non aggiunge e non toglie',run(async()=>{
 await save({[`${S}.2`]:'allow',[`${P}.1`]:'allow'});
 expect(await passa("UPDATE public.discount_rules SET sconto_max_pct=6")).toBe(2);
 expect(await passa("UPDATE public.quote_approvals SET decision='approvata' WHERE id=$1",[APPR])).toBe(1);
}));
it('funzioni chiuse ad anon; azioni spente',run(async()=>{
 await db.exec('RESET ROLE');
 for(const f of['public.authorization_scontistica_read_allowed(uuid)','public.authorization_scontistica_has_rules()'])
  expect(await val("SELECT has_function_privilege('anon',$1,'EXECUTE')",[f])).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','private.authorization_approva_sconti_policy(uuid,uuid)','EXECUTE')")).toBe(false);
 expect(await val(`SELECT count(*)::int FROM private.authorization_actions WHERE (action_id LIKE '${S}.%' OR action_id LIKE '${P}.%') AND NOT binding_ready`)).toBe(5);
}));
