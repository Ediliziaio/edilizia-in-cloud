import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Dominio Mezzi: base (idoneità, contesto, decisione) e agganci su scritture e letture.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const M='b0000000-0000-4000-8000-000000000001',M2='b0000000-0000-4000-8000-000000000002';
const AZIONI=['can_view_mezzi.1','can_view_mezzi.2','can_view_mezzi.3','can_view_mezzi.4','can_view_mezzi.5','can_view_mezzi.6'];
// Solo per la prova, dentro la transazione annullata: in produzione l'aggancio arriva dopo i comandi.
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_mezzi.%'");
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const consentite=async()=>{
 await db.exec('RESET ROLE');
 const r:Record<string,boolean>={};
 for(const a of AZIONI)r[a]=await val("SELECT private.authorization_mezzi_allowed(private.authorization_mezzi_context($1,$2),$2,$3)",[U,A,a]) as boolean;
 return r;
};
beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290911${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false,can_view_mezzi=true,can_edit_mezzi=true WHERE user_id=$1',[U]);
 await db.exec(readFileSync('supabase/migrations/20290914050000_action_permissions_mezzi.sql','utf8'));
 // Tabelle e regole native come in produzione (07/12/2026): can_view_mezzi legge, can_edit_mezzi scrive.
 const tabelle:Record<string,string>={mezzi:'nome text,targa text,contatore numeric,stato text,assegnato_hr_profilo_id uuid,assegnato_order_id uuid,su_mezzo_id uuid,deleted_at timestamptz,updated_at timestamptz',
  mezzi_assegnazioni:'mezzo_id uuid,hr_profilo_id uuid',mezzi_allocazioni:'mezzo_id uuid,quantita numeric',mezzi_manutenzioni:'mezzo_id uuid,tipo text,costo numeric',
  mezzi_documenti:'mezzo_id uuid,titolo text',mezzi_categorie:'nome text',mezzi_inventari:'titolo text'};
 for(const[t,cols]of Object.entries(tabelle))await db.exec(`CREATE TABLE public.${t}(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,${cols});
  ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.${t} TO authenticated;
  CREATE POLICY ${t}_lettura ON public.${t} FOR SELECT TO authenticated USING(public.has_permission_for_company((SELECT auth.uid()),'can_view_mezzi',company_id));
  CREATE POLICY ${t}_modifica ON public.${t} FOR ALL TO authenticated USING(public.has_permission_for_company((SELECT auth.uid()),'can_edit_mezzi',company_id)) WITH CHECK(public.has_permission_for_company((SELECT auth.uid()),'can_edit_mezzi',company_id));`);
 // Storico delle assegnazioni come in produzione: un trigger che scrive un'altra tabella.
 await db.exec(`CREATE FUNCTION public.mezzi_storico_assegnazione() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN
  IF NEW.assegnato_hr_profilo_id IS DISTINCT FROM OLD.assegnato_hr_profilo_id THEN INSERT INTO public.mezzi_assegnazioni(company_id,mezzo_id,hr_profilo_id)VALUES(NEW.company_id,NEW.id,NEW.assegnato_hr_profilo_id);END IF;RETURN NEW;END$$;
  CREATE TRIGGER mezzi_storico AFTER UPDATE ON public.mezzi FOR EACH ROW EXECUTE FUNCTION public.mezzi_storico_assegnazione();
  INSERT INTO public.mezzi(id,company_id,nome,targa,stato) VALUES('${M}','${A}','Furgone','AB123CD','in_servizio'),('${M2}','${B}','Gru','ZZ999ZZ','in_servizio');
  INSERT INTO public.mezzi_manutenzioni(company_id,mezzo_id,tipo) VALUES('${A}','${M}','tagliando');`);
 await db.exec(readFileSync('supabase/migrations/20290914051000_action_permissions_mezzi_guards.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite non c’è contesto: decide solo il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_mezzi_read_context()')).toBeNull();
 expect(Object.values(await consentite()).every(Boolean)).toBe(true);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({'can_view_mezzi.2':'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('una regola esplicita restringe la singola azione e non tocca i flag nativi',run(async()=>{
 await save({'can_view_mezzi.4':'deny','can_view_mezzi.2':'allow'});
 expect(await consentite()).toMatchObject({'can_view_mezzi.1':true,'can_view_mezzi.2':true,'can_view_mezzi.3':true,'can_view_mezzi.4':false});
 expect(await val('SELECT can_edit_mezzi FROM staff_permissions WHERE user_id=$1',[U])).toBe(true);
}));
it('consultazione negata: nessuna scrittura passa, nemmeno quella consentita',run(async()=>{
 await save({'can_view_mezzi.1':'deny','can_view_mezzi.2':'allow'});
 expect(Object.values(await consentite()).some(Boolean)).toBe(false);
}));
it('un «consenti» non supera il nativo: senza can_edit_mezzi il carico resta chiuso',run(async()=>{
 await q('UPDATE staff_permissions SET can_edit_mezzi=false WHERE user_id=$1',[U]);
 await save({'can_view_mezzi.2':'allow','can_view_mezzi.1':'allow'});
 const r=await consentite();
 expect(r['can_view_mezzi.1']).toBe(true);
 expect(r['can_view_mezzi.2']).toBe(false);
}));
it('sola lettura: le scritture non sono idonee, la consultazione sì; altra azienda mai',run(async()=>{
 await db.exec('RESET ROLE');
 await q('UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2',[U,A]);
 expect(await val("SELECT private.authorization_mezzi_read_eligible($1,$2,'company')",[A,U])).toBe(true);
 expect(await val("SELECT private.authorization_mezzi_eligible($1,$2,'company')",[A,U])).toBe(false);
 expect(await val("SELECT private.authorization_mezzi_read_eligible($1,$2,'company')",[B,U])).toBe(false);
 expect(await val("SELECT private.authorization_mezzi_read_eligible($1,$2,'user')",[A,U])).toBe(false);
}));
it('azione estranea o nulla: sempre no; funzioni chiuse al browser tranne il contesto',run(async()=>{
 await db.exec('RESET ROLE');
 expect(await val("SELECT private.authorization_mezzi_allowed(NULL,$1,'can_validate_bom.1')",[A])).toBe(false);
 expect(await val("SELECT private.authorization_mezzi_allowed(NULL,$1,NULL)",[A])).toBe(false);
 expect(await val("SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE 'can_view_mezzi.%' AND NOT binding_ready")).toBe(6);
 for(const f of['private.authorization_mezzi_allowed(jsonb,uuid,text)','private.authorization_mezzi_context(uuid,uuid)','private.authorization_mezzi_eligible(uuid,uuid,text)'])
  expect(await val("SELECT has_function_privilege('authenticated',$1,'EXECUTE')",[f])).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','public.authorization_mezzi_read_context()','EXECUTE')")).toBe(true);
 expect(await val("SELECT has_function_privilege('anon','public.authorization_mezzi_read_context()','EXECUTE')")).toBe(false);
}));

// Agganci: ogni azione negata ferma solo la propria scrittura, su ogni strada.
const negato=async(sql:string,args:unknown[]=[])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[])=>{const r=await q(sql,args);return r.affectedRows??r.rows.length;};
it('senza regole esplicite decide il nativo: chi ha can_edit_mezzi fa tutto, chi non ce l’ha niente',run(async()=>{
 await actor();
 expect(await passa("UPDATE public.mezzi SET targa='NUOVA',assegnato_hr_profilo_id=gen_random_uuid(),deleted_at=now() WHERE id=$1",[M])).toBe(1);
 expect(await passa("INSERT INTO public.mezzi_manutenzioni(company_id,mezzo_id,tipo)VALUES($1,$2,'gomme')",[A,M])).toBe(1);
 await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET can_edit_mezzi=false WHERE user_id=$1',[U]);await actor();
 await negato("INSERT INTO public.mezzi(company_id,nome)VALUES($1,'Nuovo')",[A]);
 expect(await passa("UPDATE public.mezzi SET targa='X' WHERE id=$1",[M])).toBe(0);
}));
it('modificare negato: anagrafica ferma, contatore e stato dal campo liberi, assegnare consentito',run(async()=>{
 await save({'can_view_mezzi.3':'deny'});
 await negato("UPDATE public.mezzi SET targa='NUOVA' WHERE id=$1",[M]);
 await negato("INSERT INTO public.mezzi_documenti(company_id,mezzo_id,titolo)VALUES($1,$2,'Assicurazione')",[A,M]);
 expect(await passa("UPDATE public.mezzi SET contatore=1200,stato='in_officina',updated_at=now() WHERE id=$1",[M])).toBe(1);
 expect(await passa("UPDATE public.mezzi SET assegnato_hr_profilo_id=gen_random_uuid() WHERE id=$1",[M])).toBe(1);
 expect(await val('SELECT count(*)::int FROM public.mezzi_assegnazioni WHERE mezzo_id=$1',[M])).toBe(1);
}));
it('assegnare negato: assegnatario e tabelle delle assegnazioni fermi, il resto passa',run(async()=>{
 await save({'can_view_mezzi.4':'deny'});
 await negato("UPDATE public.mezzi SET assegnato_hr_profilo_id=gen_random_uuid() WHERE id=$1",[M]);
 await negato("UPDATE public.mezzi SET targa='NUOVA',assegnato_order_id=gen_random_uuid() WHERE id=$1",[M]);
 await negato("INSERT INTO public.mezzi_allocazioni(company_id,mezzo_id,quantita)VALUES($1,$2,1)",[A,M]);
 expect(await passa("UPDATE public.mezzi SET targa='NUOVA' WHERE id=$1",[M])).toBe(1);
 expect(await passa("INSERT INTO public.mezzi_manutenzioni(company_id,mezzo_id,tipo)VALUES($1,$2,'gomme')",[A,M])).toBe(1);
}));
it('creare, manutenzione e archiviare negati fermano ciascuno la propria scrittura',run(async()=>{
 await save({'can_view_mezzi.2':'deny','can_view_mezzi.5':'deny','can_view_mezzi.6':'deny'});
 await negato("INSERT INTO public.mezzi(company_id,nome)VALUES($1,'Nuovo')",[A]);
 await negato("INSERT INTO public.mezzi_manutenzioni(company_id,mezzo_id,tipo)VALUES($1,$2,'gomme')",[A,M]);
 await negato("UPDATE public.mezzi_manutenzioni SET costo=10 WHERE mezzo_id=$1",[M]);
 await negato("UPDATE public.mezzi SET deleted_at=now() WHERE id=$1",[M]);
 await negato("DELETE FROM public.mezzi WHERE id=$1",[M]);
 expect(await passa("UPDATE public.mezzi SET targa='NUOVA' WHERE id=$1",[M])).toBe(1);
}));
it('una funzione definer non scavalca la regola: l’attore resta chi chiama',run(async()=>{
 await db.exec('RESET ROLE');
 await db.exec("CREATE FUNCTION public.prova_mezzo_archivia(m uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$UPDATE public.mezzi SET deleted_at=now() WHERE id=m$$;GRANT EXECUTE ON FUNCTION public.prova_mezzo_archivia(uuid) TO authenticated;");
 await save({'can_view_mezzi.6':'deny'});
 await negato('SELECT public.prova_mezzo_archivia($1)',[M]);
}));
it('consultare negato: righe nascoste e nessuna scrittura, anche se il nativo le aprirebbe',run(async()=>{
 await save({'can_view_mezzi.1':'deny'});
 expect(await val('SELECT count(*)::int FROM public.mezzi')).toBe(0);
 expect(await val('SELECT count(*)::int FROM public.mezzi_manutenzioni')).toBe(0);
 await negato("INSERT INTO public.mezzi(company_id,nome)VALUES($1,'Nuovo')",[A]);
}));
it('l’amministratore non è toccato dalle regole del collaboratore',run(async()=>{
 await save({'can_view_mezzi.1':'deny','can_view_mezzi.3':'deny'});
 await actor(AUTH_ADMIN);
 expect(await val('SELECT count(*)::int FROM public.mezzi WHERE company_id=$1',[A])).toBe(1);
}));
