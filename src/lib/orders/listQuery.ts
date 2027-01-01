import { paroleRicerca } from "@/lib/ricerca/ricercaContatti";
import { leggiModalitaCommesse } from "@/lib/finanziamenti/leggiModalitaCommesse";
import {readAllOrderRows, readOrderDetails} from "./listScope";
import {supabase} from "@/integrations/supabase/client";
import type {OrderWithDetails} from "@/lib/orderUtils";
import type {OrdersFilterState} from "@/components/orders/OrdersFilterSidebar";
import type {DateRange} from "@/pages/azienda/OrdersList/constants";
import {addDays, format} from "date-fns";
import type { ImportiFinanziari } from "@/lib/orders/importiFinanziari";

export function readOrderCustomers(companyId: string, signal: AbortSignal) {
  return readAllOrderRows((from, to) => supabase
    .from("profiles")
    .select("id, first_name, last_name, commesse:orders!orders_customer_id_fkey!inner()")
    .eq("company_id", companyId)
    .eq("commesse.company_id", companyId)
    .is("commesse.deleted_at", null)
    .order("id")
    .range(from, to)
    .abortSignal(signal));
}

export interface OrdersReaderFilters {
  companyId: string | undefined;
  periodIds?: string[] | null;
  /** Le commesse assegnate alle altre pipeline non appartengono alla principale. */
  excludeOrderIds?: string[];
  supportOrderIds?: string[];
  focusIds: string[] | null;
  paymentIds: string[] | null;
  salespersonFilter: string; laborFilter: string; supplierFilter: string;
  sidebarFilters: OrdersFilterState;
  customerFilter: string; debouncedSearch: string; statusFilter: string;
  supportStatusId: string | null; lastStatusId: string | null;
  hideCompleted: boolean; amountMin: string; amountMax: string;
  isYearCorrente: boolean; monthFilter: string; currentYear: number;
  hasSelectedYear: boolean; selectedYear: number | null;
  contractDateRange: DateRange; warehouseDateRange: DateRange; expectedDateRange: DateRange;
  sortField: string; sortDir: "asc" | "desc";
  /** «solo» = le generali e ciò che contengono; «senza» = le commesse fuori da ogni generale. */
  generaliFilter?: "all" | "solo" | "senza";
  /**
   * Solo il primo livello: generali e commesse normali, senza le commesse dentro una generale.
   * Le pagine contano così le righe che si vedono, e le commesse dentro arrivano sotto la loro
   * generale (le legge a parte la lista). Senza, 44 unità appena create riempivano la prima
   * pagina e le loro generali finivano in fondo: unità sciolte con «in O-…» (URBAN VISION, 14/11).
   */
  soloPrimoLivello?: boolean;
}

/** Le commesse scelte per id, senza nessun altro filtro. */
export const soloQuesteCommesse = (companyId: string, ids: string[]): OrdersReaderFilters => ({
  companyId, periodIds: ids, focusIds: null, paymentIds: null,
  salespersonFilter: "all", laborFilter: "all", supplierFilter: "all",
  sidebarFilters: { dateFrom: "", dateTo: "", createdFrom: "", createdTo: "", orderSearch: "", includeStatuses: [], excludeStatuses: [], paymentStatus: "all", amountMin: "", amountMax: "", salespersonId: "", laborIds: [] },
  customerFilter: "all", debouncedSearch: "", statusFilter: "all",
  supportStatusId: null, lastStatusId: null, hideCompleted: false, amountMin: "", amountMax: "",
  isYearCorrente: false, monthFilter: "all", currentYear: new Date().getFullYear(),
  hasSelectedYear: false, selectedYear: null,
  contractDateRange: { from: undefined, to: undefined }, warehouseDateRange: { from: undefined, to: undefined }, expectedDateRange: { from: undefined, to: undefined },
  sortField: "created_at", sortDir: "desc",
});

/** The same scoped reader serves table, pipeline and exports. Filters precede range. */
export async function readOrdersPage(
  filters: OrdersReaderFilters,
  from: number,
  to: number,
  signal?: AbortSignal,
  leggiImportiGiaCaricati?: () => ReadonlyMap<string, ImportiFinanziari> | undefined,
): Promise<{orders: OrderWithDetails[]; totalCount: number}> {
  return readOrders(filters, from, to, true, signal, leggiImportiGiaCaricati);
}

/** L'anteprima non mostra il totale. Lo calcola solo la pagina definitiva. */
export async function readOrdersPreview(filters: OrdersReaderFilters, size: number, signal?: AbortSignal) {
  const { orders } = await readOrders(filters, 0, size - 1, false, signal);
  return { orders };
}

async function readOrders(
  filters: OrdersReaderFilters,
  from: number,
  to: number,
  countPage: boolean,
  signal?: AbortSignal,
  leggiImportiGiaCaricati?: () => ReadonlyMap<string, ImportiFinanziari> | undefined,
) {
  const {companyId, focusIds, paymentIds, salespersonFilter, laborFilter, supplierFilter, sidebarFilters, customerFilter, debouncedSearch, statusFilter, supportStatusId, lastStatusId, hideCompleted, amountMin, amountMax, isYearCorrente, monthFilter, hasSelectedYear, selectedYear, contractDateRange, warehouseDateRange, expectedDateRange, sortField, sortDir} = filters;

      if (!companyId) return { orders: [] as OrderWithDetails[], totalCount: 0 };
      signal?.throwIfAborted();
      const completaImporti = (righe: OrderWithDetails[]) => leggiModalitaCommesse(companyId, righe, signal, leggiImportiGiaCaricati);

      // Join filters are resolved before the main order query and pagination.
      let allowedOrderIds: string[] | null = filters.periodIds ?? null;
      const intersect = (ids: string[]) => {
        const allowed = new Set(ids);
        allowedOrderIds = allowedOrderIds === null ? [...allowed] : allowedOrderIds.filter(id => allowed.has(id));
      };

      if (focusIds !== null) intersect(focusIds);
      if (statusFilter === "__assistenza__" && filters.supportOrderIds) intersect(filters.supportOrderIds);
      if (paymentIds !== null) intersect(paymentIds);
      if (allowedOrderIds?.length === 0) return { orders: [] as OrderWithDetails[], totalCount: 0 };

      if (salespersonFilter !== "all") {
        const spOrders = await readAllOrderRows((start, end) => supabase
          .from("order_salespeople")
          .select("order_id")
          .eq("salesperson_id", salespersonFilter).order("id").range(start, end));
        const ids = (spOrders || []).map(r => r.order_id);
        if (ids.length === 0) return { orders: [] as OrderWithDetails[], totalCount: 0 };
        intersect(ids);
      }

      if (laborFilter !== "all") {
        const isTeam = laborFilter.startsWith("team-");
        const realId = laborFilter.replace(/^(emp-|team-)/, "");
        const laborOrders = isTeam
          ? await readAllOrderRows((start,end) => supabase.from("order_external_teams").select("order_id").eq("external_team_id",realId).order("id").range(start,end))
          : await readAllOrderRows((start,end) => supabase.from("order_employees").select("order_id").eq("employee_id",realId).order("id").range(start,end));
        const ids = (laborOrders || []).map(r => r.order_id);
        if (ids.length === 0) return { orders: [] as OrderWithDetails[], totalCount: 0 };
        intersect(ids);
      }

      if (supplierFilter !== "all") {
        const suppOrders = await readAllOrderRows((start, end) => supabase
          .from("order_items")
          .select("order_id")
          .eq("supplier_id", supplierFilter).order("id").range(start, end));
        const ids = [...new Set((suppOrders || []).map(r => r.order_id))];
        if (ids.length === 0) return { orders: [] as OrderWithDetails[], totalCount: 0 };
        intersect(ids);
      }

      const sf = sidebarFilters;
      if (sf.salespersonId && sf.salespersonId !== salespersonFilter) {
        const data = await readAllOrderRows((start, end) => supabase.from("order_salespeople").select("order_id").eq("salesperson_id", sf.salespersonId).order("id").range(start, end));
        intersect((data ?? []).map(row => row.order_id));
      }
      if (sf.laborIds.length) {
        const ids = new Set<string>();
        for (const prefix of ["emp-", "team-"]) {
          const selected = sf.laborIds.filter(id => id.startsWith(prefix)).map(id => id.slice(prefix.length));
          if (!selected.length) continue;
          const data = prefix === "emp-"
            ? await readAllOrderRows((start,end) => supabase.from("order_employees").select("order_id").in("employee_id",selected).order("id").range(start,end))
            : await readAllOrderRows((start,end) => supabase.from("order_external_teams").select("order_id").in("external_team_id",selected).order("id").range(start,end));
          (data ?? []).forEach(row => ids.add(row.order_id));
        }
        intersect([...ids]);
      }

      // Applica le esclusioni agli ID già filtrati, evitando di scaricare
      // l'intero archivio una seconda volta per costruire il complemento.
      const excluded = new Set(filters.excludeOrderIds);
      if (allowedOrderIds !== null && excluded.size) {
        allowedOrderIds = allowedOrderIds.filter(id => !excluded.has(id));
      }
      if (allowedOrderIds !== null && allowedOrderIds.length === 0) {
        return { orders: [] as OrderWithDetails[], totalCount: 0 };
      }

      const columns = `
          id, order_code, description, client_name, client_email, total_amount, deposit_amount, balance_amount,
          vat_rate, vat_breakdown, created_at, expected_date, work_start_date, work_end_date,
          warehouse_arrival_date, customer_id, current_status_id, payment_type,
          financing_amount, financing_cost, deposit_2_amount, has_building_bonus,
          deposit_paid, deposit_2_paid, balance_paid, financing_paid,
          deposit_paid_date, deposit_2_paid_date, balance_paid_date, financing_paid_date,
          deposit_expected_date, deposit_2_expected_date, balance_expected_date, financing_expected_date,
          order_type,
          customer:profiles!orders_customer_id_fkey(first_name, last_name, email),
          status:order_statuses!orders_current_status_id_fkey(name, color),
          installments:order_installments(position, type, amount, is_paid, paid_date, expected_date, fattura:documenti_fiscali(id, importo_pagato)),
          variazioni:ordini_variazione(status, impatto_economico, offline_signed_on, firmato_il, approval_recorded_at, richiesto_il, created_at),
          order_employees(employee:employees(id, first_name, last_name)),
          order_external_teams(external_team:external_teams(id, name, kind))
        `;
      const ricerche = [
        { alias: "cliente_filtro", testo: sf.orderSearch },
        { alias: "cliente_ricerca", testo: debouncedSearch },
      ].flatMap(({ alias, testo }) => {
        // Ogni parola per conto suo: «Mario Rossi» sta in due colonne e la frase intera non trovava nessuno.
        return paroleRicerca(testo).map((termine, i) => ({ alias: i ? `${alias}_${i}` : alias, termine }));
      });
      const buildQuery = (projection: string, ids: string[] | null, count = false) => {
      let query = supabase.from("orders")
        .select(
          [projection, ...ricerche.map(({ alias }) => `${alias}:profiles!orders_customer_id_fkey()`)].join(","),
          count ? { count: "exact" } : undefined,
        )
        .eq("company_id", companyId)
        .is("deleted_at", null);
      if (signal) query = query.abortSignal(signal);

      if (ids !== null) query = query.in("id", ids);
      if (filters.generaliFilter === "solo") query = query.or("workflow_kind.eq.generale,commessa_generale_id.not.is.null");
      if (filters.generaliFilter === "senza") query = query.or("workflow_kind.neq.generale").or("commessa_generale_id.is.null");
      if (filters.soloPrimoLivello) query = query.is("commessa_generale_id", null);
      if (sf.includeStatuses.length) query = query.in("current_status_id", sf.includeStatuses);
      if (sf.excludeStatuses.length) query = query.or(`current_status_id.not.in.(${sf.excludeStatuses.join(",")}),current_status_id.is.null`);
      for (const value of [sf.dateFrom, sf.createdFrom]) if (value) query = query.gte("created_at", new Date(`${value}T00:00:00`).toISOString());
      for (const value of [sf.dateTo, sf.createdTo]) if (value) query = query.lte("created_at", new Date(`${value}T23:59:59.999`).toISOString());
      if (sf.amountMin) query = query.gte("total_amount", Number(sf.amountMin));
      if (sf.amountMax) query = query.lte("total_amount", Number(sf.amountMax));
      // B1 — customerFilter e paymentFilter applicati server-side
      if (customerFilter !== "all") query = query.eq("customer_id", customerFilter);
      // L'embed vuoto filtra il profilo senza modificare quello esposto nella riga.
      for (const { alias, termine } of ricerche) {
        query = query
          .or(`first_name.ilike.%${termine}%,last_name.ilike.%${termine}%,business_name.ilike.%${termine}%`, { referencedTable: alias })
          .or(`description.ilike.%${termine}%,order_code.ilike.%${termine}%,client_name.ilike.%${termine}%,${alias}.not.is.null`);
      }
      if (statusFilter === "__da_completare__") {
        // Sentinel "Da completare": esclude ordini in Assistenza e Completati
        const excl = [supportStatusId, lastStatusId].filter(Boolean) as string[];
        if (excl.length) query = query.or(`current_status_id.not.in.(${excl.join(",")}),current_status_id.is.null`);
      } else if (statusFilter === "__assistenza__") {
        // Sentinel "Assistenza": solo ordini in fase Assistenza
        if (filters.supportOrderIds) { /* resolved tickets and workflow scope above */ }
        else if (supportStatusId) query = query.eq("current_status_id", supportStatusId);
      } else if (statusFilter === "__completati__") {
        if (lastStatusId) query = query.eq("current_status_id", lastStatusId);
      } else if (statusFilter !== "all") {
        query = query.eq("current_status_id", statusFilter);
      }
      if (hideCompleted && statusFilter === "all" && lastStatusId) {
        query = query.or(`current_status_id.neq.${lastStatusId},current_status_id.is.null`);
      }
      if (amountMin) query = query.gte("total_amount", parseFloat(amountMin));
      if (amountMax) query = query.lte("total_amount", parseFloat(amountMax));
      if (isYearCorrente && monthFilter === "all") {
        if (!filters.periodIds) throw new Error("Perimetro annuale non disponibile");
      } else if (hasSelectedYear && selectedYear && monthFilter === "all") {
        query = query
          .gte("created_at", new Date(selectedYear, 0, 1).toISOString())
          .lte("created_at", new Date(selectedYear, 11, 31, 23, 59, 59, 999).toISOString());
      }
      if (contractDateRange.from) query = query.gte("created_at", contractDateRange.from.toISOString());
      if (contractDateRange.to) query = query.lt("created_at", addDays(contractDateRange.to, 1).toISOString());
      if (warehouseDateRange.from) query = query.gte("warehouse_arrival_date", format(warehouseDateRange.from,"yyyy-MM-dd"));
      if (warehouseDateRange.to) query = query.lte("warehouse_arrival_date", format(warehouseDateRange.to,"yyyy-MM-dd"));
      if (expectedDateRange.from) query = query.gte("expected_date", format(expectedDateRange.from,"yyyy-MM-dd"));
      if (expectedDateRange.to) query = query.lte("expected_date", format(expectedDateRange.to,"yyyy-MM-dd"));

      // 🛠️ Server-side sort: usa sortField/sortDir dal state (default
      // created_at desc). NULL last per scadenze/date così le commesse
      // senza data programmata finiscono in fondo (UX più chiara).
      const isDateSort = ["expected_date", "warehouse_arrival_date", "work_start_date", "work_end_date"].includes(sortField);
      query = query
        .order(sortField, {
          ascending: sortDir === "asc",
          nullsFirst: isDateSort ? false : (sortDir === "asc"),
        }).order("id", {ascending: true});

      return query;
      };
      if ((statusFilter === "__assistenza__" && !supportStatusId && !filters.supportOrderIds)
        || (statusFilter === "__completati__" && !lastStatusId)) return { orders: [], totalCount: 0 };
      signal?.throwIfAborted();

      // La pagina si seleziona sempre prima dei join. PostgREST può applicare
      // LIMIT dopo rate, materiali e addetti: leggere direttamente la proiezione
      // completa ricalcolava anche tutte le commesse fuori dalla pagina.
      let pageIds: string[];
      let totalCount: number;
      const intersectLocally = allowedOrderIds !== null && allowedOrderIds.length > 100;
      const excludeLocally = allowedOrderIds === null && excluded.size > 0;
      if (intersectLocally || excludeLocally || to === Infinity) {
        const idsQuery = buildQuery("id", intersectLocally ? null : allowedOrderIds);
        const rows = await readAllOrderRows((start, end) => idsQuery.range(start, end));
        const allowed = intersectLocally ? new Set(allowedOrderIds!) : null;
        const matching = (rows as unknown as Array<{id: string}>).map(row => row.id).filter(id => !excluded.has(id) && (!allowed || allowed.has(id)));
        pageIds = matching.slice(from, to === Infinity ? undefined : to + 1);
        totalCount = matching.length;
      } else {
        const { data, error, count } = await buildQuery("id", allowedOrderIds, countPage).range(from, to);
        if (error) throw error;
        pageIds = ((data ?? []) as unknown as Array<{id: string}>).map(row => row.id);
        totalCount = count ?? 0;
      }
      const pageRows = await readOrderDetails<OrderWithDetails>(
        pageIds,
        ids => buildQuery(columns, ids) as unknown as PromiseLike<{data: OrderWithDetails[] | null; error: unknown}>,
        signal,
      );
      return { orders: await completaImporti(pageRows), totalCount };
}
