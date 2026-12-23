/**
 * I numeri e i grafici pronti che non stanno già in un'area del Cruscotto (23/12/2026): commesse,
 * clienti, banca, costi pagati, pubblicità, contratti divisi per fonte o per persona.
 *
 * Il valore lo calcola il database (`get_metric`), coi suoi permessi. Qui c'è solo quello che si può
 * proporre senza sorprese: fuori le metriche che contano in un altro modo rispetto alle pagine (due
 * «lead nuovi» diversi nella stessa schermata) e quelle a cui il database risponde vuoto.
 */
import {
  ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Banknote, CalendarCheck, ClipboardList, ClipboardPlus, Coins, FileSignature, Gauge, HandCoins,
  Hourglass, KanbanSquare, Landmark, Megaphone, PackageMinus, Percent, Receipt, Timer, UserPlus, Users, WalletCards, type LucideIcon,
} from "lucide-react";
import { addMonths, format, startOfMonth, subMonths } from "date-fns";
import type { Permissions } from "@/hooks/usePermissions";
import { intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { TINTA_DI, type Tinta } from "@/lib/cruscotto/tinte";
import { definizioneMetrica } from "@/lib/dashboardBuilder/metricRegistry";
import type { BreakdownRow, DashboardWidget, WidgetConfig, WidgetType } from "@/lib/dashboardBuilder/types";

export interface MisuraPronta {
  id: string;
  nome: string;
  type: WidgetType;
  config: WidgetConfig & { metric: string };
}

const numero = (id: string, nome: string, metric: string): MisuraPronta => ({
  id, nome, type: "kpi_card",
  config: { metric, title: nome, ...(definizioneMetrica(metric)?.natura === "flusso" ? { compareTo: "prev_period" as const } : {}) },
});
const grafico = (id: string, nome: string, metric: string, breakdown: WidgetConfig["breakdown"], type: WidgetType = "chart_bar"): MisuraPronta => ({
  id, nome, type, config: { metric, breakdown, title: nome },
});

export const MISURE_NUMERO: readonly MisuraPronta[] = [
  numero("commesse-corso", "Commesse in corso", "orders_open"),
  numero("commesse-nuove", "Commesse nuove", "orders_count"),
  numero("clienti-nuovi", "Clienti nuovi", "customers_new"),
  numero("clienti", "Clienti in tutto", "customers_total"),
  numero("saldo-conti", "Saldo dei conti", "cash_balance"),
  numero("banca-entrate", "Entrate in banca", "bank_inflows"),
  numero("banca-uscite", "Uscite dalla banca", "bank_outflows"),
  numero("costi-pagati", "Costi pagati", "payments_real"),
  numero("sotto-scorta", "Articoli sotto scorta", "stock_low"),
  numero("pubblicita", "Spesa pubblicitaria", "ad_spend"),
];

export const MISURE_GRAFICO: readonly MisuraPronta[] = [
  grafico("commesse-stato", "Commesse per stato", "orders_by_status", "order_status", "chart_pie"),
  grafico("clienti-valore", "I clienti che valgono di più", "customers_top", "customer"),
  grafico("contratti-mese", "Contratti mese per mese", "contracts_value", "month"),
  grafico("contratti-fonte", "Contratti per fonte", "contracts_signed", "source", "chart_pie"),
  grafico("contratti-persona", "Contratti per commerciale", "contracts_value", "assigned_to"),
  grafico("opportunita-persona", "Opportunità aperte per commerciale", "pipeline_value", "assigned_to"),
  grafico("costi-categoria", "Costi pagati per categoria", "payments_real", "category", "chart_pie"),
  grafico("pubblicita-canale", "Spesa pubblicitaria per canale", "ad_spend", "source"),
  grafico("pubblicita-mese", "Spesa pubblicitaria mese per mese", "ad_spend", "month"),
  grafico("banca-entrate-mese", "Entrate in banca mese per mese", "bank_inflows", "month"),
  grafico("banca-uscite-mese", "Uscite dalla banca mese per mese", "bank_outflows", "month"),
  grafico("banca-uscite-categoria", "Uscite dalla banca per categoria", "bank_outflows", "category", "chart_pie"),
];

/** L'identificativo dice quale misura è: aggiunta due volte resta una. */
export const widgetDiMisura = (m: MisuraPronta): DashboardWidget => ({ id: `misura-${m.id}`, type: m.type, x: 0, y: 0, w: 3, h: 2, config: { ...m.config } });

// ───────────────────────── Come si presenta una metrica ─────────────────────────

const ASPETTO: Record<string, { icona: LucideIcon; tinta: Tinta }> = {
  orders_open: { icona: ClipboardList, tinta: TINTA_DI.commesse },
  orders_count: { icona: ClipboardPlus, tinta: TINTA_DI.commesse },
  orders_by_status: { icona: ClipboardList, tinta: TINTA_DI.commesse },
  order_avg_value: { icona: Banknote, tinta: TINTA_DI.commesse },
  order_avg_duration: { icona: Timer, tinta: TINTA_DI.lavori },
  revenue_total: { icona: Banknote, tinta: TINTA_DI.acquisito },
  revenue_real: { icona: HandCoins, tinta: TINTA_DI.incassato },
  overdue_receivables: { icona: Hourglass, tinta: TINTA_DI.scaduto },
  installments_overdue: { icona: Hourglass, tinta: TINTA_DI.scaduto },
  margin_total: { icona: Percent, tinta: TINTA_DI.margine },
  cashflow_forecast_30d: { icona: ArrowLeftRight, tinta: TINTA_DI.soldi },
  payments_real: { icona: Receipt, tinta: TINTA_DI.uscite },
  cash_balance: { icona: Landmark, tinta: TINTA_DI.soldi },
  bank_inflows: { icona: ArrowDownToLine, tinta: TINTA_DI.soldi },
  bank_outflows: { icona: ArrowUpFromLine, tinta: TINTA_DI.uscite },
  customers_new: { icona: UserPlus, tinta: TINTA_DI.contatti },
  customers_total: { icona: Users, tinta: TINTA_DI.contatti },
  customers_top: { icona: Users, tinta: TINTA_DI.contatti },
  leads_new: { icona: UserPlus, tinta: TINTA_DI.lead },
  opportunities_open: { icona: KanbanSquare, tinta: TINTA_DI.opportunita },
  opportunities_won: { icona: FileSignature, tinta: TINTA_DI.contratti },
  pipeline_value: { icona: WalletCards, tinta: TINTA_DI.opportunita },
  contracts_signed: { icona: FileSignature, tinta: TINTA_DI.contratti },
  contracts_value: { icona: Coins, tinta: TINTA_DI.contratti },
  appointments_count: { icona: CalendarCheck, tinta: TINTA_DI.appuntamenti },
  appointments_booked: { icona: CalendarCheck, tinta: TINTA_DI.appuntamenti },
  appointments_completed: { icona: CalendarCheck, tinta: TINTA_DI.appuntamenti },
  stock_low: { icona: PackageMinus, tinta: TINTA_DI.daFare },
  ad_spend: { icona: Megaphone, tinta: TINTA_DI.uscite },
};
export const aspettoMetrica = (id: string | undefined) => ASPETTO[id ?? ""] ?? { icona: Gauge, tinta: "blu" as Tinta };

/** Il valore di una commessa è scritto senza IVA: il catalogo dice solo «come inserito in commessa». */
const SENZA_IVA = new Set(["customers_top", "revenue_total", "order_avg_value"]);
export function notaIva(metric: string | undefined): "IVA inclusa" | "IVA esclusa" | undefined {
  const iva = definizioneMetrica(metric)?.iva;
  if (iva === "esclusa" || SENZA_IVA.has(metric ?? "")) return "IVA esclusa";
  return iva === "inclusa" ? "IVA inclusa" : undefined;
}

/** Le stesse regole del database (`puo_vedere_metrica`): non si propone un riquadro che resterebbe vuoto. */
const PERMESSO_METRICA: Record<string, keyof Permissions> = {
  orders_open: "canViewOrders", orders_count: "canViewOrders", orders_by_status: "canViewOrders",
  customers_new: "canViewCustomers", customers_total: "canViewCustomers", customers_top: "canViewCustomers",
  cash_balance: "canViewTesoreria", bank_inflows: "canViewTesoreria", bank_outflows: "canViewTesoreria",
  payments_real: "canViewBilling", stock_low: "canViewWarehouse",
};
export const misuraVisibile = (m: MisuraPronta, p: Permissions) => p.isAdmin || p.canViewCruscotto || !!p[PERMESSO_METRICA[m.config.metric] ?? "canViewMarketingDashboard"];

const PERMESSO_PAGINA: Record<string, keyof Permissions> = {
  "/azienda/ordini": "canViewOrders",
  "/azienda/clienti": "canViewCustomers",
  "/azienda/costi": "canViewCosts",
  "/azienda/scadenzario": "canViewScadenzario",
  "/azienda/tesoreria": "canViewTesoreria",
  "/azienda/magazzino": "canViewWarehouse",
  "/azienda/calendario": "canViewCalendar",
  "/azienda/marketing/contatti": "canViewMarketingContacts",
  "/azienda/marketing/opportunita": "canViewMarketingOpportunities",
  "/azienda/marketing/preventivi": "canViewPreventivi",
  "/azienda/marketing/pubblicita": "canViewMarketingDashboard",
};
/** La pagina con le righe che fanno il numero, se chi guarda la può aprire. */
export function urlMetrica(metric: string | undefined, permessi: Permissions): string | undefined {
  const url = definizioneMetrica(metric)?.dettaglio?.href;
  const serve = url && PERMESSO_PAGINA[url];
  return serve && (permessi.isAdmin || permessi[serve]) ? url : undefined;
}

// ───────────────────────── Mese per mese ─────────────────────────

/** Dodici mesi interi, compreso quello in corso: date sole, come le vuole il database. */
export const finestraAndamento = (oggi = new Date()) => ({ from: format(subMonths(startOfMonth(oggi), 11), "yyyy-MM-dd"), to: format(oggi, "yyyy-MM-dd") });

export interface MeseMetrica {
  /** «2026-12» */
  key: string;
  nome: string;
  valore: number;
}

/** Il database dà solo i mesi in cui è successo qualcosa: gli altri sono zero, e devono vedersi. */
export function mesiPieni(righe: readonly BreakdownRow[], oggi = new Date()): MeseMetrica[] {
  const valori = new Map(righe.map((r) => [r.key, r.value]));
  const primo = subMonths(startOfMonth(oggi), 11);
  return Array.from({ length: 12 }, (_, i) => {
    const mese = addMonths(primo, i);
    const key = format(mese, "yyyy-MM");
    return { key, nome: `${mese.toLocaleDateString(intlCampo(), { month: "short" }).replace(".", "")} '${format(mese, "yy")}`, valore: Number(valori.get(key) ?? 0) };
  });
}
