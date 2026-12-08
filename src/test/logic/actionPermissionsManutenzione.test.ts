import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Dominio Manutenzione: piani ed esecuzioni. Base e agganci.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const P='d0000000-0000-4000-8000-000000000001',P2='d0000000-0000-4000-8000-000000000002';
const AZIONI=['can_view_manutenzione.1','can_view_manutenzione.2','can_view_manutenzione.3','can_view_manutenzione.4','can_view_manutenzione.5'];
// Solo per la prova, dentro la transazione annullata.
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_manutenzione.%'");
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const consentite=async()=>{
 await db.exec('RESET ROLE');
 const r:Record<string,boolean>={};
 for(const a of AZIONI)r[a]=await val("SELECT private.authorization_manutenzione_allowed(private.authorization_manutenzione_context($1,$2),$2,$3)",[U,A,a]) as boolean;
 return r;
};
const negato=async(sql:string,args:unknown[]=[])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[])=>{const r=await q(sql,args);return r.affectedRows??r.rows.length;};
const superuser=async(sql:string,args:unknown[]=[])=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub','',true)");await q(sql,args);await actor();};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290901${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false,can_view_manutenzione=true WHERE user_id=$1',[U]);
 await db.exec(readFileSync('supabase/migrations/20290904080000_action_permissions_manutenzione.sql','utf8'));
 // Regole native come in produzione: tutta l'azienda, nessun permesso.
 await db.exec(`CREATE TABLE public.piani_manutenzione(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,titolo text,attivo boolean DEFAULT true,
   frequenza_tipo text,frequenza_giorni int,prossima_scadenza date,tecnico_preferito uuid,ultima_esecuzione date,checklist_attivita jsonb);
  CREATE TABLE public.esecuzioni_manutenzione(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),piano_id uuid,data_esecuzione date DEFAULT current_date,esito text);
  ALTER TABLE public.piani_manutenzione ENABLE ROW LEVEL SECURITY;ALTER TABLE public.esecuzioni_manutenzione ENABLE ROW LEVEL SECURITY;
  GRANT ALL ON public.piani_manutenzione,public.esecuzioni_manutenzione TO authenticated;
  CREATE POLICY piani_company ON public.piani_manutenzione FOR ALL TO authenticated
   USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id());
  CREATE POLICY esecuzioni_company ON public.esecuzioni_manutenzione FOR ALL TO authenticated
   USING(piano_id IN(SELECT id FROM public.piani_manutenzione)) WITH CHECK(piano_id IN(SELECT id FROM public.piani_manutenzione));
  INSERT INTO public.piani_manutenzione(id,company_id,titolo,frequenza_tipo) VALUES('${P}','${A}','Caldaia','annuale'),('${P2}','${B}','Altro','annuale');
  INSERT INTO public.esecuzioni_manutenzione(piano_id,esito) VALUES('${P}','ok');`);
 await db.exec(readFileSync('supabase/migrations/20290904081000_action_permissions_manutenzione_guards.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite non c’è contesto: decide solo il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_manutenzione_read_context()')).toBeNull();
 expect(Object.values(await consentite()).every(Boolean)).toBe(true);
 expect(await passa("UPDATE public.piani_manutenzione SET titolo='X',attivo=false,prossima_scadenza=current_date WHERE id=$1",[P])).toBe(1);
 expect(await passa("INSERT INTO public.esecuzioni_manutenzione(piano_id,esito)VALUES($1,'ok')",[P])).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({'can_view_manutenzione.2':'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('un «consenti» non supera il nativo: senza can_view_manutenzione niente passa',run(async()=>{
 await q('UPDATE staff_permissions SET can_view_manutenzione=false WHERE user_id=$1',[U]);
 await save({'can_view_manutenzione.1':'allow','can_view_manutenzione.2':'allow'});
 const r=await consentite();
 expect([r['can_view_manutenzione.1'],r['can_view_manutenzione.2']]).toEqual([false,false]);
}));
it('consultazione negata: nessuna scrittura passa, nemmeno quella consentita',run(async()=>{
 await save({'can_view_manutenzione.1':'deny','can_view_manutenzione.2':'allow'});
 expect(Object.values(await consentite()).some(Boolean)).toBe(false);
}));
it('creare negato: il nuovo piano è fermo, il resto no',run(async()=>{
 await save({'can_view_manutenzione.2':'deny'});
 await negato("INSERT INTO public.piani_manutenzione(company_id,titolo)VALUES($1,'Nuovo')",[A]);
 expect(await passa("UPDATE public.piani_manutenzione SET titolo='Caldaia a gas' WHERE id=$1",[P])).toBe(1);
}));
it('modificare negato: titolo e checklist fermi; programmare, archiviare e l’ultima esecuzione no',run(async()=>{
 await save({'can_view_manutenzione.3':'deny'});
 await negato("UPDATE public.piani_manutenzione SET titolo='Z' WHERE id=$1",[P]);
 await negato("UPDATE public.piani_manutenzione SET checklist_attivita='[]' WHERE id=$1",[P]);
 expect(await passa("UPDATE public.piani_manutenzione SET prossima_scadenza=current_date,ultima_esecuzione=current_date WHERE id=$1",[P])).toBe(1);
 expect(await passa("UPDATE public.piani_manutenzione SET attivo=false WHERE id=$1",[P])).toBe(1);
}));
it('programmare negato: scadenza, frequenza, tecnico ed esecuzioni fermi',run(async()=>{
 await save({'can_view_manutenzione.4':'deny'});
 await negato("UPDATE public.piani_manutenzione SET prossima_scadenza=current_date WHERE id=$1",[P]);
 await negato("UPDATE public.piani_manutenzione SET frequenza_giorni=30 WHERE id=$1",[P]);
 await negato("UPDATE public.piani_manutenzione SET tecnico_preferito=gen_random_uuid() WHERE id=$1",[P]);
 await negato("INSERT INTO public.esecuzioni_manutenzione(piano_id,esito)VALUES($1,'ok')",[P]);
 await negato("DELETE FROM public.esecuzioni_manutenzione WHERE piano_id=$1",[P]);
 expect(await passa("UPDATE public.piani_manutenzione SET titolo='Caldaia a gas' WHERE id=$1",[P])).toBe(1);
}));
it('archiviare negato: attivo e cancellazione fermi',run(async()=>{
 await save({'can_view_manutenzione.5':'deny'});
 await negato("UPDATE public.piani_manutenzione SET attivo=false WHERE id=$1",[P]);
 await negato("DELETE FROM public.piani_manutenzione WHERE id=$1",[P]);
}));
it('consultare negato: piani ed esecuzioni nascosti; l’amministratore li vede',run(async()=>{
 await save({'can_view_manutenzione.1':'deny'});
 expect(await val('SELECT count(*)::int FROM public.piani_manutenzione')).toBe(0);
 expect(await val('SELECT count(*)::int FROM public.esecuzioni_manutenzione')).toBe(0);
 await actor(AUTH_ADMIN);
 expect(await val('SELECT count(*)::int FROM public.piani_manutenzione WHERE company_id=$1',[A])).toBe(1);
 expect(await val('SELECT count(*)::int FROM public.esecuzioni_manutenzione')).toBe(1);
}));
it('l’azienda di un piano non si legge da fuori',run(async()=>{
 await actor();
 expect(await val('SELECT public.authorization_manutenzione_piano_azienda($1)',[P])).toBe(A);
 expect(await val('SELECT public.authorization_manutenzione_piano_azienda($1)',[P2])).toBeNull();
}));
it('azione estranea o nulla: sempre no; funzioni chiuse al browser tranne il contesto',run(async()=>{
 await db.exec('RESET ROLE');
 expect(await val("SELECT private.authorization_manutenzione_allowed(NULL,$1,'can_view_tickets.1')",[A])).toBe(false);
 expect(await val("SELECT private.authorization_manutenzione_allowed(NULL,$1,NULL)",[A])).toBe(false);
 expect(await val("SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE 'can_view_manutenzione.%' AND NOT binding_ready")).toBe(5);
 for(const f of['private.authorization_manutenzione_allowed(jsonb,uuid,text)','private.authorization_manutenzione_context(uuid,uuid)','private.authorization_manutenzione_eligible(uuid,uuid,text)'])
  expect(await val("SELECT has_function_privilege('authenticated',$1,'EXECUTE')",[f])).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','public.authorization_manutenzione_read_context()','EXECUTE')")).toBe(true);
 expect(await val("SELECT has_function_privilege('anon','public.authorization_manutenzione_piano_azienda(uuid)','EXECUTE')")).toBe(false);
}));
