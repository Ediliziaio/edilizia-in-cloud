// @vitest-environment node
// Simulazione locale della bozza docs/automazioni/bozze-database/pronte/20291222104000_automazioni_economia_eventi.sql.
// Database vero (PGlite) con le tabelle ridotte all'osso: nessun database remoto, nessun invio.
// Prova che ogni collegamento P1 emetta l'evento giusto, una volta sola, senza pregresso,
// solo per le aziende che hanno flussi pubblicati, e che il catalogo combaci con la bozza.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ECONOMIA_TRIGGERS, ECONOMIA_TRIGGER_EVENT_MAP, gradinoDaEmettere, residuoScadenza, sogliaBudgetDaSegnalare,
} from "@/lib/automations/economiaCatalog";

const BOZZA = "docs/automazioni/bozze-database/pronte/20291222104000_automazioni_economia_eventi.sql";
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [AZ, MUTA, ALTRA] = [1, 2, 3].map(id); // AZ e ALTRA ascoltano, MUTA non ha flussi pubblicati
const OGGI = "2026-12-18";
let db: PGlite;

type Evento = { trigger_event: string; entity_id: string; entity_type: string; payload: Record<string, unknown>; company_id: string };
async function eventi(evento?: string, company = AZ): Promise<Evento[]> {
  const r = await db.query<Evento>(
    `select trigger_event, entity_id, entity_type, payload, company_id from automation_trigger_events
      where company_id = $1 and ($2::text is null or trigger_event = $2) order by ordine`, [company, evento ?? null]);
  return r.rows;
}
const uno = async <T,>(sql: string, p: unknown[] = []) => (await db.query<{ v: T }>(sql, p)).rows[0]?.v as T;

async function commessa(n: number, over: { company?: string; status?: string } = {}) {
  await db.query(`insert into orders(id, company_id, order_code, status) values ($1,$2,$3,$4)`,
    [id(n), over.company ?? AZ, `C-${n}`, over.status ?? "in_corso"]);
}
/** Come ordine_margine_valuta: scrive (o riscrive) lo stato del margine della commessa. */
async function margine(n: number, perc: number, semaforo: string, quando = `${OGGI} 10:00+01`, company = AZ) {
  await db.query(
    `insert into ordine_margine_stato as s(order_id, company_id, margine, margine_perc, semaforo, soglia_perc, ultima_causa, valutato_at)
     values ($1,$2,$3,$4,$5,15,'costo',$6)
     on conflict (order_id) do update set margine=excluded.margine, margine_perc=excluded.margine_perc,
       semaforo=excluded.semaforo, soglia_perc=excluded.soglia_perc, ultima_causa=excluded.ultima_causa, valutato_at=excluded.valutato_at`,
    [id(n), company, perc * 100, perc, semaforo, quando]);
}
async function economia(n: number, consuntivo: number, previsto: number, avanzamento: number | null, over: { company?: string; parziale?: boolean; senzaCosto?: number } = {}) {
  await db.query(`insert into private.office_order_economics_base(id, company_id, order_code, consuntivo, percentuale_avanzamento, movimenti_magazzino_senza_costo)
    values ($1,$2,$3,$4,$5,$6) on conflict (id) do update set consuntivo=excluded.consuntivo, percentuale_avanzamento=excluded.percentuale_avanzamento,
      movimenti_magazzino_senza_costo=excluded.movimenti_magazzino_senza_costo`,
    [id(n), over.company ?? AZ, `C-${n}`, consuntivo, avanzamento, over.senzaCosto ?? 0]);
  await db.query(`insert into costi_previsti(order_id, costo_previsto, parziale) values ($1,$2,$3)
    on conflict (order_id) do update set costo_previsto=excluded.costo_previsto, parziale=excluded.parziale`, [id(n), previsto, over.parziale ?? false]);
}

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
    create table ordine_margine_stato(order_id uuid primary key references orders(id) on delete cascade, company_id uuid not null,
      margine numeric(14,2), margine_perc numeric(6,2), semaforo text not null check (semaforo in ('verde','giallo','rosso')),
      soglia_perc numeric(6,2), ultima_causa text, valutato_at timestamptz not null default now());
    create table private.office_order_economics_base(id uuid primary key, company_id uuid, order_code text, consuntivo numeric,
      percentuale_avanzamento numeric, movimenti_magazzino_senza_costo bigint);
    create table costi_previsti(order_id uuid primary key, costo_previsto numeric, parziale boolean);
    create function private.costo_previsto_commesse_raw(p_ids uuid[]) returns table(order_id uuid, costo_previsto numeric, lavorazioni integer, parziale boolean)
      language sql stable as $$ select c.order_id, c.costo_previsto, 1, c.parziale from public.costi_previsti c where c.order_id = any(p_ids) $$;
    create table order_installments(id uuid primary key, order_id uuid, documento_fiscale_id uuid, invoice_id uuid);
    create table sal_records(id uuid primary key, company_id uuid, order_id uuid, installment_id uuid, numero_sal integer, importo_totale numeric,
      stato text, maturato_il timestamptz, data_emissione date, created_at timestamptz default now());
    create table fatture_ricevute(id uuid primary key default gen_random_uuid(), company_id uuid, company_cost_id uuid, stato text, tipo_documento text,
      data_fattura date, totale_documento numeric);
    create function e_nota_credito_ricevuta(p text) returns boolean language sql immutable as $$ select coalesce(p,'') in ('TD04','TD08') $$;
    create table employees(id uuid primary key, company_id uuid, costo numeric);
    create table hr_profili(id uuid primary key default gen_random_uuid(), company_id uuid, employee_id uuid, attivo boolean default true);
    create function private.costo_orario_da_scheda(e public.employees) returns numeric language sql stable as $$ select e.costo $$;
    create table scadenze_saldi_operativi(id uuid primary key, company_id uuid, direction text, description text, amount numeric, paid_amount numeric,
      due_date date, status text, is_previsionale boolean default false, piano_nc_da_verificare boolean default false,
      invoice_id uuid, order_id uuid, contact_id uuid, rata_numero integer);
    create table public.operazioni_eccezioni(id uuid primary key default gen_random_uuid(), company_id uuid not null, tipo text not null,
      origine_id uuid not null, commessa_id uuid, responsabile uuid, scadenza date not null, titolo text not null, dati jsonb not null,
      aperta_il timestamptz not null default now(), aggiornata_il timestamptz not null default now(), chiusa_il timestamptz,
      unique (company_id, tipo, origine_id));
  `);
  await db.exec(readFileSync(BOZZA, "utf8"));
  await db.query(`insert into companies(id) values ($1),($2),($3)`, [AZ, MUTA, ALTRA]);
});

beforeEach(async () => {
  await db.exec(`
    truncate automation_trigger_events, automation_flows, orders cascade;
    truncate private.office_order_economics_base, costi_previsti, order_installments, sal_records, fatture_ricevute, hr_profili, employees,
      scadenze_saldi_operativi, public.operazioni_eccezioni, private.commessa_budget_avvisi, private.automazioni_economia_giri;
  `);
  await db.query(`insert into automation_flows(company_id, status) values ($1,'published'),($2,'draft'),($3,'published')`, [AZ, MUTA, ALTRA]);
});

afterAll(async () => { await db?.close(); });

describe("catalogo ↔ bozza", () => {
  const sql = readFileSync(BOZZA, "utf8");
  it("ogni evento del catalogo è emesso dalla bozza e viceversa", () => {
    const emessi = new Set([...sql.matchAll(/automazioni_evento_emetti\([^,]+,\s*'([a-z_]+)'/g)].map((m) => m[1]));
    expect([...emessi].sort()).toEqual(ECONOMIA_TRIGGERS.map((t) => t.event).sort());
    expect(new Set(Object.keys(ECONOMIA_TRIGGER_EVENT_MAP)).size).toBe(ECONOMIA_TRIGGERS.length);
  });
  it("la bozza non scrive denaro, non tocca documenti fiscali e non crea cron", () => {
    const senzaCommenti = sql.replace(/--.*$/gm, "");
    expect(senzaCommenti).not.toMatch(/documenti_fiscali|invoice_payments|fattura_ledger|cron\.schedule|net\.http/i);
    expect(senzaCommenti).not.toMatch(/create or replace function public\.ordine_margine_valuta|operazioni_eccezione_salva/i);
  });
  it("regole pure: gradini, residuo, soglie di budget", () => {
    expect(gradinoDaEmettere(7, [1, 7, 15, 30])).toBe(7);
    expect(gradinoDaEmettere(12, [1, 7, 15, 30])).toBeNull(); // fra due gradini: niente
    expect(gradinoDaEmettere(400, [1, 7, 15, 30, 60])).toBeNull(); // pregresso: niente
    expect(residuoScadenza("1000.50", "400.25")).toBe(600.25);
    expect(sogliaBudgetDaSegnalare(80, [])).toBe(75);
    expect(sogliaBudgetDaSegnalare(80, [50, 75])).toBeNull();
  });
});

describe("margine di commessa", () => {
  it("avvisa quando il semaforo peggiora, non quando resta uguale o migliora", async () => {
    await commessa(10);
    await margine(10, 22, "verde");
    expect(await eventi("order_margin_alert")).toHaveLength(0);
    await margine(10, 12, "giallo", `${OGGI} 11:00+01`);
    await margine(10, 11, "giallo", `${OGGI} 12:00+01`); // stesso livello: niente
    await margine(10, -3, "rosso", `${OGGI} 13:00+01`);
    await margine(10, 5, "giallo", `${OGGI} 14:00+01`); // da rosso a giallo migliora: niente
    const ev = await eventi("order_margin_alert");
    expect(ev.map((e) => e.payload.semaforo)).toEqual(["giallo", "rosso"]);
    expect(ev[0]).toMatchObject({ entity_id: id(10), entity_type: "order" });
    expect(ev[0].payload).toMatchObject({ order_code: "C-10", semaforo_prima: "verde", soglia_perc: 15 });
  });

  it("una commessa che nasce già in rosso avvisa una volta", async () => {
    await commessa(11);
    await margine(11, -8, "rosso");
    expect((await eventi("order_margin_alert")).map((e) => e.payload.semaforo)).toEqual(["rosso"]);
  });

  it("calo dal picco a gradini di 5 punti, con riarmo se il margine risale oltre il picco", async () => {
    await commessa(12);
    await margine(12, 30, "verde", "2026-12-10 10:00+01");
    await margine(12, 27, "verde", "2026-12-11 10:00+01"); // -3: niente
    await margine(12, 24, "verde", "2026-12-12 10:00+01"); // -6: primo gradino
    await margine(12, 23, "verde", "2026-12-13 10:00+01"); // ancora primo gradino: niente
    await margine(12, 19, "verde", "2026-12-14 10:00+01"); // -11: secondo gradino
    let ev = await eventi("order_margin_drop");
    expect(ev.map((e) => Number(e.payload.punti_persi))).toEqual([6, 11]);
    expect(Number(ev[0].payload.picco_perc)).toBe(30);
    await margine(12, 35, "verde", "2026-12-15 10:00+01"); // nuovo picco
    await margine(12, 29, "verde", "2026-12-16 10:00+01"); // -6 dal nuovo picco
    ev = await eventi("order_margin_drop");
    expect(ev).toHaveLength(3);
    expect(Number(ev[2].payload.picco_perc)).toBe(35);
  });

  it("tiene lo storico: una riga al giorno con l'ultimo valore", async () => {
    await commessa(13);
    await margine(13, 20, "verde", "2026-12-17 09:00+01");
    await margine(13, 18, "verde", "2026-12-17 18:00+01");
    await margine(13, 16, "verde", "2026-12-18 09:00+01");
    const r = await db.query<{ giorno: string; margine_perc: string }>(
      `select giorno::text, margine_perc from ordine_margine_storico where order_id=$1 order by giorno`, [id(13)]);
    expect(r.rows.map((x) => [x.giorno, Number(x.margine_perc)])).toEqual([["2026-12-17", 18], ["2026-12-18", 16]]);
  });

  it("azienda senza flussi pubblicati: lo storico si scrive, l'evento no", async () => {
    await commessa(14, { company: MUTA });
    await margine(14, 22, "verde", `${OGGI} 09:00+01`, MUTA);
    await margine(14, -1, "rosso", `${OGGI} 10:00+01`, MUTA);
    expect(await eventi(undefined, MUTA)).toHaveLength(0);
    expect(await uno<number>(`select count(*)::int v from ordine_margine_storico where order_id=$1`, [id(14)])).toBe(1);
  });

  it("un errore nell'emissione non blocca la scrittura del margine", async () => {
    await commessa(15);
    await db.exec(`alter table automation_trigger_events rename column payload to payload_x`);
    try {
      await margine(15, 22, "verde");
      await margine(15, -5, "rosso", `${OGGI} 11:00+01`);
      expect(await uno<string>(`select semaforo v from ordine_margine_stato where order_id=$1`, [id(15)])).toBe("rosso");
    } finally {
      await db.exec(`alter table automation_trigger_events rename column payload_x to payload`);
    }
  });
});

describe("budget di commessa", () => {
  const giro = () => uno<number>(`select private.automazioni_budget_giro($1) v`, [AZ]);

  it("emette solo la soglia più alta raggiunta e non la ripete", async () => {
    await commessa(20);
    await economia(20, 4000, 10000, 40);
    expect(await giro()).toBe(0);
    await economia(20, 8000, 10000, 80); // entra già all'80%: una sola segnalazione, il 75
    expect(await giro()).toBe(1);
    expect(await giro()).toBe(0);
    await economia(20, 9200, 10000, 90);
    expect(await giro()).toBe(1);
    await economia(20, 10500, 10000, 98);
    expect(await giro()).toBe(1);
    const ev = await eventi("order_budget_threshold");
    expect(ev.map((e) => e.payload.soglia)).toEqual([75, 90, 100]);
    expect(ev[2].payload).toMatchObject({ order_code: "C-20", costo_previsto: 10000, costo_sostenuto: 10500 });
  });

  it("costi più avanti dei lavori: una volta, e si riarma quando il divario rientra", async () => {
    await commessa(21);
    await economia(21, 4500, 10000, 20); // 45% di costi, 20% di lavori
    expect(await giro()).toBe(1);
    expect(await giro()).toBe(0);
    let ev = await eventi("order_cost_ahead_of_progress");
    expect(ev).toHaveLength(1);
    expect(Number(ev[0].payload.divario_punti)).toBe(25);
    await economia(21, 4500, 10000, 44); // rientrato
    await giro();
    await db.exec(`delete from automation_trigger_events`); // un giorno dopo: la chiave del giorno cambia
    await economia(21, 7000, 10000, 44);
    await giro();
    ev = await eventi("order_cost_ahead_of_progress");
    expect(ev).toHaveLength(1);
  });

  it("salta commesse chiuse, senza costo previsto o con previsto parziale", async () => {
    await commessa(22, { status: "completato" });
    await economia(22, 9500, 10000, 50);
    await commessa(23);
    await economia(23, 9500, 0, 50);
    await commessa(24);
    await economia(24, 9500, 10000, 50, { parziale: true });
    expect(await giro()).toBe(0);
  });
});

describe("SAL non fatturati", () => {
  const giro = (oggi: string) => uno<number>(`select private.automazioni_sal_non_fatturati_giro($1, $2::date) v`, [AZ, oggi]);
  async function sal(n: number, stato: string, maturato: string, over: { fatturata?: boolean; senzaRata?: boolean } = {}) {
    if (!over.senzaRata) await db.query(`insert into order_installments(id, order_id, documento_fiscale_id) values ($1,$2,$3)`,
      [id(n + 500), id(30), over.fatturata ? id(999) : null]);
    await db.query(`insert into sal_records(id, company_id, order_id, installment_id, numero_sal, importo_totale, stato, maturato_il)
      values ($1,$2,$3,$4,$5,12000,$6,$7)`, [id(n), AZ, id(30), over.senzaRata ? null : id(n + 500), n, stato, maturato]);
  }

  it("gradini 1/7/15/30 giorni, ognuno una volta sola", async () => {
    await commessa(30);
    await sal(31, "approvato", "2026-12-01 10:00+01");
    expect(await giro("2026-12-01")).toBe(0);
    expect(await giro("2026-12-02")).toBe(1);
    expect(await giro("2026-12-03")).toBe(0); // stesso gradino
    expect(await giro("2026-12-08")).toBe(1);
    expect(await giro("2026-12-16")).toBe(1);
    expect(await giro("2026-12-31")).toBe(1);
    const ev = await eventi("sal_not_invoiced");
    expect(ev.map((e) => e.payload.gradino)).toEqual([1, 7, 15, 30]);
    expect(ev[0]).toMatchObject({ entity_id: id(30), entity_type: "order" });
    expect(ev[1].payload).toMatchObject({ numero_sal: 31, importo: 12000, giorni: 7, order_code: "C-30" });
  });

  it("niente per SAL in bozza, già fatturati, senza rata, o vecchi (pregresso)", async () => {
    await commessa(30);
    await sal(32, "bozza", "2026-12-01 10:00+01");
    await sal(33, "firmato", "2026-12-01 10:00+01", { fatturata: true });
    await sal(34, "approvato", "2026-12-01 10:00+01", { senzaRata: true });
    await sal(35, "approvato", "2026-06-01 10:00+02"); // sei mesi fa
    expect(await giro("2026-12-08")).toBe(0);
  });

  it("si ferma appena la rata viene fatturata", async () => {
    await commessa(30);
    await sal(36, "firmato", "2026-12-01 10:00+01");
    expect(await giro("2026-12-02")).toBe(1);
    await db.query(`update order_installments set invoice_id=$1 where id=$2`, [id(998), id(536)]);
    expect(await giro("2026-12-08")).toBe(0);
  });
});

describe("costi non attribuiti", () => {
  const giro = (oggi: string, company = AZ) => uno<number>(`select private.automazioni_costi_non_attribuiti_giro($1, $2::date) v`, [company, oggi]);

  it("un riepilogo a settimana con i tre conteggi, solo se c'è qualcosa", async () => {
    expect(await giro(OGGI)).toBe(0);
    await db.query(`insert into fatture_ricevute(company_id, stato, tipo_documento, data_fattura, totale_documento, company_cost_id) values
      ($1,'ricevuta','TD01','2026-12-01',1000,null),
      ($1,'ricevuta','TD01','2026-12-16',500,null),   -- troppo recente
      ($1,'ricevuta','TD04','2026-12-01',300,null),   -- nota di credito
      ($1,'scartata','TD01','2026-12-01',200,null),   -- scartata
      ($1,'ricevuta','TD01','2026-12-01',900,$2),     -- già registrata come costo
      ($1,'ricevuta','TD01','2026-01-01',700,null),   -- troppo vecchia
      ($3,'ricevuta','TD01','2026-12-01',9999,null)`, [AZ, id(700), ALTRA]);
    await db.query(`insert into employees(id, company_id, costo) values ($1,$2,25),($3,$2,0)`, [id(701), AZ, id(702)]);
    await db.query(`insert into hr_profili(company_id, employee_id, attivo) values ($1,$2,true),($1,$3,true),($1,null,true),($1,null,false)`, [AZ, id(701), id(702)]);
    await commessa(40);
    await economia(40, 100, 1000, 10, { senzaCosto: 3 });
    expect(await giro(OGGI)).toBe(1);
    expect(await giro("2026-12-19")).toBe(0); // stessa settimana
    expect(await giro("2026-12-22")).toBe(1); // settimana dopo
    const ev = await eventi("unassigned_costs_digest");
    expect(ev[0]).toMatchObject({ entity_id: AZ, entity_type: "company" });
    expect(ev[0].payload).toMatchObject({ fatture_fornitori_ferme: 1, fatture_fornitori_importo: 1000,
      persone_senza_costo_orario: 2, commesse_con_materiali_senza_costo: 1, movimenti_senza_costo: 3 });
  });
});

describe("incassi scaduti", () => {
  const giro = (oggi: string, company = AZ) => uno<number>(`select private.automazioni_scaduto_clienti_giro($1, $2::date) v`, [company, oggi]);
  async function scadenza(n: number, due: string, over: Record<string, unknown> = {}) {
    const r = { company_id: AZ, direction: "entrata", amount: 1000, paid_amount: 0, status: "pending", is_previsionale: false, piano_nc_da_verificare: false, ...over };
    await db.query(`insert into scadenze_saldi_operativi(id, company_id, direction, description, amount, paid_amount, due_date, status, is_previsionale, piano_nc_da_verificare, rata_numero)
      values ($1,$2,$3,'Rata',$4,$5,$6,$7,$8,$9,2)`, [id(n), r.company_id, r.direction, r.amount, r.paid_amount, due, r.status, r.is_previsionale, r.piano_nc_da_verificare]);
  }

  it("gradini 1/7/15/30/60 con il residuo vero, ognuno una volta", async () => {
    await scadenza(50, "2026-11-30", { paid_amount: 400 });
    expect(await giro("2026-11-30")).toBe(0); // il giorno della scadenza non è scaduta
    expect(await giro("2026-12-01")).toBe(1);
    expect(await giro("2026-12-02")).toBe(0);
    expect(await giro("2026-12-07")).toBe(1);
    expect(await giro("2026-12-15")).toBe(1);
    expect(await giro("2026-12-30")).toBe(1);
    expect(await giro("2027-01-29")).toBe(1);
    expect(await giro("2027-03-01")).toBe(0); // oltre l'ultimo gradino: basta
    const ev = await eventi("receivable_overdue");
    expect(ev.map((e) => e.payload.gradino)).toEqual([1, 7, 15, 30, 60]);
    expect(ev[0]).toMatchObject({ entity_id: id(50), entity_type: "scadenza" });
    expect(ev[0].payload).toMatchObject({ residuo: 600, incassato: 400, importo: 1000, rata_numero: 2, giorni_scaduta: 1 });
  });

  it("si ferma se nel frattempo viene incassata", async () => {
    await scadenza(51, "2026-11-30");
    expect(await giro("2026-12-01")).toBe(1);
    await db.query(`update scadenze_saldi_operativi set paid_amount=1000, status='paid' where id=$1`, [id(51)]);
    expect(await giro("2026-12-07")).toBe(0);
  });

  it("niente pregresso, pagamenti in uscita, previsioni, piani da verificare, altre aziende", async () => {
    await scadenza(52, "2026-03-01"); // vecchia di mesi
    await scadenza(53, "2026-12-11", { direction: "uscita" });
    await scadenza(54, "2026-12-11", { is_previsionale: true });
    await scadenza(55, "2026-12-11", { piano_nc_da_verificare: true });
    await scadenza(56, "2026-12-11", { status: "annullata" });
    await scadenza(57, "2026-12-11", { paid_amount: 1000 });
    await scadenza(58, "2026-12-11", { company_id: ALTRA });
    expect(await giro(OGGI)).toBe(0);
    expect(await giro(OGGI, ALTRA)).toBe(1);
    expect(await eventi("receivable_overdue")).toHaveLength(0); // l'evento dell'altra azienda non è di AZ
  });
});

describe("controllo acquisti (eccezioni operative)", () => {
  // Stessa scrittura di private.operazioni_eccezione_salva: aggiorna solo se cambia qualcosa.
  async function salva(origine: number, dati: object, over: { tipo?: string; commessa?: number | null; titolo?: string } = {}) {
    await db.query(
      `insert into public.operazioni_eccezioni as e(company_id,tipo,origine_id,commessa_id,scadenza,titolo,dati)
       values ($1,$2,$3,$4,'2026-12-20',$5,$6)
       on conflict(company_id,tipo,origine_id) do update set commessa_id=excluded.commessa_id, scadenza=excluded.scadenza,
         titolo=excluded.titolo, dati=excluded.dati, chiusa_il=null,
         aperta_il=case when e.chiusa_il is not null then now() else e.aperta_il end, aggiornata_il=now()
       where (e.commessa_id,e.scadenza,e.titolo,e.dati,e.chiusa_il) is distinct from
         (excluded.commessa_id,excluded.scadenza,excluded.titolo,excluded.dati,null::timestamptz)`,
      [AZ, over.tipo ?? "pagamento", id(origine), over.commessa === null ? null : id(over.commessa ?? 60), over.titolo ?? "Fattura da verificare", JSON.stringify(dati)]);
  }
  const chiudi = (origine: number) => db.query(
    `update public.operazioni_eccezioni set chiusa_il=clock_timestamp(), aggiornata_il=now() where origine_id=$1 and chiusa_il is null`, [id(origine)]);

  it("apertura, ricalcolo identico (niente), cambio dei dati, chiusura, riapertura", async () => {
    const problemi = { problemi: ["prezzo più alto dell'ordine"] };
    await salva(61, problemi);
    await salva(61, problemi); // il ricalcolo al minuto, niente di nuovo
    await salva(61, problemi);
    let aperte = await eventi("operations_exception_opened");
    expect(aperte).toHaveLength(1);
    expect(aperte[0]).toMatchObject({ entity_id: id(60), entity_type: "order" });
    expect(aperte[0].payload).toMatchObject({ tipo: "pagamento", motivo: "aperta", titolo: "Fattura da verificare", problemi: problemi.problemi });

    await salva(61, { problemi: ["prezzo più alto dell'ordine", "quantità oltre la bolla"] });
    aperte = await eventi("operations_exception_opened");
    expect(aperte.map((e) => e.payload.motivo)).toEqual(["aperta", "cambiata"]);

    await chiudi(61);
    expect(await eventi("operations_exception_closed")).toHaveLength(1);
    await salva(61, { problemi: ["manca la bolla"] }); // riaperta
    aperte = await eventi("operations_exception_opened");
    expect(aperte.map((e) => e.payload.motivo)).toEqual(["aperta", "cambiata", "aperta"]);
  });

  it("senza commessa l'evento è dell'azienda", async () => {
    await salva(62, { problemi: [] }, { tipo: "ddt", commessa: null, titolo: "Bolle mancanti" });
    const ev = await eventi("operations_exception_opened");
    expect(ev[0]).toMatchObject({ entity_id: AZ, entity_type: "company" });
  });
});

describe("giro unico", () => {
  it("passa solo dalle aziende che ascoltano, a rotazione, e un errore non ferma le altre", async () => {
    await db.query(`insert into scadenze_saldi_operativi(id, company_id, direction, description, amount, paid_amount, due_date, status)
      values ($1,$2,'entrata','Rata',500,0,(now() at time zone 'Europe/Rome')::date - 1,'pending'),
             ($3,$4,'entrata','Rata',500,0,(now() at time zone 'Europe/Rome')::date - 1,'pending'),
             ($5,$6,'entrata','Rata',500,0,(now() at time zone 'Europe/Rome')::date - 1,'pending')`,
      [id(70), AZ, id(71), MUTA, id(72), ALTRA]);
    const primo = await uno<{ aziende: number; eventi: number; errori: number }>(`select public.automazioni_economia_giro(1) v`);
    expect(primo).toMatchObject({ aziende: 1, eventi: 1, errori: 0 });
    const secondo = await uno<{ aziende: number; eventi: number }>(`select public.automazioni_economia_giro(1) v`);
    expect(secondo).toMatchObject({ aziende: 1, eventi: 1 }); // l'altra azienda, non di nuovo la prima
    expect(await uno<number>(`select count(*)::int v from automation_trigger_events`)).toBe(2);
    expect(await eventi(undefined, MUTA)).toHaveLength(0);
    const terzo = await uno<{ aziende: number; eventi: number }>(`select public.automazioni_economia_giro(50) v`);
    expect(terzo).toMatchObject({ aziende: 2, eventi: 0 }); // rifatto: niente doppioni
  });

  it("un'azienda che va in errore viene registrata e le altre proseguono", async () => {
    await db.exec(`alter table sal_records rename column stato to stato_x`);
    try {
      const r = await uno<{ aziende: number; errori: number }>(`select public.automazioni_economia_giro(50) v`);
      expect(r).toMatchObject({ aziende: 2, errori: 2 });
      expect(await uno<string>(`select ultimo_esito->>'errore' v from private.automazioni_economia_giri where company_id=$1`, [AZ])).toMatch(/stato/);
    } finally {
      await db.exec(`alter table sal_records rename column stato_x to stato`);
    }
  });
});
