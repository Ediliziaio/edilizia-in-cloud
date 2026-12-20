/**
 * Dal numero alle righe: quali righe compongono una metrica del Dashboard Studio.
 *
 * Il numero lo calcola `get_metric` nel database (SECURITY DEFINER, filtra da sé per
 * azienda). Qui c'è, per un sottoinsieme piccolo di metriche, la STESSA lettura fatta
 * dal browser col client dell'utente: stessa tabella, stessi filtri, stessa colonna
 * della data, stessa colonna del valore. Le righe passano dalle regole di riga di chi
 * guarda: se quella persona vede meno righe del numero, il pannello lo dice.
 *
 * Una metrica entra in questa mappa solo se il suo ramo di `get_metric`:
 *  - legge UNA tabella, senza funzioni che calcolano il valore riga per riga;
 *  - ignora i filtri stato/cliente (il popover non conosce quelli scelti da chi guarda);
 *  - non tocca colonne protette da GRANT per colonna.
 * Per tutte le altre il pulsante «Vedi le righe» non compare.
 *
 * Verificato sulla definizione viva il 18/12/2026 (md5 76d4cce12db0a27104be7497501846a2).
 * Se `get_metric` cambia un ramo, va cambiata la riga corrispondente qui sotto: il test
 * `dashboardDettaglioMetrica.test.ts` tiene ferma la mappa sull'ultima migrazione.
 *
 * Restano fuori, e perché:
 *  - revenue_total, order_avg_value, customers_top: il valore è total_amount (colonna
 *    protetta) più `commessa_varianti_approvate(id)`, una funzione;
 *  - orders_count: applica il filtro stato, che qui non si conosce;
 *  - revenue_real: unione di tre fonti con una `NOT EXISTS`;
 *  - overdue_receivables, cashflow_forecast_30d: passano da `rate_da_incassare()`;
 *  - leads_new, opportunities_*: l'esportazione dei contatti ha un permesso suo
 *    (e le opportunità un valore calcolato da `commercial_reporting_value`).
 */
import type { DashboardWidget, ResolvedWidget } from "./types";
import { intervalloDelFiltro } from "./periodi";

// ═══════════════════════════════════════════════════════════════
// La mappa
// ═══════════════════════════════════════════════════════════════

export type TipoColonna = "data" | "ora" | "testo" | "importo";

export interface ColonnaDettaglio {
  chiave: string;
  etichetta: string;
  tipo: TipoColonna;
}

/** Una condizione della WHERE di `get_metric`, scritta in modo da poterla confrontare. */
export type Condizione =
  /** `colonna = valore` */
  | { tipo: "uguale"; colonna: string; valore: string | boolean }
  /** `colonna IS NULL` */
  | { tipo: "nullo"; colonna: string }
  /** `colonna IS DISTINCT FROM valore` (vale anche quando la colonna è vuota) */
  | { tipo: "distinto_da"; colonna: string; valore: string }
  /** `(a OR b)`, nella sintassi di PostgREST */
  | { tipo: "almeno_una"; espressione: string };

export type ValoreRiga =
  /** COUNT(*): ogni riga vale 1. */
  | { tipo: "conteggio" }
  /** SUM(colonna) oppure SUM(ABS(colonna)). */
  | { tipo: "somma"; colonna: string; assoluto?: boolean };

export interface DettaglioMetrica {
  metrica: string;
  /** Tabella letta col client dell'utente (regole di riga comprese). */
  tabella: string;
  /** La colonna che `get_metric` confronta col periodo. */
  colonnaData: string;
  /** "giorno": `BETWEEN v_from::date AND v_to::date`; "istante": `BETWEEN v_from AND v_to`. */
  tipoData: "giorno" | "istante";
  /** Le condizioni oltre ad azienda e periodo. Cestino compreso, quando il ramo lo guarda. */
  filtri: Condizione[];
  valore: ValoreRiga;
  /** Colonne mostrate ed esportate, nell'ordine. Sempre esplicite: mai `select("*")`. */
  colonne: ColonnaDettaglio[];
  /** `true` se il valore è in euro. */
  valuta: boolean;
}

const NON_ANNULLATO_NE_BLOCCATO: Condizione[] = [
  { tipo: "distinto_da", colonna: "status", valore: "annullato" },
  { tipo: "nullo", colonna: "cancelled_at" },
  { tipo: "distinto_da", colonna: "appointment_type", valore: "blocked" },
];

const COLONNE_APPUNTAMENTO: ColonnaDettaglio[] = [
  { chiave: "appointment_date", etichetta: "Data", tipo: "data" },
  { chiave: "appointment_time", etichetta: "Ora", tipo: "ora" },
  { chiave: "title", etichetta: "Titolo", tipo: "testo" },
  { chiave: "appointment_type", etichetta: "Tipo", tipo: "testo" },
  { chiave: "status", etichetta: "Stato", tipo: "testo" },
];

const COLONNE_BANCA: ColonnaDettaglio[] = [
  { chiave: "booking_date", etichetta: "Data", tipo: "data" },
  { chiave: "description", etichetta: "Descrizione", tipo: "testo" },
  { chiave: "counterparty_name", etichetta: "Controparte", tipo: "testo" },
  { chiave: "category", etichetta: "Categoria", tipo: "testo" },
  { chiave: "amount", etichetta: "Importo", tipo: "importo" },
];

export const DETTAGLI_METRICA: Record<string, DettaglioMetrica> = {
  // FROM company_costs WHERE company_id = … AND is_paid = true
  //   AND paid_date BETWEEN v_from::date AND v_to::date  → SUM(amount)
  payments_real: {
    metrica: "payments_real",
    tabella: "company_costs",
    colonnaData: "paid_date",
    tipoData: "giorno",
    filtri: [{ tipo: "uguale", colonna: "is_paid", valore: true }],
    valore: { tipo: "somma", colonna: "amount" },
    valuta: true,
    colonne: [
      { chiave: "paid_date", etichetta: "Pagato il", tipo: "data" },
      { chiave: "name", etichetta: "Descrizione", tipo: "testo" },
      { chiave: "category", etichetta: "Categoria", tipo: "testo" },
      { chiave: "payment_method", etichetta: "Metodo di pagamento", tipo: "testo" },
      { chiave: "amount", etichetta: "Importo", tipo: "importo" },
    ],
  },
  // FROM bank_transactions WHERE company_id = … AND transaction_type = 'credit'
  //   AND booking_date BETWEEN v_from::date AND v_to::date  → SUM(amount)
  bank_inflows: {
    metrica: "bank_inflows",
    tabella: "bank_transactions",
    colonnaData: "booking_date",
    tipoData: "giorno",
    filtri: [{ tipo: "uguale", colonna: "transaction_type", valore: "credit" }],
    valore: { tipo: "somma", colonna: "amount" },
    valuta: true,
    colonne: COLONNE_BANCA,
  },
  // … transaction_type = 'debit' → SUM(ABS(amount))
  bank_outflows: {
    metrica: "bank_outflows",
    tabella: "bank_transactions",
    colonnaData: "booking_date",
    tipoData: "giorno",
    filtri: [{ tipo: "uguale", colonna: "transaction_type", valore: "debit" }],
    valore: { tipo: "somma", colonna: "amount", assoluto: true },
    valuta: true,
    colonne: COLONNE_BANCA,
  },
  // FROM appointments WHERE company_id = … AND status IS DISTINCT FROM 'annullato'
  //   AND cancelled_at IS NULL AND appointment_type IS DISTINCT FROM 'blocked'
  //   AND appointment_date BETWEEN v_from::date AND v_to::date  → COUNT(*)
  appointments_count: {
    metrica: "appointments_count",
    tabella: "appointments",
    colonnaData: "appointment_date",
    tipoData: "giorno",
    filtri: NON_ANNULLATO_NE_BLOCCATO,
    valore: { tipo: "conteggio" },
    valuta: false,
    colonne: COLONNE_APPUNTAMENTO,
  },
  // … AND (is_completed = true OR status IN ('completato','presentato'))
  appointments_completed: {
    metrica: "appointments_completed",
    tabella: "appointments",
    colonnaData: "appointment_date",
    tipoData: "giorno",
    filtri: [
      ...NON_ANNULLATO_NE_BLOCCATO,
      { tipo: "almeno_una", espressione: "is_completed.eq.true,status.in.(completato,presentato)" },
    ],
    valore: { tipo: "conteggio" },
    valuta: false,
    colonne: COLONNE_APPUNTAMENTO,
  },
};

export function dettaglioDellaMetrica(id: string | null | undefined): DettaglioMetrica | null {
  return id ? DETTAGLI_METRICA[id] ?? null : null;
}

/** Le colonne da chiedere: l'id (per l'ordine stabile fra le pagine) più quelle mostrate. */
export function colonneDaLeggere(def: DettaglioMetrica): string {
  const nomi = new Set<string>(["id", ...def.colonne.map((c) => c.chiave)]);
  if (def.valore.tipo === "somma") nomi.add(def.valore.colonna);
  return [...nomi].join(", ");
}

// ═══════════════════════════════════════════════════════════════
// Il periodo
// ═══════════════════════════════════════════════════════════════

/** Inizio e fine come stringhe ISO: quelle del database quando ci sono, senza arrotondarle. */
export interface IntervalloDettaglio {
  da: string;
  a: string;
}

/**
 * L'intervallo delle righe è quello su cui il database ha calcolato il numero
 * (`meta.period_from/to`): così «adesso» è lo stesso istante della scheda.
 * Senza quel dato si ricalcola solo per un widget col periodo bloccato, l'unico
 * caso in cui il periodo si conosce da qui; altrimenti niente dettaglio.
 */
export function intervalloDettaglio(
  widget: DashboardWidget,
  resolved: ResolvedWidget | undefined,
  adesso = new Date(),
): IntervalloDettaglio | null {
  const da = resolved?.meta?.period_from;
  const a = resolved?.meta?.period_to;
  if (da && a && !Number.isNaN(new Date(da).getTime()) && !Number.isNaN(new Date(a).getTime())) {
    return { da, a };
  }
  const proprio = widget.config?.filter;
  if (proprio?.lockPeriod && proprio.period) {
    const { from, to } = intervalloDelFiltro(proprio, adesso);
    return { da: from.toISOString(), a: to.toISOString() };
  }
  return null;
}

/** `v_from::date` nel database, che ragiona in UTC. */
export function giornoUtc(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

// ═══════════════════════════════════════════════════════════════
// La lettura (solo la costruzione della richiesta: chi la esegue è l'hook)
// ═══════════════════════════════════════════════════════════════

/** Il poco che serve del costruttore di richieste di Supabase. */
export interface RichiestaFiltrabile<Q> {
  eq(colonna: string, valore: string | boolean): Q;
  is(colonna: string, valore: null): Q;
  or(espressione: string): Q;
  gte(colonna: string, valore: string): Q;
  lte(colonna: string, valore: string): Q;
}

/** Azienda, periodo e condizioni: la WHERE del ramo di `get_metric`, nello stesso ordine. */
export function applicaFiltri<Q extends RichiestaFiltrabile<Q>>(
  richiesta: Q,
  def: DettaglioMetrica,
  companyId: string,
  intervallo: IntervalloDettaglio,
): Q {
  let q = richiesta.eq("company_id", companyId);
  for (const c of def.filtri) {
    if (c.tipo === "uguale") q = q.eq(c.colonna, c.valore);
    else if (c.tipo === "nullo") q = q.is(c.colonna, null);
    else if (c.tipo === "distinto_da") q = q.or(`${c.colonna}.is.null,${c.colonna}.neq.${c.valore}`);
    else q = q.or(c.espressione);
  }
  const da = def.tipoData === "giorno" ? giornoUtc(intervallo.da) : intervallo.da;
  const a = def.tipoData === "giorno" ? giornoUtc(intervallo.a) : intervallo.a;
  return q.gte(def.colonnaData, da).lte(def.colonnaData, a);
}

/** Pagine da mille (il server taglia lì) e tetto dichiarato a schermo. */
export const RIGHE_PER_PAGINA = 1000;
export const TETTO_RIGHE = 5000;

// ═══════════════════════════════════════════════════════════════
// Totale e confronto col numero della scheda
// ═══════════════════════════════════════════════════════════════

export type RigaDettaglio = Record<string, unknown>;

export function valoreDellaRiga(def: DettaglioMetrica, riga: RigaDettaglio): number {
  if (def.valore.tipo === "conteggio") return 1;
  const n = Number(riga[def.valore.colonna]);
  if (!Number.isFinite(n)) return 0;
  return def.valore.assoluto ? Math.abs(n) : n;
}

/** Somma in centesimi, per non portarsi dietro gli scarti dei decimali binari. */
export function totaleDelleRighe(def: DettaglioMetrica, righe: readonly RigaDettaglio[]): number {
  if (def.valore.tipo === "conteggio") return righe.length;
  let centesimi = 0;
  for (const r of righe) centesimi += Math.round(valoreDellaRiga(def, r) * 100);
  return centesimi / 100;
}

/** Scomposizioni che `get_metric` restituisce intere (senza LIMIT): la loro somma è il totale. */
const SCOMPOSIZIONI_INTERE = new Set(["month", "week", "day", "category"]);

/**
 * Il numero con cui confrontare le righe: il valore della scheda; per un grafico,
 * la somma delle sue barre quando la scomposizione è intera. Una classifica
 * («primi 20») non ha un totale: nessun confronto.
 */
export function numeroDellaScheda(widget: DashboardWidget, resolved: ResolvedWidget | undefined): number | null {
  if (!resolved || resolved.status !== "ok") return null;
  if (typeof resolved.value === "number" && Number.isFinite(resolved.value)) return resolved.value;
  const dim = widget.config?.breakdown;
  const barre = resolved.breakdown ?? [];
  if (!dim || !SCOMPOSIZIONI_INTERE.has(dim) || barre.length === 0) return null;
  let centesimi = 0;
  for (const b of barre) centesimi += Math.round(Number(b.value ?? 0) * 100);
  return centesimi / 100;
}

export type EsitoConfronto =
  /** Le righe danno il numero della scheda. */
  | { esito: "coincide" }
  /** Le righe danno un altro numero: va detto, con la differenza. */
  | { esito: "diverso"; differenza: number }
  /** Lette solo le prime N: il totale è parziale e non si confronta. */
  | { esito: "parziale" }
  /** La scheda non ha un totale con cui confrontare (classifica, valore mancante). */
  | { esito: "senza_numero" };

export function confrontaColNumero(totale: number, numero: number | null, troncato: boolean): EsitoConfronto {
  if (troncato) return { esito: "parziale" };
  if (numero == null) return { esito: "senza_numero" };
  const differenza = Math.round((totale - numero) * 100) / 100;
  return Math.abs(differenza) < 0.005 ? { esito: "coincide" } : { esito: "diverso", differenza };
}

// ═══════════════════════════════════════════════════════════════
// CSV per Excel italiano
// ═══════════════════════════════════════════════════════════════

/** Un numero coi decimali fissi si passa come `{ numero, decimali }`: resta un numero anche se negativo. */
export type CellaCsv = string | number | null | undefined | { numero: number; decimali?: number };

/** Numero coi decimali alla virgola e senza separatore delle migliaia: Excel lo legge come numero. */
export function numeroCsv(n: number, decimali?: number): string {
  if (!Number.isFinite(n)) return "";
  const testo = decimali != null
    ? n.toFixed(decimali)
    : Number.isInteger(n) ? String(n) : String(Math.round(n * 1e6) / 1e6);
  return testo.replace(".", ",");
}

/** 2026-12-18 → 18/12/2026 (Excel italiano la legge come data). */
export function dataCsv(valore: unknown): string {
  const m = typeof valore === "string" ? /^(\d{4})-(\d{2})-(\d{2})/.exec(valore) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : valore == null ? "" : String(valore);
}

function cellaCsv(v: CellaCsv): string {
  if (v == null) return "";
  // Un numero resta un numero, anche negativo.
  if (typeof v === "number") return numeroCsv(v);
  if (typeof v === "object") return numeroCsv(v.numero, v.decimali);
  // Un testo che comincia con = + - @ Excel lo eseguirebbe come formula.
  const sicuro = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[";\n\r]/.test(sicuro) ? `"${sicuro.replace(/"/g, '""')}"` : sicuro;
}

/** Separatore `;`, righe CRLF. Il BOM lo aggiunge `fileCsv`. */
export function costruisciCsvItaliano(intestazioni: readonly string[], righe: ReadonlyArray<readonly CellaCsv[]>): string {
  return [intestazioni, ...righe].map((r) => r.map(cellaCsv).join(";")).join("\r\n");
}

/** Il contenuto del file: BOM UTF-8 davanti, così le accentate si leggono in Excel. */
export function fileCsv(contenuto: string): string {
  return String.fromCharCode(0xfeff) + contenuto;
}

function cellaDiColonna(colonna: ColonnaDettaglio, riga: RigaDettaglio, def: DettaglioMetrica): CellaCsv {
  const v = riga[colonna.chiave];
  if (colonna.tipo === "importo") {
    const n = Number(v);
    if (v == null || !Number.isFinite(n)) return "";
    // L'importo esportato è quello che entra nel totale (uscite di banca: in valore assoluto).
    const conta = def.valore.tipo === "somma" && def.valore.colonna === colonna.chiave && def.valore.assoluto;
    return { numero: conta ? Math.abs(n) : n, decimali: 2 };
  }
  if (colonna.tipo === "data") return dataCsv(v);
  if (colonna.tipo === "ora") return typeof v === "string" ? v.slice(0, 5) : "";
  return v == null ? "" : String(v);
}

/** Le righe del dettaglio in CSV. `etichetta` traduce le intestazioni. */
export function csvDelDettaglio(
  def: DettaglioMetrica,
  righe: readonly RigaDettaglio[],
  etichetta: (testo: string) => string = (s) => s,
): string {
  return costruisciCsvItaliano(
    def.colonne.map((c) => etichetta(c.etichetta)),
    righe.map((r) => def.colonne.map((c) => cellaDiColonna(c, r, def))),
  );
}

/** Nome del file: metrica e periodo, senza caratteri strani. */
export function nomeFileCsv(nome: string, intervallo?: IntervalloDettaglio | null): string {
  const pulito = nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "dati";
  return intervallo ? `${pulito}_${giornoUtc(intervallo.da)}_${giornoUtc(intervallo.a)}.csv` : `${pulito}.csv`;
}

/** Avvia il download nel browser. */
export function scaricaFileCsv(nomeFile: string, contenuto: string): void {
  const blob = new Blob([fileCsv(contenuto)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nomeFile;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
