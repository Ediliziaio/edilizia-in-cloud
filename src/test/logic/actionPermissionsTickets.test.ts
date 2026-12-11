import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Dominio Ticket: base (idoneità, contesto, decisione) e agganci su scritture e letture.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const M='b0000000-0000-4000-8000-000000000001',M2='b0000000-0000-4000-8000-000000000002';
const AZIONI=['can_view_tickets.1','can_view_tickets.2','can_view_tickets.3','can_view_tickets.4','can_view_tickets.5'];
// Solo per la prova, dentro la transazione annullata: in produzione l'aggancio arriva dopo i comandi.
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_tickets.%'");
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const consentite=async()=>{
 await db.exec('RESET ROLE');
 const r:Record<string,boolean>={};
 for(const a of AZIONI)r[a]=await val("SELECT private.authorization_tickets_allowed(private.authorization_tickets_context($1,$2),$2,$3)",[U,A,a]) as boolean;
 return r;
};
beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290911${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false,can_view_tickets=true,can_edit_tickets=true WHERE user_id=$1',[U]);
 await db.exec(readFileSync('supabase/migrations/20290914060000_action_permissions_tickets.sql','utf8'));
 // Lo stato è l'enum vero (ticket_status), non text: un confronto enum = text[] fallisce solo così.
 await db.exec("CREATE TYPE public.ticket_status AS ENUM('aperto','in_lavorazione','risolto','in_attesa','preventivo_da_approvare','in_attesa_merce','programmato','chiuso','annullato','sopralluogo','in_attesa_cliente','preventivo_rifiutato','reclamo_fornitore','da_riprogrammare','da_fatturare','vocale','chat','whatsapp','interno','campagna')");
 // Tabelle e regole native (semplificate): can_view_tickets legge, can_edit_tickets scrive.
 const tabelle:Record<string,string>={tickets:'subject text,status public.ticket_status,assigned_to uuid,squadra_id uuid,last_message_at timestamptz,updated_at timestamptz',
  assistenza_articoli:'ticket_id uuid,nome text',assistenza_lavorazioni:'ticket_id uuid,descrizione text'};
 for(const[t,cols]of Object.entries(tabelle))await db.exec(`CREATE TABLE public.${t}(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,${cols});
  ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.${t} TO authenticated;
  CREATE POLICY ${t}_lettura ON public.${t} FOR SELECT TO authenticated USING(public.has_permission_for_company((SELECT auth.uid()),'can_view_tickets',company_id));
  CREATE POLICY ${t}_modifica ON public.${t} FOR ALL TO authenticated USING(public.has_permission_for_company((SELECT auth.uid()),'can_edit_tickets',company_id)) WITH CHECK(public.has_permission_for_company((SELECT auth.uid()),'can_edit_tickets',company_id));`);
 // Messaggi senza company_id, letti attraverso il ticket; l'ultimo messaggio aggiorna il ticket da trigger.
 await db.exec(`CREATE TABLE public.ticket_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),ticket_id uuid,message text);
  ALTER TABLE public.ticket_messages ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.ticket_messages TO authenticated;
  CREATE POLICY lettura ON public.ticket_messages FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.tickets t WHERE t.id=ticket_id));
  CREATE POLICY invio ON public.ticket_messages FOR INSERT TO authenticated WITH CHECK(EXISTS(SELECT 1 FROM public.tickets t WHERE t.id=ticket_id AND public.has_permission_for_company((SELECT auth.uid()),'can_edit_tickets',t.company_id)));
  CREATE FUNCTION public.update_ticket_last_message_at() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN UPDATE public.tickets SET last_message_at=now() WHERE id=NEW.ticket_id;RETURN NEW;END$$;
  CREATE TRIGGER ultimo AFTER INSERT ON public.ticket_messages FOR EACH ROW EXECUTE FUNCTION public.update_ticket_last_message_at();
  INSERT INTO public.tickets(id,company_id,subject,status) VALUES('${M}','${A}','Perdita','aperto'),('${M2}','${B}','Altro','aperto');
  INSERT INTO public.ticket_messages(ticket_id,message) VALUES('${M}','primo');`);
 await db.exec(readFileSync('supabase/migrations/20290914061000_action_permissions_tickets_guards.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite non c’è contesto: decide solo il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_tickets_read_context()')).toBeNull();
 expect(Object.values(await consentite()).every(Boolean)).toBe(true);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({'can_view_tickets.2':'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('una regola esplicita restringe la singola azione e non tocca i flag nativi',run(async()=>{
 await save({'can_view_tickets.4':'deny','can_view_tickets.2':'allow'});
 expect(await consentite()).toMatchObject({'can_view_tickets.1':true,'can_view_tickets.2':true,'can_view_tickets.3':true,'can_view_tickets.4':false});
 expect(await val('SELECT can_edit_tickets FROM staff_permissions WHERE user_id=$1',[U])).toBe(true);
}));
it('consultazione negata: nessuna scrittura passa, nemmeno quella consentita',run(async()=>{
 await save({'can_view_tickets.1':'deny','can_view_tickets.2':'allow'});
 expect(Object.values(await consentite()).some(Boolean)).toBe(false);
}));
it('un «consenti» non supera il nativo: senza can_edit_tickets il carico resta chiuso',run(async()=>{
 await q('UPDATE staff_permissions SET can_edit_tickets=false WHERE user_id=$1',[U]);
 await save({'can_view_tickets.2':'allow','can_view_tickets.1':'allow'});
 const r=await consentite();
 expect(r['can_view_tickets.1']).toBe(true);
 expect(r['can_view_tickets.2']).toBe(false);
}));
it('sola lettura: le scritture non sono idonee, la consultazione sì; altra azienda mai',run(async()=>{
 await db.exec('RESET ROLE');
 await q('UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2',[U,A]);
 expect(await val("SELECT private.authorization_tickets_read_eligible($1,$2,'company')",[A,U])).toBe(true);
 expect(await val("SELECT private.authorization_tickets_eligible($1,$2,'company')",[A,U])).toBe(false);
 expect(await val("SELECT private.authorization_tickets_read_eligible($1,$2,'company')",[B,U])).toBe(false);
 expect(await val("SELECT private.authorization_tickets_read_eligible($1,$2,'user')",[A,U])).toBe(false);
}));
it('azione estranea o nulla: sempre no; funzioni chiuse al browser tranne il contesto',run(async()=>{
 await db.exec('RESET ROLE');
 expect(await val("SELECT private.authorization_tickets_allowed(NULL,$1,'can_validate_bom.1')",[A])).toBe(false);
 expect(await val("SELECT private.authorization_tickets_allowed(NULL,$1,NULL)",[A])).toBe(false);
 expect(await val("SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE 'can_view_tickets.%' AND NOT binding_ready")).toBe(5);
 for(const f of['private.authorization_tickets_allowed(jsonb,uuid,text)','private.authorization_tickets_context(uuid,uuid)','private.authorization_tickets_eligible(uuid,uuid,text)'])
  expect(await val("SELECT has_function_privilege('authenticated',$1,'EXECUTE')",[f])).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','public.authorization_tickets_read_context()','EXECUTE')")).toBe(true);
 expect(await val("SELECT has_function_privilege('anon','public.authorization_tickets_read_context()','EXECUTE')")).toBe(false);
}));


// Agganci: ogni azione negata ferma solo la propria scrittura, su ogni strada.
const negato=async(sql:string,args:unknown[]=[])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[])=>{const r=await q(sql,args);return r.affectedRows??r.rows.length;};
it('senza regole esplicite decide il nativo',run(async()=>{
 await actor();
 expect(await passa("UPDATE public.tickets SET subject='X',assigned_to=gen_random_uuid(),status='chiuso' WHERE id=$1",[M])).toBe(1);
 expect(await passa("INSERT INTO public.ticket_messages(ticket_id,message)VALUES($1,'ciao')",[M])).toBe(1);
 await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET can_edit_tickets=false WHERE user_id=$1',[U]);await actor();
 await negato("INSERT INTO public.tickets(company_id,subject)VALUES($1,'Nuovo')",[A]);
}));
it('chiudere negato: stato verso chiuso/risolto e riapertura fermi, il lavoro in corso no',run(async()=>{
 await save({'can_view_tickets.5':'deny'});
 await negato("UPDATE public.tickets SET status='chiuso' WHERE id=$1",[M]);
 await negato("UPDATE public.tickets SET status='risolto',subject='Y' WHERE id=$1",[M]);
 expect(await passa("UPDATE public.tickets SET status='in_lavorazione',subject='Y' WHERE id=$1",[M])).toBe(1);
 await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub','',true)");await q("UPDATE public.tickets SET status='chiuso' WHERE id=$1",[M]);await actor();
 await negato("UPDATE public.tickets SET status='aperto' WHERE id=$1",[M]);
}));
it('assegnare negato: assegnatario e squadra fermi; un messaggio aggiorna il ticket lo stesso',run(async()=>{
 await save({'can_view_tickets.4':'deny'});
 await negato("UPDATE public.tickets SET assigned_to=gen_random_uuid() WHERE id=$1",[M]);
 await negato("UPDATE public.tickets SET squadra_id=gen_random_uuid() WHERE id=$1",[M]);
 expect(await passa("INSERT INTO public.ticket_messages(ticket_id,message)VALUES($1,'ciao')",[M])).toBe(1);
 expect(await passa("UPDATE public.tickets SET subject='Z' WHERE id=$1",[M])).toBe(1);
}));
it('aprire e modificare negati: nuovo ticket, testo, messaggi e lavorazioni fermi',run(async()=>{
 await save({'can_view_tickets.2':'deny','can_view_tickets.3':'deny'});
 await negato("INSERT INTO public.tickets(company_id,subject)VALUES($1,'Nuovo')",[A]);
 await negato("UPDATE public.tickets SET subject='Z' WHERE id=$1",[M]);
 await negato("INSERT INTO public.ticket_messages(ticket_id,message)VALUES($1,'ciao')",[M]);
 await negato("INSERT INTO public.assistenza_lavorazioni(company_id,ticket_id,descrizione)VALUES($1,$2,'posa')",[A,M]);
 await negato("DELETE FROM public.tickets WHERE id=$1",[M]);
 expect(await passa("UPDATE public.tickets SET assigned_to=gen_random_uuid() WHERE id=$1",[M])).toBe(1);
}));
it('consultare negato: ticket e messaggi nascosti, nessuna scrittura',run(async()=>{
 await save({'can_view_tickets.1':'deny'});
 expect(await val('SELECT count(*)::int FROM public.tickets')).toBe(0);
 expect(await val('SELECT count(*)::int FROM public.ticket_messages')).toBe(0);
 await negato("INSERT INTO public.tickets(company_id,subject)VALUES($1,'Nuovo')",[A]);
}));
it('l’amministratore non è toccato dalle regole del collaboratore',run(async()=>{
 await save({'can_view_tickets.1':'deny'});
 await actor(AUTH_ADMIN);
 expect(await val('SELECT count(*)::int FROM public.tickets WHERE company_id=$1',[A])).toBe(1);
}));
