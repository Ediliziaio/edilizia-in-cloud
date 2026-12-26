import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Documenti collegati e regole provvigionali (20300131030000): solo il «nega», con trigger
// propri che guardano chi agisce.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};

const AZIONI=[1,2,3,4,5,6,7].map(n=>`trasversale.6.${n}`).concat(['trasversale.9.1','trasversale.9.2','trasversale.9.3','trasversale.10.3']);
const save=async(rules:Record<string,'deny'|'inherit'>)=>{
 await db.exec('RESET ROLE');await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id IN(${AZIONI.map(a=>`'${a}'`).join(',')})`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string)=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,[A,U])).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string)=>{await db.exec('SAVEPOINT p');try{await q(sql,[A,U]);}finally{await db.exec('ROLLBACK TO p');}};
const DOC='00000000-0000-0000-0000-0000000000e1',REG='00000000-0000-0000-0000-0000000000e2',RIS='00000000-0000-0000-0000-0000000000e3';
const dove=(id:string)=>`WHERE id='${id}' AND company_id=$1 AND $2::uuid IS NOT NULL`;
// operazione → [azione, sql]. Gli inserimenti con RETURNING, come dal browser.
const OP:Record<string,[string,string]>={
 carica:['trasversale.6.3',`INSERT INTO public.entity_attachments(company_id,entity_table,entity_id,storage_path,file_name) SELECT $1,'orders','${RIS}','a/b.pdf','b.pdf' WHERE $2::uuid IS NOT NULL RETURNING id`],
 ricollega:['trasversale.6.3',`UPDATE public.entity_attachments SET entity_id=gen_random_uuid() ${dove(DOC)}`],
 sostituisci:['trasversale.6.4',`UPDATE public.entity_attachments SET storage_path='a/c.pdf',file_name='c.pdf' ${dove(DOC)}`],
 archivia:['trasversale.6.5',`UPDATE public.entity_attachments SET deleted_at=now() ${dove(DOC)}`],
 elimina:['trasversale.6.5',`DELETE FROM public.entity_attachments ${dove(DOC)}`],
 regola_nuova:['trasversale.9.3',`INSERT INTO public.commission_rules(company_id,name) SELECT $1,'Base' WHERE $2::uuid IS NOT NULL RETURNING id`],
 regola_modifica:['trasversale.9.3',`UPDATE public.commission_rules SET priority=2 ${dove(REG)}`],
 regola_elimina:['trasversale.9.3',`DELETE FROM public.commission_rules ${dove(REG)}`],
};
// La .1 dei documenti (consultare) ferma tutto il dominio; le provvigioni non hanno cascata.
const vietata=(negata:string,azione:string)=>negata===azione||negata==='trasversale.6.1'&&azione.startsWith('trasversale.6.');
const attese=async(negata?:string)=>{for(const[nome,[a,sql]]of Object.entries(OP)){
 try{if(negata&&vietata(negata,a))await negato(sql);else await passa(sql);}catch(e){throw new Error(`${nome}: ${(e as Error).message}`,{cause:e});}}};
const semina=async()=>{await db.exec('RESET ROLE');
 await q(`INSERT INTO public.entity_attachments(id,company_id,entity_table,entity_id,storage_path,file_name) VALUES('${DOC}',$1,'orders','${RIS}','a/b.pdf','b.pdf')`,[A]);
 await q(`INSERT INTO public.commission_rules(id,company_id,name) VALUES('${REG}',$1,'Base')`,[A]);
 await actor();};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['000100','compatibility'],['000200','runtime'],['000300','delegation'],['000400','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20300131${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 const base='id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid';
 const tabelle:Record<string,string>={
  entity_attachments:base+`,entity_table text,entity_id uuid,storage_bucket text DEFAULT 'documenti-smart',storage_path text,file_name text,mime_type text,file_size bigint,
   doc_type text,user_confirmed boolean DEFAULT false,deleted_at timestamptz,deleted_by uuid`,
  commission_rules:base+`,name text,is_active boolean DEFAULT true,priority int DEFAULT 0`,
  scadenze:base+`,description text,amount numeric,due_date date,status text DEFAULT 'da_pagare',paid_amount numeric,paid_date date,payment_method text,notes text,
   tipo text,direction text,is_recurring boolean,recurrence_rule text,alert_days_before int,alert_sent_at timestamptz,order_id uuid,supplier_id uuid,contact_id uuid,
   is_previsionale boolean,is_auto_generated boolean DEFAULT false,invoice_id uuid,cost_id uuid,order_item_id uuid,prima_nota_entry_id uuid,updated_at timestamptz`,
  bank_transactions:base+`,account_id uuid,booking_date date,amount numeric,description text,category text,cassa_voce_id uuid,reconciliation_status text,
   reconciled_at timestamptz,linked_invoice_id uuid,linked_cost_id uuid,linked_scadenza_id uuid,linked_installment_id uuid,reconciled_invoice_id uuid,
   reconciliation_suggestions jsonb,proposta_controllata_at timestamptz,proposta_rifiutata_at timestamptz,proposta_rifiutata_da uuid`,
  bank_reconciliations:base+',transaction_id uuid,invoice_id uuid,unmatched_at timestamptz,notes text',
  bank_categorization_rules:base+',category text',
 };
 // Tabelle che 20300131025400 e 20300131025500 proteggono (stesse colonne del loro test).
 Object.assign(tabelle,{
  internal_chat_channels:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,created_by uuid,dm_user_ids uuid[]',
  internal_chat_members:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,channel_id uuid,user_id uuid',
  internal_chat_messages:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,channel_id uuid,attachment_url text',
  portal_courses:'id text,company_id uuid,status text',portal_course_modules:'id text,company_id uuid',portal_course_assets:'id text,company_id uuid',
  portal_course_enrollments:'id uuid,company_id uuid,course_id text,user_id uuid,due_at timestamptz,assigned_by uuid',
  surveys:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,status text,technician_id uuid,scheduled_at timestamptz,appointment_id uuid,estimate_id uuid,header_data jsonb,notes text,started_at timestamptz,completed_at timestamptz,reviewed_at timestamptz,updated_at timestamptz',
  survey_areas:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),survey_id uuid,name text',
  survey_elements:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),survey_id uuid',survey_media:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),survey_id uuid',
  survey_assignees:'survey_id uuid,user_id uuid',
  appointments:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,appointment_type text,title text,status text,assigned_to uuid,cancelled_at timestamptz,cancelled_by uuid,cancelled_reason text,updated_at timestamptz',
  orders:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,title text,work_start_date date,work_end_date date,work_start_time time,work_end_time time,expected_date date',
  automation_flows:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,name text,status text DEFAULT \'draft\',version int,created_by uuid,created_at timestamptz DEFAULT now(),deleted_at timestamptz,updated_at timestamptz',
  automation_nodes:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,flow_id uuid',automation_connections:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,flow_id uuid',
  automation_flow_versions:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,flow_id uuid',automation_folders:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid',
  automation_enrollments:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,flow_id uuid,status text',
  ai_agents_v2:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,nome text,stato text',ai_knowledge_base_v2:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid',
  ai_phone_numbers_v2:'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,agent_id uuid',
 });
 for(const[t,c]of Object.entries(tabelle)){
  const azienda=c.includes('company_id')?'company_id=public.get_my_company_id()':'true';
  await db.exec(`DROP TABLE IF EXISTS public.${t};CREATE TABLE public.${t}(${c});ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON public.${t} TO authenticated;CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(${azienda}) WITH CHECK(${azienda})`);
 }
 // Una RPC definer di pagamento che collega il movimento, come i comandi di can_manage_payments.
 await db.exec(`CREATE FUNCTION public.collega_prova(_mov uuid,_fatt uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS 'UPDATE public.bank_transactions SET linked_invoice_id=_fatt,reconciliation_status=''reconciled'' WHERE id=_mov';GRANT EXECUTE ON FUNCTION public.collega_prova(uuid,uuid) TO authenticated`);
 // Le funzioni comuni del «nega» (authorization_azione_assert, authorization_colonne_cambiate) nascono qui.
 for(const f of['20300131025400_action_permissions_chat_silvio_corsi','20300131025500_action_permissions_commerciali','20300131025800_action_permissions_scadenzario_tesoreria','20300131030000_action_permissions_trasversale_documenti_provvigioni'])
  await db.exec(readFileSync(`supabase/migrations/${f}.sql`,'utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('le 11 azioni sono conferibili, ambito azienda, non delegabili; le altre trasversali restano fuori',run(async()=>{await db.exec('RESET ROLE');
 const r=(await q(`SELECT count(*)::int n,bool_and(scope_options=ARRAY['company']) azienda,bool_or(delegable) delega,array_agg(action_id ORDER BY action_id) azioni FROM private.authorization_actions WHERE grant_check='private.authorization_trasversale_eligible(uuid,uuid,text)'::regprocedure`)).rows[0];
 expect(r).toEqual({n:11,azienda:true,delega:false,azioni:[...AZIONI].sort()});
 expect(await val(`SELECT count(*)::int FROM private.authorization_actions WHERE action_id IN('trasversale.3.1','trasversale.8.1','trasversale.10.2') AND grant_check IS NOT NULL`)).toBe(0);
}));
it('senza regole esplicite tutto passa',run(async()=>{await semina();await attese();}));
const casi=[...new Set(Object.values(OP).map(([a])=>a))];
it.each(casi)('%s negata ferma solo la sua scrittura',id=>run(async()=>{await semina();await save({[id]:'deny'});await attese(id);})());
it('trasversale.6.1 negata ferma tutte le scritture dei documenti, non le provvigioni',run(async()=>{await semina();await save({'trasversale.6.1':'deny'});await attese('trasversale.6.1');}));
it('le provvigioni proprie e i consumi negati non toccano le scritture',run(async()=>{await semina();
 await save({'trasversale.9.1':'deny','trasversale.9.2':'deny','trasversale.10.3':'deny','trasversale.6.2':'deny','trasversale.6.6':'deny','trasversale.6.7':'deny'});await attese();}));
it('la conferma del collegamento proposto passa anche con caricare negato',run(async()=>{await semina();
 await save({'trasversale.6.3':'deny','trasversale.6.4':'deny'});
 await passa(`UPDATE public.entity_attachments SET user_confirmed=true,doc_type='contratto' ${dove(DOC)}`);
}));
it('l’amministratore e il database passano',run(async()=>{await semina();
 await save(Object.fromEntries(AZIONI.map(a=>[a,'deny'])));
 await actor(AUTH_ADMIN);await attese();await db.exec('RESET ROLE');await attese();
}));
// Lotto F: account e ruoli (3.x, 4.x), accessi commerciali (8.x), piano, abbonamento e ricariche
// (10.1, 10.2, 10.4) sono già solo dell'amministratore, che il «nega» non ferma; i processi di
// sistema (7.x) non hanno una persona che agisce. Restano non conferibili: senza grant_check
// nessuna regola personale li può toccare, e una migrazione che li aprisse deve passare di qui.
const NON_CONFERIBILI=[...[1,2,3,4,5,6].map(n=>`trasversale.3.${n}`),...[1,2,3,4,5,6,7,8].map(n=>`trasversale.4.${n}`),
 ...[1,2,3,4,5].map(n=>`trasversale.7.${n}`),...[1,2,3,4,5,6,7].map(n=>`trasversale.8.${n}`),'trasversale.10.1','trasversale.10.2','trasversale.10.4'];
it('le 29 azioni di amministratore e di sistema restano non conferibili',run(async()=>{await db.exec('RESET ROLE');
 const r=(await q(`SELECT array_agg(action_id ORDER BY action_id) a FROM private.authorization_actions WHERE action_id ~ '^trasversale\\.(3|4|7|8|10)\\.' AND grant_check IS NULL`)).rows[0];
 expect(r.a).toEqual([...NON_CONFERIBILI].sort());
 for(const id of NON_CONFERIBILI)expect(await val(`SELECT private.authorization_can_receive_action($1,$2,$3,'company')`,[A,U,id])).toBe(false);
}));
it('un «nega» su un’azione non conferibile viene rifiutato',run(async()=>{
 await db.exec(`RESET ROLE;UPDATE private.authorization_actions SET binding_ready=true WHERE action_id='trasversale.3.1'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await db.exec('SAVEPOINT s');
 await expect(q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify({'trasversale.3.1':{decision:'deny',scope:'company'}})])).rejects.toThrow();
 await db.exec('ROLLBACK TO s');
}));
