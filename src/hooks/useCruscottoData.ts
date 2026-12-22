import { isLateWork, scheduledMonthFlows, registeredCostAmount, upcomingWorkDeliveries } from "@/lib/cruscottoMetrics";
import { useCruscottoWorkOrders } from "@/hooks/useCruscottoWorkOrders";
import { readAllOrderRows } from "@/lib/orders/listScope";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useState, useMemo, useCallback } from "react";
import { subDays, format, addDays, differenceInCalendarDays, startOfDay } from "date-fns";
import type { DashboardStats } from "@/hooks/useMarketingDashboard";
import { getDateRange } from "@/lib/dateRangeUtils";
import { safeNumber } from "@/lib/numberUtils";
import type { ScadutoPerEta } from "@/lib/finance/incassiScaduti";
import { queryKeys } from "@/lib/queryKeys";
import { copertura, margineCommesseNelPeriodo, type RigaMargineCommessa } from "@/lib/cruscottoMargine";
import { leggiEconomiaCommesse } from "@/lib/economiaCommesse";
import { fineFinestraGiorni, giornoLocale, scaduto as scadutoComune } from "@/lib/kpi/definizioniComuni";

// Re-export for backward compatibility with existing consumers
export { safeNumber } from "@/lib/numberUtils";

export type CruscottoDatePreset = "today" | "yesterday" | "last7" | "last30" | "month" | "quarter" | "custom";

export interface CruscottoFiltersState {
  datePreset: CruscottoDatePreset;
  dateFrom: Date;
  dateTo: Date;
  assignedUserIds: string[];
  sources: string[];
  pipelineId: string | null;
  statusId: string | null;
}

/** Scaduto verso i clienti per età (rate della finanziaria escluse), IVA inclusa. */
export type { ScadutoPerEta };

/**
 * Le rate scadute verso il cliente (18/12/2026): UNA regola per i tre posti dell'hook che
 * le contavano ognuno col suo ciclo. È `scaduto` di `lib/kpi/definizioniComuni` — residuo
 * con scadenza PRIMA di oggi — sulle rate delle commesse, senza la rata della finanziaria
 * (la paga la banca: non è un credito scaduto verso il cliente). IVA inclusa.
 *
 * Universo: le sole rate delle commesse. Lo «Scaduto da incassare» in cima al Cruscotto è
 * quello del Previsionale (rate, scadenze e fatture, una volta sola): questo è il ripiego
 * quando il Previsionale non risponde, e lì l'avviso lo dice.
 */
export function scadutoRate(
  rate: ReadonlyArray<{ amount: number; expected_date: string | null; finanziamento: boolean }>,
  oggi: string,
): { importo: number; quante: number } {
  return scadutoComune(
    rate.filter((r) => !r.finanziamento).map((r) => ({ residuo: safeNumber(r.amount), scadenza: r.expected_date })),
    oggi,
  );
}

/** «Prossimi 7 giorni» del Cruscotto: oggi compreso, quindi oggi + 6. Una definizione sola (`fineFinestraGiorni`). */
export function finestraSetteGiorni(oggi: string = giornoLocale()): { da: string; a: string } {
  return { da: oggi, a: fineFinestraGiorni(oggi, 7) };
}

export function scadutoPerEta(rate: Array<{ amount: number; expected_date: string | null; finanziamento: boolean }>, oggi: string): ScadutoPerEta {
  const fasce = [
    { etichetta: "fino a 30 giorni", max: 30, importo: 0, rate: 0 },
    { etichetta: "31–60 giorni", max: 60, importo: 0, rate: 0 },
    { etichetta: "61–90 giorni", max: 90, importo: 0, rate: 0 },
    { etichetta: "oltre 90 giorni", max: Infinity, importo: 0, rate: 0 },
  ];
  const giornoOggi = new Date(`${oggi}T12:00:00`).getTime();
  let totale = 0, quante = 0, pesoGiorni = 0;
  for (const r of rate) {
    const importo = safeNumber(r.amount);
    if (importo <= 0 || r.finanziamento || !r.expected_date || r.expected_date >= oggi) continue;
    const giorni = Math.round((giornoOggi - new Date(`${r.expected_date}T12:00:00`).getTime()) / 86_400_000);
    const fascia = fasce.find((f) => giorni <= f.max)!;
    fascia.importo += importo;
    fascia.rate += 1;
    totale += importo;
    quante += 1;
    pesoGiorni += giorni * importo;
  }
  return {
    fasce: fasce.map(({ etichetta, importo, rate }) => ({ etichetta, importo, rate })),
    totale,
    rate: quante,
    ritardoMedio: totale > 0 ? Math.round(pesoGiorni / totale) : null,
  };
}

export interface OperationsData {
  activeOrders: number;
  completedOrders?: number;
  supportOrders?: number;
  totalOrders?: number;
  lateOrders: number;
  openTickets: number;
  overduePayments: number;
  overdueAmount: number;
}

export interface FinanceData {
  revenueThisMonth: number;
  revenuePrevMonth: number;
  marginThisMonth: number;
  marginPrevMonth: number;
  /** commesse del periodo che entrano nel margine (con costi) e quelle lasciate fuori */
  marginOrdersWithCosts?: number;
  marginOrdersWithoutCosts?: number;
  cashFlowNet: number;
  thisMonthIncome: number;
  thisMonthOutflow: number;
  pendingRevenue: number;
  supplierDebt: number;
  collectedThisMonth?: number | null;
  /** incassato nel periodo del filtro e nel periodo precedente (stessa durata), IVA inclusa */
  collectedInPeriod?: number;
  collectedPrevPeriod?: number;
  priorReceivables?: number;
  priorPayables?: number;
  collectedUndatedCount?: number;
  costsMissingVatCount?: number;
}

/**
 * I prossimi 7 giorni (oggi compreso), dai dati già letti: rate, costi da pagare, consegne.
 * 18/12/2026: nessun riquadro lo mostra più; prima costava tre richieste sue (costi,
 * appuntamenti, commesse archiviate). Gli appuntamenti, che ne chiedevano una apposta, non ci sono più.
 */
export interface WeeklyAgendaData {
  incomingPayments: number;
  incomingPaymentsCount: number;
  dueCosts: number;
  dueCostsCount: number;
  deliveries: number;
}

export interface TodayData {
  overdueAmount: number;
  overdueCount: number;
  suppliersDueAmount: number;
  suppliersDue: Array<{ id: string; name: string; amount: number; due_date: string; category?: string }>;
  revenueInRange: number;
  collectedInRange: number;
}

export interface CashFlowForecastData {
  incoming30: number;
  incoming60: number;
  incoming90: number;
  /** Credito senza data (la parte non pianificata delle commesse): non entra né negli attesi né nello scaduto. */
  daPianificare: number;
  daPianificareRate: number;
  monthRevenue: number;
  quarterRevenue: number;
  ytdRevenue: number;
}

export interface CompanyTargets {
  monthly_revenue_target: number | null;
  monthly_orders_target: number | null;
  alert_late_orders_threshold: number;
  alert_open_tickets_threshold: number;
  alert_margin_min_pct: number;
  alert_runway_days_warning: number;
}

interface InstallmentRow {
  id: string;
  order_id: string;
  amount: number;
  expected_date: string | null;
  finanziamento: boolean;
}

interface OrderCostRow {
  id: string;
  total_amount: number | null;
}

/** Un costo non ancora pagato, come lo leggono sia il riquadro finanza sia «da pagare nei prossimi 7 giorni». */
interface CostoDaPagareRow {
  id: string;
  name: string;
  amount: number;
  due_date: string | null;
  is_paid: boolean;
  vat_rate: number | null;
  order_id: string | null;
  category: string | null;
}

/**
 * I costi «da pagare ai fornitori nei prossimi 7 giorni» (oggi compreso) fra quelli non pagati,
 * in ordine di scadenza. Prima era una richiesta a parte sulla stessa tabella con lo stesso
 * filtro `is_paid = false` (18/12/2026, tappa 8): stesse righe, stesso totale.
 * Come prima, qui NON si tolgono i costi delle commesse nel cestino.
 */
export function costiInScadenza<T extends { id: string; due_date: string | null }>(costi: ReadonlyArray<T>, da: string, a: string): T[] {
  return costi
    .filter((c) => !!c.due_date && c.due_date >= da && c.due_date <= a)
    .sort((x, y) => String(x.due_date).localeCompare(String(y.due_date)) || x.id.localeCompare(y.id));
}

/** Quanto resta buona una lettura condivisa fra i riquadri (la più breve fra quelle di prima). */
const STALE_LETTURE_CONDIVISE = 60_000;

/** Le rate da incassare con la regola della scheda commessa (`public.rate_da_incassare`). */
async function leggiRateDaIncassare(companyId: string): Promise<InstallmentRow[]> {
  // La regola della scheda commessa calcolata dal database: piani storici compresi, mai oltre il totale.
  // A pagine (08/11/2026): oltre mille rate PostgREST tagliava in silenzio, e gli
  // incassi attesi e lo scaduto sarebbero risultati più bassi. Il previsionale
  // della Tesoreria la legge già così.
  type RigaRata = { id: string; order_id: string; amount: number | string; expected_date: string | null; finanziamento: boolean };
  const data = await readAllOrderRows<RigaRata>((from, to) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabase as any).rpc("cruscotto_rate_da_incassare", { p_company_id: companyId }).order("id").range(from, to));
  return data
    .map((r) => ({ id: r.id, order_id: r.order_id, amount: safeNumber(r.amount), expected_date: r.expected_date, finanziamento: !!r.finanziamento }));
}

export function useCruscottoData() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();

  const [filters, setFilters] = useState<CruscottoFiltersState>({
    datePreset: "last30",
    dateFrom: subDays(new Date(), 30),
    dateTo: new Date(),
    assignedUserIds: [],
    sources: [],
    pipelineId: null,
    statusId: null,
  });

  const dateRange = useMemo(() => getDateRange(filters.datePreset, filters.dateFrom, filters.dateTo), [filters.datePreset, filters.dateFrom, filters.dateTo]);
  // Il periodo in giorni di calendario italiani, e il precedente della stessa durata.
  // In giorni, non in millisecondi: col cambio dell'ora (25 ottobre) una
  // durata in millisecondi spostava l'inizio del periodo precedente di un giorno.
  const periodoGiorni = useMemo(() => {
    const giorni = differenceInCalendarDays(dateRange.to, dateRange.from) + 1;
    return {
      da: format(dateRange.from, "yyyy-MM-dd"),
      a: format(dateRange.to, "yyyy-MM-dd"),
      prevDa: format(subDays(dateRange.from, giorni), "yyyy-MM-dd"),
      prevA: format(subDays(dateRange.from, 1), "yyyy-MM-dd"),
      giorni,
    };
  }, [dateRange]);

  // Marketing data from RPC.
  // 18/12/2026 (tappa 8): di questa lettura il Cruscotto usa solo «ci sono contatti?», e solo
  // per decidere se l'azienda è vuota (la guida dei primi passi). Si chiede quindi solo quando
  // tutto il resto è arrivato ed è vuoto: prima partiva a ogni apertura e a ogni cambio di
  // periodo, per un numero che nessun riquadro mostra.
  const [serveMarketing, setServeMarketing] = useState(false);
  const { data: marketingData, isLoading: marketingLoading, error: marketingError } = useQuery({
    queryKey: queryKeys.cruscotto.marketing(companyId, dateRange.from.toISOString(), dateRange.to.toISOString(), filters.assignedUserIds, filters.sources, filters.pipelineId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_marketing_dashboard_stats", {
        p_company_id: companyId!,
        p_date_from: dateRange.from.toISOString(),
        p_date_to: dateRange.to.toISOString(),
        p_assigned_user_ids: filters.assignedUserIds.length > 0 ? filters.assignedUserIds : null,
        p_sources: filters.sources.length > 0 ? filters.sources : null,
        p_pipeline_id: filters.pipelineId,
      });
      if (error) throw error;
      return data as unknown as DashboardStats;
    },
    enabled: !!companyId && serveMarketing,
    staleTime: 120_000,
  });

  // Installments — fires independently, no waterfall
  const rateQueryKey = [...queryKeys.cruscotto.installments(companyId), "regola-scheda-commessa-v2"];
  const leggiRate = useCallback(() => queryClient.fetchQuery({
    queryKey: rateQueryKey,
    queryFn: () => leggiRateDaIncassare(companyId!),
    staleTime: 120_000,
  }), [queryClient, companyId]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: paymentsData, isLoading: paymentsLoading, error: paymentsError } = useQuery({
    queryKey: rateQueryKey,
    queryFn: () => leggiRateDaIncassare(companyId!),
    enabled: !!companyId,
    staleTime: 120_000,
  });

  // Letture che più riquadri usano uguali: una richiesta sola, dalla cache (tappa 8).
  // Stanno sotto «cruscotto»: chi invalida il Cruscotto le fa rileggere.
  // I costi non pagati non dipendono dal periodo: prima il riquadro finanza li rileggeva
  // (con le commesse nel cestino) a ogni cambio di periodo, e «da pagare nei prossimi 7
  // giorni» li chiedeva una terza volta.
  const leggiCostiDaPagare = useCallback(() => queryClient.fetchQuery({
    queryKey: ["cruscotto", "costi-da-pagare-v1", companyId],
    staleTime: STALE_LETTURE_CONDIVISE,
    queryFn: () => readAllOrderRows<CostoDaPagareRow>((from, to) => supabase.from("company_costs")
      .select("id, name, amount, due_date, is_paid, vat_rate, order_id, category")
      .eq("company_id", companyId!).eq("is_paid", false).order("id").range(from, to) as unknown as PromiseLike<{ data: CostoDaPagareRow[] | null; error: unknown }>),
  }), [queryClient, companyId]);
  const leggiCommesseCestinate = useCallback(() => queryClient.fetchQuery({
    queryKey: ["cruscotto", "commesse-cestinate-v1", companyId],
    staleTime: STALE_LETTURE_CONDIVISE,
    queryFn: () => readAllOrderRows<{ id: string }>((from, to) => supabase.from("orders").select("id")
      .eq("company_id", companyId!).not("deleted_at", "is", null).order("id").range(from, to)),
  }), [queryClient, companyId]);
  // Incassato fra due giorni, con la regola della scheda commessa: tornando su un periodo già
  // guardato non si richiede.
  const leggiIncassato = useCallback((da: string, a: string) => queryClient.fetchQuery({
    queryKey: ["cruscotto", "incassato-periodo-v1", companyId, da, a],
    staleTime: STALE_LETTURE_CONDIVISE,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("incassato_rate_periodo", { p_company_id: companyId, p_da: da, p_a: a });
      if (error) throw error;
      return safeNumber(data);
    },
  }), [queryClient, companyId]);

  const workQuery = useCruscottoWorkOrders(companyId);
  const { data: ticketCount = 0, isLoading: opsLoading, error: opsError } = useQuery({
    queryKey: [...queryKeys.cruscotto.operations(companyId, filters.statusId), "tickets-non-risolti-v3"],
    enabled: !!companyId,
    staleTime: 120_000,
    queryFn: async () => {
      // aperti = non ancora risolti né chiusi («in lavorazione» compreso), come la Dashboard Gestione
      const { count, error } = await supabase.from("tickets").select("id", { count: "exact", head: true })
        .eq("company_id", companyId!).not("status", "in", "(risolto,chiuso,annullato)");
      if (error) throw error;
      return count ?? 0;
    },
  });

  const monthStart = format(new Date(new Date().getFullYear(), new Date().getMonth(), 1), "yyyy-MM-dd");
  const todayDate = format(new Date(), "yyyy-MM-dd");
  const collectionsQuery = useQuery({
    queryKey: ["cruscotto", "recorded-income-v1", companyId, monthStart, todayDate],
    enabled: !!companyId,
    staleTime: 120_000,
    queryFn: async () => {
      if (!companyId) throw new Error("Azienda non selezionata");
      // Incassato del mese dal database: il saldo pagato conta per il suo residuo, come nella scheda.
      const [incassato, undated] = await Promise.all([
        // 08/11/2026: l'azienda va passata. La versione senza leggeva get_my_company_id():
        // con due schede su due aziende, l'incassato era di quella scelta per ultima.
        (supabase as any).rpc("incassato_rate_periodo", { p_company_id: companyId, p_da: monthStart, p_a: todayDate }) as Promise<{ data: number | null; error: unknown }>,
        // rate pagate senza data: il cestino non conta (rate_incassi lo esclude).
        // 14/11/2026: una funzione che conta sulle sole rate dell'azienda; la vista
        // delle rate calcolava i diritti su tutte le rate del database (2,5 s).
        (supabase as any).rpc("cruscotto_rate_pagate_senza_data", { p_company_id: companyId }) as Promise<{ data: number | null; error: unknown }>,
      ]);
      if (incassato.error) throw incassato.error;
      if (undated.error) throw undated.error;
      return { amount: safeNumber(incassato.data), undated: safeNumber(undated.data) };
    },
  });

  // Merge ops + payments via useMemo (no waterfall)
  const opsData = useMemo<OperationsData>(() => {
    const open = (workQuery.data ?? []).filter(o => o.work_state === "open" && (!filters.statusId || o.current_status_id === filters.statusId));
    const base = { totalOrders: workQuery.data?.length ?? 0, completedOrders: (workQuery.data ?? []).filter(o => o.work_state === "completed").length, supportOrders: (workQuery.data ?? []).filter(o => o.work_state === "support").length, activeOrders: open.length, lateOrders: open.filter(o => isLateWork(o)).length, openTickets: ticketCount };
    const rateScadute = scadutoRate(paymentsData ?? [], giornoLocale());
    return { ...base, overduePayments: rateScadute.quante, overdueAmount: rateScadute.importo };
  }, [workQuery.data, ticketCount, filters.statusId, paymentsData]);

  // Le stesse rate dello «Scaduto da incassare» in cima, divise per età
  const scaduto = useMemo(() => scadutoPerEta(paymentsData ?? [], format(new Date(), "yyyy-MM-dd")), [paymentsData]);

  // Finance data
  const { data: rawFinanceData, isLoading: financeLoading, error: financeError } = useQuery({
    queryKey: [...queryKeys.cruscotto.finance(companyId, dateRange.from.toISOString(), dateRange.to.toISOString()), "scheduled-month-v2"],
    queryFn: async () => {
      const dateFromStr = dateRange.from.toISOString();
      const dateToStr = dateRange.to.toISOString();
      const prevFromStr = startOfDay(subDays(dateRange.from, periodoGiorni.giorni)).toISOString();
      const prevToStr = new Date(startOfDay(dateRange.from).getTime() - 1).toISOString();

      const [currentOrdersRes, prevOrdersRes, costsRes, collectedInPeriod, collectedPrevPeriod] = await Promise.all([
        readAllOrderRows<OrderCostRow>((from, to) => supabase.from("orders")
          .select("id, total_amount")
          .eq("company_id", companyId!)
          .neq("order_type", "interna")
          .is("deleted_at", null)
          .gte("created_at", dateFromStr).lte("created_at", dateToStr)
          .order("id").range(from, to)),
        readAllOrderRows<OrderCostRow>((from, to) => supabase.from("orders")
          .select("id, total_amount")
          .eq("company_id", companyId!)
          .neq("order_type", "interna")
          .is("deleted_at", null)
          .gte("created_at", prevFromStr).lte("created_at", prevToStr)
          .order("id").range(from, to)),
        // 14/11/2026: fuori i costi delle commesse nel cestino (entravano nel debito ma non nella cassa dei 12 mesi).
        Promise.all([leggiCostiDaPagare(), leggiCommesseCestinate()]).then(([costi, cestinate]) => {
          const fuori = new Set(cestinate.map((o) => o.id));
          return costi.filter((c) => !c.order_id || !fuori.has(c.order_id));
        }),
        // Incassato con la regola della scheda commessa (dal database), nel periodo e nel precedente
        leggiIncassato(periodoGiorni.da, periodoGiorni.a),
        leggiIncassato(periodoGiorni.prevDa, periodoGiorni.prevA),
      ]);

      // Margine dalla vista condivisa v_ordine_marginalita, sulle sole commesse
      // del periodo (quelle lette sopra, non cestinate): la vista non filtra il cestino.
      // 14/11/2026: economia_commesse sui soli id (la vista rifaceva tutte le commesse).
      const marginiDi = (orders: OrderCostRow[]): Promise<RigaMargineCommessa[]> =>
        leggiEconomiaCommesse<RigaMargineCommessa>(orders.map(o => o.id));
      const [marginiCorrenti, marginiPrecedenti] = await Promise.all([marginiDi(currentOrdersRes), marginiDi(prevOrdersRes)]);

      // Venduto = contratto più varianti approvate, come il preventivo totale della scheda commessa.
      const calc = (orders: OrderCostRow[], margini: Array<RigaMargineCommessa & { variazioni_approvate?: number | null }>) => ({
        revenue: orders.reduce((s, o) => s + safeNumber(o.total_amount), 0)
          + margini.reduce((s, m) => s + safeNumber(m.variazioni_approvate), 0),
        margin: margineCommesseNelPeriodo(margini),
        copertura: copertura(margini),
      });

      const curr = calc(currentOrdersRes, marginiCorrenti);
      const prev = calc(prevOrdersRes, marginiPrecedenti);

      return {
        revenueThisMonth: curr.revenue,
        revenuePrevMonth: prev.revenue,
        marginThisMonth: curr.margin,
        marginPrevMonth: prev.margin,
        marginOrdersWithCosts: curr.copertura.conCosti,
        marginOrdersWithoutCosts: curr.copertura.senzaCosti,
        costs: costsRes,
        supplierDebt: costsRes.reduce((sum, cost) => sum + registeredCostAmount(cost), 0),
        collectedInPeriod,
        collectedPrevPeriod,
      };
    },
    enabled: !!companyId,
    staleTime: 120_000,
  });

  // Financial history remains included even when a job is archived. Operational counts exclude it.
  const financeData = useMemo<FinanceData>(() => {
    const base = rawFinanceData;
    // Crediti arretrati senza la rata della finanziaria (come «Rate scadute»); nel mese entra.
    const flows = scheduledMonthFlows((paymentsData ?? []).filter(r => !r.finanziamento || (r.expected_date ?? "") >= monthStart), base?.costs ?? []);
    return {
      revenueThisMonth: base?.revenueThisMonth ?? 0,
      revenuePrevMonth: base?.revenuePrevMonth ?? 0,
      marginThisMonth: base?.marginThisMonth ?? 0,
      marginPrevMonth: base?.marginPrevMonth ?? 0,
      marginOrdersWithCosts: base?.marginOrdersWithCosts ?? 0,
      marginOrdersWithoutCosts: base?.marginOrdersWithoutCosts ?? 0,
      cashFlowNet: flows.net,
      thisMonthIncome: flows.incoming,
      thisMonthOutflow: flows.outgoing,
      costsMissingVatCount: (base?.costs ?? []).filter(c => c.vat_rate == null).length,
      collectedUndatedCount: collectionsQuery.data?.undated ?? 0,
      priorReceivables: flows.priorReceivables,
      priorPayables: flows.priorPayables,
      collectedThisMonth: collectionsQuery.data?.amount ?? null,
      collectedInPeriod: base?.collectedInPeriod ?? 0,
      collectedPrevPeriod: base?.collectedPrevPeriod ?? 0,
      pendingRevenue: (paymentsData ?? []).reduce((sum, row) => sum + Math.max(0, safeNumber(row.amount)), 0),
      supplierDebt: base?.supplierDebt ?? 0,
    };
  }, [rawFinanceData, paymentsData, collectionsQuery.data, monthStart]);

  // Company targets/thresholds
  const { data: companyTargets, error: targetsError } = useQuery({
    queryKey: queryKeys.cruscotto.targets(companyId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select("monthly_revenue_target, monthly_orders_target, alert_late_orders_threshold, alert_open_tickets_threshold, alert_margin_min_pct, alert_runway_days_warning")
        .eq("id", companyId!)
        .single();
      if (error) throw error;
      return data as CompanyTargets;
    },
    enabled: !!companyId,
    staleTime: 300_000,
  });

  // I prossimi 7 giorni, dai dati già in pagina (rate, costi da pagare del riquadro finanza,
  // commesse): una finestra sola per tutti, oggi + 6.
  const weeklyAgenda = useMemo<WeeklyAgendaData>(() => {
    const { da: todayStr, a: weekEndStr } = finestraSetteGiorni();
    let incomingPayments = 0;
    let incomingPaymentsCount = 0;
    paymentsData?.forEach((inst) => {
      const amount = safeNumber(inst.amount);
      if (amount > 0 && inst.expected_date && inst.expected_date >= todayStr && inst.expected_date <= weekEndStr) {
        incomingPayments += amount;
        incomingPaymentsCount++;
      }
    });
    const costi = (rawFinanceData?.costs ?? []).filter((c) => !!c.due_date && c.due_date >= todayStr && c.due_date <= weekEndStr);
    return {
      dueCosts: costi.reduce((s, c) => s + registeredCostAmount(c), 0),
      dueCostsCount: costi.length,
      deliveries: upcomingWorkDeliveries(workQuery.data ?? [], todayStr, weekEndStr),
      incomingPayments,
      incomingPaymentsCount,
    };
  }, [rawFinanceData, paymentsData, workQuery.data]);

  // Da pagare ai fornitori nei prossimi 7 giorni e rate scadute (il ripiego dello scaduto).
  // 18/12/2026: qui si leggevano anche lead, appuntamenti e costi pagati del periodo (tre
  // richieste più le commesse archiviate, rifatte a ogni cambio di filtro) che nessun riquadro
  // mostrava. Venduto e incassato sono quelli del riquadro «Numeri del periodo» (una regola sola).
  const oggi = giornoLocale();
  const { data: rawTodayData, isLoading: todayLoading, error: todayError } = useQuery({
    queryKey: [...queryKeys.cruscotto.today(companyId, oggi, oggi), "scadenze-7-giorni-v4"],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { da: nowStr, a: in7Days } = finestraSetteGiorni(oggi); // oggi compreso: 7 giorni

      // Rate e costi non pagati sono letture già fatte dagli altri riquadri: qui nessuna richiesta in più.
      const [overdueRes, costiDaPagare] = await Promise.all([leggiRate(), leggiCostiDaPagare()]);

      // Crediti scaduti verso il cliente: la rata della finanziaria non è un credito scaduto.
      const { quante: overdueCount, importo: overdueAmount } = scadutoRate(overdueRes, nowStr);
      const suppliersDue = costiInScadenza(costiDaPagare, nowStr, in7Days).map(row => ({
        id: row.id, name: row.name, due_date: row.due_date as string, category: row.category ?? undefined, vat_rate: row.vat_rate,
        amount: registeredCostAmount(row),
      }));
      const suppliersDueAmount = suppliersDue.reduce((s, c) => s + safeNumber(c.amount), 0);

      return {
        overdueAmount,
        overdueCount,
        suppliersDueAmount,
        suppliersDue,
      };
    },
  });
  const todayData = useMemo<TodayData | null>(() => rawTodayData ? {
    ...rawTodayData,
    revenueInRange: financeData.revenueThisMonth,
    collectedInRange: financeData.collectedInPeriod ?? 0,
  } : null, [rawTodayData, financeData.revenueThisMonth, financeData.collectedInPeriod]);

  // Cash flow forecast + revenue by period
  const { data: cashFlowForecast, isLoading: forecastLoading, error: forecastError } = useQuery<CashFlowForecastData>({
    queryKey: queryKeys.cruscotto.cashFlowForecast(companyId),
    enabled: !!companyId,
    staleTime: 300_000,
    queryFn: async () => {
      const now = new Date();
      const todayStr = format(now, "yyyy-MM-dd");
      const in30 = format(addDays(now, 30), "yyyy-MM-dd");
      const in60 = format(addDays(now, 60), "yyyy-MM-dd");
      const in90 = format(addDays(now, 90), "yyyy-MM-dd");

      const tutte = await leggiRate();
      const all = tutte.filter((i): i is InstallmentRow & { expected_date: string } =>
        !!i.expected_date && i.expected_date >= todayStr && i.expected_date <= in90);
      // 14/11/2026: il credito senza data non si vedeva da nessuna parte (Demo 2: 5,2M €).
      const senzaData = tutte.filter((i) => !i.expected_date && !i.finanziamento && i.amount > 0);
      const incoming30 = all.filter(i => i.expected_date <= in30).reduce((s, i) => s + i.amount, 0);
      const incoming60 = all.filter(i => i.expected_date <= in60).reduce((s, i) => s + i.amount, 0);
      const incoming90 = all.reduce((s, i) => s + i.amount, 0);

      // istanti in ora italiana: «…-01-01T00:00:00» senza fuso il database lo leggeva in UTC
      const yearStart = new Date(now.getFullYear(), 0, 1).toISOString();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      const quarterStart = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1).toISOString();

      // Venduto dell'anno, del trimestre e del mese: contratto più varianti approvate,
      // come il riquadro «Venduto» (una lettura sola, a pagine).
      const [ordiniAnno, variantiAnno] = await Promise.all([
        readAllOrderRows<{ id: string; total_amount: number | null; created_at: string }>((from, to) => supabase
          .from("orders").select("id, total_amount, created_at").eq("company_id", companyId!).is("deleted_at", null)
          .gte("created_at", yearStart).order("id").range(from, to)),
        readAllOrderRows<{ order_id: string; impatto_economico: number | null }>((from, to) => supabase
          .from("ordini_variazione").select("id, order_id, impatto_economico, order:orders!inner(created_at, deleted_at)")
          .eq("company_id", companyId!).eq("status", "approvato")
          .gte("order.created_at", yearStart).is("order.deleted_at", null)
          .order("id").range(from, to) as unknown as PromiseLike<{ data: { order_id: string; impatto_economico: number | null }[] | null; error: unknown }>),
      ]);
      const variantiPerCommessa = new Map<string, number>();
      for (const v of variantiAnno) variantiPerCommessa.set(v.order_id, (variantiPerCommessa.get(v.order_id) ?? 0) + safeNumber(v.impatto_economico));
      // 08/11/2026: fino a oggi. Una commessa con data di creazione futura (Ke Bei,
      // 19/12) entrava nel venduto del mese.
      const adesso = now.toISOString();
      const venduto = (dal: string) => ordiniAnno
        .filter(o => o.created_at >= dal && o.created_at <= adesso)
        .reduce((s, o) => s + safeNumber(o.total_amount) + (variantiPerCommessa.get(o.id) ?? 0), 0);

      return {
        incoming30,
        incoming60,
        incoming90,
        daPianificare: senzaData.reduce((s, i) => s + i.amount, 0),
        daPianificareRate: senzaData.length,
        ytdRevenue: venduto(yearStart),
        monthRevenue: venduto(monthStart),
        quarterRevenue: venduto(quarterStart),
      };
    },
  });

  const updateFilters = useCallback((partial: Partial<CruscottoFiltersState>) => {
    setFilters((prev: CruscottoFiltersState) => {
      const next = { ...prev, ...partial };
      if (partial.datePreset && partial.datePreset !== "custom") {
        const range = getDateRange(partial.datePreset);
        next.dateFrom = range.from;
        next.dateTo = range.to;
      }
      return next;
    });
  }, []);

  // «Ci sono contatti?» serve solo se, a letture finite e senza errori, l'azienda non ha né
  // commesse né venduto né costi né crediti né incassi: lo stesso controllo della pagina.
  const restoCaricato = !(paymentsLoading || collectionsQuery.isLoading || workQuery.isLoading || opsLoading || financeLoading || todayLoading || forecastLoading);
  const restoVuoto = !!companyId && restoCaricato
    && !((workQuery.data?.length ?? 0) > 0 || financeData.revenueThisMonth > 0)
    && !(financeData.supplierDebt > 0 || financeData.thisMonthOutflow > 0)
    && financeData.pendingRevenue === 0
    && !(financeData.collectedThisMonth ?? 0);
  if (restoVuoto && !serveMarketing) setServeMarketing(true);

  const firstError =
    workQuery.error ||
    collectionsQuery.error ||
    marketingError ||
    paymentsError ||
    opsError ||
    financeError ||
    targetsError ||
    todayError ||
    forecastError ||
    null;

  return {
    marketing: marketingData || null,
    operations: opsData,
    scaduto,
    workOrders: workQuery.data ?? [],
    finance: financeData,
    financeError: financeError || paymentsError || collectionsQuery.error,
    operationsError: workQuery.error || opsError || paymentsError,
    todayError,
    weeklyAgenda,
    companyTargets: companyTargets || null,
    todayData,
    cashFlowForecast: cashFlowForecast ?? null,
    isLoading: paymentsLoading || collectionsQuery.isLoading || workQuery.isLoading || marketingLoading || opsLoading || financeLoading || todayLoading || forecastLoading,
    error: firstError as Error | null,
    filters,
    updateFilters,
  };
}
