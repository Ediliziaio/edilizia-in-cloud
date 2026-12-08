import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Dominio Documenti mensili dei subappaltatori.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const PIENO='f0000000-0000-4000-8000-000000000001',VUOTO='f0000000-0000-4000-8000-000000000002';
const N='can_view_subappaltatori_amministrazione';
const AZIONI=[1,2,3,4,5].map(i=>`${N}.${i}`);
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${N}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[`${N}.${id}`,{decision,scope:'company'}])))]);await actor();
};
const consentite=async()=>{
 await db.exec('RESET ROLE');const r:Record<string,boolean>={};
 for(const a of AZIONI)r[a.slice(-1)]=await val("SELECT private.authorization_sub_mensili_allowed(private.authorization_sub_mensili_context($1,$2),$2,$3)",[U,A,a]) as boolean;
 await actor();return r;
};
const negato=async(sql:string,args:unknown[]=[])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[])=>{const r=await q(sql,args);return r.affectedRows??r.rows.length;};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290809${v}_action_permissions_${name}.sql`,'utf8'));
 await q(`UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false,${N}=true WHERE user_id=$1`,[U]);
 await db.exec(readFileSync('supabase/migrations/20290904100000_action_permissions_subappaltatori_mensili.sql','utf8'));
 await db.exec(`CREATE TABLE public.subappaltatori_documenti_mensili(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,tipo text,stato text DEFAULT 'mancante',
   termine date,note text,file_path text,file_name text,verificato_da uuid,verificato_il timestamptz,updated_at timestamptz DEFAULT now());
  CREATE TABLE public.subappaltatori_mensili_eventi(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,documento_id uuid,dopo jsonb);
  ALTER TABLE public.subappaltatori_documenti_mensili ENABLE ROW LEVEL SECURITY;ALTER TABLE public.subappaltatori_mensili_eventi ENABLE ROW LEVEL SECURITY;
  GRANT ALL ON public.subappaltatori_documenti_mensili,public.subappaltatori_mensili_eventi TO authenticated;
  CREATE POLICY nativa ON public.subappaltatori_documenti_mensili FOR ALL TO authenticated
   USING(public.has_permission_for_company(auth.uid(),'${N}',company_id)) WITH CHECK(public.has_permission_for_company(auth.uid(),'${N}',company_id));
  CREATE POLICY nativa ON public.subappaltatori_mensili_eventi FOR SELECT TO authenticated USING(public.has_permission_for_company(auth.uid(),'${N}',company_id));
  INSERT INTO public.subappaltatori_documenti_mensili(id,company_id,tipo,file_path) VALUES('${PIENO}','${A}','durc','a/durc.pdf'),('${VUOTO}','${A}','uniemens',NULL);
  INSERT INTO public.subappaltatori_mensili_eventi(company_id,documento_id,dopo) VALUES('${A}','${PIENO}','{}');`);
 await db.exec(readFileSync('supabase/migrations/20290904101000_action_permissions_subappaltatori_mensili_guards.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite decide solo il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_sub_mensili_read_context()')).toBeNull();
 expect(Object.values(await consentite()).every(Boolean)).toBe(true);
 expect(await passa("UPDATE public.subappaltatori_documenti_mensili SET stato='verificato',file_path='b.pdf',note='x' WHERE id=$1",[PIENO])).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({'2':'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('un «consenti» non supera il nativo',run(async()=>{
 await q(`UPDATE staff_permissions SET ${N}=false WHERE user_id=$1`,[U]);
 await save({'1':'allow','3':'allow'});
 const r=await consentite();expect([r['1'],r['3']]).toEqual([false,false]);
}));
it('caricare negato: nuova riga, primo file e note fermi; verifica e sostituzione no',run(async()=>{
 await save({'2':'deny'});
 await negato("UPDATE public.subappaltatori_documenti_mensili SET stato='ricevuto' WHERE id=$1",[PIENO]);
 await negato("INSERT INTO public.subappaltatori_documenti_mensili(company_id,tipo)VALUES($1,'durc')",[A]);
 await negato("UPDATE public.subappaltatori_documenti_mensili SET file_path='u.pdf' WHERE id=$1",[VUOTO]);
 await negato("UPDATE public.subappaltatori_documenti_mensili SET note='x' WHERE id=$1",[PIENO]);
 expect(await passa("UPDATE public.subappaltatori_documenti_mensili SET stato='verificato',verificato_il=now() WHERE id=$1",[PIENO])).toBe(1);
 expect(await passa("UPDATE public.subappaltatori_documenti_mensili SET file_path='nuovo.pdf',file_name='nuovo.pdf' WHERE id=$1",[PIENO])).toBe(1);
}));
it('verificare negato: «verificato» e verifica fermi; ricevuto e note no',run(async()=>{
 await save({'3':'deny'});
 await negato("UPDATE public.subappaltatori_documenti_mensili SET stato='verificato' WHERE id=$1",[PIENO]);
 await negato("UPDATE public.subappaltatori_documenti_mensili SET verificato_da=$2 WHERE id=$1",[PIENO,U]);
 expect(await passa("UPDATE public.subappaltatori_documenti_mensili SET note='ok' WHERE id=$1",[PIENO])).toBe(1);
 expect(await passa("UPDATE public.subappaltatori_documenti_mensili SET file_path='p.pdf',stato='ricevuto' WHERE id=$1",[VUOTO])).toBe(1);
 await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub','',true)");await q("UPDATE public.subappaltatori_documenti_mensili SET stato='verificato' WHERE id=$1",[PIENO]);await actor();
 await negato("UPDATE public.subappaltatori_documenti_mensili SET stato='ricevuto' WHERE id=$1",[PIENO]);
}));
it('sostituire negato: il file già caricato resta; il primo file si carica',run(async()=>{
 await save({'4':'deny'});
 await negato("UPDATE public.subappaltatori_documenti_mensili SET file_path='altro.pdf' WHERE id=$1",[PIENO]);
 await negato("DELETE FROM public.subappaltatori_documenti_mensili WHERE id=$1",[PIENO]);
 expect(await passa("UPDATE public.subappaltatori_documenti_mensili SET file_path='primo.pdf' WHERE id=$1",[VUOTO])).toBe(1);
}));
it('consultare negato: documenti ed eventi nascosti, nessuna scrittura; l’amministratore vede',run(async()=>{
 await save({'1':'deny','2':'allow'});
 expect(Object.values(await consentite()).some(Boolean)).toBe(false);
 expect(await val('SELECT count(*)::int FROM public.subappaltatori_documenti_mensili')).toBe(0);
 expect(await val('SELECT count(*)::int FROM public.subappaltatori_mensili_eventi')).toBe(0);
 await actor(AUTH_ADMIN);
 expect(await val('SELECT count(*)::int FROM public.subappaltatori_documenti_mensili')).toBe(2);
}));
it('stato degli adempimenti negato: i documenti si vedono, lo storico no',run(async()=>{
 await save({'5':'deny'});
 expect(await val('SELECT count(*)::int FROM public.subappaltatori_documenti_mensili')).toBe(2);
 expect(await val('SELECT count(*)::int FROM public.subappaltatori_mensili_eventi')).toBe(0);
}));
it('azione estranea o nulla: sempre no; funzioni chiuse al browser tranne contesto e lettura',run(async()=>{
 await db.exec('RESET ROLE');
 expect(await val("SELECT private.authorization_sub_mensili_allowed(NULL,$1,'can_view_tickets.1')",[A])).toBe(false);
 expect(await val(`SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE '${N}.%' AND NOT binding_ready`)).toBe(5);
 for(const f of['private.authorization_sub_mensili_allowed(jsonb,uuid,text)','private.authorization_sub_mensili_context(uuid,uuid)','private.authorization_sub_mensili_assert(uuid,text)'])
  expect(await val("SELECT has_function_privilege('authenticated',$1,'EXECUTE')",[f])).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','public.authorization_sub_mensili_read_context()','EXECUTE')")).toBe(true);
 expect(await val("SELECT has_function_privilege('anon','public.authorization_sub_mensili_read_allowed(jsonb,uuid,boolean)','EXECUTE')")).toBe(false);
}));
