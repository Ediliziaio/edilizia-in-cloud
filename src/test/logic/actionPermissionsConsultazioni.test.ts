import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Cruscotti e consultazioni: le 21 azioni (più le 17 economiche e di formazione, 20290914340000)
// si conferiscono; il «nega» lo applica usePermissions.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='can_view_margins',P=S;
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${S}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
import {CONSULTAZIONI,consultazioneNegata,conConsultazioniNegate} from '@/lib/authorization/consultazioniAccess';
import {mapDbRowToPermissions} from '@/hooks/usePermissions';

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290911${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 await db.exec(readFileSync('supabase/migrations/20290914300000_action_permissions_consultazioni.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20290914340000_action_permissions_consultazioni_economiche.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({[`${S}.1`]:'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
// Operai e dipendenti si rendono conferibili in 20290914310000: lì il loro test.
it.each(Object.values(CONSULTAZIONI).filter(d=>!['can_view_operai','can_view_employees','can_view_team_tasks','can_view_sopralluoghi','can_view_calendar','can_view_marketing_appointments','can_view_automazioni','can_view_marketing_ai_agent',
 // provate in actionPermissionsImpostazioniPersone (20290914350000)
 'can_view_settings_integrations','can_view_persone',
 // provate in actionPermissionsScadenzarioTesoreria (20290914360000)
 'can_view_scadenzario','can_view_tesoreria',
 // provate in actionPermissionsVendite (20290914370000)
 'can_view_customers','can_view_preventivi','can_view_marketing_opportunities','can_view_marketing_activities'].includes(d)))('%s.1 si nega e si salva nel profilo',dominio=>run(async()=>{
 await db.exec('RESET ROLE');await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${dominio}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify({[`${dominio}.1`]:{decision:'deny',scope:'company'}})]);
 await db.exec('RESET ROLE');
 expect(await val("SELECT action_permissions->'actions'->$2->>'decision' FROM staff_permissions WHERE user_id=$1",[U,`${dominio}.1`])).toBe('deny');
})());

const policy=(rules:Record<string,'allow'|'deny'>)=>({version:1 as const,actions:Object.fromEntries(Object.entries(rules).map(([k,d])=>[k,{decision:d,scope:'company' as const}]))});
const tutti=()=>({...mapDbRowToPermissions({permessi_dettagliati:true,can_view_dashboard:true,can_view_margins:true,can_view_bank_balances:true,can_view_users:true})});
it('il «nega» su .1 spegne il permesso nativo, solo quello',()=>{
 const p=conConsultazioniNegate({...tutti(),actionPolicy:policy({'can_view_margins.1':'deny'})});
 expect(p.canViewMargins).toBe(false);expect(p.canViewDashboard).toBe(true);expect(p.canViewBankBalances).toBe(true);
});
it('senza regole, con «consenti» o da amministratore niente cambia',()=>{
 const base=tutti();expect(conConsultazioniNegate(base)).toBe(base);
 const consentito={...tutti(),actionPolicy:policy({'can_view_margins.1':'allow'})};expect(conConsultazioniNegate(consentito)).toBe(consentito);
 expect(conConsultazioniNegate({...tutti(),isAdmin:true,actionPolicy:policy({'can_view_margins.1':'deny'})}).canViewMargins).toBe(true);
});
it('il «nega» non accende chi non aveva il permesso, e .1 negata nega anche .2',()=>{
 const p=conConsultazioniNegate({...mapDbRowToPermissions({permessi_dettagliati:true}),actionPolicy:policy({'can_view_users.1':'deny'})});
 expect(p.canViewUsers).toBe(false);
 expect(consultazioneNegata({isAdmin:false,isLoading:false,actionPolicy:policy({'can_view_bank_balances.1':'deny'})},'can_view_bank_balances.2')).toBe(true);
 expect(consultazioneNegata({isAdmin:false,isLoading:false,actionPolicy:policy({'can_view_bank_balances.2':'deny'})},'can_view_bank_balances.1')).toBe(false);
 // Id a tre livelli (trasversale.6.3): la consultazione è trasversale.6.1, non trasversale.1.
 expect(consultazioneNegata({isAdmin:false,isLoading:false,actionPolicy:policy({'trasversale.6.1':'deny'})},'trasversale.6.3')).toBe(true);
 expect(consultazioneNegata({isAdmin:false,isLoading:false,actionPolicy:policy({'trasversale.1.1':'deny'})},'trasversale.6.3')).toBe(false);
 expect(consultazioneNegata({isAdmin:false,isLoading:false,actionPolicy:policy({'trasversale.9.1':'deny'})},'trasversale.6.3')).toBe(false);
});
it('consultazioni economiche e formazione: 17 azioni conferibili solo in azienda, non delegabili',run(async()=>{
 await db.exec('RESET ROLE');
 const r=(await q("SELECT count(*)::int n,bool_and(scope_options=ARRAY['company']) azienda,bool_or(delegable) delega FROM private.authorization_actions WHERE split_part(action_id,'.',1)=ANY($1)",[['can_view_cruscotto','can_view_controllo_gestione','can_view_costs','can_view_financial_reports','can_view_forecast','can_view_formazione']])).rows[0];
 expect(r).toEqual({n:17,azienda:true,delega:false});
}));
it('il «nega» su cruscotto, costi, report, previsione e formazione spegne ognuno il suo permesso',()=>{
 const base={...mapDbRowToPermissions({permessi_dettagliati:true,can_view_cruscotto:true,can_view_costs:true,can_view_financial_reports:true,can_view_forecast:true,can_view_bank_balances:true,can_view_formazione:true}),canViewControlloGestione:true};
 const p=conConsultazioniNegate({...base,actionPolicy:policy({'can_view_costs.1':'deny','can_view_formazione.1':'deny'})});
 expect([p.canViewCosts,p.canViewFormazione]).toEqual([false,false]);
 expect([p.canViewCruscotto,p.canViewFinancialReports,p.canViewForecast,p.canViewControlloGestione]).toEqual([true,true,true,true]);
 const g=conConsultazioniNegate({...base,actionPolicy:policy({'can_view_controllo_gestione.1':'deny'})});
 expect([g.canViewControlloGestione,g.canViewCruscotto]).toEqual([false,true]);
});
