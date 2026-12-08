import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_COMPANY_B as B,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Dominio Interventi: ticket di tipo intervento/emergenza. Base e agganci, sopra quelli dei ticket.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const I='c0000000-0000-4000-8000-000000000001',S='c0000000-0000-4000-8000-000000000002',I2='c0000000-0000-4000-8000-000000000003';
const AZIONI=['can_view_interventi.1','can_view_interventi.2','can_view_interventi.3','can_view_interventi.4','can_view_interventi.5'];
// Solo per la prova, dentro la transazione annullata.
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_interventi.%' OR action_id LIKE 'can_view_tickets.%'");
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const consentite=async()=>{
 await db.exec('RESET ROLE');
 const r:Record<string,boolean>={};
 for(const a of AZIONI)r[a]=await val("SELECT private.authorization_interventi_allowed(private.authorization_interventi_context($1,$2),$2,$3)",[U,A,a]) as boolean;
 return r;
};
const negato=async(sql:string,args:unknown[]=[])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[])=>{const r=await q(sql,args);return r.affectedRows??r.rows.length;};
const superuser=async(sql:string,args:unknown[]=[])=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub','',true)");await q(sql,args);await actor();};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290809${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false,can_view_tickets=true,can_edit_tickets=true,can_view_interventi=true WHERE user_id=$1',[U]);
 await db.exec(readFileSync('supabase/migrations/20290904060000_action_permissions_tickets.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20290904070000_action_permissions_interventi.sql','utf8'));
 await db.exec(`CREATE TABLE public.tickets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,subject text,tipo text,status text,
   assigned_to uuid,squadra_id uuid,data_intervento_prevista date,data_intervento_effettiva date,last_message_at timestamptz,updated_at timestamptz);
  ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.tickets TO authenticated;
  CREATE POLICY lettura ON public.tickets FOR SELECT TO authenticated USING(public.has_permission_for_company((SELECT auth.uid()),'can_view_tickets',company_id));
  CREATE POLICY modifica ON public.tickets FOR ALL TO authenticated USING(public.has_permission_for_company((SELECT auth.uid()),'can_edit_tickets',company_id)) WITH CHECK(public.has_permission_for_company((SELECT auth.uid()),'can_edit_tickets',company_id));
  CREATE TABLE public.ticket_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),ticket_id uuid,message text);
  CREATE TABLE public.assistenza_articoli(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid);
  CREATE TABLE public.assistenza_lavorazioni(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid);
  INSERT INTO public.tickets(id,company_id,subject,tipo,status) VALUES('${I}','${A}','Caldaia','intervento','aperto'),('${S}','${A}','Domanda','supporto','aperto'),('${I2}','${B}','Altro','emergenza','aperto');`);
 await db.exec(readFileSync('supabase/migrations/20290904061000_action_permissions_tickets_guards.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20290904071000_action_permissions_interventi_guards.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite non c’è contesto: decide solo il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_interventi_read_context()')).toBeNull();
 expect(Object.values(await consentite()).every(Boolean)).toBe(true);
 expect(await passa("UPDATE public.tickets SET assigned_to=gen_random_uuid(),status='chiuso',data_intervento_prevista=current_date WHERE id=$1",[I])).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({'can_view_interventi.2':'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('le scritture vogliono anche can_edit_tickets; la consultazione solo can_view_interventi',run(async()=>{
 await q('UPDATE staff_permissions SET can_edit_tickets=false WHERE user_id=$1',[U]);
 await save({'can_view_interventi.1':'allow','can_view_interventi.4':'allow'});
 const r=await consentite();
 expect(r['can_view_interventi.1']).toBe(true);
 expect(r['can_view_interventi.4']).toBe(false);
 await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET can_edit_tickets=true,can_view_interventi=false WHERE user_id=$1',[U]);
 expect((await consentite())['can_view_interventi.1']).toBe(false);
}));
it('consultazione negata: nessuna scrittura passa, nemmeno quella consentita',run(async()=>{
 await save({'can_view_interventi.1':'deny','can_view_interventi.2':'allow'});
 expect(Object.values(await consentite()).some(Boolean)).toBe(false);
}));
it('programmare negato: nuovo intervento, data prevista e conversione fermi; un ticket di supporto no',run(async()=>{
 await save({'can_view_interventi.2':'deny'});
 await negato("INSERT INTO public.tickets(company_id,subject,tipo,status)VALUES($1,'Nuovo','intervento','aperto')",[A]);
 await negato("UPDATE public.tickets SET data_intervento_prevista=current_date WHERE id=$1",[I]);
 await negato("UPDATE public.tickets SET tipo='intervento' WHERE id=$1",[S]);
 await negato("DELETE FROM public.tickets WHERE id=$1",[I]);
 expect(await passa("INSERT INTO public.tickets(company_id,subject,tipo,status)VALUES($1,'Nuovo','supporto','aperto')",[A])).toBe(1);
 expect(await passa("UPDATE public.tickets SET subject='Caldaia a gas',assigned_to=gen_random_uuid() WHERE id=$1",[I])).toBe(1);
}));
it('assegnare negato: tecnico e squadra fermi sull’intervento, liberi sul ticket di supporto',run(async()=>{
 await save({'can_view_interventi.3':'deny'});
 await negato("UPDATE public.tickets SET assigned_to=gen_random_uuid() WHERE id=$1",[I]);
 await negato("UPDATE public.tickets SET squadra_id=gen_random_uuid() WHERE id=$1",[I]);
 expect(await passa("UPDATE public.tickets SET assigned_to=gen_random_uuid() WHERE id=$1",[S])).toBe(1);
}));
it('eseguire negato: «in lavorazione» e data effettiva fermi, la chiusura no',run(async()=>{
 await save({'can_view_interventi.4':'deny'});
 await negato("UPDATE public.tickets SET status='in_lavorazione' WHERE id=$1",[I]);
 await negato("UPDATE public.tickets SET data_intervento_effettiva=current_date WHERE id=$1",[I]);
 expect(await passa("UPDATE public.tickets SET status='risolto' WHERE id=$1",[I])).toBe(1);
}));
it('chiudere negato: chiusura e riapertura ferme, il lavoro in corso no',run(async()=>{
 await save({'can_view_interventi.5':'deny'});
 await negato("UPDATE public.tickets SET status='chiuso' WHERE id=$1",[I]);
 expect(await passa("UPDATE public.tickets SET status='in_lavorazione' WHERE id=$1",[I])).toBe(1);
 await superuser("UPDATE public.tickets SET status='risolto' WHERE id=$1",[I]);
 await negato("UPDATE public.tickets SET status='aperto' WHERE id=$1",[I]);
 expect(await passa("UPDATE public.tickets SET status='chiuso' WHERE id=$1",[S])).toBe(1);
}));
it('le regole dei ticket restano il tetto anche sugli interventi',run(async()=>{
 await save({'can_view_tickets.5':'deny','can_view_interventi.5':'allow'});
 await negato("UPDATE public.tickets SET status='chiuso' WHERE id=$1",[I]);
}));
it('consultare negato: spariscono solo gli interventi, i ticket di supporto restano',run(async()=>{
 await save({'can_view_interventi.1':'deny'});
 expect(await val('SELECT count(*)::int FROM public.tickets WHERE company_id=$1',[A])).toBe(1);
 expect(await val("SELECT count(*)::int FROM public.tickets WHERE tipo='supporto'")).toBe(1);
 await actor(AUTH_ADMIN);
 expect(await val('SELECT count(*)::int FROM public.tickets WHERE company_id=$1',[A])).toBe(2);
}));
it('azione estranea o nulla: sempre no; funzioni chiuse al browser tranne il contesto',run(async()=>{
 await db.exec('RESET ROLE');
 expect(await val("SELECT private.authorization_interventi_allowed(NULL,$1,'can_view_tickets.1')",[A])).toBe(false);
 expect(await val("SELECT private.authorization_interventi_allowed(NULL,$1,NULL)",[A])).toBe(false);
 expect(await val("SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE 'can_view_interventi.%' AND NOT binding_ready")).toBe(5);
 for(const f of['private.authorization_interventi_allowed(jsonb,uuid,text)','private.authorization_interventi_context(uuid,uuid)','private.authorization_interventi_eligible(uuid,uuid,text)','private.authorization_interventi_is(text)'])
  expect(await val("SELECT has_function_privilege('authenticated',$1,'EXECUTE')",[f])).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','public.authorization_interventi_read_context()','EXECUTE')")).toBe(true);
 expect(await val("SELECT has_function_privilege('anon','public.authorization_interventi_read_context()','EXECUTE')")).toBe(false);
}));
