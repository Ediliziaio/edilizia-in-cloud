/**
 * Dal numero alle righe — la mappa resta uguale a `get_metric`, e totale e CSV sono giusti.
 *
 * La prima parte legge l'ULTIMA migrazione che definisce `get_metric` e controlla, ramo per
 * ramo, che tabella, data, filtri e valore della mappa siano quelli della funzione: se una
 * migrazione nuova cambia un ramo, questo test diventa rosso finché la mappa non lo segue.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  DETTAGLI_METRICA,
  RIGHE_PER_PAGINA,
  TETTO_RIGHE,
  applicaFiltri,
  colonneDaLeggere,
  confrontaColNumero,
  costruisciCsvItaliano,
  csvDelDettaglio,
  dettaglioDellaMetrica,
  fileCsv,
  intervalloDettaglio,
  nomeFileCsv,
  numeroCsv,
  numeroDellaScheda,
  totaleDelleRighe,
  type Condizione,
  type RichiestaFiltrabile,
} from "@/lib/dashboardBuilder/dettaglioMetrica";
import { definizioneMetrica, seguePeriodo } from "@/lib/dashboardBuilder/metricRegistry";
import type { DashboardWidget, ResolvedWidget } from "@/lib/dashboardBuilder/types";

const CARTELLA = join(process.cwd(), "supabase/migrations");

function ultimaGetMetric(): string {
  const file = readdirSync(CARTELLA).filter((f) => f.endsWith(".sql")).sort().reverse();
  for (const f of file) {
    const sql = readFileSync(join(CARTELLA, f), "utf8");
    if (/CREATE OR REPLACE FUNCTION public\.get_metric\(/i.test(sql)) return sql;
  }
  throw new Error("get_metric non trovata nelle migrazioni");
}

const compatto = (s: string) => s.replace(/\s+/g, " ");

function ramo(sql: string, metrica: string): string {
  const inizio = sql.indexOf(`p_metric_id = '${metrica}' THEN`);
  expect(inizio, `ramo ${metrica}`).toBeGreaterThan(-1);
  const dopo = sql.indexOf("p_metric_id = '", inizio + 20);
  return compatto(sql.slice(inizio, dopo === -1 ? undefined : dopo));
}

function sqlDi(c: Condizione): string {
  if (c.tipo === "uguale") return `${c.colonna} = ${typeof c.valore === "boolean" ? c.valore : `'${c.valore}'`}`;
  if (c.tipo === "nullo") return `${c.colonna} IS NULL`;
  if (c.tipo === "distinto_da") return `${c.colonna} IS DISTINCT FROM '${c.valore}'`;
  // L'unica «almeno una» in mappa: gli appuntamenti svolti.
  expect(c.espressione).toBe("is_completed.eq.true,status.in.(completato,presentato)");
  return "(is_completed = true OR status IN ('completato','presentato'))";
}

describe("la mappa segue get_metric", () => {
  const sql = ultimaGetMetric();

  it.each(Object.values(DETTAGLI_METRICA))("$metrica: stessa tabella, stessa data, stessi filtri, stesso valore", (def) => {
    const r = ramo(sql, def.metrica);
    // Il ramo senza scomposizione: l'ultimo SELECT … INTO v_value.
    const daInto = r.slice(r.lastIndexOf("INTO v_value"));
    const totale = daInto.slice(0, daInto.indexOf(";"));

    expect(totale).toContain(`FROM ${def.tabella} WHERE company_id = v_company_id`);
    expect(totale).toContain(
      def.tipoData === "giorno"
        ? `${def.colonnaData} BETWEEN v_from::date AND v_to::date`
        : `${def.colonnaData} BETWEEN v_from AND v_to`,
    );
    for (const c of def.filtri) expect(totale).toContain(sqlDi(c));

    // Nessuna condizione in più nella funzione: una AND per filtro, una per la data, una dentro BETWEEN.
    expect(totale.split(" AND ").length - 1).toBe(def.filtri.length + 2);

    // Il ramo non guarda stato né cliente: il popover non li conosce.
    expect(r).not.toMatch(/v_status_id|v_customer_id/);

    const prima = r.slice(0, r.lastIndexOf("INTO v_value"));
    const select = prima.slice(prima.lastIndexOf("SELECT"));
    if (def.valore.tipo === "conteggio") expect(select).toContain("COUNT(*)");
    else if (def.valore.assoluto) expect(select).toContain(`SUM(ABS(${def.valore.colonna}))`);
    else expect(select).toContain(`SUM(${def.valore.colonna})`);
  });

  it("ogni metrica in mappa è nel registro, e segue il periodo", () => {
    for (const id of Object.keys(DETTAGLI_METRICA)) {
      expect(definizioneMetrica(id), id).toBeTruthy();
      expect(seguePeriodo(id), id).toBe(true);
    }
  });

  it("niente select(*): colonne esplicite, con l'id per l'ordine", () => {
    for (const def of Object.values(DETTAGLI_METRICA)) {
      const colonne = colonneDaLeggere(def);
      expect(colonne).not.toContain("*");
      expect(colonne.split(", ")).toContain("id");
      if (def.valore.tipo === "somma") expect(colonne.split(", ")).toContain(def.valore.colonna);
    }
  });

  it("le metriche escluse non hanno il dettaglio", () => {
    for (const id of ["revenue_total", "orders_count", "revenue_real", "overdue_receivables", "leads_new", "opportunities_won", "margin_total"]) {
      expect(dettaglioDellaMetrica(id), id).toBeNull();
    }
    expect(dettaglioDellaMetrica(undefined)).toBeNull();
  });
});

class Finta implements RichiestaFiltrabile<Finta> {
  passi: string[] = [];
  eq(c: string, v: string | boolean) { this.passi.push(`eq ${c} ${v}`); return this; }
  is(c: string, v: null) { this.passi.push(`is ${c} ${v}`); return this; }
  or(e: string) { this.passi.push(`or ${e}`); return this; }
  gte(c: string, v: string) { this.passi.push(`gte ${c} ${v}`); return this; }
  lte(c: string, v: string) { this.passi.push(`lte ${c} ${v}`); return this; }
}

describe("la richiesta", () => {
  const intervallo = { da: "2026-12-01T00:00:00+00:00", a: "2026-12-18T10:15:30.123456+00:00" };

  it("costi pagati: azienda, pagato, giorni del periodo (estremi compresi)", () => {
    const q = applicaFiltri(new Finta(), DETTAGLI_METRICA.payments_real, "az-1", intervallo);
    expect(q.passi).toEqual([
      "eq company_id az-1",
      "eq is_paid true",
      "gte paid_date 2026-12-01",
      "lte paid_date 2026-12-18",
    ]);
  });

  it("appuntamenti svolti: annullati e blocchi fuori, anche quando lo stato è vuoto", () => {
    const q = applicaFiltri(new Finta(), DETTAGLI_METRICA.appointments_completed, "az-1", intervallo);
    expect(q.passi).toEqual([
      "eq company_id az-1",
      "or status.is.null,status.neq.annullato",
      "is cancelled_at null",
      "or appointment_type.is.null,appointment_type.neq.blocked",
      "or is_completed.eq.true,status.in.(completato,presentato)",
      "gte appointment_date 2026-12-01",
      "lte appointment_date 2026-12-18",
    ]);
  });

  it("il giorno è quello UTC, come v_from::date nel database", () => {
    const q = applicaFiltri(new Finta(), DETTAGLI_METRICA.bank_inflows, "az-1", {
      da: "2026-11-30T23:30:00-01:00", // 1 dicembre 00:30 UTC
      a: "2026-12-18T23:59:59.999Z",
    });
    expect(q.passi.slice(-2)).toEqual(["gte booking_date 2026-12-01", "lte booking_date 2026-12-18"]);
  });

  it("pagine da mille, tetto a cinquemila", () => {
    expect(RIGHE_PER_PAGINA).toBe(1000);
    expect(TETTO_RIGHE).toBe(5000);
  });
});

describe("il periodo", () => {
  const widget = (filter?: DashboardWidget["config"] extends infer C ? C extends { filter?: infer F } ? F : never : never): DashboardWidget =>
    ({ id: "w", type: "kpi_card", x: 0, y: 0, w: 3, h: 2, config: { metric: "payments_real", filter } });
  const ris = (meta: Record<string, unknown>): ResolvedWidget => ({ status: "ok", value: 1, meta: meta as never });

  it("è quello su cui il database ha calcolato il numero, senza arrotondarlo", () => {
    const meta = { period_from: "2026-12-01T00:00:00+00:00", period_to: "2026-12-18T10:15:30.123456+00:00" };
    expect(intervalloDettaglio(widget(), ris(meta))).toEqual({ da: meta.period_from, a: meta.period_to });
  });

  it("senza quel dato vale solo per un periodo bloccato; altrimenti niente dettaglio", () => {
    const adesso = new Date("2026-12-18T10:00:00Z");
    expect(intervalloDettaglio(widget({ period: "last_month" }), ris({}), adesso)).toBeNull();
    expect(intervalloDettaglio(widget(), ris({}), adesso)).toBeNull();
    expect(intervalloDettaglio(widget({ period: "last_month", lockPeriod: true }), ris({}), adesso)).toEqual({
      da: "2026-11-01T00:00:00.000Z",
      a: "2026-11-30T23:59:59.999Z",
    });
  });
});

describe("totale e confronto", () => {
  it("somma in centesimi; le uscite di banca in valore assoluto; i conteggi contano le righe", () => {
    expect(totaleDelleRighe(DETTAGLI_METRICA.payments_real, [{ amount: 0.1 }, { amount: 0.2 }, { amount: "100.30" }, { amount: -10 }])).toBe(90.6);
    expect(totaleDelleRighe(DETTAGLI_METRICA.bank_outflows, [{ amount: -120.5 }, { amount: 30 }])).toBe(150.5);
    expect(totaleDelleRighe(DETTAGLI_METRICA.appointments_count, [{}, {}, {}])).toBe(3);
  });

  it("coincide, diverso (con la differenza), parziale, senza numero", () => {
    expect(confrontaColNumero(31000, 31000, false)).toEqual({ esito: "coincide" });
    expect(confrontaColNumero(90.6, 90.60000000001, false)).toEqual({ esito: "coincide" });
    expect(confrontaColNumero(28000, 31000, false)).toEqual({ esito: "diverso", differenza: -3000 });
    // Oltre il tetto il totale è parziale: non si dichiara né uguale né diverso.
    expect(confrontaColNumero(28000, 31000, true)).toEqual({ esito: "parziale" });
    expect(confrontaColNumero(28000, null, false)).toEqual({ esito: "senza_numero" });
  });

  it("il numero della scheda: il valore; per un grafico la somma delle barre, mai di una classifica", () => {
    const w = (breakdown?: string): DashboardWidget =>
      ({ id: "w", type: "chart_bar", x: 0, y: 0, w: 3, h: 2, config: { metric: "appointments_count", breakdown: breakdown as never } });
    const barre = [{ key: "a", label: "a", value: 10.1 }, { key: "b", label: "b", value: 20.2 }];
    expect(numeroDellaScheda(w(), { status: "ok", value: 42 })).toBe(42);
    expect(numeroDellaScheda(w("month"), { status: "ok", value: null, breakdown: barre })).toBe(30.3);
    expect(numeroDellaScheda(w("assigned_to"), { status: "ok", value: null, breakdown: barre })).toBeNull();
    expect(numeroDellaScheda(w(), { status: "error", error: "x" })).toBeNull();
    expect(numeroDellaScheda(w(), undefined)).toBeNull();
  });
});

describe("CSV per Excel italiano", () => {
  it("punto e virgola, virgola decimale, CRLF, BOM davanti", () => {
    const csv = costruisciCsvItaliano(["Voce", "Importo"], [["Gasolio; cantiere", 1234.5], ["Nota \"A\"", -12.25], ["Città", null]]);
    expect(csv).toBe('Voce;Importo\r\n"Gasolio; cantiere";1234,5\r\n"Nota ""A""";-12,25\r\nCittà;');
    const file = fileCsv(csv);
    expect(file.charCodeAt(0)).toBe(0xfeff);
    expect(file.slice(1)).toBe(csv);
  });

  it("un testo che comincia come una formula non viene eseguito; un numero negativo resta un numero", () => {
    const csv = costruisciCsvItaliano(["a", "b"], [["=SOMMA(A1)", -5], ["+39 333", 0.1 + 0.2]]);
    expect(csv.split("\r\n")).toEqual(["a;b", "'=SOMMA(A1);-5", "'+39 333;0,3"]);
  });

  it("le righe del dettaglio: date italiane, importi con due decimali, uscite in valore assoluto", () => {
    const csv = csvDelDettaglio(DETTAGLI_METRICA.bank_outflows, [
      { id: "1", booking_date: "2026-12-03", description: "Bonifico fornitore", counterparty_name: null, category: "materiali", amount: -1500 },
    ], (s) => s.toUpperCase());
    expect(csv.split("\r\n")).toEqual([
      "DATA;DESCRIZIONE;CONTROPARTE;CATEGORIA;IMPORTO",
      "03/12/2026;Bonifico fornitore;;materiali;1500,00",
    ]);
    expect(numeroCsv(1234567.891, 2)).toBe("1234567,89");
  });

  it("nome del file: metrica e periodo", () => {
    expect(nomeFileCsv("Costi pagati (è)", { da: "2026-12-01T00:00:00Z", a: "2026-12-18T10:00:00Z" }))
      .toBe("costi-pagati-e_2026-12-01_2026-12-18.csv");
    expect(nomeFileCsv("")).toBe("dati.csv");
  });
});
