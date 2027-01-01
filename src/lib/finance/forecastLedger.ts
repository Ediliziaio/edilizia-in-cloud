import { dateRicorrenti } from "../../../supabase/functions/_shared/ricorrenzeCosti.ts";
import { verificaPianoRicevuta } from "../fatturazione/verificaPianoRicevuta.ts";
/** Cash amounts are integer cents. Dates are local calendar days, never UTC durations. */
export type Money = number | string | null;
export type ForecastCategory =
  | "clienti"
  | "fornitori"
  | "personale"
  | "fisco"
  | "squadre"
  | "provvigioni"
  | "altri"
  | "blocca-prezzo";
export const FORECAST_CATEGORIES: Record<ForecastCategory, string> = {
  clienti: "Clienti",
  fornitori: "Fornitori",
  personale: "Personale",
  fisco: "Fisco",
  squadre: "Squadre esterne",
  provvigioni: "Provvigioni",
  altri: "Altri costi",
  "blocca-prezzo": "Blocca prezzo",
};
export interface ForecastMovement {
  id: string;
  description: string;
  counterparty: string;
  category: ForecastCategory;
  direction: "in" | "out";
  cents: number;
  date: string | null;
  source: string;
  href: string;
  estimated: boolean;
  /** Rata di commessa con già la sua fattura, ancora da incassare. */
  rataFatturata?: boolean;
  /** Gross amount before the forecast-only bank withholding assumption, never an actual tax receipt. */
  grossCents?: number;
  expectedDate?: string | null;
  note?: string;
  orderId?: string | null;
  /** Cost owner, retained so a general project can apply its existing allocation exactly once. */
  costId?: string | null;
  /** Codice e cliente della commessa, per il filtro comune della pagina. */
  orderLabel?: string;
  /**
   * Incasso che potrebbe essere già compreso nelle rate della stessa commessa (fattura o scadenza
   * non collegata a una rata): resta fuori dal piano finché qualcuno non lo collega.
   */
  possibleDuplicate?: boolean;
  /**
   * Categoria della fonte, quando c'è: la categoria della spesa (company_costs.category) o il tipo
   * della rata («deposit» = acconto). Serve al rendiconto di cassa per mettere il movimento nella
   * voce giusta; il Previsionale non la usa.
   */
  sourceCategory?: string | null;
  /** Riga di commessa di cui chi guarda non può vedere l'importo: `cents` è 0, si elenca e si conta ma non si somma. */
  importoNascosto?: boolean;
}
export interface BankRow {
  id: string;
  current_balance: Money;
  available_balance: Money;
  currency?: string | null;
  balance_updated_at: string | null;
  is_manual?: boolean | null;
}
export interface OrderRow {
  id: string;
  order_code?: string | null;
  client_name?: string | null;
  client_company?: string | null;
  deleted_at?: string | null;
  has_building_bonus?: boolean | null;
  /** Quota pagata con bonifico parlante (0-1): solo su quella la banca trattiene. Assente = tutta. */
  quota_parlante?: number;
}
export interface InstallmentRow {
  id: string;
  order_id: string;
  amount: Money;
  label?: string | null;
  type?: string | null;
  expected_date: string | null;
  is_paid: boolean | null;
  paid_date?: string | null;
  invoice_id?: string | null;
  documento_fiscale_id?: string | null;
  order?: OrderRow | null;
}
export interface InvoiceRow {
  /** Canonical deadline source cannot prove a complete net payment plan. */
  payment_plan_review_required?: boolean;
  id: string;
  total: Money;
  paid_amount: Money;
  due_date: string | null;
  status: string;
  invoice_number?: string | null;
  client_company_name?: string | null;
  order_id?: string | null;
  document_type?: string | null;
  payment_date?: string | null;
  deleted_at?: string | null;
  issue_date?: string | null;
  tax_amount?: Money;
  credited_invoice_id?: string | null;
}
export interface CostRow {
  annullato_il?: string | null;
  cost_type?: string | null;
  id: string;
  name: string;
  amount: Money;
  vat_rate: Money;
  due_date: string | null;
  is_paid: boolean | null;
  order_id?: string | null;
  category?: string | null;
  purchase_order_id?: string | null;
  recurrence?: string | null;
  recurrence_auto?: boolean | null;
  recurrence_end_date?: string | null;
  supplier_id?: string | null;
  /** La squadra esterna da cui nasce la spesa: la squadra allora non si conta di nuovo. */
  order_external_team_id?: string | null;
  supplier?: { vat_rate: Money } | null;
}
/** Pagamenti delle spese aperte: anche gli acconti più vecchi di un anno riducono il debito. */
export interface CostPaymentRow {
  id: string;
  cost_id: string | null;
  amount: Money;
  entry_date: string;
  direction: string;
  reversal_of?: string | null;
}
/** Quote trattenute sulle fatture già contabilizzate: il costo resta intero,
 * ma questa parte esce soltanto allo svincolo del registro garanzie. */
export interface CostWithholdingRow {
  id: string;
  company_cost_id: string | null;
  trattenuta_garanzia: Money;
  tipo_documento: string | null;
  stato: string | null;
}
/**
 * Una rata di pagamento verso un fornitore (`rate_fornitori`, dal 29/10/2026).
 * Un costo con le sue rate esce dalla cassa rata per rata: una fattura a
 * quattro RiBa sono quattro uscite in quattro mesi, non una sola alla prima.
 */
export interface SupplierInstallmentRow {
  residuo?: Money;
  id: string;
  company_cost_id: string;
  numero: number;
  scadenza: string | null;
  /** LORDO, dal documento: quello che esce dal conto. */
  importo: Money;
  metodo: string | null;
  stato: string;
}
export interface DeadlineRow {
  /** Set exclusively by the canonical-source adapter after exact net quadrature. */
  credit_note_applied?: boolean;
  piano_nc_da_verificare?: boolean;
  financial_review_required?: boolean;
  /** Minimal authorized values from scadenze_saldi_operativi, not invoice raw access. */
  fattura_netto_canonico?: Money;
  fattura_incassato_canonico?: Money;
  id: string;
  description: string;
  amount: Money;
  paid_amount: Money;
  due_date: string | null;
  direction: string;
  status: string;
  cost_id?: string | null;
  invoice_id?: string | null;
  order_item_id?: string | null;
  order_id?: string | null;
  notes?: string | null;
  is_previsionale?: boolean | null;
  /** Numero della rata di una fattura importata: la fattura ha una scadenza per rata. */
  rata_numero?: number | null;
}
export interface SupplierItemRow {
  id: string;
  name: string;
  purchase_price: Money;
  quantity: number | null;
  payment_method: string | null;
  deposit_amount: Money;
  balance_amount: Money;
  deposit_paid: boolean | null;
  balance_paid: boolean | null;
  deposit_expected_date: string | null;
  balance_expected_date: string | null;
  is_paid: boolean | null;
  order_id: string;
  order?: OrderRow | null;
  supplier?: { name: string; vat_rate: Money } | null;
}
export interface EmployeeRow {
  id: string;
  first_name: string;
  last_name: string;
  net_salary: Money;
  gross_salary: Money;
  data_assunzione?: string | null;
  data_inizio_lavoro?: string | null;
  created_at?: string;
  /** Contributi a carico dell'azienda in % del lordo; vuoto = stima al 30%. */
  inps_rate?: Money;
  role_type?: string | null;
}
export interface PayrollRow {
  id: string;
  employee_id: string;
  anno: number;
  mese: number;
  netto: Money;
  stato: string;
  data_pagamento: string | null;
  /** Per l'F24 del mese dopo: ritenute IRPEF (1001) e contributi INPS, del dipendente e dell'azienda. */
  ritenute_irpef?: Money;
  contributi_dipendente?: Money;
  contributi_datore?: Money;
  /** La scadenza dello stipendio nello Scadenzario: se è aperta, l'uscita c'è già lì. */
  scadenza_id?: string | null;
  /** Assente = ordinaria. A dicembre la tredicesima può avere il suo cedolino. */
  mensilita?: string | null;
}
/** Un mutuo o finanziamento (cg_loans). */
export interface MutuoCG {
  id: string;
  banca?: string | null;
  descrizione?: string | null;
  capitale_residuo: number | string | null;
  tasso_pct: number | string | null;
  rata_mensile: number | string | null;
  data_inizio?: string | null;
  data_fine?: string | null;
  is_active?: boolean | null;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
/** Le rate future dei mutui (piano alla francese dal capitale residuo di oggi), divise in capitale e interessi. */
export function rateMutui(
  mutui: MutuoCG[],
  today: string,
  fino: string,
): ForecastMovement[] {
  const out: ForecastMovement[] = [];
  for (const l of mutui) {
    if (l.is_active === false) continue;
    let residuo = toCents(l.capitale_residuo);
    const rata = toCents(l.rata_mensile);
    const tasso = Number(l.tasso_pct) || 0;
    if (residuo <= 0 || rata <= 0) continue;
    const giorno = Math.min(
      28,
      Number((l.data_inizio ?? "").slice(8, 10)) || 1,
    );
    const nome = [l.descrizione || "Mutuo", l.banca]
      .filter(Boolean)
      .join(" · ");
    let [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
    while (residuo > 0) {
      const data = `${y}-${pad2(m)}-${pad2(giorno)}`;
      if (data > fino || (l.data_fine && data > l.data_fine)) break;
      if (data >= today) {
        const interessi = Math.round((residuo * tasso) / 100 / 12);
        const capitale = Math.min(residuo, Math.max(0, rata - interessi));
        residuo -= capitale;
        const base = {
          counterparty: l.banca ?? "",
          category: "altri" as const,
          direction: "out" as const,
          date: data,
          source: "Mutuo (Controllo di gestione)",
          href: "/azienda/controllo-gestione/pfn-debiti",
          estimated: false,
        };
        if (capitale > 0)
          out.push({
            ...base,
            id: `mutuo:${l.id}:${data}:capitale`,
            description: `${nome} · quota capitale`,
            cents: capitale,
            sourceCategory: "mutuo",
          });
        if (interessi > 0)
          out.push({
            ...base,
            id: `mutuo:${l.id}:${data}:interessi`,
            description: `${nome} · interessi`,
            cents: interessi,
            sourceCategory: "interessi",
          });
      }
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }
  return out;
}
export interface TaxRow {
  id: string;
  importo: Money;
  data_scadenza: string | null;
  tributo_descrizione: string | null;
  tributo_code?: string | null;
  anno?: number | null;
  mese?: number | null;
}
/**
 * Una fattura ricevuta (01/11/2026): se non è ancora un costo, le sue rate escono lo stesso (sono
 * debiti veri, con le date scritte in fattura); se ha la ritenuta d'acconto, nasce l'F24 1040 stimato.
 */
export interface ReceivedInvoiceRow {
  id: string;
  cedente_ragione_sociale: string | null;
  numero_fattura: string | null;
  data_fattura: string | null;
  tipo_documento: string | null;
  stato: string | null;
  storico_esterno?: boolean | null;
  pagata_il?: string | null;
  company_cost_id: string | null;
  purchase_order_id?: string | null;
  piano_pagamento:
    | {
        scadenza: string | null;
        importo: Money | null;
        modalita?: string | null;
        pagata_il?: string | null;
      }[]
    | null;
  netto_a_pagare: Money | null;
  totale_documento: Money | null;
  ritenuta_importo: Money | null;
  trattenuta_garanzia?: Money;
  riepilogo_iva?: unknown;
  ritenuta_aliquota?: Money | null;
  ritenuta_tipo?: string | null;
  ritenuta_causale?: string | null;
  cedente_piva?: string | null;
}
const NOTE_CREDITO_RICEVUTE = ["TD04", "TD08", "passive_credit_note"];
const AUTOFATTURE_RICEVUTE = [
  "TD16",
  "TD17",
  "TD18",
  "TD19",
  "TD20",
  "TD21",
  "TD27",
  "TD28",
  "self_invoice",
];
/** Il 16 del mese dopo (giorno della ritenuta d'acconto in F24). */
export function sediciDelMeseDopo(day: string): string {
  const [y, m] = day.slice(0, 7).split("-").map(Number);
  const anno = m === 12 ? y + 1 : y;
  const mese = m === 12 ? 1 : m + 1;
  return `${anno}-${String(mese).padStart(2, "0")}-16`;
}
export interface TeamRow {
  id: string;
  total_cost: Money;
  vat_rate: Money;
  payment_date: string | null;
  is_paid: boolean | null;
  order_id: string;
  order?: OrderRow | null;
  external_team?: {
    name: string;
    subappaltatore?: { piva: string | null } | null;
  } | null;
}
export interface CommissionRow {
  id: string;
  commission_amount: Money;
  deduction_amount: Money;
  payment_expected_date: string | null;
  is_paid: boolean | null;
  order_id: string;
  /** Quote già versate: da pagare resta il resto. */
  pagamenti?: { importo: Money }[] | null;
  order?: OrderRow | null;
  salesperson?: { first_name: string; last_name: string } | null;
}
/**
 * Una rata da incassare con la regola della scheda commessa (cruscotto_rate_da_incassare): il residuo,
 * piani storici compresi; `id` è «non-pianificato-<commessa>» per la parte che nessuna rata copre.
 */
export interface RataDaIncassareRow {
  id: string;
  order_id: string;
  amount: Money;
  expected_date: string | null;
  finanziamento?: boolean | null;
}
/** Un incasso di una rata, con la sua data (cruscotto_rate_incassi). */
export interface IncassoRataRow {
  order_id: string;
  installment_id: string | null;
  data: string | null;
  importo: Money;
  documento_fiscale_id?: string | null;
}
export interface NoteRow {
  id: string;
  direction: string;
  amount: Money;
  entry_date: string;
  bank_account_id?: string | null;
  category?: string;
  description?: string;
  invoice_id?: string | null;
  installment_id?: string | null;
  documento_fiscale_id?: string | null;
}
export interface PurchaseRow {
  id: string;
  total: Money;
  status: string;
  oda_number?: string | null;
  order_id?: string | null;
  issue_date: string | null;
  expected_delivery_date: string | null;
  actual_delivery_date?: string | null;
  payment_terms_base?: string | null;
  payment_terms_giorni?: number | null;
}
/**
 * Un assegno (o Ri.Ba./RID) con data futura, come lo dà `effetti_elenco`. L'importo resta dovuto
 * sulla scadenza, ma esce/entra in banca alla data dell'effetto: il previsionale lo sposta lì.
 */
export interface EffettoRow {
  id: string;
  tipo: "assegno" | "riba" | "rid" | string;
  direzione: "emesso" | "ricevuto" | string;
  numero?: string | null;
  banca?: string | null;
  importo: Money;
  data_emissione?: string | null;
  data_scadenza: string | null;
  stato: "in_attesa" | "pagato" | "insoluto" | "annullato" | string;
  scadenza_id?: string | null;
  company_cost_id?: string | null;
  rata_fornitore_id?: string | null;
  documento_id?: string | null;
  riga_scadenzario_id?: string | null;
  descrizione_fonte?: string | null;
  controparte?: string | null;
  da_confermare?: boolean | null;
}
export interface ForecastSources {
  /** Assegni ed effetti in attesa: spostano l'importo dalla scadenza alla data dell'effetto. */
  effetti?: EffettoRow[];
  banks: BankRow[];
  /** Il piano rate salvato: etichette e fatture collegate, per riconoscere ciò che ha già una scadenza. */
  installments: InstallmentRow[];
  rateDaIncassare: RataDaIncassareRow[];
  incassiRate: IncassoRataRow[];
  orders: OrderRow[];
  invoices: InvoiceRow[];
  costs: CostRow[];
  /** Le rate dei fornitori dei costi ancora aperti. */
  supplierInstallments: SupplierInstallmentRow[];
  /** Fatture ricevute non ancora costo, e quelle con ritenuta d'acconto. */
  receivedInvoices: ReceivedInvoiceRow[];
  /** Ritenute di garanzia ancora trattenute: si incassano (attive) o si pagano (passive) allo svincolo. */
  garanzie?: GaranziaRow[];
  deadlines: DeadlineRow[];
  items: SupplierItemRow[];
  coveredItems: { order_item_id: string; company_cost_id?: string }[];
  employees: EmployeeRow[];
  payroll: PayrollRow[];
  taxes: TaxRow[];
  /** F24 1001, 1040 e DM10 registrati in qualunque stato: il loro mese non si stima. */
  f24Ritenute?: {
    id?: string;
    importo?: Money;
    anno: number | null;
    mese: number | null;
    tributo_code: string | null;
    stato?: string;
  }[];
  /**
   * F24 letti dal PDF del consulente (f24_versamenti). Qui il mese è quello dei CEDOLINI, non del pagamento:
   * la loro uscita è già nello Scadenzario, quindi per quei cedolini non si stima niente.
   */
  f24Consulente?: {
    id: string;
    anno: number;
    mese: number;
    righe: { codice: string | null; causale: string | null; debito: Money; anno: number | null; mese: number | null }[] | null;
  }[];
  loans?: MutuoCG[];
  teams: TeamRow[];
  commissions: CommissionRow[];
  notes: NoteRow[];
  costPayments?: CostPaymentRow[];
  costWithholdings?: CostWithholdingRow[];
  blocked: ForecastMovement[];
  purchases: PurchaseRow[];
  purchaseItems: { purchase_order_id: string; order_item_id: string | null }[];
  vatProjection?: { movements: ForecastMovement[]; warnings: string[] };
  /** Documenti con l'IVA dei mesi recenti, per la stima della liquidazione. */
  vatDocuments: VatDocumentRow[];
  /** F24 IVA già registrati (codici 6001-6012): il loro mese non si stima. */
  vatF24: {
    anno: number;
    mese: number | null;
    tributo_code: string | null;
    stato?: string;
  }[];
}
/** Una riga del registro delle ritenute di garanzia. */
export interface GaranziaRow {
  id: string;
  direzione: "attiva" | "passiva" | string;
  importo: Money;
  stato: string;
  data_svincolo_prevista: string | null;
  controparte: string | null;
  order_id: string | null;
  note?: string | null;
  fideiussione?: boolean | null;
}
/** Una fattura emessa o ricevuta ridotta a ciò che serve alla stima IVA. */
export interface VatDocumentRow {
  date: string | null;
  vat: Money;
  kind: "vendita" | "acquisto";
  /** Nota di credito: l'IVA si sottrae. */
  credit: boolean;
  /** Da quale archivio arriva: le fatture sincronizzate e quelle del gestionale non si sommano. */
  origin: "esterna" | "nativa" | "ricevuta";
}
export const emptyForecastSources = (): ForecastSources => ({
  effetti: [],
  banks: [],
  installments: [],
  rateDaIncassare: [],
  incassiRate: [],
  orders: [],
  invoices: [],
  costs: [],
  supplierInstallments: [],
  receivedInvoices: [],
  garanzie: [],
  deadlines: [],
  items: [],
  coveredItems: [],
  employees: [],
  payroll: [],
  taxes: [],
  teams: [],
  commissions: [],
  notes: [],
  costPayments: [],
  costWithholdings: [],
  blocked: [],
  purchases: [],
  purchaseItems: [],
  vatDocuments: [],
  vatF24: [],
});
export const toCents = (value: Money | undefined): number => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) : 0;
};
export const dayKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export function calendarDate(value: string): Date {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day);
}
export function validDay(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value.slice(0, 10))) return null;
  const key = value.slice(0, 10);
  const date = calendarDate(key);
  return Number.isFinite(date.getTime()) &&
    dayKey(date) === key &&
    date.getFullYear() < 9999
    ? key
    : null;
}
export function moveDay(value: string, days: number): string {
  const date = calendarDate(value);
  date.setDate(date.getDate() + days);
  return dayKey(date);
}
const grossCents = (amount: Money, vat?: Money): number =>
  Math.round(toCents(amount) * (1 + Math.max(0, Number(vat) || 0) / 100));
export const closed = (status: string): boolean =>
  [
    "paid",
    "pagata",
    "pagato",
    "cancelled",
    // Fattura stornata da una nota di credito (e la nota che la compensa).
    "credited",
    "annullata",
    "annullato",
    "draft",
    "bozza",
  ].includes(status);
const creditNote = (type?: string | null): boolean =>
  ["credit_note", "nota_credito", "TD04"].includes(type ?? "");
const orderHref = (id: string): string => `/azienda/ordini/${id}`;
/** Tolleranza sugli arrotondamenti quando si abbinano due importi della stessa uscita (1 €). */
export const MATCH_TOLERANCE_CENTS = 100;
const sameAmount = (a: number, b: number): boolean =>
  Math.abs(a - b) <= MATCH_TOLERANCE_CENTS;
const dayOrdinal = (value: string): number => {
  const d = calendarDate(value);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
};
export const daysBetween = (from: string, to: string): number =>
  Math.round(dayOrdinal(to) - dayOrdinal(from));
/** La scadenza fiscale che cade di sabato o domenica slitta al lunedì. */
export function nextWorkingDay(value: string): string {
  const day = calendarDate(value).getDay();
  return day === 6 ? moveDay(value, 2) : day === 0 ? moveDay(value, 1) : value;
}
const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

export interface OpeningBalance {
  cents: number | null;
  source: "banca" | "prima-nota" | "nessuna";
  /** Il più vecchio aggiornamento tra i conti che lo dichiarano. */
  updatedAt: string | null;
  /** Conti attivi senza data di aggiornamento: non si sa quanto è vecchio il loro saldo. */
  undatedAccounts?: number;
  accountDates?: Record<string, string>;
  /** Somma dei saldi contabili (quella della Tesoreria): il disponibile può comprendere il fido. */
  contabileCents?: number | null;
  /** Saldo dei conti alla loro data, prima dei movimenti registrati dopo (vedi portaSaldoAOggi). */
  bancaCents?: number | null;
  /** Movimenti registrati dopo la data del saldo del rispettivo conto, già sommati in `cents`. */
  dopoCents?: number;
  dopoMovimenti?: number;
  warning?: string;
}
/** Ogni movimento aggiorna soltanto il conto di cui conosciamo saldo e data. */
export function portaSaldoAOggi(opening: OpeningBalance, notes: NoteRow[], today: string): OpeningBalance {
  if (opening.source !== "banca" || opening.cents == null || !opening.updatedAt) return opening;
  let dopo = 0;
  let n = 0;
  for (const r of notes) {
    const dal = r.bank_account_id && opening.accountDates?.[r.bank_account_id];
    if (!dal) continue;
    if (r.entry_date <= dal || r.entry_date > today) continue;
    if (r.direction !== "entrata" && r.direction !== "uscita") continue;
    dopo += toCents(r.amount) * (r.direction === "entrata" ? 1 : -1);
    n += 1;
  }
  if (n === 0) return opening;
  return {
    ...opening,
    bancaCents: opening.cents,
    cents: opening.cents + dopo,
    contabileCents: opening.contabileCents == null ? opening.contabileCents : opening.contabileCents + dopo,
    dopoCents: dopo,
    dopoMovimenti: n,
  };
}

function giornoSaldo(aggiornato: string | null): string | null {
  if (!aggiornato) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(aggiornato)) return aggiornato;
  const istante = new Date(aggiornato);
  return Number.isNaN(istante.getTime()) ? null
    : istante.toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
}

export function resolveOpeningBalance(
  banks: BankRow[],
  notes: NoteRow[],
): OpeningBalance {
  if (banks.length) {
    if (banks.some((b) => b.currency && b.currency !== "EUR"))
      return {
        cents: null,
        source: "banca",
        updatedAt: null,
        warning:
          "Sono presenti conti in valuta diversa da EUR: seleziona e riconcilia il saldo in Tesoreria.",
      };
    if (
      banks.some(
        (b) => b.available_balance == null && b.current_balance == null,
      )
    )
      return {
        cents: null,
        source: "banca",
        updatedAt: null,
        warning: "Il saldo di uno o più conti non è disponibile.",
      };
    const accountDates: Record<string, string> = {};
    const refreshed: string[] = [];
    for (const bank of banks) {
      const giorno = giornoSaldo(bank.balance_updated_at);
      if (giorno && bank.balance_updated_at) {
        accountDates[bank.id] = giorno;
        refreshed.push(bank.balance_updated_at);
      }
    }
    refreshed.sort();
    return {
      cents: banks.reduce(
        (sum, b) => sum + toCents(b.available_balance ?? b.current_balance),
        0,
      ),
      source: "banca",
      updatedAt: refreshed[0] ?? null,
      accountDates,
      undatedAccounts: banks.length - refreshed.length,
      contabileCents: banks.some((b) => b.current_balance == null)
        ? null
        : banks.reduce((sum, b) => sum + toCents(b.current_balance), 0),
    };
  }
  if (notes.length)
    return {
      cents: notes.reduce(
        (sum, n) =>
          sum + toCents(n.amount) * (n.direction === "entrata" ? 1 : -1),
        0,
      ),
      source: "prima-nota",
      updatedAt:
        [...notes]
          .map((n) => n.entry_date)
          .sort()
          .at(-1) ?? null,
    };
  return { cents: null, source: "nessuna", updatedAt: null };
}

// Ripartisce solo la differenza, comprese le quote già chiuse nel piano.
// L'ordine di ingresso determina a quali rate assegnare i centesimi residui.
function completaImporti(rate: readonly { importo?: Money }[], totale: number, warnings: Set<string>) {
  const importi = rate.map(r => r.importo == null || String(r.importo).trim() === "" ? null : toCents(r.importo));
  const mancanti = importi.filter(x => x == null).length;
  const residuo = totale - importi.reduce<number>((sum, x) => sum + (x ?? 0), 0);
  if (residuo < 0 || (!mancanti && residuo > 0) || importi.some(x => x != null && x < 0))
    warnings.add("Alcuni piani di pagamento differiscono dal totale di riferimento. Verifica gli importi indicati, le ritenute e gli storni.");
  if (!mancanti) return importi.map(x => x ?? 0);
  const base = Math.floor(Math.max(0, residuo) / mancanti);
  let extra = Math.max(0, residuo) % mancanti;
  return importi.map(x => x ?? (base + (extra-- > 0 ? 1 : 0)));
}

/** Exact links identify duplicates. Sharing a job is never enough to discard a payment. */
export function buildForecastLedger(
  s: ForecastSources,
  today: string,
  withholdingFactor = 1,
  horizon: 180 | 365 = 180,
): {
  movements: ForecastMovement[];
  collected: ForecastMovement[];
  /** Le righe senza importo, a parte: chi somma i movimenti non le trova mai a zero. */
  nascosti?: { movements: ForecastMovement[]; collected: ForecastMovement[] };
  warnings: string[];
} {
  const ultimoGiorno = moveDay(today, horizon - 1);
  const escluse = s.costs.filter(c => c.annullato_il);
  const annullate = new Set(escluse.map(c => c.id));
  // Una rata annullata occupa ancora la chiave della generazione automatica.
  const chiaveRata = (c: CostRow, giorno: string | null) =>
    JSON.stringify([c.order_id ?? null, c.name, giorno]);
  const rateAnnullate = new Set(escluse.filter(c => c.recurrence === "once")
    .map(c => chiaveRata(c, c.due_date ?? null)));
  if (annullate.size) s = {...s,
    costs:s.costs.filter(c=>!annullate.has(c.id)),
    deadlines:s.deadlines.filter(d=>!d.cost_id || !annullate.has(d.cost_id)),
  };
  const collegamentoCosto = (c: CostRow) =>
    "/azienda/costi?tab=" + (c.cost_type === "fixed" ? "spese-fisse" : "spese-variabili") + "&costo=" + encodeURIComponent(c.id);
  const movements: ForecastMovement[] = [];
  const collected: ForecastMovement[] = [];
  const nascosti = { movements: [] as ForecastMovement[], collected: [] as ForecastMovement[] };
  const warnings = new Set<string>();
  const orderMap = new Map(s.orders.map((o) => [o.id, o]));
  const costById = new Map(s.costs.map((c) => [c.id, c]));
  const pagamentiCosti = [
    ...new Map((s.costPayments ?? []).map((p) => [p.id, p])).values(),
  ];
  const annullatiCosti = new Set(
    pagamentiCosti
      .filter((p) => p.entry_date <= today)
      .map((p) => p.reversal_of)
      .filter(Boolean),
  );
  const pagatoPerCosto = new Map<string, number>();
  for (const p of pagamentiCosti) {
    if (
      !p.cost_id ||
      p.entry_date > today ||
      p.reversal_of ||
      annullatiCosti.has(p.id)
    )
      continue;
    const segno =
      p.direction === "uscita" ? 1 : p.direction === "entrata" ? -1 : 0;
    pagatoPerCosto.set(
      p.cost_id,
      (pagatoPerCosto.get(p.cost_id) ?? 0) + segno * toCents(p.amount),
    );
  }
  const invoices = new Map(s.invoices.map((i) => [i.id, i]));
  // Note di credito collegate a una fattura: ne riducono il dovuto (parziali)
  // o la stornano (totali, già chiuse). Centesimi sommati per fattura.
  const creditedTo = new Map<string, number>();
  for (const nc of s.invoices)
    if (
      creditNote(nc.document_type) &&
      nc.credited_invoice_id &&
      !nc.deleted_at &&
      nc.status !== "cancelled"
    )
      creditedTo.set(
        nc.credited_invoice_id,
        (creditedTo.get(nc.credited_invoice_id) ?? 0) + toCents(nc.total),
      );
  const noteCollegate = (id: string | undefined | null): number =>
    id ? (creditedTo.get(id) ?? 0) : 0;
  // Una fattura a rate è sempre coperta dalle sue scadenze: a rate tutte chiuse è incassata, anche se
  // sulla fattura non risulta, e non deve tornare fra gli incassi attesi per l'intero.
  const invoiceDeadlines = new Set(
    s.deadlines
      .filter(
        (d) => d.invoice_id && !d.financial_review_required && (!closed(d.status) || d.rata_numero != null),
      )
      .map((d) => d.invoice_id),
  );
  // Una nota di credito riduce il credito una volta sola: si consuma sulle scadenze aperte della
  // fattura dalla più vicina, invece di togliere l'intero importo a ciascuna rata.
  const notaSuScadenza = new Map<string, number>();
  const notaResidua = new Map(creditedTo);
  for (const d of [...s.deadlines].sort((a, b) =>
    (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"),
  )) {
    if (closed(d.status) || !d.invoice_id || d.credit_note_applied || d.financial_review_required) continue;
    const quota = Math.min(
      notaResidua.get(d.invoice_id) ?? 0,
      Math.max(0, toCents(d.amount) - toCents(d.paid_amount)),
    );
    if (quota <= 0) continue;
    notaSuScadenza.set(d.id, quota);
    notaResidua.set(d.invoice_id, (notaResidua.get(d.invoice_id) ?? 0) - quota);
  }
  const costDeadlines = new Set(
    s.deadlines.filter((d) => d.cost_id).map((d) => d.cost_id),
  );
  const itemDeadlines = new Map<string, DeadlineRow[]>();
  for (const d of s.deadlines)
    if (d.order_item_id) {
      const list = itemDeadlines.get(d.order_item_id);
      if (list) list.push(d);
      else itemDeadlines.set(d.order_item_id, [d]);
    }
  const docIds = (d: DeadlineRow): string[] =>
    [...(d.notes ?? "").matchAll(/\[DOC:([0-9a-f-]+)\]/gi)].map((m) => m[1]);
  const nativeDeadlines = new Set(s.deadlines.flatMap(docIds));
  const covered = new Set(s.coveredItems.map((i) => i.order_item_id));
  const notedInvoices = new Set(s.notes.map((n) => n.invoice_id));
  const notedInstallments = new Set(s.notes.map((n) => n.installment_id));
  const notedNative = new Set(s.notes.map((n) => n.documento_fiscale_id));
  const orderLabel = (id: string | null | undefined): string | undefined => {
    const o = id ? orderMap.get(id) : undefined;
    if (!o) return undefined;
    const client = o.client_name || o.client_company;
    return [o.order_code, client].filter(Boolean).join(" · ") || undefined;
  };
  const add = (m: ForecastMovement, paid = false) => {
    if (!paid && m.grossCents != null && m.grossCents !== m.cents) {
      m = {
        ...m,
        note: [
          m.note,
          `Netto di cassa atteso: lordo ${(m.grossCents / 100).toFixed(2)} EUR meno ritenuta bancaria prevista ${((m.grossCents - m.cents) / 100).toFixed(2)} EUR. Ipotesi della commessa con bonus, non ritenuta effettivamente subita.`,
        ]
          .filter(Boolean)
          .join(" "),
      };
    }
    if (m.cents > 0 || m.importoNascosto)
      (m.importoNascosto ? nascosti[paid ? "collected" : "movements"] : paid ? collected : movements).push({
        ...m,
        date: validDay(m.date),
        orderLabel: m.orderLabel ?? orderLabel(m.orderId),
      });
  };
  const netIncome = (
    cents: number,
    orderId?: string | null,
    financing = false,
  ) =>
    orderId && orderMap.get(orderId)?.has_building_bonus && !financing
      ? Math.round(cents * (1 - (1 - withholdingFactor) * (orderMap.get(orderId)?.quota_parlante ?? 1)))
      : cents;
  const incomeCash = (
    gross: number,
    orderId?: string | null,
    financing = false,
  ) => {
    const cents = netIncome(gross, orderId, financing);
    return { cents, ...(cents !== gross ? { grossCents: gross } : {}) };
  };
  // Rate e incassi con la regola della scheda commessa (saldo = residuo, varianti approvate, piani
  // storici). Il piano salvato serve solo a riconoscere le rate che hanno già la loro fattura o scadenza.
  const rate = new Map(s.installments.map((r) => [r.id, r]));
  const giaInScadenza = (r: InstallmentRow | undefined) =>
    !!r &&
    ((!!r.invoice_id &&
      (invoices.has(r.invoice_id) || invoiceDeadlines.has(r.invoice_id))) ||
      (!!r.documento_fiscale_id &&
        nativeDeadlines.has(r.documento_fiscale_id)));
  // Quanto è già in elenco per la fattura di una rata. Una fattura più piccola della rata non la
  // cancella: resta la differenza (stessa regola di scadenzario_fonti nel database). Di una fattura
  // importata conta tutto l'importo, perché il residuo della rata non toglie quello che ha già incassato.
  const inElenco = new Map<string, number>();
  const somma = (chiave: string, cents: number) => inElenco.set(chiave, (inElenco.get(chiave) ?? 0) + cents);
  for (const d of s.deadlines) {
    if (d.direction !== "entrata" || d.status === "annullata") continue;
    if (d.invoice_id) { if (!invoices.has(d.invoice_id)) somma(d.invoice_id, toCents(d.amount)); }
    else if (!closed(d.status)) for (const doc of docIds(d)) somma(doc, Math.max(0, toCents(d.amount) - toCents(d.paid_amount)));
  }
  for (const i of s.invoices) somma(i.id, toCents(i.total));
  const countedRate = s.rateDaIncassare.flatMap((d) => {
    const rata = rate.get(d.id);
    if (rata?.order?.deleted_at || orderMap.get(d.order_id)?.deleted_at) return [];
    if (!giaInScadenza(rata)) return [d];
    if (d.amount == null) return [];
    const fattura = rata!.documento_fiscale_id && nativeDeadlines.has(rata!.documento_fiscale_id) ? rata!.documento_fiscale_id : rata!.invoice_id!;
    const coperto = Math.min(toCents(d.amount), inElenco.get(fattura) ?? 0);
    inElenco.set(fattura, (inElenco.get(fattura) ?? 0) - coperto);
    const resto = toCents(d.amount) - coperto;
    return resto > 1 ? [{ ...d, amount: resto / 100 }] : [];
  });
  // Doppio conteggio rata + fattura: una fattura (o la sua scadenza) è certamente la stessa cosa
  // di una rata solo se la rata la indica (invoice_id / documento_fiscale_id). Se la commessa ha
  // ancora rate aperte e la fattura non è collegata a nessuna, potrebbe essere già compresa lì:
  // la segnaliamo come «possibile doppione» e la teniamo fuori dal saldo, invece di contarla due volte.
  const ordersWithOpenRate = new Set(
    countedRate.filter((d) => d.amount == null || toCents(d.amount) > 0).map((d) => d.order_id),
  );
  const invoicesOnRate = new Set(
    s.installments.map((r) => r.invoice_id).filter(Boolean),
  );
  const docsOnRate = new Set(
    s.installments.map((r) => r.documento_fiscale_id).filter(Boolean),
  );
  const duplicateNote =
    "Fattura della commessa non collegata a una rata: potrebbe essere già compresa nelle rate da incassare. Collegala alla rata nella scheda commessa per toglierla dai dubbi.";
  const maybeDuplicate = (
    orderId: string | null | undefined,
    linked: boolean,
  ): boolean => !!orderId && !linked && ordersWithOpenRate.has(orderId);
  for (const d of s.deadlines) {
    if (closed(d.status) || d.financial_review_required) continue;
    // The actual invoice state takes precedence over a stale automatic deadline.
    const invoice = d.invoice_id ? invoices.get(d.invoice_id) : undefined;
    if (invoice && (closed(invoice.status) || invoice.deleted_at)) continue;
    // La scadenza di una nota di credito collegata a una fattura non è un
    // rimborso in uscita: è una riduzione del credito, già tolta sotto.
    if (
      invoice &&
      creditNote(invoice.document_type) &&
      invoice.credited_invoice_id
    )
      continue;
    // Il dovuto della fattura è al netto delle note di credito collegate.
    const noteFattura =
      invoice && !creditNote(invoice.document_type) && !d.credit_note_applied
        ? (notaSuScadenza.get(d.id) ?? 0)
        : 0;
    const amount = Math.max(
      0,
      toCents(d.amount) - toCents(d.paid_amount) - noteFattura,
    );
    const duplicate =
      d.direction === "entrata" &&
      maybeDuplicate(
        d.order_id ?? invoice?.order_id,
        (!!d.invoice_id && invoicesOnRate.has(d.invoice_id)) ||
          docIds(d).some((id) => docsOnRate.has(id)),
      );
    add({
      id: `scadenza:${d.id}`,
      costId: d.cost_id,
      description: d.description,
      counterparty: invoice?.client_company_name ?? "",
      category:
        d.direction === "entrata"
          ? "clienti"
          : d.cost_id
            ? "altri"
            : "fornitori",
      direction: d.direction === "entrata" ? "in" : "out",
      ...(d.direction === "entrata"
        ? incomeCash(amount, d.order_id ?? invoice?.order_id)
        : { cents: amount }),
      date: d.due_date,
      source: "Scadenzario",
      href: "/azienda/scadenzario",
      sourceCategory: d.cost_id
        ? (costById.get(d.cost_id)?.category ?? null)
        : null,
      orderId: d.order_id ?? invoice?.order_id,
      estimated: !!d.is_previsionale,
      ...(duplicate ? { possibleDuplicate: true, note: duplicateNote } : {}),
    });
  }
  // Scadenzario-only readers may legitimately have no InvoiceRow at all.
  // The finite authorized DTO supplies the two financial facts, without a
  // fabricated invoice, gross amount or date. Canonical facts take precedence
  // even when an invoice header is readable without its related credit note.
  const reviewedBalances = new Map<string, DeadlineRow[]>();
  const canonicalReviewHandled = new Set<string>();
  for (const d of s.deadlines) if (d.financial_review_required && d.invoice_id) reviewedBalances.set(d.invoice_id, [...(reviewedBalances.get(d.invoice_id) ?? []), d]);
  for (const [invoiceId, group] of reviewedBalances) {
    const valid = (value: Money | undefined): value is number | string => value != null && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;
    const first = group[0];
    const reliable = group.every(d => valid(d.fattura_netto_canonico) && valid(d.fattura_incassato_canonico) && toCents(d.fattura_netto_canonico) === toCents(first.fattura_netto_canonico ?? null) && toCents(d.fattura_incassato_canonico) === toCents(first.fattura_incassato_canonico ?? null));
    warnings.add("Piano rate con nota di credito da verificare: residuo della fattura conservato senza assegnare date non dimostrate.");
    if (!reliable) { if (!invoices.has(invoiceId)) warnings.add("Saldo della fattura non disponibile: verifica il documento prima di usare questa previsione."); continue; }
    canonicalReviewHandled.add(invoiceId);
    const header = invoices.get(invoiceId);
    const label = header?.invoice_number ? `Fattura ${header.invoice_number}` : first.description;
    add({ id: `scadenza-fonte:${invoiceId}`, description: `${label} – piano scadenze da verificare`, counterparty: header?.client_company_name ?? '', category: 'clienti', direction: 'in', cents: Math.max(0, toCents(first.fattura_netto_canonico ?? null) - toCents(first.fattura_incassato_canonico ?? null)), date: null, source: 'Scadenzario', href: '/azienda/scadenzario', estimated: false, note: 'Piano rate con nota di credito da verificare.' });
  }
  for (const i of s.invoices) {
    if (canonicalReviewHandled.has(i.id) || i.deleted_at || ["cancelled", "draft"].includes(i.status)) continue;
    const isCredit = creditNote(i.document_type);
    if (i.payment_plan_review_required) warnings.add("Piano rate con nota di credito da verificare: residuo della fattura conservato senza assegnare date non dimostrate.");
    // Nota di credito collegata a una fattura: pesa come riduzione del credito
    // (tolta dalla fattura), non come documento a sé — né in uscita né altro.
    if (isCredit && i.credited_invoice_id) continue;
    const residuoCents = Math.max(
      0,
      toCents(i.total) - toCents(i.paid_amount) - noteCollegate(i.id),
    );
    if (!invoiceDeadlines.has(i.id) && !closed(i.status))
      add({
        id: `fattura:${i.id}`,
        description: `${isCredit ? "Nota credito" : "Fattura"} ${i.invoice_number ?? ""}`,
        counterparty: i.client_company_name ?? "",
        category: "clienti",
        direction: isCredit ? "out" : "in",
        ...(isCredit
          ? { cents: Math.max(0, toCents(i.total) - toCents(i.paid_amount)) }
          : incomeCash(residuoCents, i.order_id)),
        date: i.payment_plan_review_required ? null : i.due_date,
        ...(i.payment_plan_review_required ? { note: "Piano rate con nota di credito da verificare." } : {}),
        source: "Fattura",
        href: `/azienda/documenti/importata/${i.id}`,
        orderId: i.order_id,
        estimated: false,
        ...(!isCredit && maybeDuplicate(i.order_id, invoicesOnRate.has(i.id))
          ? { possibleDuplicate: true, note: duplicateNote }
          : {}),
      });
    if (
      !isCredit &&
      !notedInvoices.has(i.id) &&
      i.payment_date &&
      toCents(i.paid_amount) > 0
    )
      add(
        {
          id: `incasso-fattura:${i.id}`,
          description: `Fattura ${i.invoice_number ?? ""}`,
          counterparty: i.client_company_name ?? "",
          category: "clienti",
          direction: "in",
          cents: toCents(i.paid_amount),
          date: i.payment_date,
          expectedDate: validDay(i.due_date),
          source: "Fattura",
          href: `/azienda/documenti/importata/${i.id}`,
          estimated: false,
        },
        true,
      );
  }
  for (const d of countedRate) {
    const rata = rate.get(d.id);
    const order = orderMap.get(d.order_id);
    add({
      id: `rata:${d.id}`,
      description:
        rata?.label ||
        (d.id.startsWith("non-pianificato-")
          ? "Parte non pianificata della commessa"
          : "Rata commessa"),
      counterparty:
        order?.client_name || order?.client_company || order?.order_code || "",
      category: "clienti",
      direction: "in",
      ...incomeCash(toCents(d.amount), d.order_id, !!d.finanziamento),
      ...(d.amount == null ? { importoNascosto: true } : {}),
      date: d.expected_date,
      expectedDate: validDay(d.expected_date),
      source: "Rata commessa",
      href: orderHref(d.order_id),
      orderId: d.order_id,
      estimated: false,
      sourceCategory: rate.get(d.id)?.type ?? null,
      rataFatturata: !!(rata?.documento_fiscale_id || rata?.invoice_id),
    });
  }
  s.incassiRate.forEach((i, n) => {
    const rata = i.installment_id ? rate.get(i.installment_id) : undefined;
    const order = orderMap.get(i.order_id);
    if (order?.deleted_at || giaInScadenza(rata)) return;
    const documento = i.documento_fiscale_id ?? rata?.documento_fiscale_id;
    // L'incasso registrato in Prima Nota vale da solo: la rata non si conta una seconda volta.
    if (
      (i.installment_id && notedInstallments.has(i.installment_id)) ||
      (documento &&
        (notedNative.has(documento) || nativeDeadlines.has(documento)))
    )
      return;
    add(
      {
        id: `incasso-rata:${i.installment_id ?? i.order_id}:${n}`,
        description: rata?.label || rata?.type || "Rata commessa",
        counterparty:
          order?.client_name ||
          order?.client_company ||
          order?.order_code ||
          "",
        category: "clienti",
        direction: "in",
        cents: toCents(i.importo),
        ...(i.importo == null ? { importoNascosto: true } : {}),
        date: i.data,
        expectedDate: validDay(rata?.expected_date),
        source: "Rata commessa",
        href: orderHref(i.order_id),
        orderId: i.order_id,
        estimated: false,
      },
      true,
    );
  });
  // Le rate dei fornitori, raggruppate per costo.
  const installmentsByCost = new Map<string, SupplierInstallmentRow[]>();
  for (const r of s.supplierInstallments) {
    const list = installmentsByCost.get(r.company_cost_id);
    if (list) list.push(r);
    else installmentsByCost.set(r.company_cost_id, [r]);
  }
  for (const c of s.costs)
    if (
      !c.is_paid &&
      !costDeadlines.has(c.id) &&
      installmentsByCost.has(c.id)
    ) {
      // Il costo ha le sue rate: esce rata per rata, ognuna alla sua data e col
      // suo importo (lordo, dal documento). Le rate già pagate non escono più.
      const rate = installmentsByCost.get(c.id)!;
      // «Stornata»: chiusa da una nota di credito, non esce più dalla cassa.
      const aperte = rate.filter(
        (r) => r.stato !== "pagata" && r.stato !== "stornata",
      );
      const vat = c.vat_rate ?? c.supplier?.vat_rate;
      const ordinate = [...rate].sort((a,b) => a.numero - b.numero || a.id.localeCompare(b.id));
      const quote = completaImporti(ordinate, grossCents(c.amount, vat), warnings);
      const importi = new Map(ordinate.map((r,i) => [r.id, quote[i]]));
      // Le rate chiuse assorbono già una parte dei pagamenti. Il resto degli
      // acconti sulla spesa riduce le prime rate aperte, senza sottrarlo due volte.
      let acconti = Math.max(
        0,
        (pagatoPerCosto.get(c.id) ?? 0) -
          rate
            .filter((r) => r.stato === "pagata")
            .reduce(
              (tot, r) =>
                tot +
                importi.get(r.id)!,
              0,
            ),
      );
      for (const r of [...aperte].sort(
        (a, b) =>
          (a.scadenza ?? "9999").localeCompare(b.scadenza ?? "9999") ||
          a.numero - b.numero,
      )) {
        const lordoRata =
          importi.get(r.id)!;
        // Il residuo dello scadenzario incorpora già banca, anticipi e prima nota.
        const compensato = r.residuo != null ? Math.max(0, lordoRata - toCents(r.residuo)) : Math.min(acconti, lordoRata);
        acconti = Math.max(0, acconti - compensato);
        const riba = r.metodo === "riba";
        const nota =
          r.stato === "avvisata"
            ? "La banca l’ha avvisata: alla scadenza la addebita."
            : r.stato === "da_bloccare"
              ? "Da bloccare: se nessuno la ferma, la banca la addebita."
              : r.stato === "richiamata"
                ? "Richiamata: la banca non la addebita, ma il debito resta da pagare."
                : r.stato === "insoluta"
                  ? "Insoluta: il fornitore non è stato pagato, e la banca addebiterà le spese."
                  : undefined;
        add({
          id: `rata-fornitore:${r.id}`,
          costId: c.id,
          description: `${c.name} · ${riba ? "RiBa" : "rata"} ${r.numero} di ${rate.length}`,
          counterparty: "",
          category:
            c.category === "Personale"
              ? "personale"
              : c.purchase_order_id
                ? "fornitori"
                : "altri",
          direction: "out",
          cents: lordoRata - compensato,
          // senza data, come una spesa senza scadenza
          date: r.scadenza ?? c.due_date,
          source: riba ? "RiBa fornitore" : "Rata fornitore",
          href: collegamentoCosto(c),
          sourceCategory: c.category ?? null,
          orderId: c.order_id,
          // Una richiamata non ha più una data certa: è una stima.
          estimated: r.importo == null || r.stato === "richiamata",
          note: nota,
        });
      }
    }
  for (const c of s.costs)
    if (
      !c.is_paid &&
      !costDeadlines.has(c.id) &&
      !installmentsByCost.has(c.id)
    ) {
      const vat = c.vat_rate ?? c.supplier?.vat_rate;
      if (vat == null)
        warnings.add(
          "Alcune spese non hanno un’aliquota IVA: il loro importo di cassa è da verificare.",
        );
      add({
        id: `costo:${c.id}`,
        costId: c.id,
        description: c.name,
        counterparty: "",
        // 14/11/2026: le spese delle squadre (subappalti) nella loro categoria, non in «altri».
        category:
          (c.category ?? "").toLowerCase() === "personale"
            ? "personale"
            : c.order_external_team_id ||
                ["subappalti", "subappalto", "squadre esterne", "squadre_esterne"].includes((c.category ?? "").toLowerCase())
              ? "squadre"
              : c.purchase_order_id
                ? "fornitori"
                : "altri",
        direction: "out",
        cents: Math.max(
          0,
          grossCents(c.amount, vat) -
            Math.max(0, pagatoPerCosto.get(c.id) ?? 0),
        ),
        date: c.due_date,
        source: "Spesa registrata",
        href: collegamentoCosto(c),
        sourceCategory: c.category ?? null,
        orderId: c.order_id,
        estimated: vat == null,
        note:
          vat == null
            ? "Aliquota IVA mancante: verifica l’importo da pagare."
            : undefined,
      });
    }
  // Una occorrenza è già registrata se un'altra spesa con lo stesso nome (o dello stesso fornitore
  // e dello stesso importo) cade entro 3 giorni: la data registrata a mano raramente coincide.
  const costsByName = new Map<string, CostRow[]>();
  const costsBySupplier = new Map<string, CostRow[]>();
  const pushTo = (map: Map<string, CostRow[]>, key: string, c: CostRow) => {
    const list = map.get(key);
    if (list) list.push(c);
    else map.set(key, [c]);
  };
  const nameKey = (name: string) => name.trim().toLocaleLowerCase("it-IT");
  for (const c of s.costs) {
    pushTo(costsByName, nameKey(c.name), c);
    if (c.supplier_id) pushTo(costsBySupplier, c.supplier_id, c);
  }
  const alreadyRegistered = (mother: CostRow, date: string, cents: number) => {
    if (rateAnnullate.has(chiaveRata(mother, date))) return true;
    const near = (c: CostRow) => {
      const day = validDay(c.due_date);
      return (
        c.id !== mother.id && !!day && Math.abs(daysBetween(day, date)) <= 3 &&
        (c.order_id ?? null) === (mother.order_id ?? null) &&
        (!c.supplier_id || !mother.supplier_id || c.supplier_id === mother.supplier_id)
      );
    };
    return (
      (costsByName.get(nameKey(mother.name)) ?? []).some(near) ||
      (!!mother.supplier_id &&
        (costsBySupplier.get(mother.supplier_id) ?? []).some(
          (c) =>
            near(c) &&
            sameAmount(
              grossCents(c.amount, c.vat_rate ?? c.supplier?.vat_rate),
              cents,
            ),
        ))
    );
  };
  for (const c of s.costs) {
    const base = validDay(c.due_date);
    // 15/11/2026: ogni spesa ricorrente, anche senza la generazione automatica. Una spesa
    // «mensile» senza generazione resta una riga sola in Costi, ma esce lo stesso ogni mese:
    // su Demo 2 affitto, carburante e software non comparivano da dicembre in poi.
    if (!c.recurrence || c.recurrence === "once" || !base) continue;
    const cents = grossCents(c.amount, c.vat_rate ?? c.supplier?.vat_rate);
    for (const date of dateRicorrenti(base,c.recurrence,today,ultimoGiorno)) {
      if (c.recurrence_end_date && date > c.recurrence_end_date) break;
      if (date < today || alreadyRegistered(c, date, cents)) continue;
      add({
        id: `ricorrente:${c.id}:${date}`,
        description: c.name,
        counterparty: "",
        category: c.category === "Personale" ? "personale" : "altri",
        direction: "out",
        cents,
        date,
        source: "Stima ricorrenza",
        orderId: c.order_id,
        href: collegamentoCosto(c),
        sourceCategory: c.category ?? null,
        estimated: true,
        note: "Occorrenza futura prevista dalla ricorrenza, non ancora registrata.",
      });
    }
  }
  // Fatture ricevute non ancora registrate come costo (01/11/2026): le loro rate escono alle date
  // scritte in fattura. Prima erano invisibili alla cassa finché qualcuno non le contabilizzava.
  const odaConFattura = new Set<string>();
  // L'ordine ricevuto ha già il suo costo da pagare (nasce alla ricezione): la sua fattura, finché non è
  // registrata, è lo stesso debito.
  const odaConCosto = new Set(
    s.costs.map((c) => c.purchase_order_id).filter((x): x is string => !!x),
  );
  // La ditta ancora da pagare in commessa e la sua fattura non ancora registrata sono lo stesso debito:
  // la fattura resta fuori dal piano (da collegare) e conta la riga della commessa.
  const soloCifre = (v: string | null | undefined) =>
    (v ?? "").replace(/\D/g, "").replace(/^0+(?=\d{11}$)/, "");
  const pivaDitteDaPagare = new Set(
    s.teams
      .filter((t) => !t.is_paid && !t.order?.deleted_at)
      .map((t) => soloCifre(t.external_team?.subappaltatore?.piva))
      .filter((p) => p.length === 11),
  );
  for (const f of s.receivedInvoices ?? []) {
    if (f.company_cost_id || f.storico_esterno) continue;
    if (["rifiutata", "annullata", "scartata"].includes(f.stato ?? ""))
      continue;
    const tipo = f.tipo_documento ?? "";
    if (
      NOTE_CREDITO_RICEVUTE.includes(tipo) ||
      AUTOFATTURE_RICEVUTE.includes(tipo)
    )
      continue;
    // La fattura di un ordine d'acquisto prende il posto della stima dell'ordine.
    if (f.purchase_order_id) odaConFattura.add(f.purchase_order_id);
    // Anche quando è già pagata, la fattura sostituisce la stima dell'ordine:
    // altrimenti il previsionale ripropone un'uscita già sostenuta.
    if (f.pagata_il) continue;
    const controllo = verificaPianoRicevuta(f);
    if (controllo) {
      const motivo = controllo.motivo === "zero" ? "piano a zero con importo positivo"
        : controllo.motivo === "negativo" ? "totale negativo da verificare"
        : controllo.motivo === "differenza" ? "piano diverso dal totale al netto delle trattenute"
        : "importi incompleti";
      warnings.add(`Fattura ${f.numero_fattura || f.id} · ${f.cedente_ragione_sociale || "Fornitore"} · ${motivo}. Verifica il documento prima di usare la previsione.`);
    }
    if (controllo?.motivo === "negativo") continue;
    const netto = toCents(f.netto_a_pagare ?? f.totale_documento ?? 0);
    const piano =
      Array.isArray(f.piano_pagamento) && f.piano_pagamento.length
        ? f.piano_pagamento.map(r => r ?? { scadenza: null, importo: null })
        : [{ scadenza: null, importo: null }];
    const quote = completaImporti(piano, netto, warnings);
    if (piano.some(r => !r.pagata_il && !validDay(r.scadenza)))
      warnings.add("Alcune fatture da registrare hanno rate senza scadenza certa. Verifica le uscite senza data.");
    const fornitore = f.cedente_ragione_sociale || "Fornitore";
    const dittaInCommessa = pivaDitteDaPagare.has(soloCifre(f.cedente_piva));
    const ordineConCosto =
      !!f.purchase_order_id && odaConCosto.has(f.purchase_order_id);
    const doppione = dittaInCommessa || ordineConCosto;
    piano.forEach((r, i) => {
      if ("pagata_il" in r && r.pagata_il) return;
      const riba = "modalita" in r && r.modalita === "MP12";
      add({
        id: `fattura-ricevuta:${f.id}:${i + 1}`,
        description: `${fornitore} · fattura ${f.numero_fattura ?? ""}${piano.length > 1 ? ` · ${riba ? "RiBa" : "rata"} ${i + 1} di ${piano.length}` : ""}`,
        counterparty: fornitore,
        category: "fornitori",
        direction: "out",
        cents: quote[i],
        date: validDay(r.scadenza),
        source: riba
          ? "RiBa da fattura da registrare"
          : "Fattura da registrare",
        href: "/azienda/documenti/fatture-ricevute",
        estimated: true,
        note: ordineConCosto
          ? "Fattura di un ordine già ricevuto, che ha il suo costo da pagare: è lo stesso debito. Registrala per collegarla."
          : dittaInCommessa
            ? "Fattura di una ditta ancora da pagare in commessa: probabilmente è lo stesso debito. Registrala e collegala alla commessa."
            : "Fattura arrivata, non ancora registrata come costo: la scadenza è quella scritta in fattura.",
        ...(doppione ? { possibleDuplicate: true } : {}),
      });
    });
  }
  const f24Registrati = (codice: string) =>
    new Set(
      [...s.taxes, ...(s.f24Ritenute ?? [])]
        .filter((t) => t.tributo_code === codice && t.anno && t.mese)
        .map((t) => `${t.anno}-${t.mese}`),
    );
  // L'elenco fiscale comprende anche gli F24 ancora da pagare già presenti in taxes.
  // Una registrazione copre solo i propri centesimi, una volta per identificativo.
  const coperto1040 = new Map<string, number>();
  const visti1040 = new Set<string>();
  for (const t of [...s.taxes, ...(s.f24Ritenute ?? [])]) {
    if (t.tributo_code !== "1040" || !t.anno || !t.mese || ("stato" in t && t.stato === "annullato")) continue;
    if (t.id && visti1040.has(t.id)) continue;
    if (t.id) visti1040.add(t.id);
    const mese = t.anno + "-" + String(t.mese).padStart(2, "0");
    // Con le vecchie letture senza importo conserviamo la soppressione prudenziale.
    const cent = t.importo == null ? Infinity : Math.max(0, toCents(t.importo));
    coperto1040.set(mese, (coperto1040.get(mese) ?? 0) + cent);
  }
  // Le ritenute d'acconto dentro l'F24 del consulente sono già nella sua scadenza.
  const pdfCon = (codice: string) =>
    new Set(
      (s.f24Consulente ?? [])
        .filter((v) => v.righe?.some((r) => r.codice === codice || r.causale === codice))
        .map((v) => `${v.anno}-${String(v.mese).padStart(2, "0")}`),
    );
  const pdfIrpef = pdfCon("1001");
  const pdfInps = pdfCon("DM10");
  for (const v of s.f24Consulente ?? [])
    for (const r of v.righe ?? []) {
      if (r.codice !== "1040" || !r.anno || !r.mese) continue;
      const mese = r.anno + "-" + String(r.mese).padStart(2, "0");
      coperto1040.set(mese, (coperto1040.get(mese) ?? 0) + Math.max(0, toCents(r.debito)));
    }
  for (const f of [...(s.receivedInvoices ?? [])].sort((a,b) => a.id.localeCompare(b.id))) {
    if (!(Number(f.ritenuta_importo) > 0) || f.storico_esterno) continue;
    if (["rifiutata", "annullata", "scartata", "eliminata"].includes(f.stato ?? "")) continue;
    if (NOTE_CREDITO_RICEVUTE.includes(f.tipo_documento ?? "") || AUTOFATTURE_RICEVUTE.includes(f.tipo_documento ?? "")) continue;
    // Non assimilare i contributi previdenziali a ritenute di lavoro autonomo.
    if (f.ritenuta_tipo && !["RT01","RT02"].includes(f.ritenuta_tipo)) continue;
    const piano = Array.isArray(f.piano_pagamento) ? f.piano_pagamento.map(r => r ?? { scadenza: null, importo: null }) : [];
    const totale = toCents(f.ritenuta_importo);
    const pesi = piano.map(r => toCents(r.importo));
    const somma = pesi.reduce((a,b) => a+b,0);
    const ripartibile = piano.length > 1 && pesi.every(x => x > 0)
      && (f.netto_a_pagare == null || somma === toCents(f.netto_a_pagare))
      && piano.every(r => validDay(r.pagata_il) || validDay(r.scadenza));
    const quote = new Map<string, number>();
    if (ripartibile) {
      // Stima pro rata sul netto, con arrotondamento cumulativo. Il saldo
      // di testata non sostituisce le date di pagamento delle singole rate.
      let cumulato = 0, assegnato = 0;
      piano.forEach((r,i) => {
        cumulato += pesi[i];
        const target = Math.round(totale * cumulato / somma);
        const periodo = (validDay(r.pagata_il) || validDay(r.scadenza))!.slice(0,7);
        quote.set(periodo,(quote.get(periodo) ?? 0) + target - assegnato);
        assegnato = target;
      });
    } else {
      if (piano.length > 1)
        warnings.add("Ritenuta con piano rate incompleto o incoerente. Verifica il mese e la quota prima di usare la stima F24.");
      const base = validDay(f.pagata_il) || validDay(piano[0]?.pagata_il) ||
        validDay(piano[0]?.scadenza) || validDay(f.data_fattura);
      if (base) quote.set(base.slice(0,7),totale);
    }
    for (const [mese, quota] of quote) {
      const date = sediciDelMeseDopo(mese + "-01");
      if (date < today) continue;
      const coperto = coperto1040.get(mese) ?? 0;
      coperto1040.set(mese,Math.max(0,coperto-quota));
      if (quota <= coperto) continue;
      add({
        id: "f24-1040:" + f.id + (quote.size > 1 ? ":" + mese : ""),
        description: `F24 1040 · ritenuta d'acconto ${f.cedente_ragione_sociale ?? ""} (fattura ${f.numero_fattura ?? ""})`,
        counterparty: "Erario", category: "fisco", direction: "out",
        cents: quota - coperto, date, source: "Ritenuta d'acconto da versare",
        href: "/azienda/contabilita-fiscale", estimated: true,
        note: ripartibile
          ? "Stima proporzionale alle rate nette. Verifica base imponibile, causale e data di ogni pagamento."
          : "Stima da verificare con il piano di pagamento e il tributo effettivo.",
      });
    }
  }

  // Ritenute di garanzia (01/11/2026): soldi trattenuti oggi che tornano allo svincolo. Attiva = il
  // committente ci deve la quota trattenuta; passiva = la dobbiamo noi al subappaltatore.
  for (const g of s.garanzie ?? []) {
    // Sostituita da fideiussione: i soldi sono già tornati, allo svincolo non si muove denaro.
    if (g.stato !== "trattenuta" || g.fideiussione || !(Number(g.importo) > 0))
      continue;
    const attiva = g.direzione === "attiva";
    const chi = g.controparte || (attiva ? "Committente" : "Subappaltatore");
    add({
      id: `garanzia:${g.id}`,
      description: `${chi} · svincolo ritenuta di garanzia`,
      counterparty: chi,
      category: attiva ? "clienti" : "squadre",
      direction: attiva ? "in" : "out",
      cents: toCents(g.importo),
      date: validDay(g.data_svincolo_prevista),
      source: attiva
        ? "Garanzia da svincolare (da ricevere)"
        : "Garanzia da svincolare (da pagare)",
      href: "/azienda/ritenute-garanzia",
      estimated: true,
      orderId: g.order_id,
      note: g.data_svincolo_prevista
        ? "Ritenuta di garanzia trattenuta: torna alla data di svincolo prevista nel registro."
        : "Ritenuta di garanzia senza data di svincolo: scrivila nel registro per metterla nel piano.",
    });
  }

  const costPurchases = new Set(s.costs.map((c) => c.purchase_order_id));
  // Il collegamento in testata non prova che la fattura copra tutto l'ordine.
  // Il previsionale storico esclude la stima dell'ODA quando trova una fattura
  // o un costo: segnaliamo il possibile residuo invece di farlo sparire senza
  // avviso. Non stimiamo la quota per differenza finché mancano ripartizioni
  // certe delle righe, perché una fattura può riguardare anche altri acquisti.
  const documentiPerOda = new Map<string, number>();
  for (const f of s.receivedInvoices ?? []) {
    if (!f.purchase_order_id || f.storico_esterno || ["rifiutata", "annullata", "scartata"].includes(f.stato ?? "") ||
        NOTE_CREDITO_RICEVUTE.includes(f.tipo_documento ?? "") || AUTOFATTURE_RICEVUTE.includes(f.tipo_documento ?? "")) continue;
    const importo = Number(f.totale_documento);
    if (!Number.isFinite(importo) || importo <= 0) continue;
    documentiPerOda.set(f.purchase_order_id, (documentiPerOda.get(f.purchase_order_id) ?? 0) + toCents(importo));
  }
  const itemsById = new Map(s.items.map((i) => [i.id, i]));
  const itemsByPurchase = new Map<string, Set<string>>();
  for (const pi of s.purchaseItems) {
    if (!pi.order_item_id) continue;
    const set = itemsByPurchase.get(pi.purchase_order_id);
    if (set) set.add(pi.order_item_id);
    else itemsByPurchase.set(pi.purchase_order_id, new Set([pi.order_item_id]));
  }
  for (const p of s.purchases) {
    const documenti = documentiPerOda.get(p.id);
    if (documenti == null && (costPurchases.has(p.id) || odaConFattura.has(p.id)) &&
        ["inviato", "confermato", "parziale", "ricevuto"].includes(p.status)) {
      warnings.add(`Ordine ${p.oda_number || p.id}: il residuo non è verificabile dai documenti disponibili. Controlla se manca una quota nella previsione.`);
    }
    if (documenti != null && Number.isFinite(Number(p.total)) && documenti < toCents(p.total) - 1 &&
        (costPurchases.has(p.id) || odaConFattura.has(p.id))) {
      warnings.add(`Ordine ${p.oda_number || p.id}: le fatture collegate sono inferiori al totale dell'ordine. Verifica il residuo: potrebbe non essere incluso nella previsione.`);
    }
    // «Ricevuto» non vuol dire pagato: finché la merce non diventa una spesa registrata
    // (che porta la sua scadenza), l'ODA ricevuto resta un'uscita da pianificare.
    if (
      costPurchases.has(p.id) ||
      odaConFattura.has(p.id) ||
      !["inviato", "confermato", "parziale", "ricevuto"].includes(p.status)
    )
      continue;
    const base = p.payment_terms_base;
    const dateBase = ["ordine", "data_ordine"].includes(base ?? "")
      ? validDay(p.issue_date)
      : ["consegna", "data_consegna"].includes(base ?? "")
        ? validDay(p.actual_delivery_date ?? p.expected_delivery_date)
        : null;
    const date =
      dateBase && p.payment_terms_giorni != null
        ? moveDay(dateBase, p.payment_terms_giorni)
        : null;
    const itemTotal = [...(itemsByPurchase.get(p.id) ?? [])]
      .map((id) => itemsById.get(id))
      .filter((i): i is SupplierItemRow => !!i)
      .reduce(
        (sum, i) =>
          sum +
          Math.round(
            toCents(i.purchase_price) *
              (i.quantity ?? 1) *
              (1 + Math.max(0, Number(i.supplier?.vat_rate) || 0) / 100),
          ),
        0,
      );
    add({
      id: `oda:${p.id}`,
      description: `Ordine acquisto ${p.oda_number ?? ""}`,
      counterparty: "",
      category: "fornitori",
      direction: "out",
      cents: Math.max(0, toCents(p.total) - itemTotal),
      date,
      source: p.status === "ricevuto" ? "ODA ricevuto" : "ODA aperto",
      href: `/azienda/ordini-acquisto/${p.id}`,
      orderId: p.order_id,
      estimated: true,
      note: [
        p.status === "ricevuto"
          ? "Merce ricevuta ma non ancora registrata come spesa."
          : "",
        date
          ? "Data stimata dalle condizioni di pagamento dell’ODA."
          : "Scadenza da confermare: la consegna non è una data di pagamento.",
      ]
        .filter(Boolean)
        .join(" "),
    });
  }
  for (const i of s.items) {
    if (i.is_paid || i.order?.deleted_at || covered.has(i.id)) continue;
    const total = toCents(i.purchase_price) * (i.quantity ?? 1);
    const split = ["50_50", "30_70"].includes(i.payment_method ?? "");
    const vat = Math.max(0, Number(i.supplier?.vat_rate) || 0) / 100;
    if (i.supplier?.vat_rate == null)
      warnings.add(
        "Alcuni acquisti stimati non hanno l’aliquota del fornitore: verifica l’importo prima di pianificare il pagamento.",
      );
    const deposit =
      i.deposit_amount == null
        ? Math.round(total * (i.payment_method === "30_70" ? 0.3 : 0.5))
        : toCents(i.deposit_amount);
    const balance =
      i.balance_amount == null
        ? Math.max(0, total - deposit)
        : toCents(i.balance_amount);
    const linked = itemDeadlines.get(i.id) ?? [];
    if (
      total > 0 &&
      linked.some((d) =>
        sameAmount(toCents(d.amount), Math.round(total * (1 + vat))),
      )
    )
      continue;
    const consumed = new Set<string>();
    const emit = (part: string, cents: number, date: string | null) => {
      const amount = Math.round(cents * (1 + vat));
      const match = linked.find((d) => {
        if (consumed.has(d.id)) return false;
        const tagged = /acconto/i.test(d.description)
          ? "Acconto"
          : /saldo/i.test(d.description)
            ? "Saldo"
            : null;
        if (tagged) return tagged === part;
        return (
          !closed(d.status) &&
          !!date &&
          validDay(d.due_date) === validDay(date) &&
          sameAmount(toCents(d.amount), amount)
        );
      });
      if (match) {
        consumed.add(match.id);
        return;
      }
      add({
        id: `articolo:${i.id}:${part}`,
        description: `${part} · ${i.name}`,
        counterparty: i.supplier?.name ?? "",
        category: "fornitori",
        direction: "out",
        cents: amount,
        date,
        source: "Pagamento fornitore",
        href: orderHref(i.order_id),
        orderId: i.order_id,
        estimated: true,
        note: "Importo da articolo; conferma condizioni e aliquota del fornitore.",
      });
    };
    if (split) {
      if (!i.deposit_paid) emit("Acconto", deposit, i.deposit_expected_date);
      if (!i.balance_paid) emit("Saldo", balance, i.balance_expected_date);
    } else if (!i.is_paid)
      emit(
        "Pagamento",
        total,
        i.balance_expected_date ?? i.deposit_expected_date,
      );
  }
  // 14/11/2026: la squadra che ha già la sua spesa (collegata) si conta una volta, come
  // in Costi. Su Demo 2 dieci squadre stavano sia senza data sia come spesa scaduta.
  const squadreConSpesa = new Set(
    s.costs.map((c) => c.order_external_team_id).filter((x): x is string => !!x),
  );
  for (const t of s.teams)
    if (!t.is_paid && !t.order?.deleted_at && !squadreConSpesa.has(t.id))
      add({
        id: `squadra:${t.id}`,
        description: "Squadra esterna",
        counterparty: t.external_team?.name ?? "",
        category: "squadre",
        direction: "out",
        cents: grossCents(t.total_cost, t.vat_rate),
        date: t.payment_date,
        source: "Squadra esterna",
        href: orderHref(t.order_id),
        orderId: t.order_id,
        estimated: false,
      });
  for (const c of s.commissions)
    if (!c.is_paid && !c.order?.deleted_at)
      add({
        id: `provvigione:${c.id}`,
        description: "Provvigione",
        counterparty:
          `${c.salesperson?.first_name ?? ""} ${c.salesperson?.last_name ?? ""}`.trim(),
        category: "provvigioni",
        direction: "out",
        cents: Math.max(
          0,
          (c.pagamenti ?? []).reduce((resta, p) => resta - toCents(p.importo), toCents(c.commission_amount) - toCents(c.deduction_amount)),
        ),
        date: c.payment_expected_date,
        source: "Provvigione",
        href: orderHref(c.order_id),
        orderId: c.order_id,
        estimated: false,
      });
  for (const t of s.taxes)
    add({
      id: `f24:${t.id}`,
      description: t.tributo_descrizione || "F24 da pagare",
      counterparty: "",
      category: "fisco",
      direction: "out",
      cents: toCents(t.importo),
      date: t.data_scadenza,
      source: "F24 registrato",
      href: "/azienda/contabilita-fiscale",
      estimated: false,
    });

  // F24 dei dipendenti (01/11/2026): le ritenute IRPEF (1001) il 16 del mese dopo il PAGAMENTO dello
  // stipendio; i contributi INPS (DM10) il 16 del mese dopo quello del CEDOLINO (competenza). Una stima per
  // mese, finché non c'è l'F24 registrato di quel mese.
  const f24Dipendenti = f24Registrati("1001");
  const f24Contributi = f24Registrati("DM10");
  const perMese = new Map<string, { irpef: number; inps: number; n: number }>();
  for (const p of s.payroll) {
    if (p.stato === "bozza") continue;
    const competenza = `${p.anno}-${String(p.mese).padStart(2, "0")}`;
    const pagamento = (validDay(p.data_pagamento) ?? `${competenza}-28`).slice(
      0,
      7,
    );
    const vi = perMese.get(pagamento) ?? { irpef: 0, inps: 0, n: 0 };
    if (!pdfIrpef.has(competenza)) {
      vi.irpef += toCents(p.ritenute_irpef ?? 0);
      vi.n += 1;
    }
    perMese.set(pagamento, vi);
    const vc = perMese.get(competenza) ?? { irpef: 0, inps: 0, n: 0 };
    if (!pdfInps.has(competenza))
      vc.inps +=
        toCents(p.contributi_dipendente ?? 0) + toCents(p.contributi_datore ?? 0);
    perMese.set(competenza, vc);
  }
  for (const [key, v] of perMese) {
    const date = sediciDelMeseDopo(`${key}-01`);
    if (date < today) continue;
    const [y, m] = key.split("-").map(Number);
    const etichetta = `${String(m).padStart(2, "0")}/${y}`;
    if (v.irpef > 0 && !f24Dipendenti.has(`${y}-${m}`))
      add({
        id: `f24-1001:${key}`,
        description: `F24 1001 · ritenute IRPEF dei dipendenti (stipendi ${etichetta})`,
        counterparty: "Erario",
        category: "fisco",
        direction: "out",
        cents: v.irpef,
        date,
        source: "Ritenute dei dipendenti da versare",
        href: "/azienda/contabilita-fiscale",
        estimated: true,
        note: `Somma delle ritenute di ${v.n} ${v.n === 1 ? "cedolino pagato" : "cedolini pagati"} nel mese: si versano il 16 del mese dopo lo stipendio. Confrontala col prospetto del consulente.`,
      });
    if (v.inps > 0 && !f24Contributi.has(`${y}-${m}`))
      add({
        id: `f24-inps:${key}`,
        description: `F24 INPS · contributi dei dipendenti (cedolini ${etichetta})`,
        counterparty: "INPS",
        category: "fisco",
        direction: "out",
        cents: v.inps,
        date,
        source: "Contributi da versare",
        href: "/azienda/contabilita-fiscale",
        estimated: true,
        note: "Contributi a carico del dipendente e dell'azienda letti dai cedolini del mese: si versano il 16 del mese dopo. Confrontali col prospetto del consulente.",
      });
  }

  // Mutui e finanziamenti (01/11/2026): le rate dei prossimi 12 mesi, capitale e interessi. Prima le vedeva
  // solo il rendiconto del Controllo di gestione, non il Previsionale né la Tesoreria.
  {
    const fine = calendarDate(today);
    fine.setFullYear(fine.getFullYear() + 1);
    const giaScritti =
      s.costs.some((c) => !c.is_paid && /mutu|finanziament/i.test(c.name)) ||
      s.deadlines.some(
        (d) =>
          !closed(d.status) && /mutu|finanziament/i.test(d.description ?? ""),
      );
    if ((s.loans ?? []).length && giaScritti)
      warnings.add(
        "Rate dei mutui del Controllo di gestione non aggiunte: tra spese e scadenze c'è già una rata di mutuo o finanziamento.",
      );
    else for (const m of rateMutui(s.loans ?? [], today, dayKey(fine))) add(m);
  }

  // Il giorno degli stipendi non è fisso: nel gestionale non c'è un'impostazione HR che lo dica,
  // quindi si ricava dai pagamenti veri (Prima Nota «stipendi» e cedolini pagati degli ultimi
  // 12 mesi). Senza almeno due pagamenti si usa la fine del mese, e lo si dichiara.
  const yearAgo = moveDay(today, -366);
  const salaryDays = [
    ...s.notes
      .filter(
        (n) =>
          n.category?.toLowerCase() === "stipendi" &&
          n.direction === "uscita" &&
          n.entry_date >= yearAgo,
      )
      .map((n) => n.entry_date),
    ...s.payroll
      .filter((p) => p.stato === "pagato")
      .map((p) => validDay(p.data_pagamento))
      .filter((d): d is string => !!d && d >= yearAgo && d <= today),
  ].map((d) => Number(d.slice(8, 10)));
  const observedPayday = salaryDays.length >= 2 ? median(salaryDays) : null;
  const paydayIn = (year: number, month: number): string => {
    const last = new Date(year, month, 0).getDate();
    return dayKey(
      new Date(year, month - 1, Math.min(observedPayday ?? last, last)),
    );
  };
  const paydayRule =
    observedPayday != null
      ? `il giorno ${observedPayday} del mese, mediana di ${salaryDays.length} pagamenti stipendio registrati negli ultimi 12 mesi`
      : "l’ultimo giorno del mese, perché non ci sono almeno due pagamenti stipendio registrati da cui ricavarlo";
  const manualPayroll = s.costs.filter(
    (c) =>
      !c.is_paid &&
      c.category === "Personale" &&
      /stipendi|stipendio|cedolino|retribuzion/i.test(c.name),
  );
  const salaryBudgets = new Map<string, number>();
  for (const c of manualPayroll) {
    const date = validDay(c.due_date);
    if (!date) continue;
    const key = date.slice(0, 7);
    salaryBudgets.set(
      key,
      (salaryBudgets.get(key) ?? 0) +
        grossCents(c.amount, c.vat_rate ?? c.supplier?.vat_rate),
    );
  }
  // Manual payroll cash is already in the ledger. Reserve only the remaining
  // payroll estimate in that payment month, rather than dropping every wage.
  const payrollResidual = (date: string, cents: number) => {
    const key = date.slice(0, 7);
    const covered = Math.min(cents, salaryBudgets.get(key) ?? 0);
    salaryBudgets.set(key, (salaryBudgets.get(key) ?? 0) - covered);
    return { cents: cents - covered, covered };
  };
  const payrollPeriods = new Set(
    s.payroll
      .filter((p) => p.stato !== "bozza")
      .map(
        // La busta della sola tredicesima non è lo stipendio di dicembre: chiude soltanto la sua stima.
        (p) => `${p.mensilita && p.mensilita !== "ordinaria" ? `${p.mensilita}:` : ""}${p.employee_id}:${p.anno}-${String(p.mese).padStart(2, "0")}`,
      ),
  );
  const employeesById = new Map(s.employees.map((e) => [e.id, e]));
  for (const p of s.payroll) {
    if (p.stato === "bozza" || p.stato === "pagato") continue;
    // Lo stipendio ha la sua scadenza aperta nello Scadenzario: contarlo due volte raddoppierebbe l'uscita.
    if (p.scadenza_id && s.deadlines.some((d) => d.id === p.scadenza_id && !closed(d.status))) continue;
    const date = validDay(p.data_pagamento);
    const employee = employeesById.get(p.employee_id);
    const residual = payrollResidual(
      date ?? paydayIn(p.anno, p.mese),
      toCents(p.netto),
    );
    add({
      id: `cedolino:${p.id}`,
      description: `${p.mensilita === "tredicesima" ? "Tredicesima" : p.mensilita === "quattordicesima" ? "Quattordicesima" : "Cedolino"} ${p.mese}/${p.anno}`,
      counterparty: employee
        ? `${employee.first_name} ${employee.last_name}`
        : "Personale",
      category: "personale",
      direction: "out",
      cents: residual.cents,
      date,
      source: "Cedolino emesso",
      href: "/azienda/personale",
      estimated: !date || residual.covered > 0,
      note:
        residual.covered > 0
          ? "Residuo rispetto alle spese stipendio già registrate nel mese: verifica gli abbinamenti."
          : !date
            ? "Completa la data del pagamento."
            : undefined,
    });
  }
  // Unissued payroll is explicitly a planning estimate.
  // 15/11/2026: per i mesi stimati dall'anagrafica anche l'F24 del 16 del mese dopo (ritenute e
  // contributi del dipendente = lordo − netto, più i contributi dell'azienda) e la tredicesima di
  // dicembre. Prima per quei mesi uscivano solo i netti: su Demo 2 circa 51.000 € al mese mancanti.
  const f24Stimati = new Map<string, { cents: number; n: number }>();
  const aggiungiF24 = (mese: string, e: EmployeeRow, mensilita = 1) => {
    const lordo = toCents(e.gross_salary);
    const netto = toCents(e.net_salary);
    if (lordo <= 0 || netto <= 0 || netto > lordo) return;
    const aliquota = Number(e.inps_rate) > 0 ? Number(e.inps_rate) / 100 : 0.3;
    const v = f24Stimati.get(mese) ?? { cents: 0, n: 0 };
    v.cents += Math.round((lordo - netto + lordo * aliquota) * mensilita);
    v.n += 1;
    f24Stimati.set(mese, v);
  };
  for (const e of s.employees) {
    if (toCents(e.net_salary) <= 0 && toCents(e.gross_salary) <= 0) continue;
    // Il subappaltatore non ha stipendio: lo paga la sua fattura (decisione del 15/11/2026).
    if ((e.role_type ?? "").trim().toLowerCase() === "subappaltatore") continue;
    for (let offset = 0; offset <= 12; offset++) {
      const month = calendarDate(`${today.slice(0, 7)}-01`);
      month.setMonth(month.getMonth() + offset);
      const date = paydayIn(month.getFullYear(), month.getMonth() + 1);
      if (date > ultimoGiorno) break;
      if (
        date < today ||
        (e.data_assunzione || e.data_inizio_lavoro || e.created_at || "").slice(
          0,
          10,
        ) > date ||
        payrollPeriods.has(`${e.id}:${date.slice(0, 7)}`)
      )
        continue;
      const residual = payrollResidual(
        date,
        toCents(e.net_salary) > 0
          ? toCents(e.net_salary)
          : toCents(e.gross_salary),
      );
      add({
        id: `stipendio:${e.id}:${date.slice(0, 7)}`,
        description:
          residual.covered > 0
            ? "Stipendio previsto residuo"
            : "Stipendio previsto",
        counterparty:
          residual.covered > 0 ? "Personale" : `${e.first_name} ${e.last_name}`,
        category: "personale",
        direction: "out",
        cents: residual.cents,
        date,
        source: "Stima personale",
        href: "/azienda/personale",
        estimated: true,
        note: `${toCents(e.net_salary) > 0 ? "Netto" : "Lordo usato come stima prudente: netto mancante"}; ${observedPayday != null ? `giorno ${observedPayday} ricavato dai pagamenti registrati` : "fine mese ipotizzata: nessun giorno ricavabile dai pagamenti"}.`,
      });
      aggiungiF24(date.slice(0, 7), e);
      // Tredicesima: a dicembre una mensilità in più, nello stesso giorno dello stipendio.
      if (date.slice(5, 7) === "12" && toCents(e.net_salary) > 0 && !payrollPeriods.has(`tredicesima:${e.id}:${date.slice(0, 7)}`)) {
        add({
          id: `tredicesima:${e.id}:${date.slice(0, 4)}`,
          description: "Tredicesima prevista",
          counterparty: `${e.first_name} ${e.last_name}`,
          category: "personale",
          direction: "out",
          cents: toCents(e.net_salary),
          date,
          source: "Stima personale",
          href: "/azienda/personale",
          estimated: true,
          note: "Una mensilità netta in più a dicembre, stimata dall'anagrafica finché non c'è il cedolino.",
        });
        aggiungiF24(date.slice(0, 7), e);
      }
    }
  }
  for (const [mese, v] of f24Stimati) {
    const [y, m] = mese.split("-").map(Number);
    if (f24Dipendenti.has(`${y}-${m}`) || f24Contributi.has(`${y}-${m}`) || pdfIrpef.has(mese) || pdfInps.has(mese)) continue;
    const date = sediciDelMeseDopo(`${mese}-01`);
    if (date < today) continue;
    add({
      id: `f24-stimato:${mese}`,
      description: `F24 stimato · ritenute e contributi (stipendi ${String(m).padStart(2, "0")}/${y})`,
      counterparty: "Erario e INPS",
      category: "fisco",
      direction: "out",
      cents: v.cents,
      date,
      source: "Stima personale",
      href: "/azienda/personale",
      estimated: true,
      note: "Lordo meno netto (ritenute e contributi del dipendente) più i contributi dell'azienda (aliquota in anagrafica, altrimenti 30% del lordo). Confrontalo col prospetto del consulente.",
    });
  }
  if (manualPayroll.length)
    warnings.add(
      "Le stime stipendio sono al netto delle spese stipendio già registrate nel mese di pagamento. Verifica gli abbinamenti nel dettaglio.",
    );
  if (s.employees.length) {
    warnings.add(
      "Stipendi non ancora emessi stimati dall’anagrafica, con F24 e tredicesima stimati: sostituiscili coi cedolini e gli F24 veri appena ci sono.",
    );
    warnings.add(`Giorno di pagamento degli stipendi: ${paydayRule}.`);
  }
  const installmentsByDoc = new Map<string, InstallmentRow>();
  for (const r of s.installments)
    if (
      r.documento_fiscale_id &&
      !installmentsByDoc.has(r.documento_fiscale_id)
    )
      installmentsByDoc.set(r.documento_fiscale_id, r);
  for (const n of s.notes)
    if (n.direction === "entrata") {
      const linked =
        (n.installment_id ? rate.get(n.installment_id) : undefined) ??
        (n.documento_fiscale_id
          ? installmentsByDoc.get(n.documento_fiscale_id)
          : undefined);
      const invoice = n.invoice_id ? invoices.get(n.invoice_id) : undefined;
      add(
        {
          id: `prima-nota:${n.id}`,
          description: n.description || "Entrata registrata",
          counterparty: "",
          category: "clienti",
          direction: "in",
          cents: toCents(n.amount),
          date: n.entry_date,
          expectedDate: validDay(linked?.expected_date ?? invoice?.due_date),
          source: "Prima Nota",
          href: "/azienda/prima-nota",
          estimated: false,
        },
        true,
      );
    }
  for (const m of s.blocked) add(m);
  const vat = s.vatProjection ?? vatEstimates(s, today);
  vat.movements.forEach((m) => add(m));
  vat.warnings.forEach((w) => warnings.add(w));
  const trattenutoPerCosto = new Map<string, number>();
  for (const f of new Map(
    (s.costWithholdings ?? []).map((f) => [f.id, f]),
  ).values()) {
    if (
      !f.company_cost_id ||
      ["rifiutata", "annullata", "scartata"].includes(f.stato ?? "") ||
      AUTOFATTURE_RICEVUTE.includes(f.tipo_documento ?? "")
    )
      continue;
    const segno = NOTE_CREDITO_RICEVUTE.includes(f.tipo_documento ?? "")
      ? -1
      : 1;
    trattenutoPerCosto.set(
      f.company_cost_id,
      (trattenutoPerCosto.get(f.company_cost_id) ?? 0) +
        segno * Math.max(0, toCents(f.trattenuta_garanzia)),
    );
  }
  const residuiNetti = new Map<string, number>();
  for (const [costId, trattenuto] of trattenutoPerCosto) {
    const c = costById.get(costId);
    if (!c || trattenuto <= 0) continue;
    const pagatoRate = (installmentsByCost.get(costId) ?? [])
      .filter((r) => r.stato === "pagata")
      .reduce((n, r) => n + toCents(r.importo), 0);
    const pagatoScadenze = s.deadlines
      .filter((d) => d.cost_id === costId)
      .reduce((n, d) => n + toCents(d.paid_amount), 0);
    residuiNetti.set(
      costId,
      Math.max(
        0,
        grossCents(c.amount, c.vat_rate ?? c.supplier?.vat_rate) -
          trattenuto -
          Math.max(
            0,
            pagatoPerCosto.get(costId) ?? 0,
            pagatoRate,
            pagatoScadenze,
          ),
      ),
    );
  }
  // Un tetto al residuo, non una seconda sottrazione dalle rate già nette.
  // La garanzia non ha costId: resta distinta e segue la sua data di svincolo.
  const previsteNette = movements
    .sort(
      (a, b) =>
        (a.date ?? "9999").localeCompare(b.date ?? "9999") ||
        a.id.localeCompare(b.id),
    )
    .map((m) => {
      if (m.direction !== "out" || !m.costId || !residuiNetti.has(m.costId))
        return m;
      const cents = Math.min(m.cents, residuiNetti.get(m.costId)!);
      residuiNetti.set(m.costId, residuiNetti.get(m.costId)! - cents);
      return cents === m.cents
        ? m
        : {
            ...m,
            cents,
            note: [
              m.note,
              "Residuo al netto della ritenuta di garanzia; lo svincolo segue il registro garanzie.",
            ]
              .filter(Boolean)
              .join(" "),
          };
    })
    .filter((m) => m.cents > 0);
  const conEffetti = applicaEffetti(previsteNette, s.effetti ?? [], today);
  return {
    movements: conEffetti.sort(
      (a, b) =>
        (a.date ?? "9999").localeCompare(b.date ?? "9999") ||
        a.id.localeCompare(b.id),
    ),
    collected: collected.sort((a, b) =>
      (b.date ?? "").localeCompare(a.date ?? ""),
    ),
    ...(nascosti.movements.length + nascosti.collected.length ? { nascosti } : {}),
    warnings: [...warnings],
  };
}

/**
 * Gli effetti in attesa spostano l'importo dalla fonte alla data dell'effetto (28/11/2026):
 * l'uscita (o l'entrata) di una scadenza coperta da un assegno non cade alla scadenza, ma quando
 * l'assegno viene incassato. Dal movimento della fonte si toglie l'importo dell'effetto (fino a
 * quanto resta), e se ne aggiunge uno alla data dell'effetto: il totale non cambia, cambia il
 * giorno. Un effetto con la data già passata e ancora in attesa va a oggi, «da confermare».
 */
export function applicaEffetti(
  movements: ForecastMovement[],
  effetti: EffettoRow[],
  today: string,
): ForecastMovement[] {
  const attivi = effetti.filter((e) => e.stato === "in_attesa" && toCents(e.importo) > 0);
  if (!attivi.length) return movements;
  const out = movements.map((m) => ({ ...m }));
  const perId = new Map(out.map((m) => [m.id, m]));
  const nuovi: ForecastMovement[] = [];
  for (const e of attivi) {
    const cerca = [
      e.scadenza_id && `scadenza:${e.scadenza_id}`,
      e.rata_fornitore_id && `rata-fornitore:${e.rata_fornitore_id}`,
      e.company_cost_id && `costo:${e.company_cost_id}`,
      e.documento_id && `fattura:${e.documento_id}`,
    ].filter((k): k is string => !!k);
    const fonte = cerca.map((k) => perId.get(k)).find((m) => m && m.cents > 0);
    const direction: "in" | "out" = e.direzione === "ricevuto" ? "in" : "out";
    let cents = toCents(e.importo);
    if (fonte) {
      const tolto = Math.min(cents, fonte.cents);
      fonte.cents -= tolto;
      if (fonte.grossCents != null) fonte.grossCents = Math.max(0, fonte.grossCents - tolto);
    }
    const passato = !!e.data_scadenza && e.data_scadenza < today;
    const data = !e.data_scadenza || passato ? today : e.data_scadenza;
    const etichetta = e.tipo === "riba" ? "Ri.Ba." : e.tipo === "rid" ? "RID" : "Assegno";
    cents = Math.max(cents, 0);
    nuovi.push({
      id: `effetto:${e.id}`,
      description: `${etichetta}${e.numero ? ` n. ${e.numero}` : ""}${e.descrizione_fonte ? ` · ${e.descrizione_fonte}` : fonte ? ` · ${fonte.description}` : ""}`,
      counterparty: e.controparte ?? fonte?.counterparty ?? "",
      category: fonte?.category ?? (direction === "in" ? "clienti" : "fornitori"),
      direction,
      cents,
      date: data,
      source: "Assegni ed effetti",
      href: fonte?.href ?? "/azienda/scadenzario",
      estimated: false,
      orderId: fonte?.orderId ?? null,
      costId: fonte?.costId ?? null,
      orderLabel: fonte?.orderLabel,
      note: passato || e.da_confermare ? "Da confermare: la data dell'effetto è passata e non è ancora segnato come pagato." : undefined,
    } as ForecastMovement);
  }
  return [...out.filter((m) => m.cents > 0), ...nuovi];
}

const VAT_F24_CODES = /^60(0[1-9]|1[0-2])$/;
/**
 * Stima dell'IVA da versare: per ogni mese, IVA delle fatture emesse meno IVA delle fatture
 * ricevute, al 16 del mese dopo (o il primo giorno lavorativo), solo se positiva. Il credito di un
 * mese passa al successivo. Limiti dichiarati: regime mensile, data documento (non data di
 * ricezione SDI), niente acconto di dicembre, split payment o reverse charge; i mesi con un F24
 * IVA già registrato non si stimano. Le fatture sincronizzate e quelle del gestionale non si
 * sommano: per ogni mese vale l'archivio esterno se ha righe, altrimenti quello nativo.
 */
export function vatEstimates(
  s: Pick<ForecastSources, "vatDocuments" | "vatF24">,
  today: string,
): { movements: ForecastMovement[]; warnings: string[] } {
  if (!s.vatDocuments.length) return { movements: [], warnings: [] };
  const activeF24 = s.vatF24.filter((f) => f.stato !== "annullato");
  if (activeF24.some((f) => /^603[1-4]$/.test(f.tributo_code ?? "")))
    return {
      movements: [],
      warnings: [
        "Stima IVA sospesa: sono presenti F24 trimestrali. Usa gli importi e le scadenze verificati dal commercialista, senza applicare il calendario mensile.",
      ],
    };
  if (
    activeF24.some(
      (f) =>
        VAT_F24_CODES.test(f.tributo_code ?? "") &&
        (!f.mese || f.mese !== Number(f.tributo_code!.slice(2))),
    )
  )
    return {
      movements: [],
      warnings: [
        "Stima IVA sospesa: codice e mese degli F24 non sono coerenti o completi. Verifica le registrazioni fiscali prima di stimare nuove uscite.",
      ],
    };
  const months = new Map<
    string,
    { esterna: number; nativa: number; hasEsterna: boolean; acquisti: number }
  >();
  for (const doc of s.vatDocuments) {
    const day = validDay(doc.date);
    if (!day) continue;
    const key = day.slice(0, 7);
    const m = months.get(key) ?? {
      esterna: 0,
      nativa: 0,
      hasEsterna: false,
      acquisti: 0,
    };
    const cents = Math.abs(toCents(doc.vat)) * (doc.credit ? -1 : 1);
    if (doc.kind === "acquisto") m.acquisti += cents;
    else if (doc.origin === "esterna") {
      m.esterna += cents;
      m.hasEsterna = true;
    } else m.nativa += cents;
    months.set(key, m);
  }
  const registered = new Set(
    activeF24
      .filter((f) => VAT_F24_CODES.test(f.tributo_code ?? "") && f.mese)
      .map((f) => `${f.anno}-${String(f.mese).padStart(2, "0")}`),
  );
  const movements: ForecastMovement[] = [];
  let credit = 0;
  for (const key of [...months.keys()].sort()) {
    if (key > today.slice(0, 7)) break;
    const m = months.get(key)!;
    const balance = (m.hasEsterna ? m.esterna : m.nativa) - m.acquisti - credit;
    credit = balance < 0 ? -balance : 0;
    const [year, month] = key.split("-").map(Number);
    const due = nextWorkingDay(dayKey(new Date(year, month, 16)));
    if (balance <= 0 || due < today || registered.has(key)) continue;
    const current = key === today.slice(0, 7);
    movements.push({
      id: `iva:${key}`,
      description: `IVA da versare · ${calendarDate(`${key}-01`).toLocaleDateString("it-IT", { month: "long", year: "numeric" })}`,
      counterparty: "Erario",
      category: "fisco",
      direction: "out",
      cents: balance,
      date: due,
      source: "Stima IVA",
      href: "/azienda/contabilita-fiscale",
      estimated: true,
      note: `IVA delle fatture emesse meno IVA delle fatture ricevute${current ? " finora (il mese non è finito)" : ""}. Stima: verifica con il commercialista.`,
    });
  }
  return {
    movements,
    warnings: [
      "IVA da versare stimata come IVA delle vendite meno IVA degli acquisti del mese, al 16 del mese dopo: regime mensile, data del documento, senza acconto di dicembre, split payment o reverse charge. Se paghi l’IVA a trimestre o il commercialista registra già l’F24, verifica la stima o spegnila con «Includi stime».",
    ],
  };
}

export interface ForecastScenario {
  delayDays: number;
  includeOverdueIncome: boolean;
  /** Le uscite scadute e non segnate pagate entrano oggi solo se lo chiedi: spesso sono già pagate. */
  includeOverdueExpense?: boolean;
  includeEstimates: boolean;
  /** Explicit opt-in in the workspace; legacy callers retain their behaviour when undefined. */
  includeVatEstimates?: boolean;
  /** Solo simulazione: data spostata a mano per un singolo incasso (id movimento → giorno). */
  dateOverrides?: Record<string, string>;
}
export interface ForecastDay {
  date: string;
  income: number;
  expense: number;
  net: number;
  balance: number | null;
  movements: ForecastMovement[];
}
export interface ForecastProjection {
  days: ForecastDay[];
  income: number;
  expense: number;
  net: number;
  finalBalance: number | null;
  minimum: number | null;
  minimumDate: string | null;
  firstBelow: string | null;
  need: number | null;
  undated: ForecastMovement[];
  overdueIncome: ForecastMovement[];
  overdueExpense: ForecastMovement[];
  possibleDuplicates: ForecastMovement[];
  excludedEstimates: ForecastMovement[];
  included: ForecastMovement[];
  outside: ForecastMovement[];
}
export function projectForecast(
  movements: ForecastMovement[],
  opening: number | null,
  today: string,
  horizon: number,
  threshold: number,
  scenario: ForecastScenario,
): ForecastProjection {
  const buckets = new Map<string, ForecastMovement[]>();
  const included: ForecastMovement[] = [];
  const undated: ForecastMovement[] = [];
  const overdueIncome: ForecastMovement[] = [];
  const overdueExpense: ForecastMovement[] = [];
  const possibleDuplicates: ForecastMovement[] = [];
  const excludedEstimates: ForecastMovement[] = [];
  const outside: ForecastMovement[] = [];
  const end = moveDay(today, horizon - 1);
  for (const source of movements) {
    const moved =
      source.direction === "in"
        ? validDay(scenario.dateOverrides?.[source.id])
        : null;
    const m = moved
      ? {
          ...source,
          date: moved,
          note: [
            source.note,
            `Data spostata a mano (era ${source.date ?? "senza data"}): solo simulazione.`,
          ]
            .filter(Boolean)
            .join(" "),
        }
      : source;
    if (m.possibleDuplicate) {
      possibleDuplicates.push(m);
      continue;
    }
    if (!m.date) {
      undated.push(m);
      continue;
    }
    if (
      m.estimated &&
      (!scenario.includeEstimates ||
        (m.source === "Stima IVA" && scenario.includeVatEstimates === false))
    ) {
      excludedEstimates.push(m);
      continue;
    }
    if (
      m.direction === "in" &&
      m.date < today &&
      !scenario.includeOverdueIncome
    ) {
      overdueIncome.push(m);
      continue;
    }
    if (
      m.direction === "out" &&
      m.date < today &&
      !scenario.includeOverdueExpense
    ) {
      overdueExpense.push(m);
      continue;
    }
    const effectiveDate =
      m.direction === "in"
        ? moved
          ? m.date < today
            ? today
            : m.date
          : moveDay(m.date < today ? today : m.date, scenario.delayDays)
        : m.date < today
          ? today
          : m.date;
    const planned = {
      ...m,
      date: effectiveDate,
      note: [
        m.note,
        effectiveDate !== m.date
          ? `Scadenza originale ${m.date}; data di simulazione.`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
    };
    if (effectiveDate > end) {
      outside.push(planned);
      continue;
    }
    included.push(planned);
    const bucket = buckets.get(effectiveDate);
    if (bucket) bucket.push(planned);
    else buckets.set(effectiveDate, [planned]);
  }
  let balance = opening;
  let minimum = opening;
  let minimumDate = opening == null ? null : today;
  let firstBelow = opening != null && opening < threshold ? today : null;
  const days = Array.from({ length: horizon }, (_, index): ForecastDay => {
    const date = moveDay(today, index);
    const items = buckets.get(date) ?? [];
    const income = items
      .filter((m) => m.direction === "in")
      .reduce((s, m) => s + m.cents, 0);
    const expense = items
      .filter((m) => m.direction === "out")
      .reduce((s, m) => s + m.cents, 0);
    if (balance != null) {
      balance += income - expense;
      if (minimum == null || balance < minimum) {
        minimum = balance;
        minimumDate = date;
      }
      if (!firstBelow && balance < threshold) firstBelow = date;
    }
    return {
      date,
      income,
      expense,
      net: income - expense,
      balance,
      movements: items,
    };
  });
  const income = days.reduce((sum, d) => sum + d.income, 0);
  const expense = days.reduce((sum, d) => sum + d.expense, 0);
  return {
    days,
    income,
    expense,
    net: income - expense,
    finalBalance: balance,
    minimum,
    minimumDate,
    firstBelow,
    need: minimum == null ? null : Math.max(0, threshold - minimum),
    undated,
    overdueIncome,
    overdueExpense,
    possibleDuplicates,
    excludedEstimates,
    included,
    outside,
  };
}
/**
 * Ritardo medio reale degli incassi: giorni tra la data attesa e quella dell'incasso registrato,
 * negli ultimi 12 mesi (un anticipo conta zero). Null se nessun incasso ha una data attesa.
 */
export function meanCollectionDelay(
  collected: ForecastMovement[],
  today: string,
): { days: number | null; samples: number } {
  const from = moveDay(today, -366);
  const late = collected
    .filter(
      (m) => m.date && m.expectedDate && m.date >= from && m.date <= today,
    )
    .map((m) => Math.max(0, daysBetween(m.expectedDate!, m.date!)));
  return {
    days: late.length
      ? Math.round(late.reduce((sum, d) => sum + d, 0) / late.length)
      : null,
    samples: late.length,
  };
}
export function forecastWeeks(days: ForecastDay[]) {
  return Array.from({ length: Math.ceil(days.length / 7) }, (_, i) => {
    const group = days.slice(i * 7, i * 7 + 7);
    const balances = group
      .map((d) => d.balance)
      .filter((b): b is number => b != null);
    return {
      start: group[0].date,
      end: group.at(-1)!.date,
      income: group.reduce((s, d) => s + d.income, 0),
      expense: group.reduce((s, d) => s + d.expense, 0),
      balance: group.at(-1)!.balance,
      minimum: balances.length ? Math.min(...balances) : null,
      movements: group.flatMap((d) => d.movements),
    };
  });
}
export function forecastExportRows(
  projection: ForecastProjection,
  opening: number | null,
  threshold: number,
  scenario: ForecastScenario,
) {
  const common = {
    saldo_iniziale: opening == null ? "" : (opening / 100).toFixed(2),
    soglia: (threshold / 100).toFixed(2),
    ritardo_giorni: String(scenario.delayDays),
  };
  const row = (m: ForecastMovement, status: string) => ({
    ...common,
    data: m.date ?? "",
    descrizione: m.description,
    controparte: m.counterparty,
    categoria: FORECAST_CATEGORIES[m.category],
    direzione: m.direction === "in" ? "Entrata" : "Uscita",
    importo: m.importoNascosto ? "" : (m.cents / 100).toFixed(2),
    fonte: m.source,
    stima: m.estimated ? "Sì" : "No",
    inclusione: status,
    note: m.note ?? "",
  });
  return [
    ...projection.included.map((m) => row(m, "Incluso")),
    ...projection.undated.map((m) => row(m, "Escluso: senza data")),
    ...projection.overdueIncome.map((m) =>
      row(m, "Escluso: incasso scaduto da confermare"),
    ),
    ...projection.overdueExpense.map((m) =>
      row(m, "Escluso: uscita scaduta non segnata pagata"),
    ),
    ...projection.possibleDuplicates.map((m) =>
      row(m, "Escluso: possibile doppione di una rata"),
    ),
    ...projection.excludedEstimates.map((m) =>
      row(m, "Escluso: stime disattivate"),
    ),
    ...projection.outside.map((m) => row(m, "Escluso: oltre il periodo")),
  ];
}
