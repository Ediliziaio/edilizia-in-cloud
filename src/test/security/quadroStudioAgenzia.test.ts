/**
 * Quadro dello studio e riepilogo dell'agenzia: chi segue più aziende vede i
 * numeri solo di quelle che gli hanno aperto l'accesso, e solo finché è attivo.
 * SQL vero (docs/sql-proposte, non ancora applicato) su un database isolato.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STUDIO = id(1), CONTABILE = id(2), ESTRANEO = id(3), AGENTE = id(4);
const ALFA = id(11), BETA = id(12), GAMMA = id(13), DELTA = id(14);

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
  create schema auth; create schema private; create role authenticated; create role anon;
  grant usage on schema auth, public to authenticated, anon;
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true), '')::uuid$$;
  create table profiles(id uuid primary key, company_id uuid, is_blocked boolean);
  create function utente_bloccato() returns boolean language sql stable security definer as $$select coalesce((select is_blocked from public.profiles where id=auth.uid()),false)$$;
  create table staff_permissions(user_id uuid, company_id uuid, only_assigned boolean);
  create table companies(id uuid primary key, name text, logo_url text, legal_city text, is_platform_admin_company boolean);
  create table accountant_firms(id uuid, status text);
  create table accountant_firm_members(firm_id uuid, user_id uuid, role text, status text);
  create table accountant_company_access(firm_id uuid, company_id uuid, status text);
  create table multi_company_access(user_id uuid, company_id uuid, access_role text, status text, expires_at timestamptz);
  create function e_amministratore_di(p uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.multi_company_access m where m.user_id=auth.uid() and m.company_id=p and m.access_role='company_admin' and m.status='active')$$;
  create table permessi_test(user_id uuid, company_id uuid, permesso text);
  create table ristrette_test(company_id uuid);
  create function has_permission_for_company(_user_id uuid,_permission text,_company_id uuid) returns boolean language sql stable as
   $$select exists(select 1 from public.permessi_test p where p.user_id=_user_id and p.permesso=_permission and p.company_id=_company_id)$$;
  create function private.commercial_rpc_restricted(p_company uuid,p_entities uuid[]) returns boolean language sql stable as $$select exists(select 1 from public.ristrette_test where company_id=p_company)$$;
  create function private.commercial_reporting_value(uuid,uuid,numeric) returns numeric language sql stable as $$select $3$$;
  create table private.cg_fatture_vendite_iva_fonti(company_id uuid, tipo text, data_emissione date, imponibile_totale numeric, iva_totale numeric, stato text, deleted_at timestamptz);
  create table private.fattura_collisioni_pendenti(company_id uuid);
  create table fatture_ricevute(company_id uuid, tipo_documento text, data_fattura date, imponibile_totale numeric, iva_totale numeric, stato text);
  create table documenti_fiscali(company_id uuid, tipo text, stato text, sdi_stato text, deleted_at timestamptz);
  create table scadenze(company_id uuid, direction text, status text, amount numeric, paid_amount numeric, due_date date, is_previsionale boolean);
  create table fiscalita_impostazioni_iva(company_id uuid, anno int, periodicita text, regime text);
  create table marketing_contacts(id uuid primary key default gen_random_uuid(), company_id uuid, created_at timestamptz, deleted_at timestamptz, source text, source_channel text,
    meta_lead_id text, fbclid text, gclid text, meta_campaign_id text, google_campaign_id text, attr_campaign text);
  create table marketing_opportunities(id uuid primary key default gen_random_uuid(), company_id uuid, contact_id uuid, created_at timestamptz, updated_at timestamptz, won_at timestamptz, deleted_at timestamptz, status text, value numeric, next_action_date date);
  create table marketing_opportunity_stage_history(opportunity_id uuid, company_id uuid, stage_id uuid, entered_at timestamptz);
  create table marketing_contact_activities(contact_id uuid, company_id uuid, activity_type text, created_at timestamptz, created_by uuid);
  create table marketing_pipeline_stages(id uuid, name text);
  create table appointments(id uuid default gen_random_uuid(), company_id uuid, opportunity_id uuid, appointment_date date, status text, is_blocked_slot boolean, contact_id uuid);
  create table mkt_spesa_giornaliera(company_id uuid, canale text, giorno date, spesa numeric);
  create table mkt_spesa_inserzione(company_id uuid, campagna_id text, campagna_nome text, gruppo_id text, inserzione_id text, giorno date, spesa numeric, canale text default 'meta', obiettivo text, lead_dichiarati int);
  create table google_ads_insights_cache(company_id uuid, ad_group_id uuid, ad_id uuid, date_start date, cost_micros int8, campaign_id uuid);
  create table google_ads_campaigns(id uuid, company_id uuid, google_campaign_id text, name text);
  create function mkt_obiettivo_awareness(p text) returns boolean language sql immutable as $$select coalesce(p,'')='OUTCOME_AWARENESS'$$;
  create table campaign_costs(company_id uuid, date date, spend_amount numeric);
  create table integrations(company_id uuid, provider text, status text, updated_at timestamptz);
  `);
  await db.exec(readFileSync("docs/sql-proposte/20291216170000_quadro_studio_e_agenzia.sql", "utf8"));
  await db.exec(`
  insert into companies values('${ALFA}','Alfa Infissi',null,'Forlì',false),('${BETA}','Beta Bagni',null,'Torino',false),('${GAMMA}','Gamma Tetti',null,null,false),('${DELTA}','Delta Solar',null,null,false);
  insert into profiles values('${CONTABILE}',null,false),('${ESTRANEO}',null,false),('${AGENTE}',null,false);
  insert into accountant_firms values('${STUDIO}','active');
  insert into accountant_firm_members values('${STUDIO}','${CONTABILE}','owner','active');
  insert into accountant_company_access values('${STUDIO}','${ALFA}','active'),('${STUDIO}','${BETA}','invited'),('${STUDIO}','${GAMMA}','suspended');
  insert into private.cg_fatture_vendite_iva_fonti values
   ('${ALFA}','fattura','2026-11-01',1000,220,'emessa',null),('${ALFA}','nota_credito','2026-11-30',100,22,'emessa',null),
   ('${ALFA}','fattura','2026-11-10',9999,0,'bozza',null),('${ALFA}','proforma','2026-11-10',9999,0,'emessa',null),
   ('${ALFA}','fattura','2026-10-15',500,110,'pagata',null),('${BETA}','fattura','2026-11-01',7777,1,'emessa',null);
  insert into fatture_ricevute values('${ALFA}','TD01','2026-11-05',400,88,'non_letta'),('${ALFA}','TD04','2026-11-06',-50,-11,'contabilizzata'),('${ALFA}','TD17','2026-11-07',900,0,'letta');
  insert into documenti_fiscali values('${ALFA}','fattura','bozza',null,null),('${ALFA}','fattura','emessa','NS',null),('${ALFA}','ddt','bozza',null,null);
  insert into scadenze values('${ALFA}','entrata','parziale',300,100,'2020-01-01',false),('${ALFA}','uscita','da_pagare',80,0,'2020-01-01',false),('${ALFA}','entrata','pagata',900,0,'2020-01-01',false);
  insert into fiscalita_impostazioni_iva values('${ALFA}',2020,'trimestrale','ordinario');
  insert into multi_company_access values('${AGENTE}','${ALFA}','company_staff','active',null),('${AGENTE}','${BETA}','company_staff','active',null),
   ('${AGENTE}','${GAMMA}','company_admin','active','2020-01-01'),('${AGENTE}','${DELTA}','company_staff','active',null);
  insert into permessi_test values('${AGENTE}','${ALFA}','can_view_marketing_reports'),('${AGENTE}','${GAMMA}','can_view_marketing_reports'),('${AGENTE}','${DELTA}','can_view_marketing_dashboard');
  insert into ristrette_test values('${DELTA}');
  insert into marketing_contacts(id,company_id,created_at,source,meta_lead_id,meta_campaign_id,attr_campaign) values
   ('${id(101)}','${ALFA}','2026-11-30 23:30+01','Meta Lead Ads','m1','c1','Infissi autunno'),('${id(102)}','${ALFA}','2026-11-02 10:00+01','form sito',null,null,null),
   ('${id(103)}','${ALFA}','2026-12-01 00:30+01','form sito',null,null,null),('${id(104)}','${ALFA}','2026-11-03 10:00+01','fatturazione elettronica',null,null,null);
  insert into marketing_contacts(company_id,created_at,source) values('${BETA}','2026-11-05','form'),('${DELTA}','2026-11-05','form');
  insert into marketing_opportunities(id,company_id,contact_id,created_at,updated_at,won_at,status,value) values
   ('${id(201)}','${ALFA}','${id(101)}','2026-11-30 12:00+01','2026-11-30','2026-11-30 15:00+01','won',12000),
   ('${id(202)}','${ALFA}','${id(102)}','2026-11-02 10:00+01','2026-11-02',null,'open',null);
  insert into marketing_pipeline_stages values('${id(301)}','Appuntamento fissato');
  insert into marketing_opportunity_stage_history values('${id(201)}','${ALFA}','${id(301)}','2026-11-30 14:00+01');
  insert into mkt_spesa_giornaliera values('${ALFA}','meta','2026-11-30',300),('${ALFA}','meta','2026-12-01',50);
  insert into mkt_spesa_inserzione values('${ALFA}','c1','Infissi autunno',null,null,'2026-11-30',300),('${ALFA}','c1','Infissi autunno','g1',null,'2026-11-30',300),
   ('${ALFA}','c1','Infissi autunno','g1','a1','2026-11-30',180),('${ALFA}','c1','Infissi autunno','g1','a2','2026-11-30',120);
  `);
}, 60_000);
afterAll(() => db?.close());
beforeEach(() => db.exec("reset role"));

async function come<T>(utente: string, sql: string, valori: unknown[]) {
  await db.exec(`select set_config('test.uid','${utente}',false); set role authenticated`);
  return (await db.query<T>(sql, valori)).rows;
}
const quadro = (u: string) => come<Record<string, unknown>>(u, "select * from studio_quadro_clienti($1,'2026-11-01','2026-11-30')", [STUDIO]);
const agenzia = (u: string) => come<Record<string, unknown>>(u, "select * from agenzia_riepilogo_clienti('2026-11-01','2026-11-30')", []);

describe("quadro dello studio", () => {
  it("mostra solo le deleghe attive: niente numeri da inviti o deleghe sospese", async () => {
    expect((await quadro(CONTABILE)).map((r) => r.company_id)).toEqual([ALFA]);
    expect(await quadro(ESTRANEO)).toEqual([]);
  });
  it("note di credito in meno, bozze e proforma fuori, autofatture escluse dagli acquisti", async () => {
    const [r] = await quadro(CONTABILE);
    expect([r.emesse, +r.emesse_imponibile!, +r.emesse_iva!, +r.emesse_imponibile_prec!].map(Number)).toEqual([2, 900, 198, 500]);
    expect([r.ricevute, r.ricevute_imponibile, r.ricevute_iva, r.da_contabilizzare].map(Number)).toEqual([2, 350, 77, 1]);
    expect([r.bozze, r.scartate, r.incassi_scaduti, r.pagamenti_scaduti].map(Number)).toEqual([1, 1, 200, 80]);
    expect(r.iva_periodicita).toBe("trimestrale");
  });
});

describe("riepilogo dell'agenzia", () => {
  it("accesso scaduto: l'azienda sparisce; senza permesso o limitato: il nome sì, i numeri no", async () => {
    const righe = await agenzia(AGENTE);
    expect(righe.map((r) => [r.nome, r.livello])).toEqual([["Alfa Infissi", "completo"], ["Beta Bagni", "senza_permesso"], ["Delta Solar", "limitato"]]);
    expect(righe.slice(1).every((r) => Number(r.lead) === 0 && r.giorni_senza_lead === null)).toBe(true);
    expect(await agenzia(ESTRANEO)).toEqual([]);
  });
  it("conta i lead col giorno di Roma ed esclude le anagrafiche nate dalle fatture", async () => {
    const r = (await agenzia(AGENTE))[0];
    expect([r.lead, r.lead_meta, r.lead_sito, r.appuntamenti, r.vendite, r.valore_vendite, r.spesa_meta].map(Number)).toEqual([2, 1, 1, 1, 1, 12000, 300]);
    expect([r.opportunita, r.lavorate, r.ferme, r.ore_primo_contatto].map(Number)).toEqual([2, 1, 1, 2]);
    const serie = r.lead_giorni as { giorno: string; lead: number }[];
    expect(serie).toHaveLength(30);
    expect(serie[29]).toEqual({ giorno: "2026-11-30", lead: 1 });
  });
  it("campagne: spesa contata una volta sola e vendite nate da quei lead", async () => {
    const sql = "select * from agenzia_campagne_cliente($1,'2026-11-01','2026-11-30')";
    const [c, ...altre] = await come<Record<string, unknown>>(AGENTE, sql, [ALFA]);
    expect(altre).toEqual([]);
    expect([c.campagna, ...[c.lead, c.vendite, c.valore, c.spesa].map(Number)]).toEqual(["Infissi autunno", 1, 1, 12000, 300]);
    for (const azienda of [BETA, GAMMA, DELTA]) await expect(come(AGENTE, sql, [azienda])).rejects.toThrow(/Accesso negato/);
  });
});

it("chi non è entrato o è bloccato non legge niente", async () => {
  await expect(agenzia("")).rejects.toThrow(/Accesso negato/);
  await db.exec("reset role; update profiles set is_blocked=true where id='" + AGENTE + "'");
  await expect(agenzia(AGENTE)).rejects.toThrow(/Accesso negato/);
  await db.exec("reset role; set role anon");
  await expect(db.query("select * from agenzia_riepilogo_clienti('2026-11-01','2026-11-30')")).rejects.toThrow(/permission denied/);
});
