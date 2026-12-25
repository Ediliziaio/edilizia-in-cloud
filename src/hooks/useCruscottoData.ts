import { isLateWork, scheduledMonthFlows, registeredCostAmount, upcomingWorkDeliveries } from "@/lib/cruscottoMetrics";
import { useCruscottoWorkOrders } from "@/hooks/useCruscottoWorkOrders";
import { readAllOrderRows } from "@/lib/orders/listScope";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useState, useMemo, useCallback } from "react";
import { subDays, format, differenceInCalendarDays, startOfDay } from "date-fns";
import type { DashboardStats } from "@/hooks/useMarketingDashboard";
import { importoVisibile, safeNumber, sommaVisibile } from "@/lib/numberUtils";
import type { ScadutoPerEta } from "@/lib/finance/incassiScaduti";
import { queryKeys } from "@/lib/queryKeys";
import { usePeriodoCruscotti } from "@/lib/cruscotto/periodoCruscotti";
import { leggiVendutoCommesse, vendutoFra, vendutoPerMese } from "@/lib/cruscotto/vendutoCommesse";
import { fineFinestraGiorni, giornoLocale, scaduto as scadutoComune } from "@/lib/kpi/definizioniComuni";

// Re-export for backward compatibility with existing consumers
export { safeNumber } from "@/lib/numberUtils";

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
 *
 * Una rata senza importo (chi guarda non ha il permesso) si conta, ma il totale manca: `null`, mai zero.
 */
export function scadutoRate(
  rate: ReadonlyArray<{ amount: number | null; expected_date: string | null; finanziamento: boolean }>,
  oggi: string,
): { importo: number | null; quante: number } {
  const delCliente = rate.filter((r) => !r.finanziamento);
  const lette = scadutoComune(delCliente.map((r) => ({ residuo: safeNumber(r.amount), scadenza: r.expected_date })), oggi);
  const senzaImporto = delCliente.filter((r) => r.amount === null && !!r.expected_date && r.expected_date < oggi).length;
  return senzaImporto ? { importo: null, quante: lette.quante + senzaImporto } : lette;
}

/** «Prossimi 7 giorni» del Cruscotto: oggi compreso, quindi oggi + 6. Una definizione sola (`fineFinestraGiorni`). */
export function finestraSetteGiorni(oggi: string = giornoLocale()): { da: string; a: string } {
  return { da: oggi, a: fineFinestraGiorni(oggi, 7) };
}

export function scadutoPerEta(rate: Array<{ amount: number | null; expected_date: string | null; finanziamento: boolean }>, oggi: string): ScadutoPerEta {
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
  /** `null` = chi guarda non può vedere gli importi delle rate. */
  overdueAmount: number | null;
}

export interface FinanceData {
  /** Venduto del periodo e di quello prima, IVA inclusa: la formula della pagina Commesse. */
  revenueThisMonth: number;
  revenuePrevMonth: number;
  /** Quante commesse fanno il venduto del periodo. */
  revenueCount?: number;
  cashFlowNet: number;
  thisMonthIncome: number;
  thisMonthOutflow: number;
  /** `null` = chi guarda non può vedere gli importi delle rate. */
  pendingRevenue: number | null;
  supplierDebt: number;
  /** incassato nel periodo del filtro e nel periodo precedente (stessa durata), IVA inclusa; `null` = non visibile */
  collectedInPeriod?: number | null;
  collectedPrevPeriod?: number | null;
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
  overdueAmount: number | null;
  overdueCount: number;
  suppliersDueAmount: number;
  suppliersDue: Array<{ id: string; name: string; amount: number; due_date: string; category?: string }>;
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
  /** Il residuo; `null` = chi guarda non può vedere gli importi. */
  amount: number | null;
  expected_date: string | null;
  finanziamento: boolean;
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
  type RigaRata = { id: string; order_id: string; amount: number | string | null; expected_date: string | null; finanziamento: boolean };
  const data = await readAllOrderRows<RigaRata>((from, to) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (supabase as any).rpc("cruscotto_rate_da_incassare", { p_company_id: companyId }).order("id").range(from, to));
  return data
    .map((r) => ({ id: r.id, order_id: r.order_id, amount: importoVisibile(r.amount), expected_date: r.expected_date, finanziamento: !!r.finanziamento }));
}

export function useCruscottoData() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();

  // Il periodo è quello scelto in cima, comune alle quattro dashboard (23/12/2026).
  const periodo = usePeriodoCruscotti();
  const dateRange = useMemo(() => ({ from: periodo.da, to: periodo.a }), [periodo.da, periodo.a]);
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
    queryKey: queryKeys.cruscotto.marketing(companyId, dateRange.from.toISOString(), dateRange.to.toISOString(), [], [], null),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_marketing_dashboard_stats", {
        p_company_id: companyId!,
        p_date_from: dateRange.from.toISOString(),
        p_date_to: dateRange.to.toISOString(),
        p_assigned_user_ids: null,
        p_sources: null,
        p_pipeline_id: null,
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
      return importoVisibile(data);
    },
  }), [queryClient, companyId]);

  const workQuery = useCruscottoWorkOrders(companyId);
  const { data: ticketCount = 0, isLoading: opsLoading, error: opsError } = useQuery({
    queryKey: [...queryKeys.cruscotto.operations(companyId, null), "tickets-non-risolti-v3"],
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
  // 23/12/2026: qui si leggeva anche l'incassato del mese, che in pagina stava accanto a quello
  // del periodo scelto e a quello del grafico: tre «Incassato» diversi. Ne resta uno, del periodo.
  const collectionsQuery = useQuery({
    queryKey: ["cruscotto", "rate-senza-data-v1", companyId],
    enabled: !!companyId,
    staleTime: 120_000,
    queryFn: async () => {
      // rate pagate senza data: il cestino non conta (rate_incassi lo esclude).
      // 14/11/2026: una funzione che conta sulle sole rate dell'azienda; la vista
      // delle rate calcolava i diritti su tutte le rate del database (2,5 s).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("cruscotto_rate_pagate_senza_data", { p_company_id: companyId });
      if (error) throw error;
      return { undated: safeNumber(data) };
    },
  });

  // Il venduto (23/12/2026): UNA lettura per il periodo, per quello prima e per i dodici mesi del
  // grafico, con la formula della pagina Commesse (IVA inclusa). Parte da undici mesi fa, o da
  // prima se il periodo scelto è più lontano.
  const inizioPeriodoPrima = useMemo(() => startOfDay(subDays(dateRange.from, periodoGiorni.giorni)), [dateRange.from, periodoGiorni.giorni]);
  const dalVenduto = useMemo(() => {
    const oggiOra = new Date();
    const undiciMesiFa = new Date(oggiOra.getFullYear(), oggiOra.getMonth() - 11, 1);
    return inizioPeriodoPrima < undiciMesiFa ? inizioPeriodoPrima : undiciMesiFa;
  }, [inizioPeriodoPrima]);
  const vendutoQuery = useQuery({
    queryKey: ["cruscotto", "venduto-commesse-v1", companyId, format(dalVenduto, "yyyy-MM-dd")],
    enabled: !!companyId,
    staleTime: STALE_LETTURE_CONDIVISE,
    queryFn: () => leggiVendutoCommesse(companyId!, dalVenduto),
  });
  const vendutoPeriodo = useMemo(() => vendutoFra(vendutoQuery.data ?? [], dateRange.from, dateRange.to), [vendutoQuery.data, dateRange]);
  const vendutoPrima = useMemo(
    () => vendutoFra(vendutoQuery.data ?? [], inizioPeriodoPrima, new Date(startOfDay(dateRange.from).getTime() - 1)),
    [vendutoQuery.data, inizioPeriodoPrima, dateRange.from],
  );
  const vendutoMesi = useMemo(() => (vendutoQuery.data ? vendutoPerMese(vendutoQuery.data, new Date()) : null), [vendutoQuery.data]);
  // Le commesse degli ultimi dodici mesi, gli stessi del grafico: su queste si calcola il margine.
  const commesseAnno = useMemo(() => {
    const adesso = new Date();
    return vendutoFra(vendutoQuery.data ?? [], new Date(adesso.getFullYear(), adesso.getMonth() - 11, 1), adesso).ids;
  }, [vendutoQuery.data]);

  // Merge ops + payments via useMemo (no waterfall)
  const opsData = useMemo<OperationsData>(() => {
    const open = (workQuery.data ?? []).filter(o => o.work_state === "open");
    const base = { totalOrders: workQuery.data?.length ?? 0, completedOrders: (workQuery.data ?? []).filter(o => o.work_state === "completed").length, supportOrders: (workQuery.data ?? []).filter(o => o.work_state === "support").length, activeOrders: open.length, lateOrders: open.filter(o => isLateWork(o)).length, openTickets: ticketCount };
    const rateScadute = scadutoRate(paymentsData ?? [], giornoLocale());
    return { ...base, overduePayments: rateScadute.quante, overdueAmount: rateScadute.importo };
  }, [workQuery.data, ticketCount, paymentsData]);

  // Le stesse rate dello «Scaduto da incassare» in cima, divise per età
  const scaduto = useMemo(() => scadutoPerEta(paymentsData ?? [], format(new Date(), "yyyy-MM-dd")), [paymentsData]);

  // Finance data
  const { data: rawFinanceData, isLoading: financeLoading, error: financeError } = useQuery({
    queryKey: [...queryKeys.cruscotto.finance(companyId, dateRange.from.toISOString(), dateRange.to.toISOString()), "incassato-e-costi-v3"],
    queryFn: async () => {
      const [costsRes, collectedInPeriod, collectedPrevPeriod] = await Promise.all([
        // 14/11/2026: fuori i costi delle commesse nel cestino (entravano nel debito ma non nella cassa dei 12 mesi).
        Promise.all([leggiCostiDaPagare(), leggiCommesseCestinate()]).then(([costi, cestinate]) => {
          const fuori = new Set(cestinate.map((o) => o.id));
          return costi.filter((c) => !c.order_id || !fuori.has(c.order_id));
        }),
        // Incassato con la regola della scheda commessa (dal database), nel periodo e nel precedente
        leggiIncassato(periodoGiorni.da, periodoGiorni.a),
        leggiIncassato(periodoGiorni.prevDa, periodoGiorni.prevA),
      ]);
      return {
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
      revenueThisMonth: vendutoPeriodo.importo,
      revenuePrevMonth: vendutoPrima.importo,
      revenueCount: vendutoPeriodo.quante,
      cashFlowNet: flows.net,
      thisMonthIncome: flows.incoming,
      thisMonthOutflow: flows.outgoing,
      costsMissingVatCount: (base?.costs ?? []).filter(c => c.vat_rate == null).length,
      collectedUndatedCount: collectionsQuery.data?.undated ?? 0,
      priorReceivables: flows.priorReceivables,
      priorPayables: flows.priorPayables,
      collectedInPeriod: base ? base.collectedInPeriod : 0,
      collectedPrevPeriod: base ? base.collectedPrevPeriod : 0,
      pendingRevenue: sommaVisibile((paymentsData ?? []).map((row) => row.amount === null ? null : Math.max(0, row.amount))),
      supplierDebt: base?.supplierDebt ?? 0,
    };
  }, [rawFinanceData, vendutoPeriodo, vendutoPrima, paymentsData, collectionsQuery.data, monthStart]);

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
  // mostrava.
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
  const todayData: TodayData | null = rawTodayData ?? null;

  // «Ci sono contatti?» serve solo se, a letture finite e senza errori, l'azienda non ha né
  // commesse né venduto né costi né crediti né incassi: lo stesso controllo della pagina.
  const restoCaricato = !(paymentsLoading || collectionsQuery.isLoading || workQuery.isLoading || opsLoading || financeLoading || vendutoQuery.isLoading || todayLoading);
  const restoVuoto = !!companyId && restoCaricato
    && !((workQuery.data?.length ?? 0) > 0 || financeData.revenueThisMonth > 0)
    && !(financeData.supplierDebt > 0 || financeData.thisMonthOutflow > 0)
    && financeData.pendingRevenue === 0
    && !(financeData.collectedInPeriod ?? 0);
  if (restoVuoto && !serveMarketing) setServeMarketing(true);

  const firstError =
    workQuery.error ||
    collectionsQuery.error ||
    marketingError ||
    paymentsError ||
    opsError ||
    financeError ||
    vendutoQuery.error ||
    targetsError ||
    todayError ||
    null;

  return {
    marketing: marketingData || null,
    operations: opsData,
    scaduto,
    workOrders: workQuery.data ?? [],
    finance: financeData,
    /** Venduto per mese («2026-12» → importo, IVA inclusa) degli ultimi dodici mesi; null finché non è letto. */
    vendutoMesi,
    commesseAnno,
    /** Le commesse che fanno l'acquisito del periodo, con l'importo già calcolato. */
    acquisitoPeriodo: vendutoPeriodo.righe,
    vendutoError: vendutoQuery.error,
    financeError: financeError || paymentsError || collectionsQuery.error,
    operationsError: workQuery.error || opsError || paymentsError,
    todayError,
    weeklyAgenda,
    companyTargets: companyTargets || null,
    todayData,
    isLoading: paymentsLoading || collectionsQuery.isLoading || workQuery.isLoading || marketingLoading || opsLoading || financeLoading || vendutoQuery.isLoading || todayLoading,
    error: firstError as Error | null,
  };
}
