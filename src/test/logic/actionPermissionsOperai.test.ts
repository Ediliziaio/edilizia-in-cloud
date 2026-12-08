import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';
import {conConsultazioniNegate,dipendentiCosti,operaiImpiegoVisibile} from '@/lib/authorization/consultazioniAccess';
import {mapDbRowToPermissions} from '@/hooks/usePermissions';

// Operai → «Gestire dati operativi del lavoratore» (.3) e consultazione (.1) che lo trascina.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='can_view_operai',E2='can_view_employees';
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE split_part(action_id,'.',1) IN('${S}','${E2}')`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string,args:unknown[]=[A])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[A])=>{await q(sql,args);};
const OP:Record<string,string>={
 salva:"SELECT public.manodopera_salva_operaio($1,NULL,'{\"nome\":\"Mario\",\"cognome\":\"Rossi\"}'::jsonb)",
 componente:"INSERT INTO public.squadre_componenti(company_id,squadra_id,hr_profilo_id) VALUES($1,'00000000-0000-0000-0000-0000000000a1',gen_random_uuid())",
 togli:"DELETE FROM public.squadre_componenti WHERE company_id=$1",
 squadra:"UPDATE public.external_teams SET name='Squadra B' WHERE company_id=$1 AND kind='interna'",
 nuovaSquadra:"INSERT INTO public.external_teams(company_id,name,kind) VALUES($1,'Nuova','interna')",
};
const DITTA="UPDATE public.external_teams SET name='Ditta B' WHERE company_id=$1 AND kind='esterna'";
const tutte=Object.keys(OP);
const attese=async(negate:string[])=>{for(const op of tutte){if(negate.includes(op))await negato(OP[op]);else await passa(OP[op]);}};
const semina=async()=>{await db.exec('RESET ROLE');
 await q("INSERT INTO public.external_teams(id,company_id,name,kind) VALUES('00000000-0000-0000-0000-0000000000a1',$1,'Squadra A','interna'),(gen_random_uuid(),$1,'Ditta','esterna')",[A]);
 await q("INSERT INTO public.squadre_componenti(company_id,squadra_id,hr_profilo_id) VALUES($1,'00000000-0000-0000-0000-0000000000a1',gen_random_uuid())",[A]);
 await actor();};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290901${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 await db.exec(`
  CREATE TABLE public.external_teams(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,name text,kind text);
  CREATE TABLE public.squadre_componenti(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,squadra_id uuid,hr_profilo_id uuid);
  DO $d$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['external_teams','squadre_componenti'] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO authenticated;CREATE POLICY nativa ON public.%I FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id())',t,t,t);
  END LOOP;END $d$;
  CREATE FUNCTION public.manodopera_salva_operaio(p_company_id uuid,p_profilo_id uuid,p_dati jsonb) RETURNS uuid
   LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public AS $f$
  DECLARE v uuid;BEGIN
   v:=gen_random_uuid();RETURN v;
  END $f$;
  REVOKE ALL ON FUNCTION public.manodopera_salva_operaio(uuid,uuid,jsonb) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.manodopera_salva_operaio(uuid,uuid,jsonb) TO authenticated;`);
 await db.exec(readFileSync('supabase/migrations/20290904310000_action_permissions_operai_dipendenti.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('le sei azioni sono conferibili, ambito azienda',run(async()=>{await db.exec('RESET ROLE');
 expect(await val(`SELECT count(*)::int FROM private.authorization_actions WHERE split_part(action_id,'.',1) IN('${S}','${E2}') AND grant_check IS NOT NULL AND scope_options=ARRAY['company']`)).toBe(6);
}));
it('senza regole esplicite decide il nativo',run(async()=>{await semina();await attese([]);}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({[`${S}.3`]:'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('gestire negata: niente operai nuovi, componenti né squadre interne',run(async()=>{await semina();await save({[`${S}.3`]:'deny'});
 await attese(tutte);
 await passa(DITTA);
 await negato("DELETE FROM public.external_teams WHERE company_id=$1 AND kind='interna'");
 await negato("UPDATE public.external_teams SET kind='interna' WHERE company_id=$1 AND kind='esterna'");
 await passa("DELETE FROM public.external_teams WHERE company_id=$1 AND kind='esterna'");
}));
it('consultare la rubrica negata trascina la gestione',run(async()=>{await semina();await save({[`${S}.1`]:'deny'});await attese(tutte);}));
it('impiego nei cantieri e schede dipendenti negati non toccano le scritture',run(async()=>{await semina();
 await save({[`${S}.2`]:'deny',[`${E2}.1`]:'deny',[`${E2}.2`]:'deny',[`${E2}.3`]:'deny'});await attese([]);
}));
it('l’originale sta in private e non lo chiama nessuno da fuori',run(async()=>{
 await actor();await negato("SELECT private.manodopera_salva_operaio_base($1,NULL,'{}'::jsonb)");
 await db.exec('RESET ROLE');
 expect(await val("SELECT prosecdef FROM pg_proc WHERE oid='public.manodopera_salva_operaio(uuid,uuid,jsonb)'::regprocedure")).toBe(true);
 expect(await val("SELECT has_function_privilege('anon','public.manodopera_salva_operaio(uuid,uuid,jsonb)','EXECUTE')")).toBe(false);
}));
it('l’amministratore e il database passano',run(async()=>{await semina();await save({[`${S}.3`]:'deny'});
 await actor(AUTH_ADMIN);await attese([]);
 await db.exec('RESET ROLE');await passa(OP.togli);
}));

// Interfaccia: le consultazioni le spegne usePermissions.
const policy=(rules:Record<string,'allow'|'deny'>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[k,{decision:d,scope:'company' as const}]))});
const pieni=(rules:Record<string,'allow'|'deny'>={})=>({...mapDbRowToPermissions({permessi_dettagliati:true,can_view_operai:true,can_edit_operai:true,can_view_employees:true,can_view_costs:true}),actionPolicy:policy(rules)});
it('interfaccia: rubrica negata spegne Operai e la modifica; gestire negata solo la modifica',()=>{
 let p=conConsultazioniNegate(pieni({[`${S}.1`]:'deny'}));expect([p.canViewOperai,p.canEditOperai,p.canViewEmployees]).toEqual([false,false,true]);
 p=conConsultazioniNegate(pieni({[`${S}.3`]:'deny'}));expect([p.canViewOperai,p.canEditOperai]).toEqual([true,false]);
 p=conConsultazioniNegate(pieni({[`${E2}.1`]:'deny'}));expect([p.canViewEmployees,p.canViewOperai]).toEqual([false,true]);
 const admin={...pieni({[`${S}.1`]:'deny'}),isAdmin:true};expect(conConsultazioniNegate(admin)).toBe(admin);
});
it('interfaccia: impiego nei cantieri, tariffe e retribuzioni si negano una per una',()=>{
 expect(operaiImpiegoVisibile(pieni())).toBe(true);
 expect(operaiImpiegoVisibile(pieni({[`${S}.2`]:'deny'}))).toBe(false);
 expect(operaiImpiegoVisibile(pieni({[`${S}.1`]:'deny'}))).toBe(false);
 expect(dipendentiCosti(pieni())).toBe(true);
 const t=pieni({[`${E2}.2`]:'deny'});expect([dipendentiCosti(t,'tariffe'),dipendentiCosti(t,'retribuzione'),dipendentiCosti(t)]).toEqual([false,true,false]);
 const r=pieni({[`${E2}.3`]:'deny'});expect([dipendentiCosti(r,'tariffe'),dipendentiCosti(r,'retribuzione')]).toEqual([true,false]);
 expect(dipendentiCosti(pieni({[`${E2}.1`]:'deny'}),'tariffe')).toBe(false);
 // il «nega» non accende chi non aveva la scheda dipendente
 expect(dipendentiCosti({...mapDbRowToPermissions({permessi_dettagliati:true}),actionPolicy:policy({})},'tariffe')).toBe(false);
});
