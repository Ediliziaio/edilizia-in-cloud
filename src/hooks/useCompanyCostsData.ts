import { usePermissions } from "@/hooks/usePermissions";
import { consultazioneNegata, proiezioneStipendi } from "@/lib/authorization/consultazioniAccess";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { useMemo } from "react";
import { leggiCostiAzienda } from "@/lib/finance/leggiCostiAzienda";
import { categorieDelCosto } from "@/lib/costi/partiPerCategoria";
import { profiloHrPrincipale } from "@/lib/personale/profiloHrPrincipale";
import { useQuery } from "@tanstack/react-query";
import { format, isWithinInterval, startOfMonth, endOfMonth, addMonths, addDays, subMonths, startOfYear, endOfYear, parseISO, startOfDay, endOfDay } from "date-fns";
import { it } from "date-fns/locale";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { leggiEconomiaAzienda } from "@/lib/economiaCommesse";
import { useParametriCostoPersonale } from "@/hooks/useParametriCostoPersonale";
import {
  stimaPersonale,
  buildOrderItemCosts,
  buildExternalTeamCosts,
  buildEmployeeCosts,
  buildCommissionCosts,
  buildDynamicCategories,
  buildMonthlyDistribution,
  sortCostsByPriority,
  buildCategoryDistribution,
  computeCostiSenzaScadenza,
  exportCostsToCSV,
  calculateBreakEven,
  EMPLOYEE_PROJECTION_MONTHS,
} from "@/lib/costsUtils";

export type { BreakEvenData } from "@/lib/costsUtils";

export type PeriodFilter = "this_month" | "next_month" | "last_3_months" | "this_year" | "all" | "custom";
export type StatusFilter = "all" | "unpaid" | "paid" | "overdue";
export type StatusTabFilter = "all" | "sostenuti" | "previsti" | "in_ritardo" | "in_scadenza" | "senza_scadenza";

export type { UnifiedCost } from "@/lib/costsUtils";

export interface CostsFilters {
  periodFilter: PeriodFilter;
  statusFilter: StatusFilter;
  searchQuery: string;
  supplierFilter: string;
  categoryFilter: string;
  originFilter: "all" | "manual" | "order";
  customDateRange?: { start: Date; end: Date } | null;
  statusTabFilter?: StatusTabFilter;
  /** Metodo di pagamento («riba», «bonifico»…); «none» = senza metodo. */
  methodFilter?: string;
}

function parseCostDate(value?: string | null): Date | null {
  if (!value || value === "9999-12-31") return null;
  const parsed = parseISO(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function useCompanyCostsData(requestedCompanyId: string | undefined, filters: CostsFilters, selectedYear?: number, dateFrom?: string, dateTo?: string) {
  const permessi = usePermissions();
  const companyId = !permessi.isLoading && !permessi.actionPolicyInvalid && (permessi.isAdmin || permessi.canViewCosts)
    ? requestedCompanyId : undefined;
  // Le proiezioni uniscono fonti distinte. Una revoca deve valere anche sui dati già in cache.
  const personale = !!companyId && proiezioneStipendi(permessi);
  const margini = !!companyId && !consultazioneNegata(permessi, "can_view_margins.2") &&
    !consultazioneNegata(permessi, "can_view_margins.3");
  const riepilogoParziale = !!companyId && (!personale || !margini);
  const { periodFilter, statusFilter, searchQuery, supplierFilter, categoryFilter, originFilter, customDateRange, statusTabFilter = "all", methodFilter = "all" } = filters;
  const yearForStats = selectedYear ?? new Date().getFullYear();

  // Helper to get period date range
  const getPeriodRange = useMemo(() => {
    const now = new Date();
    if (periodFilter === "this_month") return { start: startOfMonth(now), end: endOfMonth(now) };
    if (periodFilter === "next_month") return { start: startOfMonth(addMonths(now, 1)), end: endOfMonth(addMonths(now, 1)) };
    if (periodFilter === "last_3_months") return { start: startOfMonth(subMonths(now, 2)), end: endOfMonth(now) };
    if (periodFilter === "this_year") return { start: startOfYear(now), end: endOfYear(now) };
    if (periodFilter === "custom" && customDateRange) return customDateRange;
    return null;
  }, [periodFilter, customDateRange]);

  // Query costs with supplier join
  const costsQuery = useQuery({
    queryKey: [...queryKeys.costs.list(companyId), dateFrom, dateTo, "complete"],
    queryFn: () => leggiCostiAzienda(companyId!, dateFrom, dateTo),
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const { data: costs = [], isLoading: isLoadingCosts } = costsQuery;

  // Query suppliers for the form
  const suppliersQuery = useQuery({
    queryKey: queryKeys.costs.suppliers(companyId),
    queryFn: async () => {
      const data = await leggiTutteLeRighe((da, a) => supabase
        .from("suppliers")
        .select("id, name, product_category, vat_rate", { count: "exact" })
        .eq("company_id", companyId!)
        .order("name").order("id").range(da, a));
      return data || [];
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const { data: suppliers = [], isLoading: isLoadingSuppliers } = suppliersQuery;

  // Query ALL order items with supplier (for split payments)
  const orderItemsQuery = useQuery({
    queryKey: queryKeys.costs.orderItems(companyId),
    queryFn: async () => {
      const data = await leggiTutteLeRighe((da, a) => supabase
        .from("order_items")
        .select("id, name, quantity, purchase_price, status, payment_method, supplier_id, deposit_amount, deposit_expected_date, deposit_paid, deposit_paid_date, balance_amount, balance_paid, balance_paid_date, balance_expected_date, is_paid, paid_date, supplier:suppliers(name, vat_rate), order:orders!inner(id, order_code, company_id)", { count: "exact" })
        .not("supplier_id", "is", null)
        .is("stock_item_id", null)
        .eq("order.company_id", companyId!)
        .is("order.deleted_at", null)
        .order("id").range(da, a));
      // Il materiale comprato con un ordine al fornitore ha già il suo costo (quello dell'ODA):
      // la riga della commessa non si conta una seconda volta.
      const righe = (data || []) as any[];
      const coperte = new Set<string>();
      const ids = righe.map((r) => r.id as string);
      for (let i = 0; i < ids.length; i += 100) {
        const { data: poi, error: poiError } = await supabase
          .from("purchase_order_items")
          .select("order_item_id")
          .in("order_item_id", ids.slice(i, i + 100));
        if (poiError) throw poiError;
        for (const r of poi ?? []) if (r.order_item_id) coperte.add(r.order_item_id);
      }
      return righe.filter((r) => !coperte.has(r.id));
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const { data: orderItemCosts = [], isLoading: isLoadingOrderItems } = orderItemsQuery;

  // Query external teams from orders
  const externalTeamsQuery = useQuery({
    queryKey: queryKeys.costs.externalTeams(companyId),
    queryFn: async () => {
      const data = await leggiTutteLeRighe((da, a) => supabase
        .from("order_external_teams")
        .select("id, total_cost, vat_rate, payment_date, is_paid, paid_date, external_team:external_teams(name), order:orders!inner(id, order_code, company_id)", { count: "exact" })
        .eq("order.company_id", companyId!)
        .is("order.deleted_at", null)
        .order("id").range(da, a));
      // La squadra che ha già il suo costo in elenco (collegato alla squadra) non si conta due volte.
      const collegati = await leggiTutteLeRighe((da, a) => supabase
        .from("company_costs")
        .select("order_external_team_id", { count: "exact" })
        .eq("company_id", companyId!)
        .not("order_external_team_id", "is", null)
        .is("annullato_il", null)
        .order("id").range(da, a));
      const conCosto = new Set(((collegati ?? []) as Array<{ order_external_team_id: string }>).map((c) => c.order_external_team_id));
      return ((data || []) as any[]).filter((t) => !conCosto.has(t.id));
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const { data: externalTeamCosts = [], isLoading: isLoadingExternalTeams } = externalTeamsQuery;

  // Query all active employees for monthly salary costs
  const { canViewEmployees } = usePermissions();
  const employeesQuery = useQuery({
    queryKey: queryKeys.costs.employees(companyId),
    queryFn: async () => {
      // Le date VERE di assunzione/cessazione vivono nell'anagrafica HR
      // (hr_profili): quando compilate, la proiezione stipendi parte e si
      // ferma lì invece che su created_at (= onboarding piattaforma).
      const { data, error } = await (supabase as any)
        .from("employees")
        .select("id, first_name, last_name, gross_salary, is_active, created_at, inps_rate, role_type, qualifica, area, profilo_costo, data_assunzione, hr_profili(data_assunzione, data_cessazione, attivo, updated_at)")
        .eq("company_id", companyId!)
        .eq("is_active", true)
        .order("last_name");
      if (error) throw error;
      return (data || []).map((e: any) => ({
        ...e,
        hire_date: e.data_assunzione ?? profiloHrPrincipale(e.hr_profili)?.data_assunzione ?? null,
        termination_date: profiloHrPrincipale(e.hr_profili)?.data_cessazione ?? null,
      }));
    },
    enabled: personale && canViewEmployees,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const activeEmployees = useMemo(() => personale ? employeesQuery.data ?? [] : [], [personale, employeesQuery.data]);
  const isLoadingEmployees = personale && employeesQuery.isLoading;


  // Query commissions from orders
  const commissionsQuery = useQuery({
    queryKey: queryKeys.costs.commissions(companyId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_salespeople")
        .select("id, commission_amount, deduction_amount, is_paid, paid_date, payment_expected_date, salesperson:salespeople!inner(first_name, last_name, company_id), order:orders!inner(id, order_code, company_id, deleted_at)")
        .eq("salesperson.company_id", companyId!)
        // 14/11/2026: fuori le commesse nel cestino, come nel Previsionale
        .is("order.deleted_at", null);
      if (error) throw error;
      return (data || []) as any[];
    },
    enabled: margini,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const commissionCosts = margini ? commissionsQuery.data ?? [] : [];

  // Query orders for linking
  // Margine e valore medio VERI dalle commesse degli ultimi 12 mesi (stessi
  // numeri di scheda commessa e CdG). Attenzione ai nomi delle colonne: il
  // ricavo è preventivo_totale (contratto + variazioni approvate) e
  // "consuntivo" è la SOMMA DEI COSTI, non il fatturato. Contano solo le
  // commesse con entrambe le facce (>0); senza, si torna alle ipotesi
  // 30% / 15.000 €, ma dichiarandolo.
  const margineRealeQuery = useQuery({
    queryKey: ["break-even-margini", companyId],
    queryFn: async (): Promise<{ marginePerc: number; commessaMedia: number } | null> => {
      const cutoff = new Date();
      cutoff.setFullYear(cutoff.getFullYear() - 1);
      const commesse = await leggiEconomiaAzienda<{ preventivo_totale: number | null; consuntivo: number | null }>(
        companyId!, { dal: cutoff, colonne: "preventivo_totale, consuntivo" },
      );
      const rows = commesse.filter((r) => Number(r.preventivo_totale) > 0 && Number(r.consuntivo) > 0);
      if (rows.length === 0) return null;
      const ricavi = rows.reduce((s, r) => s + (Number(r.preventivo_totale) || 0), 0);
      const costi = rows.reduce((s, r) => s + (Number(r.consuntivo) || 0), 0);
      if (ricavi <= 0) return null;
      return {
        marginePerc: Math.round(((ricavi - costi) / ricavi) * 1000) / 10,
        commessaMedia: Math.round(ricavi / rows.length),
      };
    },
    enabled: margini && personale,
    staleTime: 5 * 60 * 1000,
  });
  // undefined = non ancora letto, o lettura non riuscita; null = letto, e nessuna commessa ha un consuntivo.
  const margineReale = margini && personale ? margineRealeQuery.data : null;

  // Rate mensili dei finanziamenti attivi (cg_loans): servono al "secondo
  // pareggio" del manuale (cap. 31) — il break-even che copre anche la banca.
  const rateFinanziamentiQuery = useQuery({
    queryKey: ["cg-loans-rate-mensili", companyId],
    queryFn: async (): Promise<number> => {
      const { data, error } = await (supabase as any)
        .from("cg_loans")
        .select("rata_mensile")
        .eq("company_id", companyId!)
        .eq("is_active", true);
      if (error) throw error;
      return ((data ?? []) as { rata_mensile: number | null }[])
        .reduce((s, r) => s + (Number(r.rata_mensile) || 0), 0);
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
  });

  // Capitale circolante a regime (cap. 26): (uscite mensili - acconti
  // mensili) x mesi di ciclo. Acconti medi e ciclo di cassa REALE dalle
  // rate incassate degli ultimi 12 mesi (primo acconto -> ultimo saldo).
  const circolanteQuery = useQuery({
    queryKey: ["capitale-circolante-base", companyId],
    queryFn: async () => {
      const cutoff = new Date();
      cutoff.setFullYear(cutoff.getFullYear() - 1);
      const data = await leggiTutteLeRighe((da, a) => (supabase as any)
        .from("order_installments")
        .select("order_id, type, amount, paid_date, is_paid, orders!inner(company_id)", { count: "exact" })
        .eq("orders.company_id", companyId!)
        .eq("is_paid", true)
        .not("paid_date", "is", null)
        .gte("paid_date", cutoff.toISOString().slice(0, 10))
        .order("id").range(da, a));
      type Rata = { order_id: string; type: string; amount: number | string | null; paid_date: string };
      const rate = (data ?? []) as Rata[];
      // Acconti incassati al mese (media sui mesi con almeno un incasso)
      const acconti = rate.filter((r) => r.type === "deposit");
      const mesiConAcconti = new Set(acconti.map((r) => r.paid_date.slice(0, 7)));
      const accontiMese = mesiConAcconti.size > 0
        ? acconti.reduce((s, r) => s + (Number(r.amount) || 0), 0) / mesiConAcconti.size
        : 0;
      // Ciclo di cassa: primo acconto -> ultimo saldo, per commessa
      const perOrdine = new Map<string, { primo: number; ultimo: number; haSaldo: boolean }>();
      rate.forEach((r) => {
        const t = new Date(r.paid_date).getTime();
        const cur = perOrdine.get(r.order_id) ?? { primo: t, ultimo: t, haSaldo: false };
        cur.primo = Math.min(cur.primo, t);
        cur.ultimo = Math.max(cur.ultimo, t);
        if (r.type === "balance") cur.haSaldo = true;
        perOrdine.set(r.order_id, cur);
      });
      const cicli = [...perOrdine.values()]
        .filter((v) => v.haSaldo && v.ultimo > v.primo)
        .map((v) => (v.ultimo - v.primo) / 86400000 / 30.44);
      if (cicli.length < 3 || accontiMese <= 0) return null;
      return {
        accontiMese,
        mesiCiclo: Math.round((cicli.reduce((s, c) => s + c, 0) / cicli.length) * 10) / 10,
        commesse: cicli.length,
      };
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
  });

  const ordersQuery = useQuery({
    queryKey: queryKeys.costs.ordersForCosts(companyId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("id, order_code, description")
        .eq("company_id", companyId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const { data: orders = [], isLoading: isLoadingOrders } = ordersQuery;

  // Transform raw data into unified cost format using extracted utilities
  const orderItemsAsVariableCosts = useMemo(() => buildOrderItemCosts(orderItemCosts), [orderItemCosts]);
  const externalTeamAsVariableCosts = useMemo(() => buildExternalTeamCosts(externalTeamCosts), [externalTeamCosts]);
  const { data: parametriCosto } = useParametriCostoPersonale(personale);
  const employeeAsFixedCosts = useMemo(() => buildEmployeeCosts(activeEmployees, 0, parametriCosto), [activeEmployees, parametriCosto]);
  // Stipendi PROIETTATI anche nel futuro (+12 mesi): alimentano le viste di
  // pianificazione (Panoramica, Situazione anno, distribuzione, semaforo cassa).
  // Le liste operative della tab Spese restano sul set storico per non
  // riempirsi di centinaia di righe stipendio future.
  const employeeAsFixedCostsProjected = useMemo(
    () => buildEmployeeCosts(activeEmployees, EMPLOYEE_PROJECTION_MONTHS, parametriCosto),
    [activeEmployees, parametriCosto],
  );
  const commissionAsVariableCosts = useMemo(() => buildCommissionCosts(commissionCosts), [commissionCosts]);

  // All order-derived costs combined
  const allOrderDerivedCosts = useMemo(() => [
    ...orderItemsAsVariableCosts,
    ...externalTeamAsVariableCosts,
    ...employeeAsFixedCosts,
    ...commissionAsVariableCosts,
  ], [orderItemsAsVariableCosts, externalTeamAsVariableCosts, employeeAsFixedCosts, commissionAsVariableCosts]);

  // Variante di pianificazione: identica ma con gli stipendi proiettati.
  const allOrderDerivedCostsProjected = useMemo(() => [
    ...orderItemsAsVariableCosts,
    ...externalTeamAsVariableCosts,
    ...employeeAsFixedCostsProjected,
    ...commissionAsVariableCosts,
  ], [orderItemsAsVariableCosts, externalTeamAsVariableCosts, employeeAsFixedCostsProjected, commissionAsVariableCosts]);

  // Filtering logic for manual costs
  const filteredCosts = useMemo(() => {
    if (originFilter === "order") return [];
    const now = new Date();
    const todayStart = startOfDay(now);
    let filtered = costs as any[];

    if (getPeriodRange) {
      const { start, end } = getPeriodRange;
      filtered = filtered.filter((c: any) => {
        if (!c.due_date) return false;
        const dueDate = parseCostDate(c.due_date);
        return !!dueDate && isWithinInterval(dueDate, { start, end });
      });
    }

    // Un costo annullato (16/11/2026) non è da pagare né scaduto: resta solo in «tutti».
    if (statusFilter === "paid") filtered = filtered.filter((c: any) => c.is_paid && !c.annullato_il);
    else if (statusFilter === "unpaid") filtered = filtered.filter((c: any) => !c.is_paid && !c.annullato_il && (!c.due_date || c.due_date === "9999-12-31" || parseCostDate(c.due_date)! >= todayStart));
    else if (statusFilter === "overdue") filtered = filtered.filter((c: any) => {
      const dueDate = parseCostDate(c.due_date);
      return !c.is_paid && !c.annullato_il && !!dueDate && dueDate < todayStart;
    });

    if (supplierFilter !== "all") {
      if (supplierFilter === "none") filtered = filtered.filter((c: any) => !c.supplier_id);
      else filtered = filtered.filter((c: any) => c.supplier_id === supplierFilter);
    }

    if (categoryFilter !== "all") {
      if (categoryFilter === "none") filtered = filtered.filter((c: any) => !c.category);
      // Una fattura divisa per categoria si trova anche per una sua parte.
      else filtered = filtered.filter((c: any) => c.category === categoryFilter || categorieDelCosto(c).includes(categoryFilter));
    }

    if (methodFilter !== "all") {
      if (methodFilter === "none") filtered = filtered.filter((c: any) => !c.payment_method);
      else filtered = filtered.filter((c: any) => c.payment_method === methodFilter);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter((c: any) =>
        (c.name || "").toLowerCase().includes(q) ||
        (c.supplier?.name || "").toLowerCase().includes(q) ||
        (c.category || "").toLowerCase().includes(q) ||
        (c.notes || "").toLowerCase().includes(q) ||
        (c.order?.order_code || "").toLowerCase().includes(q)
      );
    }

    return filtered;
  }, [costs, getPeriodRange, statusFilter, searchQuery, supplierFilter, categoryFilter, originFilter, methodFilter]);

  // Filtering logic for order-derived costs
  const filteredOrderItemCosts = useMemo(() => {
    if (originFilter === "manual") return [];
    const now = new Date();
    const todayStart = startOfDay(now);
    let filtered = allOrderDerivedCosts;
    if (getPeriodRange) {
      const { start, end } = getPeriodRange;
      filtered = filtered.filter(c => {
        if (!c.due_date) return false;
        const dueDate = parseCostDate(c.due_date);
        return !!dueDate && isWithinInterval(dueDate, { start, end });
      });
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter((c) =>
        (c.name || "").toLowerCase().includes(q) ||
        (c.supplierName || "").toLowerCase().includes(q) ||
        (c.category || "").toLowerCase().includes(q) ||
        (c.notes || "").toLowerCase().includes(q) ||
        (c.order?.order_code || "").toLowerCase().includes(q)
      );
    }
    if (statusFilter !== "all") filtered = filtered.filter(c => !stimaPersonale(c));
    if (statusFilter === "paid") filtered = filtered.filter((c) => c.is_paid);
    else if (statusFilter === "unpaid") filtered = filtered.filter((c) => !c.is_paid && (!c.due_date || c.due_date === "9999-12-31" || parseCostDate(c.due_date)! >= todayStart));
    else if (statusFilter === "overdue") filtered = filtered.filter((c) => {
      const dueDate = parseCostDate(c.due_date);
      return !c.is_paid && !!dueDate && dueDate < todayStart;
    });
    if (supplierFilter !== "all") {
      if (supplierFilter === "none") filtered = filtered.filter((c) => !c.supplier_id && !c.supplierName);
      else filtered = filtered.filter((c) => c.supplier_id === supplierFilter);
    }
    if (categoryFilter !== "all") {
      if (categoryFilter === "none") filtered = filtered.filter((c) => !c.category);
      else filtered = filtered.filter((c) => c.category === categoryFilter || categorieDelCosto(c).includes(categoryFilter));
    }
    // I costi che vengono dalle commesse non hanno un metodo di pagamento:
    // con un metodo scelto escono, con «senza metodo» restano.
    if (methodFilter !== "all") {
      filtered = methodFilter === "none" ? filtered : [];
    }
    return filtered;
  }, [allOrderDerivedCosts, getPeriodRange, searchQuery, statusFilter, supplierFilter, categoryFilter, originFilter, methodFilter]);

  // Fatturato del mese corrente (fatture emesse, cestinate escluse): serve al
  // break-even, che prima riceveva un fatturato hard-coded a 0 e mostrava
  // "Sotto break-even · 0% coperto" a vita, per qualunque azienda.
  const monthRevenueQuery = useQuery({
    queryKey: [...queryKeys.costs.list(companyId), "fatturato-mese"],
    queryFn: async () => {
      // 14/11/2026: stessa regola del Cruscotto (cruscotto_indicatori). Prima entravano
      // bozze e proforma, con l'IVA, contro costi fissi senza IVA: su Demo 2 359.059 €
      // invece di circa 21.000 €, e il pareggio sembrava coperto al 65%.
      const now = new Date();
      const da = format(startOfMonth(now), "yyyy-MM-dd");
      const a = format(endOfMonth(now), "yyyy-MM-dd");
      const [app, importate] = await Promise.all([
        (supabase as any).from("documenti_fiscali")
          .select("tipo, stato, data_emissione, totale_documento, imponibile_totale, subtotale, iva_totale")
          .eq("company_id", companyId!).is("deleted_at", null)
          .in("tipo", ["fattura", "fattura_pa", "nota_credito"])
          .gte("data_emissione", da).lte("data_emissione", a),
        (supabase as any).from("invoices")
          .select("document_type, status, issue_date, total, subtotal")
          .eq("company_id", companyId!).is("deleted_at", null)
          .gte("issue_date", da).lte("issue_date", a),
      ]);
      if (app.error) throw app.error;
      if (importate.error) throw importate.error;
      const valide = ((app.data || []) as any[]).filter((d) => !["bozza", "annullata", "rifiutata"].includes(d.stato ?? ""));
      let totale = 0;
      for (const d of valide) {
        const imponibile = Number(d.imponibile_totale ?? d.subtotale ?? (Number(d.totale_documento || 0) - Number(d.iva_totale || 0))) || 0;
        totale += d.tipo === "nota_credito" ? -imponibile : imponibile;
      }
      for (const i of (importate.data || []) as any[]) {
        if (["draft", "bozza", "cancelled"].includes(i.status ?? "")) continue;
        if (!["invoice", "credit_note"].includes(i.document_type ?? "invoice")) continue;
        // la stessa fattura emessa dall'app e importata: si conta una volta
        if (valide.some((d) => d.data_emissione === i.issue_date && Math.abs(Number(d.totale_documento || 0) - Number(i.total || 0)) < 0.01)) continue;
        const imponibile = Number(i.subtotal ?? i.total) || 0;
        totale += i.document_type === "credit_note" ? -imponibile : imponibile;
      }
      return totale;
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const monthlyRevenue = monthRevenueQuery.data ?? 0;

  // Query cost categories from dedicated table
  const categoriesQuery = useQuery({
    queryKey: queryKeys.costs.categories(companyId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cost_categories")
        .select("name")
        .eq("company_id", companyId!)
        .order("name");
      if (error) throw error;
      return (data || []).map((c: any) => c.name as string);
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const { data: dbCategories = [] } = categoriesQuery;

  const dynamicCategories = useMemo(() => buildDynamicCategories(dbCategories, costs as any[], suppliers as any[], allOrderDerivedCosts), [dbCategories, costs, suppliers, allOrderDerivedCosts]);

  // Distribuzione mensile (-5…+6): usa gli stipendi proiettati, altrimenti i
  // 6 mesi futuri del grafico "Previsto" erano vuoti di personale.
  const monthlyDistribution = useMemo(() => buildMonthlyDistribution(costs.filter(c=>!c.annullato_il), allOrderDerivedCostsProjected), [costs, allOrderDerivedCostsProjected]);

  // Cost name counts for group delete
  const costNameCounts = useMemo(() => {
    const map = new Map<string, number>();
    costs.forEach((c: any) => map.set(c.name, (map.get(c.name) || 0) + 1));
    return map;
  }, [costs]);

  // VAT calculations for stats
  const vatStats = useMemo(() => {
    let vatTotale = 0;
    let vatUnpaid = 0;
    let supplierUnpaid = 0;
    const allUnified = [...filteredCosts, ...filteredOrderItemCosts];
    allUnified.forEach((c: any) => {
      if(c.annullato_il)return;
      // Stesso fallback del footer tabella (aliquota del fornitore quando il
      // costo non la dichiara), con `??`: 0 esplicito = esente, non "manca".
      const rate = Number(c.vat_rate ?? c.supplier?.vat_rate ?? 0) || 0;
      const vatAmount = Number(c.amount) * (rate / 100);
      vatTotale += vatAmount;
      if (!c.is_paid) {
        vatUnpaid += vatAmount;
        if (c.supplier_id || c.supplierName || c.category === "Fornitori") {
          supplierUnpaid += Number(c.amount);
        }
      }
    });
    return { vatDebit: vatTotale, vatUnpaid, supplierUnpaid };
  }, [filteredCosts, filteredOrderItemCosts]);

  // Computed sorted/filtered lists
  const manualFixedCosts = filteredCosts.filter((c: any) => c.cost_type === "fixed");
  const manualVariableCosts = filteredCosts.filter((c: any) => c.cost_type === "variable");
  const orderDerivedFixed = filteredOrderItemCosts.filter((c) => c.cost_type === "fixed");
  const orderDerivedVariable = filteredOrderItemCosts.filter((c) => c.cost_type === "variable");
  // Stesso ordinamento della vista "Tutti": scaduti prima, poi in scadenza,
  // poi previsti, e il pagato in fondo — senza, le viste Fissi/Variabili
  // aprivano con lo storico 2024 gia' pagato in cima.
  const fixedCosts = sortCostsByPriority([...manualFixedCosts, ...orderDerivedFixed]);
  const variableCostsWithOrders = sortCostsByPriority([...manualVariableCosts, ...orderDerivedVariable]);

  const allCostsSorted = useMemo(() => sortCostsByPriority([...filteredCosts, ...filteredOrderItemCosts]), [filteredCosts, filteredOrderItemCosts]);

  // All costs unfiltered (Panoramica, budget, regia — not affected by active
  // filters). Include gli stipendi proiettati: è il dataset di PIANIFICAZIONE.
  const allCostsUnfiltered = useMemo(() =>
    sortCostsByPriority([...costs.filter(c=>!c.annullato_il), ...allOrderDerivedCostsProjected]),
    [costs, allOrderDerivedCostsProjected]
  );

  // Serie mensile per il grafico andamento (12 mesi): base STABILE che non
  // segue il filtro periodo — query leggera su tutte le company_costs + i
  // derivati (stipendi, ordini, provvigioni) che non sono filtrati per data.
  const costsAllQuery = useQuery({
    queryKey: ["costs-andamento-base", companyId],
    queryFn: async () => {
      const mese=startOfMonth(new Date());
      return leggiTutteLeRighe((da,a)=>supabase.from("company_costs")
        .select("due_date, amount, cost_type, is_paid",{count:"exact"})
        .eq("company_id",companyId!).is("annullato_il",null)
        .gte("due_date",format(subMonths(mese,11),"yyyy-MM-dd"))
        .lt("due_date",format(addMonths(mese,1),"yyyy-MM-dd"))
        .order("id").range(da,a));
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
  });
  const andamentoMensile = useMemo(() => {
    const fine = startOfMonth(new Date());
    type MeseAndamento = {
      ym: string; label: string;
      fixed: number; fixedPagato: number; fixedN: number;
      variable: number; variablePagato: number; variableN: number;
    };
    const mesi: MeseAndamento[] = [];
    for (let k = 11; k >= 0; k -= 1) {
      const d = subMonths(fine, k);
      mesi.push({
        ym: format(d, "yyyy-MM"), label: format(d, "MMM ''yy", { locale: it }),
        fixed: 0, fixedPagato: 0, fixedN: 0, variable: 0, variablePagato: 0, variableN: 0,
      });
    }
    const byYm = new Map(mesi.map((m) => [m.ym, m]));
    type RigaCosto = { id?: string; due_date?: string | null; amount?: number | string | null; cost_type?: string; is_paid?: boolean | null };
    const somma = (rows: RigaCosto[]) => {
      rows.forEach((r) => {
        if (!r.due_date) return;
        const slot = byYm.get(String(r.due_date).slice(0, 7));
        if (!slot) return;
        const importo = Number(r.amount) || 0;
        if (r.cost_type === "fixed") {
          slot.fixed += importo;
          slot.fixedN += 1;
          if (r.is_paid && !stimaPersonale(r)) slot.fixedPagato += importo;
        } else {
          slot.variable += importo;
          slot.variableN += 1;
          if (r.is_paid) slot.variablePagato += importo;
        }
      });
    };
    somma((costsAllQuery.data || []) as RigaCosto[]);
    somma(allOrderDerivedCosts as RigaCosto[]);
    return mesi;
  }, [costsAllQuery.data, allOrderDerivedCosts]);

  // Costi che nessun totale di periodo può contenere (scadenza assente):
  // vengono dichiarati in Panoramica e Pianificazione invece di sparire.
  const senzaScadenzaStats = useMemo(
    () => computeCostiSenzaScadenza(allCostsUnfiltered as any[]),
    [allCostsUnfiltered],
  );

  // Status tab pre-filtered lists
  const statusTabLists = useMemo(() => {
    const now = new Date();
    const todayStart = startOfDay(now);
    const soonEnd = endOfDay(addDays(now, 7));
    const all = allCostsSorted.filter(c=>!c.annullato_il && !stimaPersonale(c));

    const sostenuti = all.filter(c => c.is_paid);
    const previsti = all.filter(c => {
      const dueDate = parseCostDate(c.due_date);
      return !c.is_paid && !!dueDate && dueDate >= todayStart;
    });
    const inRitardo = all.filter(c => {
      const dueDate = parseCostDate(c.due_date);
      return !c.is_paid && !!dueDate && dueDate < todayStart;
    });
    const inScadenza = all.filter(c => {
      if (c.is_paid || !c.due_date) return false;
      const d = parseCostDate(c.due_date);
      return !!d && d >= todayStart && d <= soonEnd;
    });
    const senzaScadenza = all.filter(c => !c.is_paid && (!c.due_date || c.due_date === "9999-12-31"));

    return { sostenuti, previsti, inRitardo, inScadenza, senzaScadenza };
  }, [allCostsSorted]);

  // Apply status tab filter
  const statusTabFilteredCosts = useMemo(() => {
    switch (statusTabFilter) {
      case "sostenuti": return statusTabLists.sostenuti;
      case "previsti": return statusTabLists.previsti;
      case "in_ritardo": return statusTabLists.inRitardo;
      case "in_scadenza": return statusTabLists.inScadenza;
      case "senza_scadenza": return statusTabLists.senzaScadenza;
      default: return allCostsSorted;
    }
  }, [statusTabFilter, statusTabLists, allCostsSorted]);

  // Stats — reactive to active filters
  const stats = useMemo(() => {
    const now = new Date();
    const todayStart = startOfDay(now);
    const soonEnd = endOfDay(addDays(now, 7));
    const allFiltered = [...filteredCosts, ...filteredOrderItemCosts].filter(c=>!c.annullato_il && !stimaPersonale(c));

    const unpaid = allFiltered.filter((c: any) => !c.is_paid);
    const paid = allFiltered.filter((c: any) => c.is_paid);
    const overdue = unpaid.filter((c: any) => {
      const dueDate = parseCostDate(c.due_date);
      return !!dueDate && dueDate < todayStart;
    });
    const expiringSoon = unpaid.filter((c: any) => {
      if (!c.due_date) return false;
      const d = parseCostDate(c.due_date);
      return !!d && d >= todayStart && d <= soonEnd;
    });
    const previstiList = allFiltered.filter((c: any) => {
      const dueDate = parseCostDate(c.due_date);
      return !c.is_paid && !!dueDate && dueDate >= todayStart;
    });

    const totalUnpaid = unpaid.reduce((s: number, c: any) => s + Number(c.amount), 0);
    const totalPaid = paid.reduce((s: number, c: any) => s + Number(c.amount), 0);
    const totalOverdue = overdue.reduce((s: number, c: any) => s + Number(c.amount), 0);
    const totalExpiringSoon = expiringSoon.reduce((s: number, c: any) => s + Number(c.amount), 0);
    const totalPrevisti = previstiList.reduce((s: number, c: any) => s + Number(c.amount), 0);

    // Scostamento: previsto vs sostenuto (positivo = risparmio)

    return {
      totalUnpaidThisMonth: totalUnpaid,
      totalPaidThisMonth: totalPaid,
      totalOverdue,
      unpaidCount: unpaid.length,
      paidCount: paid.length,
      overdueCount: overdue.length,
      expiringSoonCount: expiringSoon.length,
      totalExpiringSoon,
      totalPeriod: totalUnpaid + totalPaid,
      totalCount: allFiltered.length,
      totalPrevisti,
      previstiCount: previstiList.length,
      scostamento: totalPrevisti - totalPaid,
    };
  }, [filteredCosts, filteredOrderItemCosts]);

  // Yearly stats — TUTTE le card "Situazione anno" leggono da qui, sullo
  // stesso universo (costi con scadenza nell'anno, stipendi proiettati
  // inclusi). Prima le card sotto ("Sostenuti", "Previsti"…) sommavano lo
  // storico COMPLETO: il pagato superava il "Totale Anno" nella stessa schermata.
  const yearlyStats = useMemo(() => {
    const yearStart = startOfYear(new Date(yearForStats, 0, 1));
    const yearEnd = endOfYear(new Date(yearForStats, 0, 1));
    const now = new Date();
    const todayStart = startOfDay(now);
    const soonEnd = endOfDay(addDays(now, 7));
    const allRaw = [...(costs as any[]), ...allOrderDerivedCostsProjected];
    const yearCosts = allRaw.filter((c: any) => {
      if(c.annullato_il)return false;
      if (!c.due_date) return false;
      const d = parseCostDate(c.due_date);
      if (!d) return false;
      return d >= yearStart && d <= yearEnd;
    });
    const total = yearCosts.reduce((s: number, c: any) => s + Number(c.amount), 0);
    const contabilizzabili = yearCosts.filter(c => !stimaPersonale(c));
    const paidItems = contabilizzabili.filter((c: any) => c.is_paid);
    const unpaidItems = contabilizzabili.filter((c: any) => !c.is_paid);
    const overdueItems = unpaidItems.filter((c: any) => {
      const dueDate = parseCostDate(c.due_date);
      return !!dueDate && dueDate < todayStart;
    });
    const previstiItems = unpaidItems.filter((c: any) => {
      const dueDate = parseCostDate(c.due_date);
      return !!dueDate && dueDate >= todayStart;
    });
    const expiringItems = previstiItems.filter((c: any) => {
      const dueDate = parseCostDate(c.due_date);
      return !!dueDate && dueDate <= soonEnd;
    });
    const totalPaid = paidItems.reduce((s: number, c: any) => s + Number(c.amount), 0);
    const totalUnpaid = unpaidItems.reduce((s: number, c: any) => s + Number(c.amount), 0);
    const totalOverdue = overdueItems.reduce((s: number, c: any) => s + Number(c.amount), 0);
    const totalPrevisti = previstiItems.reduce((s: number, c: any) => s + Number(c.amount), 0);
    const totalExpiringSoon = expiringItems.reduce((s: number, c: any) => s + Number(c.amount), 0);
    // IVA detraibile dell'anno, stessa regola della tabella (fallback fornitore).
    let vatYear = 0;
    let vatYearUnpaid = 0;
    yearCosts.forEach((c: any) => {
      const rate = Number(c.vat_rate ?? c.supplier?.vat_rate ?? 0) || 0;
      const vatAmount = Number(c.amount) * (rate / 100);
      vatYear += vatAmount;
      if (!c.is_paid) vatYearUnpaid += vatAmount;
    });
    const personaleStimato = yearCosts.filter(stimaPersonale).reduce((sum,c)=>sum+Number(c.amount),0);
    const pctPaid = totalPaid + totalUnpaid > 0 ? Math.round((totalPaid / (totalPaid + totalUnpaid)) * 100) : 0;
    return {
      total, totalPaid, totalUnpaid, totalOverdue, pctPaid, personaleStimato, count: yearCosts.length,
      paidCount: paidItems.length,
      totalPrevisti, previstiCount: previstiItems.length,
      overdueCount: overdueItems.length,
      totalExpiringSoon, expiringSoonCount: expiringItems.length,
      vatYear, vatYearUnpaid,
    };
  }, [costs, allOrderDerivedCostsProjected, yearForStats]);

  // CSV export — delegate to shared utility to avoid duplication
  const exportCostsCSV = () => exportCostsToCSV(filteredCosts, filteredOrderItemCosts);

  // Category distribution for PieChart
  const categoryDistribution = useMemo(() => buildCategoryDistribution(allCostsSorted.filter(c=>!c.annullato_il)), [allCostsSorted]);

  // Available years from costs data
  const availableYears = useMemo(() => {
    const yearsSet = new Set<number>();
    (costs || []).forEach((c: any) => {
      const dueDate = parseCostDate(c.due_date);
      if (!dueDate) return;
      const y = dueDate.getFullYear();
      if (!isNaN(y)) yearsSet.add(y);
    });
    const now = new Date().getFullYear();
    yearsSet.add(now);
    yearsSet.add(now - 1);
    return Array.from(yearsSet).sort((a, b) => b - a);
  }, [costs]);

  // Fixed costs % trend (last 12 months)
  const fixedCostsTrend = useMemo(() => {
    const now = new Date();
    const monthsArr: { key: string; label: string }[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = subMonths(now, i);
      monthsArr.push({
        key: format(startOfMonth(d), "yyyy-MM"),
        label: format(d, "MMM yy", { locale: it }),
      });
    }
    return monthsArr.map(({ key, label }) => {
      let fixed = 0;
      let variable = 0;
      (allCostsSorted || []).forEach((c: any) => {
        if(c.annullato_il)return;
        const dueDate = parseCostDate(c.due_date);
        if (!dueDate) return;
        const cKey = format(dueDate, "yyyy-MM");
        if (cKey !== key) return;
        if (c.cost_type === "fixed") fixed += Number(c.amount);
        else variable += Number(c.amount);
      });
      const total = fixed + variable;
      return { month: label, pctFixed: total > 0 ? Math.round((fixed / total) * 100) : 0 };
    });
  }, [allCostsSorted]);

  const queryErrors = [
    costsQuery.error,
    costsAllQuery.error,
    suppliersQuery.error,
    orderItemsQuery.error,
    externalTeamsQuery.error,
    personale && employeesQuery.error,
    margini && commissionsQuery.error,
    ordersQuery.error,
    categoriesQuery.error,
    monthRevenueQuery.error,
  ].filter(Boolean);

  const refetchAll = () => {
    if (!companyId) return;
    void costsQuery.refetch();
    void costsAllQuery.refetch();
    void monthRevenueQuery.refetch();
    void suppliersQuery.refetch();
    void orderItemsQuery.refetch();
    void externalTeamsQuery.refetch();
    if (personale) void employeesQuery.refetch();
    if (margini) void commissionsQuery.refetch();
    void ordersQuery.refetch();
    void categoriesQuery.refetch();
  };

  return {
    circolante: circolanteQuery.data ?? null,
    rateFinanziamenti: rateFinanziamentiQuery.data ?? 0,
    andamentoMensile,
    costs,
    suppliers,
    orders,
    allOrderDerivedCosts,
    filteredCosts,
    filteredOrderItemCosts,
    fixedCosts,
    variableCostsWithOrders,
    allCostsSorted,
    statusTabLists,
    statusTabFilteredCosts,
    dynamicCategories,
    monthlyDistribution,
    costNameCounts,
    vatStats,
    stats,
    yearlyStats,
    categoryDistribution,
    availableYears,
    fixedCostsTrend,
    isLoading: isLoadingCosts || isLoadingSuppliers || isLoadingOrders || isLoadingOrderItems ||
               isLoadingExternalTeams || (personale && employeesQuery.isLoading) || (margini && commissionsQuery.isLoading),
    personaleIncluso: canViewEmployees,
    isError: queryErrors.length > 0,
    errorMessage: queryErrors[0] instanceof Error ? queryErrors[0].message : "Impossibile caricare tutti i dati dei costi.",
    refetchAll,
    exportCostsCSV,
    allCostsUnfiltered,
    senzaScadenzaStats,
    monthlyRevenue,
    riepilogoParziale,
    breakEvenData: !personale || !margini ? undefined : margineReale
      ? calculateBreakEven(fixedCosts, monthlyRevenue, margineReale.commessaMedia, margineReale.marginePerc, true)
      : margineReale === null ? calculateBreakEven(fixedCosts, monthlyRevenue) : undefined,
    breakEvenNonLetto: margineReale === undefined && margineRealeQuery.isError,
    riprovaBreakEven: () => { void margineRealeQuery.refetch(); },
  };
}
