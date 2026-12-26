import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Scadenzario, tesoreria e riconciliazione bancaria (20300131025800): solo il «nega», con
// trigger propri che guardano chi agisce.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const DOMINI=['can_view_scadenzario','can_view_tesoreria','can_reconcile_bank_transactions'];
const save=async(rules:Record<string,'deny'|'inherit'>)=>{
 await db.exec('RESET ROLE');await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE split_part(action_id,'.',1) IN(${DOMINI.map(d=>`'${d}'`).join(',')})`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string)=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,[A,U])).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string)=>{await db.exec('SAVEPOINT p');try{await q(sql,[A,U]);}finally{await db.exec('ROLLBACK TO p');}};
const SC_MAN='00000000-0000-0000-0000-0000000000f1',SC_AUTO='00000000-0000-0000-0000-0000000000f2',
 MOV='00000000-0000-0000-0000-0000000000f3',MOV_PROP='00000000-0000-0000-0000-0000000000f4',MOV_RIC='00000000-0000-0000-0000-0000000000f5',
 RIC='00000000-0000-0000-0000-0000000000f6',FATT='00000000-0000-0000-0000-0000000000f7';
const dove=(id:string)=>`WHERE id='${id}' AND company_id=$1 AND $2::uuid IS NOT NULL`;
// operazione → [dominio, azione, sql]. Gli inserimenti con RETURNING, come dal browser.
const OP:Record<string,[string,number,string]>={
 scadenza_nuova:['can_view_scadenzario',2,`INSERT INTO public.scadenze(company_id,description,amount) SELECT $1,'Affitto',100 WHERE $2::uuid IS NOT NULL RETURNING id`],
 scadenza_modifica:['can_view_scadenzario',3,`UPDATE public.scadenze SET amount=120 ${dove(SC_MAN)}`],
 scadenza_annulla:['can_view_scadenzario',3,`UPDATE public.scadenze SET status='annullata' ${dove(SC_MAN)}`],
 scadenza_cancella:['can_view_scadenzario',3,`DELETE FROM public.scadenze ${dove(SC_MAN)}`],
 movimento_nuovo:['can_view_tesoreria',3,`INSERT INTO public.bank_transactions(company_id,amount) SELECT $1,50 WHERE $2::uuid IS NOT NULL RETURNING id`],
 movimento_importo:['can_view_tesoreria',3,`UPDATE public.bank_transactions SET amount=60 ${dove(MOV)}`],
 movimento_cancella:['can_view_tesoreria',3,`DELETE FROM public.bank_transactions ${dove(MOV)}`],
 movimento_voce:['can_view_tesoreria',4,`UPDATE public.bank_transactions SET category='Affitti' ${dove(MOV)}`],
 regola_categoria:['can_view_tesoreria',4,`INSERT INTO public.bank_categorization_rules(company_id) SELECT $1 WHERE $2::uuid IS NOT NULL RETURNING id`],
 associa:['can_reconcile_bank_transactions',1,`UPDATE public.bank_transactions SET linked_invoice_id='${FATT}' ${dove(MOV)}`],
 associa_riga:['can_reconcile_bank_transactions',1,`INSERT INTO public.bank_reconciliations(company_id,transaction_id) SELECT $1,'${MOV}' WHERE $2::uuid IS NOT NULL RETURNING id`],
 scollega:['can_reconcile_bank_transactions',2,`UPDATE public.bank_transactions SET linked_invoice_id=NULL,reconciliation_status='pending' ${dove(MOV_RIC)}`],
 scollega_riga:['can_reconcile_bank_transactions',2,`UPDATE public.bank_reconciliations SET unmatched_at=now() ${dove(RIC)}`],
 conferma:['can_reconcile_bank_transactions',3,`UPDATE public.bank_transactions SET reconciliation_status='reconciled' ${dove(MOV_PROP)}`],
 rifiuta:['can_reconcile_bank_transactions',3,`UPDATE public.bank_transactions SET proposta_rifiutata_at=now() ${dove(MOV_PROP)}`],
};
// .1 a cascata solo dove è la consultazione.
const vietata=(negata:[string,number],d:string,n:number)=>d===negata[0]&&(negata[1]===n||negata[1]===1&&d!=='can_reconcile_bank_transactions');
const attese=async(negata?:[string,number])=>{for(const[nome,[d,n,sql]]of Object.entries(OP)){
 try{if(negata&&vietata(negata,d,n))await negato(sql);else await passa(sql);}catch(e){throw new Error(`${nome}: ${(e as Error).message}`,{cause:e});}}};
const semina=async()=>{await db.exec('RESET ROLE');
 await q(`INSERT INTO public.scadenze(id,company_id,description,amount,status,is_auto_generated,invoice_id) VALUES
  ('${SC_MAN}',$1,'Affitto',100,'da_pagare',false,NULL),('${SC_AUTO}',$1,'Rata',100,'da_pagare',true,'${FATT}')`,[A]);
 await q(`INSERT INTO public.bank_transactions(id,company_id,amount,reconciliation_status,linked_invoice_id) VALUES
  ('${MOV}',$1,50,'pending',NULL),('${MOV_PROP}',$1,50,'suggestion',NULL),('${MOV_RIC}',$1,50,'reconciled','${FATT}')`,[A]);
 await q(`INSERT INTO public.bank_reconciliations(id,company_id,transaction_id) VALUES('${RIC}',$1,'${MOV_RIC}')`,[A]);
 await actor();};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['000100','compatibility'],['000200','runtime'],['000300','delegation'],['000400','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20300131${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 const base='id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid';
 const tabelle:Record<string,string>={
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
 for(const f of['20300131025400_action_permissions_chat_silvio_corsi','20300131025500_action_permissions_commerciali','20300131025800_action_permissions_scadenzario_tesoreria'])
  await db.exec(readFileSync(`supabase/migrations/${f}.sql`,'utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('le 11 azioni sono conferibili, ambito azienda, non delegabili',run(async()=>{await db.exec('RESET ROLE');
 const r=(await q(`SELECT count(*)::int n,bool_and(scope_options=ARRAY['company']) azienda,bool_or(delegable) delega FROM private.authorization_actions WHERE grant_check='private.authorization_finanza_eligible(uuid,uuid,text)'::regprocedure`)).rows[0];
 expect(r).toEqual({n:11,azienda:true,delega:false});
}));
it('senza regole esplicite tutto passa',run(async()=>{await semina();await attese();}));
const casi=[...new Set(Object.values(OP).map(([d,n])=>`${d}.${n}`))];
it.each(casi)('%s negata ferma solo la sua scrittura',id=>run(async()=>{await semina();await save({[id]:'deny'});
 const[d,n]=id.split('.');await attese([d,Number(n)]);})());
it.each(DOMINI)('%s.1 negata: cascata solo dove la .1 è la consultazione',d=>run(async()=>{await semina();await save({[`${d}.1`]:'deny'});await attese([d,1]);})());
it('le scadenze dei documenti e i campi del pagamento restano liberi',run(async()=>{await semina();
 await save({'can_view_scadenzario.2':'deny','can_view_scadenzario.3':'deny'});
 await passa(`UPDATE public.scadenze SET amount=130 ${dove(SC_AUTO)}`);
 await passa(`DELETE FROM public.scadenze ${dove(SC_AUTO)}`);
 await passa(`INSERT INTO public.scadenze(company_id,amount,is_auto_generated,invoice_id) SELECT $1,10,true,'${FATT}' WHERE $2::uuid IS NOT NULL RETURNING id`);
 await passa(`UPDATE public.scadenze SET paid_amount=100,paid_date=current_date,status='pagata' ${dove(SC_MAN)}`);
 await negato(`UPDATE public.scadenze SET is_auto_generated=true,amount=1 ${dove(SC_MAN)}`);
}));
it('il motore delle proposte e i movimenti già collegati passano',run(async()=>{await semina();
 await save({'can_view_tesoreria.3':'deny','can_view_tesoreria.4':'deny','can_reconcile_bank_transactions.1':'deny','can_reconcile_bank_transactions.3':'deny'});
 await passa(`UPDATE public.bank_transactions SET reconciliation_suggestions='[]' ${dove(MOV)}`);
 await passa(`UPDATE public.bank_reconciliations SET notes='ok' ${dove(RIC)}`);
}));
it('la RPC di pagamento che collega è fermata per chi agisce',run(async()=>{await semina();
 await passa(`SELECT public.collega_prova('${MOV}','${FATT}') WHERE $1::uuid IS NOT NULL AND $2::uuid IS NOT NULL`);
 await save({'can_reconcile_bank_transactions.1':'deny'});
 await negato(`SELECT public.collega_prova('${MOV}','${FATT}') WHERE $1::uuid IS NOT NULL AND $2::uuid IS NOT NULL`);
}));
it('l’amministratore e il database passano',run(async()=>{await semina();
 await save(Object.fromEntries(DOMINI.flatMap(d=>[1,2,3].map(n=>[`${d}.${n}`,'deny']))));
 await actor(AUTH_ADMIN);await attese();await db.exec('RESET ROLE');await attese();
}));
