import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Dominio Sicurezza Cantiere: documenti, fascicolo, verbali, adempimenti, POS e DUVRI.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const D='e0000000-0000-4000-8000-000000000001',F='e0000000-0000-4000-8000-000000000002',POS='e0000000-0000-4000-8000-000000000003',
 DUVRI='e0000000-0000-4000-8000-000000000004',ADE='e0000000-0000-4000-8000-000000000005',VER='e0000000-0000-4000-8000-000000000006';
const AZIONI=['can_view_sicurezza_cantiere.1','can_view_sicurezza_cantiere.2','can_view_sicurezza_cantiere.3','can_view_sicurezza_cantiere.4'];
const TABELLE=['sicurezza_documenti','sicurezza_fascicolo','verbali_sicurezza','adempimenti_sicurezza','pos_documents','duvri_documents'];
// Solo per la prova, dentro la transazione annullata.
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_sicurezza_cantiere.%'");
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const consentite=async()=>{
 await db.exec('RESET ROLE');
 const r:Record<string,boolean>={};
 for(const a of AZIONI)r[a]=await val("SELECT private.authorization_sicurezza_cantiere_allowed(private.authorization_sicurezza_cantiere_context($1,$2),$2,$3)",[U,A,a]) as boolean;
 await actor();return r;
};
const negato=async(sql:string,args:unknown[]=[])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[])=>{const r=await q(sql,args);return r.affectedRows??r.rows.length;};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290901${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false,can_view_sicurezza_cantiere=true WHERE user_id=$1',[U]);
 await db.exec(readFileSync('supabase/migrations/20290904090000_action_permissions_sicurezza_cantiere.sql','utf8'));
 // Tabelle ridotte alle colonne che contano; regola nativa come in produzione.
 await db.exec(`CREATE TABLE public.sicurezza_documenti(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,titolo text,file_path text,data_scadenza date);
  CREATE TABLE public.sicurezza_fascicolo(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,titolo text,stato text,data_scadenza date,termine date,
   applicabile_dal date,applicabile_al date,updated_at timestamptz DEFAULT now());
  CREATE TABLE public.verbali_sicurezza(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,esito text);
  CREATE TABLE public.adempimenti_sicurezza(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,titolo text,scadenza_data date,stato text);
  CREATE TABLE public.pos_documents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,status text);
  CREATE TABLE public.duvri_documents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,status text);
  DO $x$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY[${TABELLE.map(t=>`'${t}'`).join(',')}] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
   EXECUTE format('GRANT ALL ON public.%I TO authenticated',t);
   EXECUTE format('CREATE POLICY nativa ON public.%I FOR ALL TO authenticated USING(public.has_permission_for_company(auth.uid(),''can_view_sicurezza_cantiere'',company_id)) WITH CHECK(public.has_permission_for_company(auth.uid(),''can_view_sicurezza_cantiere'',company_id))',t);
  END LOOP; END $x$;
  INSERT INTO public.sicurezza_documenti(id,company_id,titolo) VALUES('${D}','${A}','DURC'),(gen_random_uuid(),'${B}','Altro');
  INSERT INTO public.sicurezza_fascicolo(id,company_id,titolo,stato) VALUES('${F}','${A}','Idoneità','mancante');
  INSERT INTO public.verbali_sicurezza(id,company_id,esito) VALUES('${VER}','${A}','ok');
  INSERT INTO public.adempimenti_sicurezza(id,company_id,titolo) VALUES('${ADE}','${A}','Notifica');
  INSERT INTO public.pos_documents(id,company_id,status) VALUES('${POS}','${A}','bozza');
  INSERT INTO public.duvri_documents(id,company_id,status) VALUES('${DUVRI}','${A}','bozza');`);
 await db.exec(readFileSync('supabase/migrations/20290904091000_action_permissions_sicurezza_cantiere_guards.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite non c’è contesto: decide solo il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_sicurezza_cantiere_read_context()')).toBeNull();
 expect(Object.values(await consentite()).every(Boolean)).toBe(true);
 expect(await passa("UPDATE public.sicurezza_documenti SET titolo='X',data_scadenza=current_date WHERE id=$1",[D])).toBe(1);
 expect(await passa("UPDATE public.pos_documents SET status='emesso' WHERE id=$1",[POS])).toBe(1);
 expect(await passa("INSERT INTO public.adempimenti_sicurezza(company_id,titolo)VALUES($1,'Nuovo')",[A])).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({'can_view_sicurezza_cantiere.2':'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('un «consenti» non supera il nativo',run(async()=>{
 await q('UPDATE staff_permissions SET can_view_sicurezza_cantiere=false WHERE user_id=$1',[U]);
 await save({'can_view_sicurezza_cantiere.1':'allow','can_view_sicurezza_cantiere.4':'allow'});
 const r=await consentite();
 expect([r['can_view_sicurezza_cantiere.1'],r['can_view_sicurezza_cantiere.4']]).toEqual([false,false]);
}));
it('consultazione negata: nessuna scrittura passa, nemmeno quella consentita',run(async()=>{
 await save({'can_view_sicurezza_cantiere.1':'deny','can_view_sicurezza_cantiere.4':'allow'});
 expect(Object.values(await consentite()).some(Boolean)).toBe(false);
}));
it('caricare negato: documenti, fascicolo e verbali fermi; scadenze e POS no',run(async()=>{
 await save({'can_view_sicurezza_cantiere.2':'deny'});
 await negato("INSERT INTO public.sicurezza_documenti(company_id,titolo)VALUES($1,'Nuovo')",[A]);
 await negato("UPDATE public.sicurezza_documenti SET file_path='x.pdf' WHERE id=$1",[D]);
 await negato("DELETE FROM public.sicurezza_documenti WHERE id=$1",[D]);
 await negato("UPDATE public.sicurezza_fascicolo SET stato='verificato' WHERE id=$1",[F]);
 await negato("INSERT INTO public.verbali_sicurezza(company_id,esito)VALUES($1,'ok')",[A]);
 expect(await passa("UPDATE public.sicurezza_documenti SET data_scadenza=current_date WHERE id=$1",[D])).toBe(1);
 expect(await passa("UPDATE public.sicurezza_fascicolo SET termine=current_date,applicabile_al=current_date WHERE id=$1",[F])).toBe(1);
 expect(await passa("UPDATE public.adempimenti_sicurezza SET stato='fatto' WHERE id=$1",[ADE])).toBe(1);
 expect(await passa("UPDATE public.pos_documents SET status='emesso' WHERE id=$1",[POS])).toBe(1);
}));
it('scadenze negate: date di scadenza e adempimenti fermi; il resto del documento no',run(async()=>{
 await save({'can_view_sicurezza_cantiere.3':'deny'});
 await negato("UPDATE public.sicurezza_documenti SET data_scadenza=current_date WHERE id=$1",[D]);
 await negato("UPDATE public.sicurezza_fascicolo SET data_scadenza=current_date WHERE id=$1",[F]);
 await negato("UPDATE public.sicurezza_documenti SET titolo='X',data_scadenza=current_date WHERE id=$1",[D]);
 await negato("INSERT INTO public.adempimenti_sicurezza(company_id,titolo)VALUES($1,'Nuovo')",[A]);
 await negato("UPDATE public.adempimenti_sicurezza SET scadenza_data=current_date WHERE id=$1",[ADE]);
 expect(await passa("UPDATE public.sicurezza_documenti SET titolo='DURC 2027' WHERE id=$1",[D])).toBe(1);
 expect(await passa("UPDATE public.sicurezza_fascicolo SET stato='verificato' WHERE id=$1",[F])).toBe(1);
}));
it('POS/PSC negato: POS e DUVRI fermi, i documenti no',run(async()=>{
 await save({'can_view_sicurezza_cantiere.4':'deny'});
 await negato("UPDATE public.pos_documents SET status='emesso' WHERE id=$1",[POS]);
 await negato("INSERT INTO public.pos_documents(company_id,status)VALUES($1,'bozza')",[A]);
 await negato("DELETE FROM public.duvri_documents WHERE id=$1",[DUVRI]);
 expect(await passa("INSERT INTO public.sicurezza_documenti(company_id,titolo)VALUES($1,'Nuovo')",[A])).toBe(1);
}));
it('consultare negato: le sei tabelle si svuotano; l’amministratore vede tutto',run(async()=>{
 await save({'can_view_sicurezza_cantiere.1':'deny'});
 for(const t of TABELLE)expect(await val(`SELECT count(*)::int FROM public.${t}`)).toBe(0);
 await actor(AUTH_ADMIN);
 for(const t of TABELLE)expect(await val(`SELECT count(*)::int FROM public.${t} WHERE company_id=$1`,[A])).toBeGreaterThan(0);
}));
it('azione estranea o nulla: sempre no; funzioni chiuse al browser tranne contesto e lettura',run(async()=>{
 await db.exec('RESET ROLE');
 expect(await val("SELECT private.authorization_sicurezza_cantiere_allowed(NULL,$1,'can_view_tickets.1')",[A])).toBe(false);
 expect(await val("SELECT private.authorization_sicurezza_cantiere_allowed(NULL,$1,NULL)",[A])).toBe(false);
 expect(await val("SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE 'can_view_sicurezza_cantiere.%' AND NOT binding_ready")).toBe(4);
 for(const f of['private.authorization_sicurezza_cantiere_allowed(jsonb,uuid,text)','private.authorization_sicurezza_cantiere_context(uuid,uuid)','private.authorization_sicurezza_cantiere_assert(uuid,text)'])
  expect(await val("SELECT has_function_privilege('authenticated',$1,'EXECUTE')",[f])).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','public.authorization_sicurezza_cantiere_read_context()','EXECUTE')")).toBe(true);
 expect(await val("SELECT has_function_privilege('anon','public.authorization_sicurezza_cantiere_read_allowed(jsonb,uuid)','EXECUTE')")).toBe(false);
}));
