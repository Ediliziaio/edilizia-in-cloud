// PostgreSQL locale isolato. I servizi di identità sono simulati, le RPC
// di salvataggio FV e le migrazioni MCP sono quelle del repository.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {catalogoInterventi,preparaIntervento} from "../supabase/functions/platform-mcp/modelliVendita.mjs";
import { createFullFvTemplate } from "../supabase/functions/platform-mcp/modelloFv.mjs";
const sql = name => readFileSync(new URL("../supabase/migrations/"+name+".sql",import.meta.url),"utf8");
const db=new PGlite();
const company="10000000-0000-4000-8000-000000000001";
const actor="20000000-0000-4000-8000-000000000002";
const panel="30000000-0000-4000-8000-000000000003";
const inverter="40000000-0000-4000-8000-000000000004";
const one=async(q,args=[]) => (await db.query(q,args)).rows[0];
try {
  await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create type app_role as enum('super_admin');
  create function auth.uid() returns uuid language sql as $$select current_setting('test.actor')::uuid$$;
  set test.actor='${actor}';
  create function get_effective_company_id() returns uuid language sql as $$select '${company}'::uuid$$;
  create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select true$$;
  create function resolve_company_feature(uuid,text) returns table(access_level text) language sql as $$select 'enabled'::text$$;
  create function mcp_e_admin_azienda(uuid,uuid) returns boolean language sql as $$select false$$;
  create function mcp_authorize_principal(text,uuid) returns boolean language sql as $$select true$$;
  create function has_role(uuid,app_role) returns boolean language sql as $$select $1='${actor}'::uuid$$;
  create function admin_ha_uno_di(text[]) returns boolean language sql as $$select true$$;
  create function admin_azienda_consentita(uuid) returns boolean language sql as $$select true$$;
  create table mcp_oauth_grants(id uuid default gen_random_uuid(),user_id uuid,company_id uuid,client_name text,client_id text,invii boolean,livello text,ambito text default 'azienda',revoked_at timestamptz,unique(client_id,user_id,company_id));
  create table email_inbox(id uuid default gen_random_uuid(),thread_id text,user_id uuid,company_id uuid,subject text,
    from_name text,from_email text,received_at timestamptz,is_read boolean,mailbox_folder text default 'inbox',is_archived boolean,is_trashed boolean,status text,raw_text text);
  insert into email_inbox(thread_id,user_id,company_id,subject) values
    ('thread','${actor}','${company}','Visibile'),('altra','${actor}','${panel}','Altra azienda'),('altro','${panel}','${company}','Altro utente');
  create table article_families(company_id uuid,id uuid);
  create table quote_templates(company_id uuid,id uuid,is_active boolean,kind text);
  insert into article_families values('${company}','${panel}');
  insert into quote_templates values('${company}','${inverter}',true,'offerta');
  create table quotes(id uuid,company_id uuid,template_id uuid,quote_number text,status text,client_name text,client_email text,client_phone text,client_address text,
    title text,description text,tipo_lavoro text,indirizzo_lavori text,subtotal numeric,vat_amount numeric,total numeric,validity_days int,expires_at timestamptz,internal_notes text,created_by uuid);
  create table quote_items(quote_id uuid,company_id uuid,item_type text,name text,description text,quantity numeric,unit_price numeric,unit_of_measure text,vat_rate numeric,sort_order int,family_id uuid);
  create table staff_permissions(company_id uuid,user_id uuid,sola_lettura boolean,can_view_preventivi boolean,can_edit_preventivi boolean,only_assigned boolean,only_my_warehouse boolean);
  create function ai_is_service_role() returns boolean language sql as $$select true$$;
  create function silvio_context_actor_roles(uuid,uuid) returns text[] language sql as $$select array['company_admin']$$;
  alter table quotes add column prezzo_manuale numeric, add column prezzo_manuale_iva_pct numeric,
    add column discount_percent numeric, add column discount_amount numeric, add column updated_at timestamptz;
  alter table quote_items add column is_optional boolean default false,
    add column line_total numeric generated always as (round(quantity*unit_price,2)) stored;
  create table companies(id uuid,name text,phone text,email text,legal_city text,updated_at timestamptz,deleted_at timestamptz);
  insert into companies(id,name,updated_at) values('${company}','Demo','2026-01-01');
  create table admin_audit_log(user_id uuid,action text,target_type text,target_id text,details jsonb);
  create table bundle_prodotti(company_id uuid,id uuid);
  create table articoli_native(company_id uuid,id uuid,attivo boolean default true,categoria_fv text,descrizione text,prezzo_vendita numeric,prezzo_acquisto numeric,potenza_w numeric,potenza_kw numeric,capacita_kwh numeric,garanzia_anni int,marca_fv text,modello_fv text,unita_misura text);
  insert into articoli_native(company_id,id,categoria_fv,descrizione,prezzo_vendita,potenza_w) values
    ('${company}','${panel}','pannello','Modulo',100,500),('${company}','${inverter}','inverter','Inverter',900,null);
  `);
  const wave=sql("20261027120000_fv_modulo_wave1");
  for (const name of ["fv_progetti","fv_componenti_progetto","fv_manodopera_progetto","fv_servizi_progetto"]) {
    const start=wave.indexOf("CREATE TABLE IF NOT EXISTS public."+name+" (");
    assert.ok(start>=0);
    await db.exec(wave.slice(start,wave.indexOf("\n);",start)+3).replace(/ REFERENCES [\w.]+\(id\)(?: ON DELETE (?:CASCADE|SET NULL))?/gi,""));
  }
  await db.exec(`alter table fv_progetti add column modello_snapshot jsonb,add column cliente_nome text,add column cliente_tipo text,add column cliente_ragione_sociale text,
    add column analisi_consumi jsonb,add column riferimento_tetto jsonb,add column layout_overlay jsonb,
    add column kit_bundle_id uuid,add column kit_nome text,add column kit_prezzo numeric,add column prezzo_vendita_manuale numeric;`);
  const num=wave.indexOf("CREATE OR REPLACE FUNCTION public.fv_genera_numero_progetto");
  await db.exec(wave.slice(num,wave.indexOf("$$;",num)+3));
  const atomic=sql("20290430140000_fv_bollette_mappa_scenari");
  const pos=atomic.indexOf("create or replace function public.fv_save_configuration_atomic");
  await db.exec(atomic.slice(pos,atomic.indexOf("$$;",pos)+3));
  await db.exec(sql("20280923100000_quote_totals_rounding_parity"));
  await db.exec(sql("20261007160000_silvio_atomic_quote_draft"));
  await db.exec(sql("20291216063000_mcp_preventivi_personali"));
  await db.exec(sql("20291216063001_mcp_consensi_personali"));
  await db.exec("create function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;");
  await db.exec(sql("20291216063005_mcp_varianti_fv"));
  const inbox=await db.query("select last_subject from mcp_email_conversazioni($1,null,false,20)",[company]);
  assert.deepEqual(inbox.rows,[{last_subject:"Visibile"}]);
  const classico=(model,family)=>one("select mcp_bozza_con_modello($1,$2,$3,$4)",[company,actor,model,JSON.stringify({
    p_client_name:"Cliente",p_validity_days:30,p_default_vat_rate:22,p_items:[
      {name:"Articolo",quantity:2,unit_price:200,family_id:family},{name:"Posa",quantity:1,unit_price:100}
    ]
  })]);
  await classico(inverter,panel);
  await assert.rejects(classico(inverter,actor),/Articolo non disponibile/);
  await assert.rejects(classico(actor,panel),/Modello offerta non disponibile/);
  assert.deepEqual((await db.query("select template_id from quotes")).rows,[{template_id:inverter}]);
  assert.deepEqual((await db.query("select family_id from quote_items order by sort_order")).rows,[{family_id:panel},{family_id:null}]);
  // T03. Lo sconto viene applicato nel DB di prova separatamente dalla bozza.
  await db.exec("begin");
  await db.exec(`
    alter table quotes add column source text,add column contact_id uuid;
    create table marketing_contacts(id uuid,company_id uuid,email text,phone text);
    create table preventivo_impostazioni(company_id uuid,numero_prefisso text,numero_formato text);
    create table quote_number_counters(company_id uuid,anno int,ultimo int,primary key(company_id,anno));
    create function user_can_access_company(uuid) returns boolean language sql as $$select $1='${company}'::uuid$$;
  `);
  const numeratore=sql("20290312250000_numerazione_preventivi_senza_anno");
  await db.exec(numeratore.slice(numeratore.indexOf("CREATE OR REPLACE FUNCTION public.generate_quote_number"),numeratore.indexOf("$function$;")+11));
  await db.exec(sql("20281018150000_preventivo_da_silvio_numero_vero"));
  await one("select mcp_bozza_con_modello($1,$2,$3,$4)",[company,actor,inverter,JSON.stringify({
    p_client_name:"Rossi demo",p_client_address:"Via Esempio 1, Città Demo",p_validity_days:30,p_default_vat_rate:22,p_items:[
      {name:"Finestra",quantity:6,unit_price:600},{name:"Portafinestra",quantity:1,unit_price:900},
      {name:"Posa",quantity:7,unit_price:100}
    ]
  })]);
  await db.exec("update quotes set discount_percent=5 where client_name='Rossi demo'; select do_recalculate_quote_totals(id) from quotes where client_name='Rossi demo'");
  assert.deepEqual(await one("select (subtotal*100)::int base,(discount_amount*100)::int sconto,(vat_amount*100)::int iva,(total*100)::int totale from quotes where client_name='Rossi demo'"),
    {base:520000,sconto:26000,iva:108680,totale:602680});
  if(process.argv.includes("--pdf-classico")) {
    const quote=await one("select to_jsonb(q) dati from quotes q where client_name='Rossi demo'");
    assert.match(quote.dati.quote_number,/^OFF-\d{4}-001$/);
    const items=(await db.query("select to_jsonb(i) dati from quote_items i where quote_id=$1 order by sort_order",[quote.dati.id])).rows.map(r=>r.dati);
    const {provaPdfClassico}=await import("./mcp-pdf-classico.mjs");
    await provaPdfClassico(quote.dati,items);
  }
  await db.exec("rollback");
  console.log("OK · T03 preventivo classico SQL, 6026,80");
  const grant=client=>one("select mcp_oauth_upsert_grant($1,$2,'proponi',true)",[client,company]);
  await grant("Claude");await grant("ChatGPT");await grant("Claude");
  await db.exec(`set test.actor='${panel}'`);
  await grant("Claude");
  assert.deepEqual(await one("select count(*)::int as n,bool_or(invii) as invii from mcp_oauth_grants where revoked_at is null"),{n:3,invii:false});
  const update=()=>one("select mcp_modifica_anagrafica_azienda($1,'2026-01-01','Nome nuovo',null,null,null)",[company]);
  await assert.rejects(update(),/autorizzata/);
  await db.exec(`set test.actor='${actor}'`);
  await update();await assert.rejects(update(),/cambiata/);
  const componenti=[{articolo_id:panel,quantita:12,prezzo_unitario:100},{articolo_id:inverter,quantita:1,prezzo_unitario:900}];
  const create=(modelId,rows=componenti)=>one("select mcp_bozza_fotovoltaico($1,$2) as bozza",[company, JSON.stringify({
    cliente_nome:"Test",indirizzo:"Via Demo",pannelli_finali:16,potenza_finale_kwp:8,archetipo:modelId.startsWith("aziendale")?"pmi":"privato_prima",iva:22,ore_sole_annue:1300,consumo_annuo_kwh:4000,costo_kwh:0.25,
    servizi:[{descrizione:"Posa",quantita:1,prezzo_unitario:600}],componenti:rows,modello_snapshot:{companyId:company,version:1,modelId,capturedAt:new Date().toISOString(),template:createFullFvTemplate({},company,modelId)}
  })]);
  for (const model of ["nuovo","aziendale"]) {
    const {bozza}=await create(model);
    assert.equal(bozza.potenza_kwp,6);
    const importi=await one(`select round((select sum(quantita*prezzo_unitario_vendita) from fv_componenti_progetto where progetto_id=$1)
      +(select sum(quantita*prezzo_vendita) from fv_servizi_progetto where progetto_id=$1),2) as netto,iva_aliquota
      from fv_progetti where id=$1`,[bozza.progetto_id]);
    assert.equal(Number(importi.netto),2700);
    assert.equal(Number(importi.netto)*(1+Number(importi.iva_aliquota)),3294);
    const row=await one("select modello_snapshot->>'modelId' as modello, cliente_tipo, numero_pannelli_scelti as n from fv_progetti where id=$1",[bozza.progetto_id]);
    assert.deepEqual(row,{modello:model,cliente_tipo:model==="aziendale"?"azienda":"privato",n:12});
  }
  await assert.rejects(create("nuovo",[{...componenti[0],prezzo_unitario:120},componenti[1]]),/prezzo cambiato/);
  await assert.rejects(create("nuovo",[{...componenti[0],articolo_id:actor},componenti[1]]),/non disponibile/);
  assert.equal((await one("select count(*)::int as n from fv_progetti")).n,2);
  assert.equal((await one("select count(*)::int as n from fv_componenti_progetto")).n,4);
  await db.exec(`insert into articoli_native(company_id,id,categoria_fv,descrizione,prezzo_vendita,capacita_kwh) values ('${company}','${actor}','accumulo','Batteria',2000,5)`);
  await assert.rejects(create("accumulo",componenti),/accumulo/);
  for(const [modello,righe] of [["accumulo",[{articolo_id:actor,quantita:1,prezzo_unitario:2000}]],["ampliamento",[componenti[0]]],["componenti",[componenti[1]]],["manutenzione",[]],["aziendale-noleggio",componenti]]){
    const {bozza}=await create(modello,righe);
    assert.equal((await one("select modello_snapshot->>'modelId' as id from fv_progetti where id=$1",[bozza.progetto_id])).id,modello);
  }
  console.log("OK · consensi distinti, modifica admin, sette modelli FV e componenti");
  await db.exec(`
    create function genera_codice_progetto(p_company_id uuid,p_modulo text) returns text language sql as $$select p_modulo||'-1'$$;
    create table sr_progetti(id uuid default gen_random_uuid(),company_id uuid,created_by uuid,consulente_id uuid,code text default 'SR-1',stato text,
      cliente_nome text,cantiere_indirizzo text,iva_percentuale numeric(4,2),iva_inclusa boolean,modello_snapshot jsonb,esigenze jsonb,soluzione jsonb,
      perche_noi text[],incluso_investimento text[],prossimi_passi text[],valido_fino_giorni int);
    create table sr_serramenti_progetto(company_id uuid,progetto_id uuid,position int,tipologia text,tipologia_label text,larghezza_mm int,
      altezza_mm int,quantita int,prezzo_unitario numeric,prezzo_totale numeric,family_id uuid);
  `);
  const moduli={bagni:"bgn",tetti:"tet",ristrutturazione:"rst",climatizzazione:"clm",elettrico:"ele",piscine:"pis",pavimenti:"pav",termoidraulico:"idr"};
  for(const pref of Object.values(moduli)){
    await db.exec(`
      create table ${pref}_progetti(id uuid default gen_random_uuid(),company_id uuid,created_by uuid,code text,stato text,cliente_nome text,
        cantiere_indirizzo text,tipo_intervento text,iva_pct numeric,detrazione_pct numeric,modello_snapshot jsonb,
        totale_imponibile numeric,totale numeric,updated_at timestamptz);
      create table ${pref}_computo_voci(company_id uuid,progetto_id uuid,descrizione text,capitolo_nome text,unita_misura text,quantita numeric,
        prezzo_unitario numeric,importo numeric,famiglia_id uuid,ordine int);
    `);
  }
  for(const vincolo of [
    "20280925231500_modelli_preventivo_moduli_edili",
    "20280926230000_elettrico_quattro_interventi_in_piu",
    "20280926240000_termoidraulica_tre_interventi_in_piu",
    "20280926290000_giardini_al_motore_pavimenti",
    "20291214210101_servizi_modelli_rst",
  ])await db.exec(sql(vincolo));
  await db.exec(sql("20281025140000_computo_salva_atomico"));
  await db.exec(sql("20291216063004_mcp_interventi"));
  const voci=[{descrizione:"Fornitura",quantita:2,prezzo_unitario:100,unita:"pz",tipologia:"personalizzata",larghezza_mm:800,altezza_mm:1000,famiglia_id:panel}];
  const salva=async(modulo,modello,righe=voci)=>(await one("select mcp_bozza_intervento($1,$2,$3,$4,'Cliente','Via Test',22,$5) as esito",
    [company,modulo,JSON.stringify(modello.snapshot),modello.tipo??null,JSON.stringify(righe)])).esito;
  let provati=0;
  for(const i of catalogoInterventi){
    if(i.modulo==="fotovoltaico")continue;
    const modello=preparaIntervento(i.chiave,company,{});
    const esito=await salva(i.modulo,modello);
    assert.equal(esito.totale,244);
    const pref=moduli[i.modulo]??"sr";
    const salvato=await one(`select modello_snapshot->>'modelId' as modello, modello_snapshot#>>'{template,pdf_blocchi,modulo_intervento}' as layout from ${pref}_progetti where id=$1`,[esito.progetto_id]);
    assert.deepEqual(salvato,{modello:i.id,layout:i.id});
    const riga=await one(pref==="sr"?"select prezzo_totale as importo from sr_serramenti_progetto where progetto_id=$1":`select importo from ${pref}_computo_voci where progetto_id=$1`,[esito.progetto_id]);
    assert.equal(Number(riga.importo),200);
    provati++;
  }
  const modello=preparaIntervento("bagni/vasca-doccia",company,{});
  await assert.rejects(salva("tetti",modello),/Modello non valido/);
  await assert.rejects(salva("bagni",modello,[{...voci[0],famiglia_id:actor}]),/listino/);
  await db.exec("alter table bgn_computo_voci add constraint prova_rollback check (quantita<3)");
  await assert.rejects(salva("bagni",modello,[{...voci[0],quantita:4}]),/prova_rollback/);
  assert.equal((await one("select count(*)::int as n from bgn_progetti")).n,catalogoInterventi.filter(i=>i.modulo==="bagni").length);
  console.log("OK ·",provati,"modelli edili e serramenti, righe e rollback");
  await db.exec(`
    alter table staff_permissions add column can_view_order_amounts boolean;
    create table marketing_contacts(id uuid,company_id uuid,email text,first_name text,last_name text,company_name text,deleted_at timestamptz);
    create table marketing_opportunities(id uuid,company_id uuid,contact_id uuid,updated_at timestamptz,deleted_at timestamptz);
    insert into marketing_contacts values('${panel}','${company}','cliente@example.test','Cliente',null,null,null);
    insert into marketing_opportunities values('${inverter}','${company}','${panel}','2026-03-01Z',null);
  `);
  await db.exec(sql("20291216063008_mcp_collega_opportunita"));
  for(const [modulo,pref] of Object.entries({...moduli,serramenti:"sr",fotovoltaico:"fv"})){
    const col=pref==="fv"?"opportunita_crm_id":"opportunita_id";
    await db.exec(`alter table ${pref}_progetti add column if not exists updated_at timestamptz,
      add column if not exists cliente_id uuid, add column if not exists cliente_email text,
      add column if not exists deleted_at timestamptz, add column if not exists ${col} uuid;
      update ${pref}_progetti set updated_at='2026-03-01Z',cliente_nome='Cliente',cliente_email='cliente@example.test';`);
    const row=await one(`select id,modello_snapshot->>'modelId' as modello from ${pref}_progetti limit 1`);
    const collega=(c=panel,stamp="2026-03-01Z")=>one("select mcp_collega_opportunita($1,$2,$3,$4,'2026-03-01Z',$5,$6,$7) as id",
      [company,modulo,row.modello,row.id,inverter,stamp,c]);
    await db.exec(`insert into staff_permissions(company_id,user_id,only_assigned) values('${company}','${actor}',true)`);
    await assert.rejects(collega(),/non autorizzato/);
    await db.exec(`update staff_permissions set only_assigned=false,can_view_order_amounts=false where user_id='${actor}'`);
    await assert.rejects(collega(),/non autorizzato/);
    await db.exec(`delete from staff_permissions where user_id='${actor}' and company_id='${company}'`);
    await db.exec(`update marketing_opportunities set company_id='${panel}'`);
    await assert.rejects(collega(),/Trattativa/);
    await db.exec(`update marketing_opportunities set company_id='${company}'`);
    await assert.rejects(collega(actor),/Trattativa/);
    await assert.rejects(collega(panel,"2026-02-01Z"),/Trattativa/);
    await db.exec(`update ${pref}_progetti set cliente_email='altro@example.test'`);
    await assert.rejects(collega(),/Bozza/);
    await db.exec(`update ${pref}_progetti set cliente_email=null`);
    assert.equal((await collega()).id,row.id);
    assert.equal((await one(`select ${col} as opp from ${pref}_progetti where id=$1`,[row.id])).opp,inverter);
    await assert.rejects(collega(),/Bozza/);
    // Anche a parità di versione l'associazione esistente impedisce la sostituzione.
    await db.exec(`update ${pref}_progetti set updated_at='2026-03-01Z' where id='${row.id}'`);
    await assert.rejects(collega(),/Bozza/);
  }
  console.log("OK · CRM, 10 moduli, cliente, versioni e duplicati");


  await db.exec(`
    create schema if not exists private;
    create table private.agente_azioni_in_attesa(id uuid,kind text,principal_id uuid,actor_id uuid,company_id uuid,ambito text,
      tool_name text,stato text,scadenza timestamptz,decisa_il timestamptz,completata_il timestamptz,args jsonb);
    insert into private.agente_azioni_in_attesa
      select '${panel}','oauth',id,user_id,company_id,ambito,'crea_preventivo','approvata',now(),now(),null,'{"note":"riservato"}'
      from mcp_oauth_grants where user_id='${actor}' and client_id='Claude' and revoked_at is null;
  `);
  await db.exec(sql("20291216063003_mcp_stato_proposta"));
  const proposta=async(client,utente,azienda=company)=>(await one("select mcp_stato_proposta($1,id,$2,$3,'azienda') as stato from mcp_oauth_grants where user_id=$2 and client_id=$4 and revoked_at is null",[panel,utente,azienda,client])).stato;
  assert.equal((await proposta("Claude",actor)).stato,"approvata");
  assert.equal(JSON.stringify(await proposta("Claude",actor)).includes("riservato"),false);
  assert.equal(await proposta("ChatGPT",actor),null);
  assert.equal(await proposta("Claude",panel),null);
  assert.equal(await proposta("Claude",actor,panel),null);
  assert.equal((await one("select has_function_privilege('authenticated','public.mcp_stato_proposta(uuid,uuid,uuid,uuid,text)','execute') as consentito")).consentito,false);
  const coda = sql("20290901661000_mcp_livello_proponi");
  await db.exec(coda.slice(coda.indexOf("CREATE OR REPLACE FUNCTION public.agente_azione_decidi"),coda.indexOf("GRANT EXECUTE ON FUNCTION public.agente_azione_decidi")));
  await db.exec(`alter table private.agente_azioni_in_attesa add column decisa_da uuid, add column motivo_rifiuto text, add column creato_il timestamptz default now();
    insert into private.agente_azioni_in_attesa(id,kind,principal_id,actor_id,company_id,ambito,tool_name,stato,scadenza)
    values ('${inverter}','oauth','${actor}','${actor}',null,'piattaforma','proroga_prova','in_attesa',now()+interval '1 day');`);
  await db.exec(sql("20291225090001_mcp_proposte_personali"));
  const proprie=async(client,azienda=company)=>(await one("select mcp_proposte_personali(id,$1,$2,'azienda',0) as elenco from mcp_oauth_grants where user_id=$1 and client_id=$3 and revoked_at is null",[actor,azienda,client])).elenco;
  assert.equal((await proprie("Claude"))[0].id,panel);
  assert.deepEqual(await proprie("ChatGPT"),[]);
  assert.deepEqual(await proprie("Claude",panel),[]);
  assert.equal((await one("select has_function_privilege('authenticated','public.mcp_proposte_personali(uuid,uuid,uuid,text,integer)','execute') as consentito")).consentito,false);
  await assert.rejects(one("select agente_azione_decidi($1,'approva')",[inverter]),/altro amministratore/);
  assert.equal((await one("select stato from private.agente_azioni_in_attesa where id=$1",[inverter])).stato,"in_attesa");
  await db.exec(`update private.agente_azioni_in_attesa set actor_id='${panel}' where id='${inverter}'`);
  assert.equal((await one("select agente_azione_decidi($1,'approva') as esito",[inverter])).esito.stato,"approvata");
  assert.equal((await one("select agente_azione_decidi($1,'approva') as esito",[inverter])).esito.changed,false);
  console.log("OK · stato proposte isolato per collegamento, utente e azienda");
  // Testa la prenotazione reale, inclusi dedup e limiti del collegamento.
  const schemaRicevute=sql("20261008072044_mcp_connector_execution_safety");
  await db.exec(schemaRicevute.slice(schemaRicevute.indexOf("create table public.mcp_tool_requests ("),schemaRicevute.indexOf("create index mcp_tool_requests_quota")));
  await db.exec(`
   alter table mcp_tool_requests add column tool_name text, add column destinatario text;
   alter table private.agente_azioni_in_attesa add column request_id uuid;
   alter table mcp_oauth_grants add column tetto_per_strumento jsonb default '{}', add column tetto_destinatario_giorno int,
    add column rate_limit_per_minute int default 60, add column rate_limit_per_day int default 600, add column sensitive_actions_per_day int default 10;
  `);
  const limiti=sql("20290901662000_mcp_pausa_tetti_per_strumento");
  await db.exec(limiti.slice(limiti.indexOf("CREATE FUNCTION public.mcp_reserve_tool_call(")));
  await db.exec(sql("20291216063007_mcp_lavori"));
  const collegamento=async client=>(await one("select id from mcp_oauth_grants where user_id=$1 and client_id=$2 and revoked_at is null",[actor,client])).id;
  // T18. Lo stesso client cambia ambito, il secondo mantiene il suo consenso.
  const altro=await collegamento("ChatGPT");
  const attivi=async()=> (await db.query("select ambito,company_id from mcp_oauth_grants where user_id=$1 and client_id='Claude' and revoked_at is null",[actor])).rows;
  for(const id of [null,company,panel,null,company]){
    if(id) await one("select mcp_oauth_upsert_grant('Claude',$1,'proponi',false)",[id]);
    else await one("select mcp_oauth_upsert_grant_piattaforma('Claude')");
    assert.deepEqual(await attivi(),[{ambito:id?"azienda":"piattaforma",company_id:id}]);
    assert.equal(await collegamento("ChatGPT"),altro);
  }
  const claude=await collegamento("Claude"), gpt=await collegamento("ChatGPT");
  const prenota=async(hash="a",utente=actor)=> (await one(`select mcp_prenota_passo('oauth',$1,$2,repeat($3,64),false,'quotes:write',$4,$5,'crea_preventivo',null,$6,'azienda','{}') r`,[claude,panel,hash,company,utente,inverter])).r;
  const passi=async(id=claude,utente=actor,az=company,lavoro=inverter)=> (await one("select mcp_passi_lavoro($1,$2,$3,'azienda',$4,0) r",[id,utente,az,lavoro])).r;
  await assert.rejects(prenota("a",panel),/Collegamento/);
  await db.exec(`update mcp_oauth_grants set tetto_per_strumento='{"crea_preventivo":1}' where id='${claude}'`);
  assert.equal((await prenota()).cached,false);
  const secondo=await one(`select mcp_prenota_passo('oauth',$1,gen_random_uuid(),repeat('c',64),false,'quotes:write',$2,$3,'crea_preventivo',null,gen_random_uuid(),'azienda','{}') r`,[claude,company,actor]);
  assert.match(secondo.r.error,/Limite giornaliero/);
  assert.equal((await passi())[0].stato,"da_verificare");
  assert.equal((await prenota()).ok,false);
  assert.equal((await prenota("b")).ok,false);
  for(const altri of [await passi(gpt),await passi(claude,panel),await passi(claude,actor,panel),await passi(claude,actor,company,panel)])assert.deepEqual(altri,[]);
  await db.exec(`update mcp_tool_requests set completed_at=now(),response='{"content":"privato","_meta":{"eic_riferimenti":{"quote_id":"${inverter}"}}}'`);
  assert.equal((await prenota()).cached,true);
  assert.equal((await passi())[0].riferimenti.quote_id,inverter);
  assert.equal(JSON.stringify(await passi()).includes("privato"),false);
  await db.exec(`update private.agente_azioni_in_attesa set request_id='${panel}'`);
  assert.equal((await passi())[0].stato,"approvata");
  await db.exec("update private.agente_azioni_in_attesa set stato='in_attesa', scadenza=now()-interval '1 minute'");
  assert.equal((await passi())[0].stato,"scaduta");
  await db.exec(`update mcp_oauth_grants set revoked_at=now() where id='${claude}'`);
  assert.deepEqual(await passi(),[]);
  assert.equal((await one("select has_function_privilege('authenticated','public.mcp_passi_lavoro(uuid,uuid,uuid,text,uuid,integer)','execute') as consentito")).consentito,false);
  console.log("OK · passi MCP, interruzione, deduplica, scadenza, revoca e isolamento tra client");
  // Esegue anche la RPC DDT nativa su tabelle ridotte ai campi utilizzati.
  await db.exec(`

    create table warehouses(id uuid,company_id uuid,is_active boolean);
    create table purchase_orders(id uuid,company_id uuid,updated_at timestamptz,status text,supplier_id uuid,order_id uuid,delivery_warehouse_id uuid);
    create table purchase_order_items(id uuid,company_id uuid,purchase_order_id uuid,updated_at timestamptz,warehouse_id uuid,ripartito boolean,
      destinazioni_previste jsonb,quantity numeric,quantity_received numeric,sku text,description text,unit_of_measure text);
    create table ddt_ricezione(id uuid default gen_random_uuid(),company_id uuid,purchase_order_id uuid,order_id uuid,supplier_id uuid,destinazione text,
      ricezione_esplicita boolean,trasporto_a_cura_di text,porto text,warehouse_id uuid,numero_ddt text,data_ricezione date,quantita_ricevuta numeric,
      stato text,note text,created_by uuid,corriere text,targa_mezzo text,autista_nome text,autista_telefono text,ora_arrivo time,ora_partenza time,
      ricevuto_da_nome text,non_conformita text,has_damages boolean,ai_lettura jsonb,ai_confidenza numeric,ai_avvisi jsonb);
    create table ddt_ordini_acquisto(ddt_id uuid,purchase_order_id uuid,company_id uuid);
    create table ddt_righe(company_id uuid,ddt_ricezione_id uuid,posizione int,codice_articolo text,descrizione text,unita_misura text,quantita numeric,
      prezzo_unitario numeric,importo numeric,iva_percentuale numeric,order_item_id uuid,purchase_order_item_id uuid,abbinamento text,origine text,
      ai_originale jsonb,testo_grezzo text,note text);
    insert into warehouses values('${company}','${company}',true);
    insert into purchase_orders values('${panel}','${company}','2026-12-15T10:00Z','inviato','${actor}',null,'${company}');
    insert into purchase_order_items values('${inverter}','${company}','${panel}','2026-12-15T10:00Z',null,false,'[]',10,3,'A1','Modulo','pz');
  `);
  await db.exec(sql("20290504092700_ddt_ordini_e_residui_destinazioni").split("-- Un reso")[0]);
  await db.exec(sql("20291216063002_mcp_preavviso_ddt"));
  const r={riga_id:inverter,quantita:7,versione:"2026-12-15T10:00Z"};
  const registra=(righe,numero="B01",cid=company)=>one("select mcp_preavviso_ddt($1,$2,'2026-12-15T10:00Z',$3,'2026-12-16',$4) id",[cid,panel,numero,JSON.stringify(righe)]);
  await assert.rejects(registra([r],"B01",actor),/negato/);
  await db.exec(`insert into staff_permissions(company_id,user_id,only_my_warehouse) values('${company}','${actor}',true)`);
  await assert.rejects(registra([r]),/negato/);
  await db.exec(`update staff_permissions set only_my_warehouse=false where user_id='${actor}'`);
  await assert.rejects(registra([r,r]),/ripetute/);
  for(const cambio of [{quantita:8},{quantita:0.00001},{quantita:0},{riga_id:actor},{versione:"2026-12-14T10:00Z"}]){
    await assert.rejects(registra([{...r,...cambio}]),/residuo/);
  }
  const bolla=await registra([r]);
  assert.deepEqual(await one("select id,stato,created_by,quantita_ricevuta from ddt_ricezione"),{id:bolla.id,stato:"atteso",created_by:actor,quantita_ricevuta:"0"});
  assert.deepEqual(await one("select descrizione,quantita,purchase_order_item_id from ddt_righe"),{descrizione:"Modulo",quantita:"7",purchase_order_item_id:inverter});
  await assert.rejects(registra([r]," b01 "),/già presente/);
  assert.equal((await one("select count(*)::int n from ddt_ricezione")).n,1);
  assert.equal((await one("select quantity_received from purchase_order_items")).quantity_received,"3");
  console.log("OK · preavviso DDT, residui, versioni, isolamento e duplicati");
} catch(e) {console.error(e.message,e.where);process.exitCode=1;} finally {await db.close();}
