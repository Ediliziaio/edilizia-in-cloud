import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Dominio Subappaltatori: quattro consultazioni, contano solo i «nega».
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const N='can_view_subappaltatori';
const TABELLE={contratti_subappalto:2,subappalto_contratti_carta:2,subappalto_varianti_contratto:2,sal_subappaltatori:3,sal_sub_verbali:4} as const;
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${N}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[`${N}.${id}`,{decision,scope:'company'}])))]);await actor();
};
const visibili=async()=>{const r:Record<string,number>={};for(const t of Object.keys(TABELLE))r[t]=await val(`SELECT count(*)::int FROM public.${t}`) as number;return r;};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290901${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false,can_view_subappaltatori=true WHERE user_id=$1',[U]);
 const tabelle=Object.keys(TABELLE);
 await db.exec(tabelle.map(t=>`CREATE TABLE public.${t}(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,nota text);
  ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.${t} TO authenticated;
  CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id());
  INSERT INTO public.${t}(company_id) VALUES('${A}');`).join('\n'));
 await db.exec(readFileSync('supabase/migrations/20290904120000_action_permissions_subappaltatori.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite non c’è contesto e si vede tutto',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_subappaltatori_read_context()')).toBeNull();
 expect(Object.values(await visibili()).every(n=>n===1)).toBe(true);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({'2':'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('ogni «nega» toglie solo le sue tabelle',run(async()=>{
 await save({'2':'deny'});
 expect(await visibili()).toEqual({contratti_subappalto:0,subappalto_contratti_carta:0,subappalto_varianti_contratto:0,sal_subappaltatori:1,sal_sub_verbali:1});
 await save({'2':'inherit','3':'deny'});
 expect(await visibili()).toEqual({contratti_subappalto:1,subappalto_contratti_carta:1,subappalto_varianti_contratto:1,sal_subappaltatori:0,sal_sub_verbali:1});
 await save({'3':'inherit','4':'deny'});
 expect((await visibili()).sal_sub_verbali).toBe(0);
}));
it('scheda negata: spariscono contratti, SAL e verbali',run(async()=>{
 await save({'1':'deny'});
 expect(Object.values(await visibili()).every(n=>n===0)).toBe(true);
}));
it('un «consenti» non nasconde e non aggiunge niente',run(async()=>{
 await q('UPDATE staff_permissions SET can_view_subappaltatori=false WHERE user_id=$1',[U]);
 await save({'2':'allow','3':'allow'});
 expect(Object.values(await visibili()).every(n=>n===1)).toBe(true);
}));
it('l’amministratore vede sempre; le funzioni restano chiuse ad anon',run(async()=>{
 await save({'1':'deny'});
 await actor(AUTH_ADMIN);expect(Object.values(await visibili()).every(n=>n===1)).toBe(true);
 await db.exec('RESET ROLE');
 expect(await val("SELECT has_function_privilege('anon','public.authorization_subappaltatori_read_allowed(jsonb,uuid,int)','EXECUTE')")).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','private.authorization_subappaltatori_context(uuid,uuid)','EXECUTE')")).toBe(false);
}));
it('le quattro azioni restano spente finché non ci sono le prove complete',run(async()=>{
 expect(await val(`SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE '${N}.%' AND NOT binding_ready`)).toBe(4);
}));
