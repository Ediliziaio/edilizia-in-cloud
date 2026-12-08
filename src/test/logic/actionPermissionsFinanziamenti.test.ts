import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Finanziamenti: contano solo i «nega».
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='can_view_settings_finanziamenti',P=S;
const F='e1000000-0000-4000-8000-000000000001';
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
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290809${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 const tab=(t:string,cols:string,azienda=true)=>`CREATE TABLE public.${t}(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),${azienda?'company_id uuid,':''}${cols});
  ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.${t} TO authenticated;
  CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(${azienda?'company_id=public.get_my_company_id()':'true'}) WITH CHECK(${azienda?'company_id=public.get_my_company_id()':'true'});`;
  await db.exec(tab('eic_finanziarie','nome text')+tab('eic_tabelle_finanziamento','finanziaria_id uuid,tan_base numeric')+tab('eic_tabelle_finanziamento_righe','tabella_id uuid,tan numeric')+tab('eic_tabelle_noleggio','contenuto text')
  +`INSERT INTO public.eic_finanziarie(id,company_id,nome) VALUES('${F}','${A}','Banca');
  INSERT INTO public.eic_tabelle_finanziamento(company_id,finanziaria_id,tan_base) VALUES('${A}','${F}',5);
  INSERT INTO public.eic_tabelle_finanziamento_righe(company_id,tan) VALUES('${A}',5);
  INSERT INTO public.eic_tabelle_noleggio(company_id,contenuto) VALUES('${A}','x');`);
 await db.exec(readFileSync('supabase/migrations/20290816190000_action_permissions_finanziamenti.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});
const T=['eic_finanziarie','eic_tabelle_finanziamento','eic_tabelle_finanziamento_righe','eic_tabelle_noleggio'];

it('senza regole esplicite decide il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_finanziamenti_has_rules()')).toBe(false);
 expect(await passa("UPDATE public.eic_finanziarie SET nome='x'")).toBe(1);
 expect(await passa("UPDATE public.eic_tabelle_finanziamento SET tan_base=6")).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({[`${S}.2`]:'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('finanziarie negate: anagrafica ferma, tassi e piani no',run(async()=>{
 await save({[`${S}.2`]:'deny'});
 await negato("UPDATE public.eic_finanziarie SET nome='x'");
 await negato("INSERT INTO public.eic_finanziarie(company_id,nome)VALUES($1,'Nuova')",[A]);
 await negato("DELETE FROM public.eic_finanziarie");
 expect(await passa("UPDATE public.eic_tabelle_finanziamento SET tan_base=6")).toBe(1);
 expect(await passa("UPDATE public.eic_tabelle_noleggio SET contenuto='y'")).toBe(1);
}));
it('tassi e piani negati: tabelle, righe e noleggio fermi; finanziarie no',run(async()=>{
 await save({[`${S}.3`]:'deny'});
 await negato("UPDATE public.eic_tabelle_finanziamento SET tan_base=6");
 await negato("INSERT INTO public.eic_tabelle_finanziamento_righe(company_id,tan)VALUES($1,4)",[A]);
 await negato("UPDATE public.eic_tabelle_noleggio SET contenuto='y'");
 expect(await passa("UPDATE public.eic_finanziarie SET nome='x'")).toBe(1);
}));
it('consultare negata: niente finanziamenti e nessuna scrittura; l’amministratore vede',run(async()=>{
 await save({[`${S}.1`]:'deny'});
 for(const t of T)expect(await val(`SELECT count(*)::int FROM public.${t}`)).toBe(0);
 await negato("INSERT INTO public.eic_finanziarie(company_id,nome)VALUES($1,'Nuova')",[A]);
 await actor(AUTH_ADMIN);for(const t of T)expect(await val(`SELECT count(*)::int FROM public.${t}`)).toBe(1);
}));
it('un «consenti» non aggiunge e non toglie',run(async()=>{
 await save({[`${S}.2`]:'allow',[`${S}.3`]:'allow'});
 expect(await passa("UPDATE public.eic_finanziarie SET nome='x'")).toBe(1);
}));
it('funzioni chiuse ad anon; azioni spente',run(async()=>{
 await db.exec('RESET ROLE');
 for(const f of['public.authorization_finanziamenti_read_allowed(uuid)','public.authorization_finanziamenti_has_rules()'])
  expect(await val("SELECT has_function_privilege('anon',$1,'EXECUTE')",[f])).toBe(false);
 expect(await val(`SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE '${S}.%' AND NOT binding_ready`)).toBe(3);
}));
