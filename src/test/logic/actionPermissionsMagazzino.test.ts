import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Base del dominio Magazzino: idoneità, contesto, decisione. Nessun aggancio.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const AZIONI=['can_view_warehouse.1','can_view_warehouse.2','can_view_warehouse.3','can_view_warehouse.4','can_view_warehouse.5','can_view_warehouse.6'];
// Solo per la prova, dentro la transazione annullata: in produzione l'aggancio arriva dopo i comandi.
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_warehouse.%'");
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const consentite=async()=>{
 await db.exec('RESET ROLE');
 const r:Record<string,boolean>={};
 for(const a of AZIONI)r[a]=await val("SELECT private.authorization_magazzino_allowed(private.authorization_magazzino_context($1,$2),$2,$3)",[U,A,a]) as boolean;
 return r;
};
beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290911${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false,can_view_warehouse=true,can_edit_warehouse=true WHERE user_id=$1',[U]);
 await db.exec(readFileSync('supabase/migrations/20290914040000_action_permissions_magazzino.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite non c’è contesto: decide solo il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_magazzino_read_context()')).toBeNull();
 expect(Object.values(await consentite()).every(Boolean)).toBe(true);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({'can_view_warehouse.2':'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('una regola esplicita restringe la singola azione e non tocca i flag nativi',run(async()=>{
 await save({'can_view_warehouse.4':'deny','can_view_warehouse.2':'allow'});
 expect(await consentite()).toMatchObject({'can_view_warehouse.1':true,'can_view_warehouse.2':true,'can_view_warehouse.3':true,'can_view_warehouse.4':false});
 expect(await val('SELECT can_edit_warehouse FROM staff_permissions WHERE user_id=$1',[U])).toBe(true);
}));
it('consultazione negata: nessuna scrittura passa, nemmeno quella consentita',run(async()=>{
 await save({'can_view_warehouse.1':'deny','can_view_warehouse.2':'allow'});
 expect(Object.values(await consentite()).some(Boolean)).toBe(false);
}));
it('un «consenti» non supera il nativo: senza can_edit_warehouse il carico resta chiuso',run(async()=>{
 await q('UPDATE staff_permissions SET can_edit_warehouse=false WHERE user_id=$1',[U]);
 await save({'can_view_warehouse.2':'allow','can_view_warehouse.1':'allow'});
 const r=await consentite();
 expect(r['can_view_warehouse.1']).toBe(true);
 expect(r['can_view_warehouse.2']).toBe(false);
}));
it('sola lettura: le scritture non sono idonee, la consultazione sì; altra azienda mai',run(async()=>{
 await db.exec('RESET ROLE');
 await q('UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2',[U,A]);
 expect(await val("SELECT private.authorization_magazzino_read_eligible($1,$2,'company')",[A,U])).toBe(true);
 expect(await val("SELECT private.authorization_magazzino_eligible($1,$2,'company')",[A,U])).toBe(false);
 expect(await val("SELECT private.authorization_magazzino_read_eligible($1,$2,'company')",[B,U])).toBe(false);
 expect(await val("SELECT private.authorization_magazzino_read_eligible($1,$2,'user')",[A,U])).toBe(false);
}));
it('azione estranea o nulla: sempre no; funzioni chiuse al browser tranne il contesto',run(async()=>{
 await db.exec('RESET ROLE');
 expect(await val("SELECT private.authorization_magazzino_allowed(NULL,$1,'can_validate_bom.1')",[A])).toBe(false);
 expect(await val("SELECT private.authorization_magazzino_allowed(NULL,$1,NULL)",[A])).toBe(false);
 expect(await val("SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE 'can_view_warehouse.%' AND NOT binding_ready")).toBe(6);
 for(const f of['private.authorization_magazzino_allowed(jsonb,uuid,text)','private.authorization_magazzino_context(uuid,uuid)','private.authorization_magazzino_eligible(uuid,uuid,text)'])
  expect(await val("SELECT has_function_privilege('authenticated',$1,'EXECUTE')",[f])).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','public.authorization_magazzino_read_context()','EXECUTE')")).toBe(true);
 expect(await val("SELECT has_function_privilege('anon','public.authorization_magazzino_read_context()','EXECUTE')")).toBe(false);
}));
