import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Kit e pacchetti: contano solo i «nega».
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='can_view_settings_bundle',P=S;
const K='e2000000-0000-4000-8000-000000000001',V='e2000000-0000-4000-8000-000000000002',VUOTO='e2000000-0000-4000-8000-000000000003';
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
 const tab=(t:string,cols:string,azienda=true)=>`CREATE TABLE public.${t}(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),${azienda?'company_id uuid,':''}${cols});
  ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.${t} TO authenticated;
  CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(${azienda?'company_id=public.get_my_company_id()':'true'}) WITH CHECK(${azienda?'company_id=public.get_my_company_id()':'true'});`;
  await db.exec(tab('bundle_prodotti','nome text,attivo boolean DEFAULT true')+tab('bundle_voci','bundle_id uuid,quantita numeric',false)
  +`INSERT INTO public.bundle_prodotti(id,company_id,nome) VALUES('${K}','${A}','Kit bagno'),('${VUOTO}','${A}','Kit vuoto');
  INSERT INTO public.bundle_voci(id,bundle_id,quantita) VALUES('${V}','${K}',1);`);
 await db.exec(readFileSync('supabase/migrations/20290904200000_action_permissions_kit.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});
// Il salvataggio del kit: le voci nuove, poi via le vecchie, nella stessa richiesta.
const salvaVoci=async(kit:string)=>{await q("INSERT INTO public.bundle_voci(bundle_id,quantita)VALUES($1,2),($1,3)",[kit]);await q("DELETE FROM public.bundle_voci WHERE bundle_id=$1 AND quantita=1",[kit]);};

it('senza regole esplicite decide il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_kit_has_rules()')).toBe(false);
 await salvaVoci(K);expect(await val('SELECT count(*)::int FROM public.bundle_voci WHERE bundle_id=$1',[K])).toBe(2);
 expect(await passa("UPDATE public.bundle_prodotti SET attivo=false WHERE id=$1",[K])).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({[`${S}.2`]:'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('creare negato: nuovo kit e prima composizione fermi; cambiare un kit esistente no',run(async()=>{
 await save({[`${S}.2`]:'deny'});
 await negato("INSERT INTO public.bundle_prodotti(company_id,nome)VALUES($1,'Nuovo')",[A]);
 await negato("INSERT INTO public.bundle_voci(bundle_id,quantita)VALUES($1,1)",[VUOTO]);
 await salvaVoci(K);
 expect(await passa("UPDATE public.bundle_prodotti SET nome='Kit bagno 2' WHERE id=$1",[K])).toBe(1);
}));
it('modificare negato: nome e voci di un kit esistente fermi; comporre un kit vuoto e archiviare no',run(async()=>{
 await save({[`${S}.3`]:'deny'});
 await negato("UPDATE public.bundle_prodotti SET nome='x' WHERE id=$1",[K]);
 await db.exec('SAVEPOINT s');await expect(salvaVoci(K)).rejects.toMatchObject({code:'42501'});await db.exec('ROLLBACK TO s');
 await negato("UPDATE public.bundle_voci SET quantita=5 WHERE id=$1",[V]);
 await salvaVoci(VUOTO);
 expect(await passa("UPDATE public.bundle_prodotti SET attivo=false WHERE id=$1",[K])).toBe(1);
}));
it('archiviare negato: attivo e cancellazione fermi',run(async()=>{
 await save({[`${S}.4`]:'deny'});
 await negato("UPDATE public.bundle_prodotti SET attivo=false WHERE id=$1",[K]);
 await negato("DELETE FROM public.bundle_prodotti WHERE id=$1",[K]);
 expect(await passa("UPDATE public.bundle_prodotti SET nome='x' WHERE id=$1",[K])).toBe(1);
}));
it('consultare negata: niente kit né voci e nessuna scrittura; l’amministratore vede',run(async()=>{
 await save({[`${S}.1`]:'deny'});
 expect(await val('SELECT count(*)::int FROM public.bundle_prodotti')).toBe(0);
 expect(await val('SELECT count(*)::int FROM public.bundle_voci')).toBe(0);
 await negato("INSERT INTO public.bundle_prodotti(company_id,nome)VALUES($1,'Nuovo')",[A]);
 await actor(AUTH_ADMIN);expect(await val('SELECT count(*)::int FROM public.bundle_voci')).toBe(1);
}));
it('un «consenti» non aggiunge e non toglie',run(async()=>{
 await save({[`${S}.3`]:'allow'});
 await salvaVoci(K);expect(await val('SELECT count(*)::int FROM public.bundle_prodotti')).toBe(2);
}));
it('funzioni chiuse ad anon; azioni spente',run(async()=>{
 await db.exec('RESET ROLE');
 for(const f of['public.authorization_kit_read_allowed(uuid)','public.authorization_kit_voce_read_allowed(uuid)','public.authorization_kit_has_rules()'])
  expect(await val("SELECT has_function_privilege('anon',$1,'EXECUTE')",[f])).toBe(false);
 expect(await val(`SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE '${S}.%' AND NOT binding_ready`)).toBe(4);
}));
