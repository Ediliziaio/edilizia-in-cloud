/**
 * Widget recipes — template rapidi di widget pre-configurati per area di
 * business. Ogni ricetta è una PaletteItem che, al click, crea direttamente un
 * widget con metric + aggregazione + breakdown + titolo già impostati.
 *
 * Le ricette sono organizzate per "area" (Vendite, Clienti, Magazzino, ecc.)
 * e servono a ridurre l'onboarding: l'utente scopre cosa può fare dalla
 * palette senza dover prima sfogliare il catalogo metriche.
 */
import {
  Banknote,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CircleDollarSign,
  Clock,
  Coins,
  CreditCard,
  Euro,
  FileText,
  Filter,
  HandCoins,
  Hourglass,
  Landmark,
  ListChecks,
  Package,
  PackageX,
  PieChart,
  Receipt,
  ShoppingCart,
  Sparkles,
  Star,
  Target,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  Trophy,
  Truck,
  UserPlus,
  Users,
  Warehouse,
  Wrench,
} from "lucide-react";
import type { PaletteItem } from "@/components/dashboardBuilder/builder/WidgetPalette";
import { leggiFormula, metricheDellaFormula } from "./formulaEngine";

export interface RecipeCategory {
  id: string;
  label: string;
  /** Emoji / icona breve per l'header (opzionale) */
  hint?: string;
  items: PaletteItem[];
}

// ─────────────────────────────────────────────────────────────────
// Vendite & Fatturato
// ─────────────────────────────────────────────────────────────────

const SALES: PaletteItem[] = [
  {
    type: "kpi_card",
    label: "Valore commesse acquisite",
    description: "Importo delle commesse aperte nel periodo (non è il fatturato)",
    icon: Euro,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Valore commesse acquisite",
      metric: "revenue_total",
      aggregation: "sum",
      format: { currency: "EUR", decimals: 0 },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Fatturato incassato",
    description: "Pagamenti delle fatture ricevuti nel periodo",
    icon: CircleDollarSign,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Fatturato incassato",
      metric: "revenue_real",
      aggregation: "sum",
      format: { currency: "EUR", decimals: 0 },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Margine operativo",
    description: "Margine di contribuzione nel periodo",
    icon: Coins,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Margine operativo",
      metric: "margin_total",
      aggregation: "sum",
      format: { currency: "EUR", decimals: 0 },
      compareTo: "prev_year",
    },
  },
  {
    type: "chart_area",
    label: "Andamento commesse acquisite",
    description: "Valore delle commesse aperte, mese per mese",
    icon: TrendingUp,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Andamento commesse acquisite",
      metric: "revenue_total",
      aggregation: "sum",
      breakdown: "month",
      format: { currency: "EUR", decimals: 0 },
    },
  },
  {
    type: "chart_bar",
    label: "Commesse acquisite per stato",
    description: "Valore delle commesse del periodo, per stato",
    icon: Receipt,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Commesse acquisite per stato",
      metric: "revenue_total",
      aggregation: "sum",
      breakdown: "order_status",
      format: { currency: "EUR", decimals: 0 },
    },
  },
];

// ─────────────────────────────────────────────────────────────────
// Ordini
// ─────────────────────────────────────────────────────────────────

const ORDERS: PaletteItem[] = [
  {
    type: "kpi_card",
    label: "Ordini totali",
    description: "Numero di ordini nel periodo",
    icon: ShoppingCart,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Ordini totali",
      metric: "orders_count",
      aggregation: "count",
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Ordini aperti",
    description: "Ordini in lavorazione",
    icon: ListChecks,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Ordini aperti",
      metric: "orders_open",
      aggregation: "count",
    },
  },
  {
    type: "kpi_card",
    label: "Valore medio ordine",
    description: "Importo medio degli ordini",
    icon: HandCoins,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Valore medio ordine",
      metric: "order_avg_value",
      aggregation: "avg",
      format: { currency: "EUR", decimals: 0 },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Durata media ordine",
    description: "Tempo medio di evasione",
    icon: Hourglass,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Durata media ordine",
      metric: "order_avg_duration",
      aggregation: "avg",
      format: { suffix: " gg" },
    },
  },
  {
    type: "chart_pie",
    label: "Ordini per stato",
    description: "Distribuzione per stato",
    icon: PieChart,
    defaultSize: { w: 4, h: 4 },
    defaultConfig: {
      title: "Ordini per stato",
      metric: "orders_by_status",
      aggregation: "count",
      breakdown: "order_status",
    },
  },
  {
    type: "chart_line",
    label: "Ordini nel tempo",
    description: "Evoluzione ordini per mese",
    icon: TrendingUp,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Ordini nel tempo",
      metric: "orders_count",
      aggregation: "count",
      breakdown: "month",
    },
  },
  {
    type: "table",
    label: "Ordini per cliente",
    description: "Top clienti per numero ordini",
    icon: FileText,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Ordini per cliente",
      metric: "orders_count",
      aggregation: "count",
      breakdown: "customer",
      columns: [
        { key: "label", label: "Cliente" },
        { key: "value", label: "Ordini" },
      ],
    },
  },
];

// ─────────────────────────────────────────────────────────────────
// Clienti / CRM
// ─────────────────────────────────────────────────────────────────

const CUSTOMERS: PaletteItem[] = [
  {
    type: "kpi_card",
    label: "Clienti totali",
    description: "Anagrafiche clienti attive",
    icon: Users,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Clienti totali",
      metric: "customers_total",
      aggregation: "count",
    },
  },
  {
    type: "kpi_card",
    label: "Nuovi clienti",
    description: "Clienti acquisiti nel periodo",
    icon: UserPlus,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Nuovi clienti",
      metric: "customers_new",
      aggregation: "count",
      compareTo: "prev_period",
    },
  },
  {
    type: "chart_line",
    label: "Acquisizione clienti",
    description: "Nuovi clienti per mese",
    icon: TrendingUp,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Nuovi clienti per mese",
      metric: "customers_new",
      aggregation: "count",
      breakdown: "month",
    },
  },
  {
    type: "table",
    label: "Clienti per valore delle commesse",
    description: "I primi clienti per valore delle commesse aperte nel periodo",
    icon: Star,
    defaultSize: { w: 6, h: 5 },
    defaultConfig: {
      title: "Top clienti",
      metric: "customers_top",
      aggregation: "sum",
      breakdown: "customer",
      format: { currency: "EUR", decimals: 0 },
      columns: [
        { key: "label", label: "Cliente" },
        { key: "value", label: "Valore commesse" },
      ],
    },
  },
];

// ─────────────────────────────────────────────────────────────────
// Finanza & Pagamenti
// ─────────────────────────────────────────────────────────────────

const FINANCE: PaletteItem[] = [
  {
    type: "kpi_card",
    label: "Incassi realizzati",
    description: "Pagamenti delle fatture ricevuti nel periodo",
    icon: Banknote,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Incassi",
      metric: "revenue_real",
      aggregation: "sum",
      format: { currency: "EUR", decimals: 0 },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Crediti scaduti",
    description: "Rate dei clienti oltre la scadenza, IVA inclusa",
    icon: TriangleAlert,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Crediti scaduti",
      metric: "overdue_receivables",
      aggregation: "sum",
      format: { currency: "EUR", decimals: 0 },
    },
  },
  {
    type: "kpi_card",
    label: "Forecast cassa 30gg",
    description: "Incassi meno pagamenti previsti nei prossimi 30 giorni",
    icon: CreditCard,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Forecast cassa 30gg",
      metric: "cashflow_forecast_30d",
      aggregation: "sum",
      format: { currency: "EUR", decimals: 0 },
    },
  },
  {
    type: "chart_bar",
    // payments_real sono i costi pagati ai fornitori (company_costs, importo senza IVA).
    label: "Pagamenti ai fornitori (IVA esclusa)",
    description: "Costi pagati nel periodo, per categoria",
    icon: PieChart,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Pagamenti ai fornitori (IVA esclusa)",
      metric: "payments_real",
      aggregation: "sum",
      breakdown: "category",
      format: { currency: "EUR", decimals: 0 },
    },
  },
  {
    type: "table",
    label: "Scaduti per cliente",
    description: "Clienti con fatture scadute",
    icon: Users,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Scaduti per cliente",
      metric: "overdue_receivables",
      aggregation: "sum",
      breakdown: "customer",
      format: { currency: "EUR", decimals: 0 },
      columns: [
        { key: "label", label: "Cliente" },
        { key: "value", label: "Importo scaduto" },
      ],
    },
  },
];

// ─────────────────────────────────────────────────────────────────
// Magazzino
// ─────────────────────────────────────────────────────────────────

const WAREHOUSE: PaletteItem[] = [
  {
    type: "kpi_card",
    label: "Articoli urgenti",
    description: "Articoli da riordinare subito",
    icon: TriangleAlert,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Articoli urgenti",
      metric: "items_urgent",
      aggregation: "count",
    },
  },
  {
    type: "kpi_card",
    label: "Sotto scorta",
    description: "Articoli sotto la soglia minima",
    icon: PackageX,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Sotto scorta",
      metric: "items_below_min",
      aggregation: "count",
    },
  },
  {
    type: "kpi_card",
    label: "Valore magazzino",
    description: "Controvalore scorte a magazzino",
    icon: Warehouse,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Valore magazzino",
      metric: "stock_value",
      aggregation: "sum",
      format: { currency: "EUR", decimals: 0 },
    },
  },
  {
    type: "chart_bar",
    label: "Stock per categoria",
    description: "Valore scorte per famiglia",
    icon: Package,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Stock per categoria",
      metric: "stock_value",
      aggregation: "sum",
      breakdown: "category",
      format: { currency: "EUR", decimals: 0 },
    },
  },
];

// ─────────────────────────────────────────────────────────────────
// Team & Personale
// ─────────────────────────────────────────────────────────────────

const TEAM: PaletteItem[] = [
  {
    type: "kpi_card",
    label: "Squadre attive oggi",
    description: "Team operativi in giornata",
    icon: Users,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Squadre attive",
      metric: "teams_active_today",
      aggregation: "count",
    },
  },
  {
    type: "kpi_card",
    label: "Ore lavorate",
    description: "Ore totali nel periodo",
    icon: Clock,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Ore lavorate",
      metric: "hours_worked_total",
      aggregation: "sum",
      format: { suffix: " h" },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Produttività (H/O)",
    description: "Ore per ordine completato",
    icon: Wrench,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Produttività",
      metric: "productivity_hpo",
      aggregation: "avg",
      format: { suffix: " h/ord" },
    },
  },
  {
    type: "chart_bar",
    label: "Ore per team",
    description: "Ore lavorate per squadra",
    icon: Truck,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Ore per team",
      metric: "hours_worked_total",
      aggregation: "sum",
      breakdown: "team",
      format: { suffix: " h" },
    },
  },
  {
    type: "table",
    label: "Ore per membro",
    description: "Ore lavorate per persona",
    icon: Users,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Ore per membro",
      metric: "hours_worked_total",
      aggregation: "sum",
      breakdown: "member",
      format: { suffix: " h" },
      columns: [
        { key: "label", label: "Membro" },
        { key: "value", label: "Ore" },
      ],
    },
  },
];

// ─────────────────────────────────────────────────────────────────
// Marketing & Pipeline (NUOVO)
// ─────────────────────────────────────────────────────────────────

const MARKETING: PaletteItem[] = [
  {
    type: "kpi_card",
    label: "Nuovi lead",
    description: "Contatti acquisiti nel periodo",
    icon: Sparkles,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Nuovi lead",
      metric: "leads_new",
      aggregation: "count",
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Opportunità aperte",
    description: "Pipeline attiva",
    icon: Target,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Opportunità aperte",
      metric: "opportunities_open",
      aggregation: "count",
    },
  },
  {
    type: "kpi_card",
    label: "Pipeline value",
    description: "Valore complessivo opportunità aperte",
    icon: HandCoins,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Pipeline value",
      metric: "pipeline_value",
      aggregation: "sum",
      format: { currency: "EUR", decimals: 0 },
    },
  },
  {
    type: "kpi_card",
    label: "Vinte nel periodo",
    description: "Opportunità chiuse con successo",
    icon: Trophy,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Vinte nel periodo",
      metric: "opportunities_won",
      aggregation: "count",
      compareTo: "prev_period",
    },
  },
  {
    type: "chart_area",
    label: "Lead nel tempo",
    description: "Andamento lead per mese",
    icon: TrendingUp,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Lead per mese",
      metric: "leads_new",
      aggregation: "count",
      breakdown: "month",
    },
  },
  {
    type: "chart_pie",
    label: "Lead per sorgente",
    description: "Da dove arrivano i lead",
    icon: PieChart,
    defaultSize: { w: 4, h: 4 },
    defaultConfig: {
      title: "Lead per sorgente",
      metric: "leads_new",
      aggregation: "count",
      breakdown: "source",
    },
  },
  {
    type: "chart_bar",
    label: "Pipeline per stage",
    description: "Distribuzione valore per stage",
    icon: Filter,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Pipeline per stage",
      metric: "pipeline_value",
      aggregation: "sum",
      breakdown: "bucket",
      format: { currency: "EUR", decimals: 0 },
    },
  },
  {
    type: "table",
    label: "Opportunità per agente",
    description: "Carico opportunità per assegnatario",
    icon: Users,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Opportunità per agente",
      metric: "opportunities_open",
      aggregation: "count",
      breakdown: "assigned_to",
      columns: [
        { key: "label", label: "Agente" },
        { key: "value", label: "Aperte" },
      ],
    },
  },
];

// ─────────────────────────────────────────────────────────────────
// Tesoreria & Banking (NUOVO)
// ─────────────────────────────────────────────────────────────────

const TESORERIA: PaletteItem[] = [
  {
    type: "kpi_card",
    label: "Saldo cassa totale",
    description: "Somma saldi conti attivi",
    icon: Landmark,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Saldo cassa totale",
      metric: "cash_balance",
      aggregation: "sum",
      format: { currency: "EUR", decimals: 0 },
    },
  },
  {
    type: "kpi_card",
    label: "Entrate periodo",
    description: "Somma accrediti bancari",
    icon: TrendingUp,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Entrate periodo",
      metric: "bank_inflows",
      aggregation: "sum",
      format: { currency: "EUR", decimals: 0 },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Uscite periodo",
    description: "Somma addebiti bancari",
    icon: TrendingDown,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Uscite periodo",
      metric: "bank_outflows",
      aggregation: "sum",
      format: { currency: "EUR", decimals: 0 },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Rate scadute",
    description: "Importo rate non incassate oltre scadenza",
    icon: TriangleAlert,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Rate scadute",
      metric: "installments_overdue",
      aggregation: "sum",
      format: { currency: "EUR", decimals: 0 },
    },
  },
  {
    type: "chart_area",
    label: "Andamento entrate",
    description: "Entrate bancarie per mese",
    icon: TrendingUp,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Entrate per mese",
      metric: "bank_inflows",
      aggregation: "sum",
      breakdown: "month",
      format: { currency: "EUR", decimals: 0 },
    },
  },
  {
    type: "chart_area",
    label: "Andamento uscite",
    description: "Uscite bancarie per mese",
    icon: TrendingDown,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Uscite per mese",
      metric: "bank_outflows",
      aggregation: "sum",
      breakdown: "month",
      format: { currency: "EUR", decimals: 0 },
    },
  },
  {
    type: "chart_pie",
    label: "Saldo per tipo conto",
    description: "Composizione liquidità",
    icon: PieChart,
    defaultSize: { w: 4, h: 4 },
    defaultConfig: {
      title: "Saldo per tipo conto",
      metric: "cash_balance",
      aggregation: "sum",
      breakdown: "category",
      format: { currency: "EUR", decimals: 0 },
    },
  },
  {
    type: "chart_bar",
    label: "Uscite per categoria",
    description: "Spese bancarie raggruppate",
    icon: Receipt,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Uscite per categoria",
      metric: "bank_outflows",
      aggregation: "sum",
      breakdown: "category",
      format: { currency: "EUR", decimals: 0 },
    },
  },
  {
    type: "table",
    label: "Top scaduti per cliente",
    description: "Clienti con rate non incassate",
    icon: Users,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Top scaduti per cliente",
      metric: "installments_overdue",
      aggregation: "sum",
      breakdown: "customer",
      format: { currency: "EUR", decimals: 0 },
      columns: [
        { key: "label", label: "Cliente" },
        { key: "value", label: "Importo scaduto" },
      ],
    },
  },
];

// ─────────────────────────────────────────────────────────────────
// Calendario & Appuntamenti (NUOVO)
// ─────────────────────────────────────────────────────────────────

const CALENDAR: PaletteItem[] = [
  {
    type: "kpi_card",
    label: "Appuntamenti periodo",
    description: "Numero totale di appuntamenti",
    icon: CalendarDays,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Appuntamenti periodo",
      metric: "appointments_count",
      aggregation: "count",
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Completati",
    description: "Appuntamenti chiusi positivamente",
    icon: CalendarCheck,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Completati",
      metric: "appointments_completed",
      aggregation: "count",
    },
  },
  {
    type: "chart_bar",
    label: "Appuntamenti per giorno",
    description: "Andamento giornaliero",
    icon: CalendarClock,
    defaultSize: { w: 8, h: 4 },
    defaultConfig: {
      title: "Appuntamenti per giorno",
      metric: "appointments_count",
      aggregation: "count",
      breakdown: "day",
    },
  },
  {
    type: "chart_pie",
    label: "Per categoria",
    description: "Tipo di appuntamento",
    icon: PieChart,
    defaultSize: { w: 4, h: 4 },
    defaultConfig: {
      title: "Per categoria",
      metric: "appointments_count",
      aggregation: "count",
      breakdown: "category",
    },
  },
  {
    type: "table",
    label: "Per agente",
    description: "Carico appuntamenti per assegnatario",
    icon: Users,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Per agente",
      metric: "appointments_count",
      aggregation: "count",
      breakdown: "assigned_to",
      columns: [
        { key: "label", label: "Agente" },
        { key: "value", label: "Appuntamenti" },
      ],
    },
  },
  {
    type: "table",
    label: "Completati per agente",
    description: "Performance individuale",
    icon: Trophy,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Completati per agente",
      metric: "appointments_completed",
      aggregation: "count",
      breakdown: "assigned_to",
      columns: [
        { key: "label", label: "Agente" },
        { key: "value", label: "Completati" },
      ],
    },
  },
];

// ─────────────────────────────────────────────────────────────────
// Magazzino — segnali rapidi (NUOVO: stock_low usa metric attiva)
// ─────────────────────────────────────────────────────────────────

const WAREHOUSE_SIGNALS: PaletteItem[] = [
  {
    type: "stat_tile",
    label: "Articoli sotto scorta",
    description: "Tile colorato: numero articoli da riordinare",
    icon: PackageX,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Sotto scorta",
      metric: "stock_low",
      aggregation: "count",
      tone: "warning",
      statusLabel: "Da riordinare",
      description: "Articoli con quantità ≤ minimo",
    },
  },
  {
    type: "kpi_card",
    label: "Sotto scorta (count)",
    description: "Conteggio classico articoli critici",
    icon: TriangleAlert,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Sotto scorta",
      metric: "stock_low",
      aggregation: "count",
    },
  },
];

// ─────────────────────────────────────────────────────────────────
// Export
// ─────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────
// Indicatori calcolati (formule sulle metriche, vedi formulaEngine.ts)
// ─────────────────────────────────────────────────────────────────

const CALCOLATI: PaletteItem[] = [
  {
    type: "kpi_card",
    label: "KPI calcolato",
    description: "Un numero da una formula tua: rapporti, differenze, percentuali",
    icon: Sparkles,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: { title: "KPI calcolato", formula: "" },
  },
  {
    type: "kpi_card",
    label: "Vinte ogni 100 contatti",
    description: "Opportunità vinte ÷ nuovi contatti del periodo",
    icon: Target,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Vinte ogni 100 contatti",
      formula: "{opportunities_won} / {leads_new} * 100",
      format: { decimals: 1, suffix: "%" },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Appuntamenti svolti su fissati",
    description: "Svolti ÷ in calendario, nel periodo",
    icon: CalendarCheck,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Appuntamenti svolti su fissati",
      formula: "{appointments_completed} / {appointments_count} * 100",
      format: { decimals: 1, suffix: "%" },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Cassa generata nel periodo",
    description: "Entrate dai clienti meno costi pagati (costi senza IVA)",
    icon: HandCoins,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Cassa generata nel periodo",
      formula: "{revenue_real} - {payments_real}",
      format: { currency: "EUR", decimals: 0 },
      compareTo: "prev_period",
    },
  },
];

// ─────────────────────────────────────────────────────────────────
// KPI commerciali (tappa 5)
//
// Usano ad_spend, contracts_signed, contracts_value, appointments_booked, nel catalogo
// dal 18/12/2026 (migrazione 20291220213000). Un'azienda può averne spenta qualcuna,
// quindi queste ricette NON stanno in RECIPE_CATEGORIES / ALL_RECIPES: si propongono solo
// passando da `ricetteCommerciali(metricheAttive)` o `categorieRicette(...)`,
// che le tengono fuori se manca anche una sola delle metriche che usano.
//
// Ogni tasso ha UN denominatore, come in `src/lib/kpi/definizioniComuni.ts`:
// fissaggio e costo per contatto sui contatti, show rate sugli appuntamenti in
// calendario, chiusura sugli svolti. Divisore zero o dato mancante → «—».
// ─────────────────────────────────────────────────────────────────

export const RICETTE_COMMERCIALI: PaletteItem[] = [
  {
    type: "kpi_card",
    label: "Spesa pubblicitaria",
    description: "Costi delle campagne registrati nel periodo",
    icon: CircleDollarSign,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Spesa pubblicitaria",
      metric: "ad_spend",
      aggregation: "sum",
      format: { currency: "EUR", decimals: 0 },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Contratti firmati",
    description: "Preventivi accettati e trattative vinte nel periodo",
    icon: Trophy,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Contratti firmati",
      metric: "contracts_signed",
      aggregation: "count",
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Valore dei contratti firmati",
    description: "Venduto del periodo, IVA esclusa (non è il fatturato)",
    icon: Euro,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Valore dei contratti firmati",
      metric: "contracts_value",
      aggregation: "sum",
      format: { currency: "EUR", decimals: 0 },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Appuntamenti fissati",
    description: "Appuntamenti presi nel periodo, per il giorno in cui sono stati fissati",
    icon: CalendarClock,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Appuntamenti fissati",
      metric: "appointments_booked",
      aggregation: "count",
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Costo per contatto",
    description: "Spesa pubblicitaria ÷ nuovi contatti del periodo",
    icon: Coins,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Costo per contatto",
      formula: "{ad_spend} / {leads_new}",
      format: { currency: "EUR", decimals: 2 },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Tasso di fissaggio",
    description: "Appuntamenti fissati ogni 100 nuovi contatti",
    icon: CalendarCheck,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Tasso di fissaggio",
      formula: "{appointments_booked} / {leads_new} * 100",
      format: { decimals: 1, suffix: "%" },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Show rate",
    description: "Appuntamenti svolti ogni 100 in calendario nel periodo",
    icon: CalendarDays,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Show rate",
      formula: "{appointments_completed} / {appointments_count} * 100",
      format: { decimals: 1, suffix: "%" },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Tasso di chiusura",
    description: "Contratti firmati ogni 100 appuntamenti svolti",
    icon: Target,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Tasso di chiusura",
      formula: "{contracts_signed} / {appointments_completed} * 100",
      format: { decimals: 1, suffix: "%" },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Contratti ogni 100 contatti",
    description: "Contratti firmati ÷ nuovi contatti del periodo",
    icon: Filter,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Contratti ogni 100 contatti",
      formula: "{contracts_signed} / {leads_new} * 100",
      format: { decimals: 1, suffix: "%" },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Costo per contratto",
    description: "Spesa pubblicitaria ÷ contratti firmati nel periodo",
    icon: HandCoins,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Costo per contratto",
      formula: "{ad_spend} / {contracts_signed}",
      format: { currency: "EUR", decimals: 2 },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Valore medio del contratto",
    description: "Valore dei contratti firmati ÷ il loro numero",
    icon: Banknote,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Valore medio del contratto",
      formula: "{contracts_value} / {contracts_signed}",
      format: { currency: "EUR", decimals: 0 },
      compareTo: "prev_period",
    },
  },
  {
    type: "kpi_card",
    label: "Ritorno sulla spesa pubblicitaria (ROAS)",
    description: "Euro di contratti firmati per ogni euro di pubblicità",
    icon: TrendingUp,
    defaultSize: { w: 3, h: 2 },
    defaultConfig: {
      title: "Ritorno sulla spesa pubblicitaria (ROAS)",
      formula: "{contracts_value} / {ad_spend}",
      format: { decimals: 1, suffix: "×" },
      compareTo: "prev_period",
    },
  },
  {
    type: "chart_bar",
    label: "Spesa pubblicitaria per fonte",
    description: "Dove va la spesa delle campagne",
    icon: PieChart,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Spesa pubblicitaria per fonte",
      metric: "ad_spend",
      aggregation: "sum",
      breakdown: "source",
      format: { currency: "EUR", decimals: 0 },
    },
  },
  {
    type: "chart_area",
    label: "Contratti firmati per mese",
    description: "Andamento delle firme, mese per mese",
    icon: TrendingUp,
    defaultSize: { w: 6, h: 4 },
    defaultConfig: {
      title: "Contratti firmati per mese",
      metric: "contracts_signed",
      aggregation: "count",
      breakdown: "month",
    },
  },
];

export const CATEGORIA_COMMERCIALE = { id: "rec_commerciale", label: "KPI commerciali" } as const;

/** Le metriche che una ricetta legge: quella del widget, oppure gli operandi della sua formula. */
export function metricheDellaRicetta(item: PaletteItem): string[] {
  const cfg = item.defaultConfig;
  if (cfg?.metric) return [cfg.metric];
  if (!cfg?.formula) return [];
  try {
    return metricheDellaFormula(leggiFormula(cfg.formula));
  } catch {
    return [];
  }
}

/**
 * Una ricetta si propone solo se TUTTE le metriche che legge sono attive nel catalogo:
 * altrimenti darebbe un widget in errore e una dashboard che non si salva.
 * Senza l'elenco delle attive (catalogo non ancora letto) non si filtra.
 */
export function ricettaDisponibile(item: PaletteItem, metricheAttive?: ReadonlySet<string>): boolean {
  if (!metricheAttive) return true;
  return metricheDellaRicetta(item).every((m) => metricheAttive.has(m));
}

/** Le ricette commerciali che il catalogo di oggi sa servire. Senza catalogo: nessuna. */
export function ricetteCommerciali(metricheAttive?: ReadonlySet<string>): PaletteItem[] {
  if (!metricheAttive) return [];
  return RICETTE_COMMERCIALI.filter((r) => ricettaDisponibile(r, metricheAttive));
}

/**
 * Le categorie da mostrare in tavolozza: quelle di sempre, filtrate sulle metriche attive,
 * più «KPI commerciali» subito dopo le vendite, se il catalogo ne serve almeno una.
 */
export function categorieRicette(metricheAttive?: ReadonlySet<string>): RecipeCategory[] {
  const base = RECIPE_CATEGORIES
    .map((c) => ({ ...c, items: c.items.filter((i) => ricettaDisponibile(i, metricheAttive)) }))
    .filter((c) => c.items.length > 0);
  const commerciali = ricetteCommerciali(metricheAttive);
  if (commerciali.length === 0) return base;
  const dopo = base.findIndex((c) => c.id === "rec_sales") + 1;
  return [...base.slice(0, dopo), { ...CATEGORIA_COMMERCIALE, items: commerciali }, ...base.slice(dopo)];
}

export const RECIPE_CATEGORIES: RecipeCategory[] = [
  { id: "rec_sales", label: "Vendite & Fatturato", items: SALES },
  { id: "rec_calcolati", label: "Indicatori calcolati", items: CALCOLATI },
  { id: "rec_orders", label: "Ordini", items: ORDERS },
  { id: "rec_marketing", label: "Marketing & Pipeline", items: MARKETING },
  { id: "rec_customers", label: "Clienti & CRM", items: CUSTOMERS },
  { id: "rec_finance", label: "Finanza & Pagamenti", items: FINANCE },
  { id: "rec_tesoreria", label: "Tesoreria & Banking", items: TESORERIA },
  { id: "rec_calendar", label: "Calendario & Appuntamenti", items: CALENDAR },
  { id: "rec_warehouse", label: "Magazzino", items: WAREHOUSE },
  { id: "rec_warehouse_signals", label: "Magazzino — Segnali", items: WAREHOUSE_SIGNALS },
  { id: "rec_team", label: "Team & Personale", items: TEAM },
];

/** Flat list di tutte le ricette (per la ricerca). */
export const ALL_RECIPES: PaletteItem[] = RECIPE_CATEGORIES.flatMap(
  (c) => c.items,
);
