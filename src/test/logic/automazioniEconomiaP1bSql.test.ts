// @vitest-environment node
// Simulazione locale della seconda bozza:
// docs/automazioni/bozze-database/pronte/20291222105000_automazioni_economia_fatture_banca.sql
// (caricata dopo la prima). Database vero (PGlite), tabelle ridotte all'osso: nessun database
// remoto, nessun invio. Fatture native, regole banca, scala dei solleciti, rate, varianti,
// esiti di tesoreria, ordini al fornitore, e il limite di data sui due controlli periodici.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ECONOMIA_DATI_MANCANTI, ECONOMIA_TRIGGERS, ECONOMIA_TRIGGERS_B, ECONOMIA_TRIGGER_EVENT_MAP_B, passoSollecitoDovuto,
} from "@/lib/automations/economiaCatalog";

const PRIMA = "docs/automazioni/bozze-database/pronte/20291222104000_automazioni_economia_eventi.sql";
const BOZZA = "docs/automazioni/bozze-database/pronte/20291222105000_automazioni_economia_fatture_banca.sql";
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [AZ, MUTA] = [1, 2].map(id);
const OGGI = "2026-12-18";
let db: PGlite;

type Evento = { trigger_event: string; entity_id: string; entity_type: string; payload: Record<string, unknown> };
async function eventi(evento?: string, company = AZ): Promise<Evento[]> {
  const r = await db.query<Evento>(
    `select trigger_event, entity_id, entity_type, payload from automation_trigger_events
      where company_id = $1 and ($2::text is null or trigger_event = $2) order by ordine`, [company, evento ?? null]);
  return r.rows;
}
const uno = async <T,>(sql: string, p: unknown[] = []) => (await db.query<{ v: T }>(sql, p)).rows[0]?.v as T;

beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private;
    create table companies(id uuid primary key);
    create table orders(id uuid primary key, company_id uuid, order_code text, status text, deleted_at timestamptz, updated_at timestamptz default now());
    create table automation_flows(id uuid primary key default gen_random_uuid(), company_id uuid, status text, deleted_at timestamptz);
    create table automation_trigger_events(id uuid primary key default gen_random_uuid(), company_id uuid not null, trigger_event text not null,
      entity_id text not null, entity_type text not null default 'contact', payload jsonb default '{}', processed boolean not null default false,
      created_at timestamptz not null default now(), dedup_key text, ordine bigserial);
    create unique index automation_event_occurrence_unique on automation_trigger_events(dedup_key) where dedup_key is not null;
    create table ordine_margine_stato(order_id uuid primary key, company_id uuid not null, margine numeric(14,2), margine_perc numeric(6,2),
      semaforo text not null, soglia_perc numeric(6,2), ultima_causa text, valutato_at timestamptz not null default now());
    create table private.office_order_economics_base(id uuid primary key, company_id uuid, order_code text, consuntivo numeric,
      percentuale_avanzamento numeric, movimenti_magazzino_senza_costo bigint);
    create function private.costo_previsto_commesse_raw(p_ids uuid[]) returns table(order_id uuid, costo_previsto numeric, lavorazioni integer, parziale boolean)
      language sql stable as $$ select null::uuid, null::numeric, 0, false where false $$;
    create table order_installments(id uuid primary key, order_id uuid, documento_fiscale_id uuid, invoice_id uuid, is_paid boolean default false,
      paid_date date, label text, position integer, amount numeric, expected_date date);
    create table sal_records(id uuid primary key, company_id uuid, order_id uuid, installment_id uuid, numero_sal integer, importo_totale numeric,
      stato text, maturato_il timestamptz, data_emissione date, created_at timestamptz default now());
    create table fatture_ricevute(id uuid primary key default gen_random_uuid(), company_id uuid, company_cost_id uuid, stato text, tipo_documento text,
      data_fattura date, totale_documento numeric);
    create function e_nota_credito_ricevuta(p text) returns boolean language sql immutable as $$ select false $$;
    create table employees(id uuid primary key, company_id uuid, costo numeric);
    create table hr_profili(id uuid primary key default gen_random_uuid(), company_id uuid, employee_id uuid, attivo boolean default true);
    create function private.costo_orario_da_scheda(e public.employees) returns numeric language sql stable as $$ select e.costo $$;
    create table scadenze_saldi_operativi(id uuid primary key, company_id uuid, direction text, description text, amount numeric, paid_amount numeric,
      due_date date, status text, is_previsionale boolean default false, piano_nc_da_verificare boolean default false,
      invoice_id uuid, order_id uuid, contact_id uuid, rata_numero integer);
    create table public.operazioni_eccezioni(id uuid primary key default gen_random_uuid(), company_id uuid not null, tipo text not null,
      origine_id uuid not null, commessa_id uuid, responsabile uuid, scadenza date not null, titolo text not null, dati jsonb not null,
      aperta_il timestamptz not null default now(), aggiornata_il timestamptz not null default now(), chiusa_il timestamptz);

    -- tabelle della seconda parte
    create table documenti_fiscali(id uuid primary key, company_id uuid not null, tipo text not null default 'fattura', stato text not null default 'bozza',
      numero text, data_emissione date, data_scadenza date, totale_documento numeric, totale_da_pagare numeric, importo_pagato numeric,
      pagato_at timestamptz, ordine_id uuid, anagrafica_id uuid, deleted_at timestamptz, sdi_stato text, sdi_errori jsonb,
      sdi_identificativo text, sdi_id_trasmissione text);
    create table bank_alert_rules(id uuid primary key, company_id uuid, rule_type text, threshold numeric, days_threshold integer, is_active boolean default true);
    create table bank_accounts(id uuid primary key, company_id uuid, display_name text, account_name text, iban text, current_balance numeric, is_active boolean default true);
    create table bank_transactions(id uuid primary key, company_id uuid, account_id uuid, amount numeric, transaction_type text, booking_date date,
      counterparty_name text, creditor_name text, merchant_name text, description text, reconciliation_status text default 'pending');
    create table bank_connections(id uuid primary key, company_id uuid, institution_name text, expires_at timestamptz);
    create table invoices(id uuid primary key, company_id uuid, invoice_number text, status text, total numeric, paid_amount numeric,
      document_type text default 'invoice', credited_invoice_id uuid, deleted_at timestamptz);
    create table dunning_actions(id uuid primary key default gen_random_uuid(), company_id uuid, invoice_id uuid, step_n integer, scheduled_at timestamptz,
      channel text, ai_tone text, executed_at timestamptz, outcome text);
    create table ordini_variazione(id uuid primary key, company_id uuid, order_id uuid, numero_odv integer, titolo text, status text default 'bozza',
      impatto_economico numeric, impatto_giorni integer, approval_channel text);
    create table tesoreria_esiti_storia(id bigserial primary key, company_id uuid, transaction_id uuid, esito text, natura text, regola text,
      evento text not null default 'calcolo', da uuid);
    create table purchase_orders(id uuid primary key, company_id uuid, oda_number text, supplier_id uuid, order_id uuid, total numeric, status text,
      sent_at timestamptz, confirmed_at timestamptz, expected_delivery_date date, actual_delivery_date date);
  `);
  await db.exec(readFileSync(PRIMA, "utf8"));
  await db.exec(readFileSync(BOZZA, "utf8"));
  await db.query(`insert into companies(id) values ($1),($2)`, [AZ, MUTA]);
});

beforeEach(async () => {
  await db.exec(`
    truncate automation_trigger_events, automation_flows, orders, order_installments, documenti_fiscali, bank_alert_rules, bank_accounts,
      bank_transactions, bank_connections, invoices, dunning_actions, ordini_variazione, tesoreria_esiti_storia, purchase_orders,
      private.regole_banca_stato, private.automazioni_economia_giri cascade;
  `);
  await db.query(`insert into automation_flows(company_id, status) values ($1,'published'),($2,'draft')`, [AZ, MUTA]);
});

afterAll(async () => { await db?.close(); });

describe("catalogo ↔ seconda bozza", () => {
  const sql = readFileSync(BOZZA, "utf8");
  const codice = sql.replace(/--.*$/gm, "");
  it("ogni evento del catalogo compare nella bozza, e gli id non si ripetono fra le due parti", () => {
    for (const t of ECONOMIA_TRIGGERS_B) expect(codice, t.event).toContain(`'${t.event}'`);
    const tutti = [...ECONOMIA_TRIGGERS, ...ECONOMIA_TRIGGERS_B];
    expect(new Set(tutti.map((t) => t.id)).size).toBe(tutti.length);
    expect(new Set(tutti.map((t) => t.event)).size).toBe(tutti.length);
    expect(Object.keys(ECONOMIA_TRIGGER_EVENT_MAP_B)).toHaveLength(ECONOMIA_TRIGGERS_B.length);
  });
  it("la bozza non scrive sulle tabelle esistenti: solo eventi e le proprie memorie", () => {
    const scritture = [...codice.matchAll(/\b(insert into|update|delete from)\s+([a-z_.]+)/gi)].map((m) => m[2].toLowerCase())
      .filter((t) => t !== "of" && t !== "set"); // «after update of …» dei trigger, «do update set» degli upsert
    expect([...new Set(scritture)].sort()).toEqual(["private.automazioni_economia_giri", "private.regole_banca_stato"]);
    expect(codice).not.toMatch(/cron\.schedule|net\.http|invoice_payments|fattura_ledger/i);
  });
  it("i dati che non esistono sono solo elencati, non costruiti", () => {
    const voci = ECONOMIA_DATI_MANCANTI.map((v) => v.voce).join(" ");
    for (const parola of ["limite di credito", "RiBa", "SDD", "Piano di rientro"]) expect(voci).toContain(parola);
    expect(codice).not.toMatch(/riba|sdd|limite_credito|piano_rientro/i);
  });
});

describe("limite di data sui controlli periodici (correzione di sicurezza)", () => {
  const src = readFileSync("supabase/functions/check-scheduled-triggers/index.ts", "utf8");
  const blocco = (nome: string) => src.slice(src.indexOf(`case "${nome}": {`), src.indexOf("break;", src.indexOf(`case "${nome}": {`)));
  it("«fattura scaduta» non guarda più indietro del limite", () => {
    const b = blocco("invoice_overdue");
    expect(b).toMatch(/periodicLowerBound\(cfg, flow\.config_json, giorni\)\s*\?\? scheduledRomeDate\(-\(giorni \+ PREGRESSO_MAX_GIORNI\)\)/);
    expect(b).toContain('.gte("due_date", dalFatture)');
  });
  it("«ordine in ritardo» non guarda più indietro del limite", () => {
    const b = blocco("order_overdue");
    expect(b).toMatch(/periodicLowerBound\(cfg, flow\.config_json, giorniTolleranza\)/);
    expect(b).toContain('.gte("expected_date", dalOrdini)');
  });
  it("il limite predefinito è di 60 giorni", () => {
    expect(src).toMatch(/const PREGRESSO_MAX_GIORNI = 60;/);
  });
});

describe("fatture native", () => {
  async function fattura(n: number, over: Record<string, unknown> = {}) {
    const r = { company_id: AZ, tipo: "fattura", stato: "bozza", totale: 1000, pagato: 0, scadenza: "2026-12-31", ...over };
    await db.query(`insert into documenti_fiscali(id, company_id, tipo, stato, numero, data_emissione, data_scadenza, totale_documento, totale_da_pagare, importo_pagato, ordine_id)
      values ($1,$2,$3,$4,$5,'2026-12-01',$6,$7,$7,$8,$9)`, [id(n), r.company_id, r.tipo, r.stato, `FT-${n}`, r.scadenza, r.totale, r.pagato, id(900)]);
  }
  const stato = (n: number, s: string, extra = "") => db.query(`update documenti_fiscali set stato=$2 ${extra} where id=$1`, [id(n), s]);

  it("emessa una volta sola, anche se poi passa per invio e consegna", async () => {
    await fattura(100);
    expect(await eventi()).toHaveLength(0); // la bozza non è un evento
    await stato(100, "in_invio");
    await stato(100, "inviata_sdi");
    await stato(100, "consegnata");
    const ev = await eventi("fiscal_document_issued");
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ entity_id: id(100), entity_type: "documento_fiscale" });
    expect(ev[0].payload).toMatchObject({ numero: "FT-100", totale_documento: 1000, residuo: 1000, order_id: id(900) });
  });

  it("incasso parziale e poi saldo", async () => {
    await fattura(101, { stato: "emessa" });
    await db.query(`update documenti_fiscali set importo_pagato=400, stato='parzialmente_pagata' where id=$1`, [id(101)]);
    await db.query(`update documenti_fiscali set importo_pagato=1000, stato='pagata', pagato_at='2026-12-10 10:00+01' where id=$1`, [id(101)]);
    const parziale = await eventi("fiscal_document_partially_paid");
    expect(parziale).toHaveLength(1);
    expect(parziale[0].payload).toMatchObject({ incasso: 400, residuo: 600 });
    const pagata = await eventi("fiscal_document_paid");
    expect(pagata).toHaveLength(1);
    expect(pagata[0].payload).toMatchObject({ residuo: 0, importo_pagato: 1000 });
  });

  it("scartata dal Sistema di Interscambio", async () => {
    await fattura(102, { stato: "inviata_sdi" });
    await db.query(`update documenti_fiscali set sdi_stato='NS', sdi_identificativo='123', sdi_errori='["00404"]' where id=$1`, [id(102)]);
    await db.query(`update documenti_fiscali set sdi_stato='NS' where id=$1`, [id(102)]); // ripetuto: niente
    const ev = await eventi("fiscal_document_rejected");
    expect(ev).toHaveLength(1);
    expect(ev[0].payload).toMatchObject({ sdi_stato: "NS", sdi_errori: ["00404"] });
  });

  it("note di credito, documenti di trasporto e altre aziende non emettono", async () => {
    await fattura(103, { tipo: "nota_credito" });
    await stato(103, "emessa");
    await fattura(104, { tipo: "ddt" });
    await stato(104, "emessa");
    await fattura(105, { company_id: MUTA });
    await stato(105, "emessa");
    expect(await eventi()).toHaveLength(0);
    expect(await eventi(undefined, MUTA)).toHaveLength(0);
  });

  it("scaduta a gradini, col residuo, senza pregresso; si ferma se saldata", async () => {
    const giro = (oggi: string) => uno<number>(`select private.automazioni_fatture_native_scadute_giro($1, $2::date) v`, [AZ, oggi]);
    await fattura(106, { stato: "consegnata", scadenza: "2026-11-30", pagato: 250 });
    await fattura(107, { stato: "emessa", scadenza: "2025-01-31" }); // vecchia di due anni
    await fattura(108, { stato: "bozza", scadenza: "2026-11-30" });
    await fattura(109, { stato: "pagata", scadenza: "2026-11-30", pagato: 1000 });
    expect(await giro("2026-11-30")).toBe(0);
    expect(await giro("2026-12-01")).toBe(1);
    expect(await giro("2026-12-02")).toBe(0);
    expect(await giro("2026-12-07")).toBe(1);
    await db.query(`update documenti_fiscali set importo_pagato=1000, stato='pagata' where id=$1`, [id(106)]);
    expect(await giro("2026-12-15")).toBe(0);
    const ev = await eventi("fiscal_document_overdue");
    expect(ev.map((e) => [e.entity_id, e.payload.gradino])).toEqual([[id(106), 1], [id(106), 7]]);
    expect(ev[0].payload).toMatchObject({ residuo: 750, giorni_scaduta: 1 });
  });
});

describe("regole di avviso bancario", () => {
  const giro = (oggi = OGGI) => uno<number>(`select private.automazioni_regole_banca_giro($1, $2::date) v`, [AZ, oggi]);
  const regola = (n: number, tipo: string, soglia: number | null, giorni: number | null, attiva = true) =>
    db.query(`insert into bank_alert_rules(id, company_id, rule_type, threshold, days_threshold, is_active) values ($1,$2,$3,$4,$5,$6)`,
      [id(n), AZ, tipo, soglia, giorni, attiva]);

  it("saldo sotto soglia: avvisa al superamento, non ogni giorno, e riparte quando il saldo risale", async () => {
    await regola(200, "balance_below", 5000, null);
    await db.query(`insert into bank_accounts(id, company_id, display_name, current_balance) values ($1,$2,'Conto principale',8000),($3,$2,'Conto chiuso',10)`, [id(201), AZ, id(202)]);
    await db.query(`update bank_accounts set is_active=false where id=$1`, [id(202)]);
    expect(await giro()).toBe(0);
    await db.query(`update bank_accounts set current_balance=3200 where id=$1`, [id(201)]);
    expect(await giro("2026-12-18")).toBe(1);
    expect(await giro("2026-12-19")).toBe(0); // ancora sotto: niente
    await db.query(`update bank_accounts set current_balance=9000 where id=$1`, [id(201)]);
    expect(await giro("2026-12-20")).toBe(0); // risalito: si riarma
    await db.query(`update bank_accounts set current_balance=100 where id=$1`, [id(201)]);
    expect(await giro("2026-12-21")).toBe(1);
    const ev = await eventi("bank_balance_below");
    expect(ev[0]).toMatchObject({ entity_id: AZ, entity_type: "company" });
    expect(ev[0].payload).toMatchObject({ conto: "Conto principale", saldo: 3200, soglia: 5000 });
  });

  it("uscita importante: solo addebiti recenti sopra soglia, una volta per movimento", async () => {
    await regola(210, "large_debit", 2000, null);
    await db.query(`insert into bank_transactions(id, company_id, account_id, amount, transaction_type, booking_date, counterparty_name) values
      ($1,$2,$5,-3500,'debit','2026-12-17','Fornitore Rossi'),
      ($3,$2,$5,-900,'debit','2026-12-17','Piccola spesa'),
      ($4,$2,$5,9000,'credit','2026-12-17','Cliente'),
      ($6,$2,$5,-8000,'debit','2026-10-01','Vecchio')`, [id(211), AZ, id(212), id(213), id(201), id(214)]);
    expect(await giro()).toBe(1);
    expect(await giro()).toBe(0);
    const ev = await eventi("bank_large_debit");
    expect(ev[0].payload).toMatchObject({ transaction_id: id(211), importo: 3500, controparte: "Fornitore Rossi" });
  });

  it("movimenti non riconciliati: un riepilogo a settimana", async () => {
    await regola(220, "unreconciled_days", null, 10);
    await db.query(`insert into bank_transactions(id, company_id, amount, transaction_type, booking_date, reconciliation_status) values
      ($1,$2,-100,'debit','2026-12-01','pending'), ($3,$2,250,'credit','2026-11-20','pending'),
      ($4,$2,-70,'debit','2026-12-15','pending'), ($5,$2,-70,'debit','2026-11-20','reconciled')`, [id(221), AZ, id(222), id(223), id(224)]);
    expect(await giro("2026-12-18")).toBe(1);
    expect(await giro("2026-12-19")).toBe(0);
    expect(await giro("2026-12-22")).toBe(1);
    expect((await eventi("bank_unreconciled_transactions"))[0].payload).toMatchObject({ movimenti: 2, importo_totale: 350, giorni: 10 });
  });

  it("collegamento in scadenza; le regole spente non fanno niente", async () => {
    await regola(230, "connection_expiring", null, 7);
    await regola(231, "balance_below", 999999, null, false);
    await db.query(`insert into bank_accounts(id, company_id, display_name, current_balance) values ($1,$2,'Conto',10)`, [id(232), AZ]);
    await db.query(`insert into bank_connections(id, company_id, institution_name, expires_at) values
      ($1,$2,'Banca Uno','2026-12-22 12:00+01'), ($3,$2,'Banca Due','2027-03-01 12:00+01')`, [id(233), AZ, id(234)]);
    expect(await giro()).toBe(1);
    expect(await giro("2026-12-19")).toBe(0);
    expect(await eventi("bank_balance_below")).toHaveLength(0);
    expect((await eventi("bank_connection_expiring"))[0].payload).toMatchObject({ banca: "Banca Uno", giorni_mancanti: 4 });
  });
});

describe("scala dei solleciti: segnale e regola, nessun invio", () => {
  it("la regola del passo dovuto è la stessa sul database e nel catalogo", async () => {
    const passi = [0, 7, 15, 30, 45];
    for (const [giorni, atteso] of [[-1, null], [0, 1], [6, 1], [7, 2], [29, 3], [30, 4], [400, 4]] as const) {
      expect(await uno<number | null>(`select private.sollecito_passo_dovuto($1, $2::int[], 4) v`, [giorni, passi]), `db ${giorni}`).toBe(atteso);
      expect(passoSollecitoDovuto(giorni, passi, 4), `ts ${giorni}`).toBe(atteso);
    }
  });

  it("segnala solo i passi dovuti adesso; le fatture ferme da tempo restano in coda in silenzio", async () => {
    await db.query(`insert into invoices(id, company_id, invoice_number, status, total, paid_amount) values ($1,$2,'10',$3,500,0),($4,$2,'11',$3,500,0)`,
      [id(300), AZ, "sent", id(301)]);
    await db.query(`insert into dunning_actions(company_id, invoice_id, step_n, scheduled_at, channel, ai_tone) values
      ($1,$2,2,now() - interval '1 day','email','formale'),
      ($1,$3,4,now() - interval '400 days','email','urgente')`, [AZ, id(300), id(301)]);
    const ev = await eventi("dunning_step_due");
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ entity_id: id(300), entity_type: "invoice" });
    expect(ev[0].payload).toMatchObject({ passo: 2, canale: "email", tono: "formale" });
    // il segnale non esegue niente: le azioni restano da fare
    expect(await uno<number>(`select count(*)::int v from dunning_actions where executed_at is not null`)).toBe(0);
  });

  it("fattura saldata con solleciti in coda: segnale di arresto, una volta, senza toccare la coda", async () => {
    const giro = () => uno<number>(`select private.automazioni_solleciti_fermi_giro($1) v`, [AZ]);
    await db.query(`insert into invoices(id, company_id, invoice_number, status, total, paid_amount) values
      ($1,$2,'20','sent',500,0), ($3,$2,'21','sent',500,0), ($4,$2,'22','sent',500,0)`, [id(310), AZ, id(311), id(312)]);
    await db.query(`insert into invoices(id, company_id, invoice_number, status, total, document_type, credited_invoice_id) values ($1,$2,'NC1','sent',500,'credit_note',$3)`,
      [id(313), AZ, id(312)]); // nota di credito che azzera la 22
    await db.query(`insert into dunning_actions(company_id, invoice_id, step_n, scheduled_at, channel) values
      ($1,$2,1,now() - interval '90 days','email'), ($1,$2,2,now() - interval '80 days','email'),
      ($1,$3,1,now() - interval '90 days','email'), ($1,$4,1,now() - interval '90 days','email')`, [AZ, id(310), id(311), id(312)]);
    expect(await giro()).toBe(1); // solo la 22, coperta dalla nota di credito
    await db.query(`update invoices set status='paid', paid_amount=500 where id=$1`, [id(310)]);
    expect(await giro()).toBe(1);
    expect(await giro()).toBe(0);
    const ev = await eventi("dunning_stopped");
    expect(ev.map((e) => e.entity_id).sort()).toEqual([id(310), id(312)]);
    expect(ev.find((e) => e.entity_id === id(310))?.payload).toMatchObject({ solleciti_in_coda: 2, invoice_number: "20" });
    expect(await uno<number>(`select count(*)::int v from dunning_actions where outcome is not null or executed_at is not null`)).toBe(0);
  });
});

describe("rate di commessa e varianti", () => {
  beforeEach(async () => { await db.query(`insert into orders(id, company_id, order_code, status) values ($1,$2,'C-400','in_corso')`, [id(400), AZ]); });

  it("rata incassata: una volta", async () => {
    await db.query(`insert into order_installments(id, order_id, label, position, amount, expected_date) values ($1,$2,'Acconto',1,3000,'2026-12-01')`, [id(401), id(400)]);
    await db.query(`update order_installments set is_paid=true, paid_date='2026-12-05' where id=$1`, [id(401)]);
    await db.query(`update order_installments set is_paid=true where id=$1`, [id(401)]);
    const ev = await eventi("order_installment_paid");
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ entity_id: id(400), entity_type: "order" });
    expect(ev[0].payload).toMatchObject({ rata: "Acconto", importo: 3000, order_code: "C-400" });
  });

  it("rata scaduta e non fatturata: gradini, e stop appena c'è la fattura", async () => {
    const giro = (oggi: string) => uno<number>(`select private.automazioni_rate_non_fatturate_giro($1, $2::date) v`, [AZ, oggi]);
    await db.query(`insert into order_installments(id, order_id, label, position, amount, expected_date, documento_fiscale_id, is_paid) values
      ($1,$2,'Secondo SAL',2,5000,'2026-12-01',null,false),
      ($3,$2,'Già fatturata',3,5000,'2026-12-01',$4,false),
      ($5,$2,'Già incassata',4,5000,'2026-12-01',null,true),
      ($6,$2,'Vecchia',5,5000,'2026-01-01',null,false)`, [id(410), id(400), id(411), id(999), id(412), id(413)]);
    expect(await giro("2026-12-02")).toBe(1);
    expect(await giro("2026-12-08")).toBe(1);
    await db.query(`update order_installments set invoice_id=$1 where id=$2`, [id(998), id(410)]);
    expect(await giro("2026-12-16")).toBe(0);
    expect((await eventi("order_installment_not_invoiced")).map((e) => e.payload.gradino)).toEqual([1, 7]);
  });

  it("variante approvata o rifiutata", async () => {
    await db.query(`insert into ordini_variazione(id, company_id, order_id, numero_odv, titolo, impatto_economico) values
      ($1,$2,$3,1,'Bagno in più',4200), ($4,$2,$3,2,'Cambio piastrelle',-300)`, [id(420), AZ, id(400), id(421)]);
    await db.query(`update ordini_variazione set status='in_attesa' where id=$1`, [id(420)]);
    await db.query(`update ordini_variazione set status='approvato', approval_channel='firma' where id=$1`, [id(420)]);
    await db.query(`update ordini_variazione set status='approvato' where id=$1`, [id(420)]);
    await db.query(`update ordini_variazione set status='rifiutato' where id=$1`, [id(421)]);
    const ok = await eventi("change_order_approved");
    expect(ok).toHaveLength(1);
    expect(ok[0].payload).toMatchObject({ titolo: "Bagno in più", impatto_economico: 4200, canale: "firma" });
    expect(await eventi("change_order_rejected")).toHaveLength(1);
  });
});

describe("tesoreria e ordini al fornitore", () => {
  it("solo le decisioni delle persone, non i ricalcoli automatici", async () => {
    await db.query(`insert into tesoreria_esiti_storia(company_id, transaction_id, esito, natura, regola, evento, da) values
      ($1,$2,'proposta','incasso','iban','calcolo',null), ($1,$2,'proposta','incasso','iban','calcolo',null),
      ($1,$2,'confermato','incasso','iban','conferma',$3)`, [AZ, id(500), id(501)]);
    const ev = await eventi("treasury_outcome_decided");
    expect(ev).toHaveLength(1);
    expect(ev[0].payload).toMatchObject({ decisione: "conferma", esito: "confermato", transaction_id: id(500) });
  });

  it("ordine senza conferma (3/7 giorni) e consegna in ritardo (1/3/7 giorni)", async () => {
    const giro = (oggi: string) => uno<number>(`select private.automazioni_ordini_fornitore_giro($1, $2::date) v`, [AZ, oggi]);
    await db.query(`insert into purchase_orders(id, company_id, oda_number, total, status, sent_at, confirmed_at, expected_delivery_date, actual_delivery_date) values
      ($1,$2,'ODA-1',900,'sent','2026-12-01 09:00+01',null,'2026-12-20',null),
      ($3,$2,'ODA-2',700,'confermato','2026-12-01 09:00+01','2026-12-02 09:00+01','2026-12-10',null),
      ($4,$2,'ODA-3',500,'ricevuto','2026-12-01 09:00+01','2026-12-02 09:00+01','2026-12-10','2026-12-12'),
      ($5,$2,'ODA-4',300,'draft',null,null,'2026-12-10',null)`, [id(510), AZ, id(511), id(512), id(513)]);
    expect(await giro("2026-12-02")).toBe(0);
    expect(await giro("2026-12-04")).toBe(1); // ODA-1 senza conferma da 3 giorni
    expect(await giro("2026-12-08")).toBe(1); // ODA-1 senza conferma da 7 giorni
    expect(await giro("2026-12-11")).toBe(1); // ODA-2 in ritardo di 1 giorno
    expect(await giro("2026-12-13")).toBe(1); // ODA-2 in ritardo di 3 giorni
    expect(await giro("2026-12-14")).toBe(0);
    const senza = await eventi("purchase_order_unconfirmed");
    expect(senza.map((e) => [e.payload.numero, e.payload.gradino])).toEqual([["ODA-1", 3], ["ODA-1", 7]]);
    expect(senza[0]).toMatchObject({ entity_id: id(510), entity_type: "ordine_acquisto" });
    expect((await eventi("purchase_order_late")).map((e) => [e.payload.numero, e.payload.gradino])).toEqual([["ODA-2", 1], ["ODA-2", 3]]);
  });
});

describe("giro unico con i giri nuovi", () => {
  it("somma tutti i giri e non ripete", async () => {
    await db.query(`insert into documenti_fiscali(id, company_id, tipo, stato, numero, data_emissione, data_scadenza, totale_documento, totale_da_pagare, importo_pagato)
      values ($1,$2,'fattura','consegnata','FT-1',current_date - 30,(now() at time zone 'Europe/Rome')::date - 1,100,100,0)`, [id(600), AZ]);
    await db.query(`insert into bank_alert_rules(id, company_id, rule_type, threshold) values ($1,$2,'balance_below',1000)`, [id(601), AZ]);
    await db.query(`insert into bank_accounts(id, company_id, display_name, current_balance) values ($1,$2,'Conto',50)`, [id(602), AZ]);
    const primo = await uno<{ aziende: number; eventi: number; errori: number }>(`select public.automazioni_economia_giro(50) v`);
    expect(primo).toMatchObject({ aziende: 1, eventi: 2, errori: 0 });
    const esito = await uno<Record<string, number>>(`select ultimo_esito v from private.automazioni_economia_giri where company_id=$1`, [AZ]);
    expect(esito).toMatchObject({ fatture_native: 1, banca: 1, solleciti_fermi: 0, rate: 0, ordini_fornitore: 0, scaduto: 0 });
    expect(await uno<{ eventi: number }>(`select public.automazioni_economia_giro(50) v`)).toMatchObject({ eventi: 0 });
  });
});
