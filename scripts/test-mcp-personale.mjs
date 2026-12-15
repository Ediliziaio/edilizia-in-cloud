// PostgreSQL locale isolato. I servizi di identità sono simulati, le RPC
// di salvataggio FV e le migrazioni MCP sono quelle del repository.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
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
  create function do_recalculate_quote_totals(uuid) returns void language sql as $$select$$;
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
  await db.exec(sql("20261007160000_silvio_atomic_quote_draft"));
  await db.exec(sql("20291215151000_mcp_preventivi_personali"));
  await db.exec(sql("20291215151100_mcp_consensi_personali"));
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
    cliente_nome:"Test",indirizzo:"Via Demo",archetipo:modelId==="nuovo"?"privato_prima":"pmi",iva:22,ore_sole_annue:1300,consumo_annuo_kwh:4000,costo_kwh:0.25,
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
  console.log("OK · consensi distinti, modifica admin, modelli FV e componenti");
} catch(e) {console.error(e.message,e.where);process.exitCode=1;} finally {await db.close();}
