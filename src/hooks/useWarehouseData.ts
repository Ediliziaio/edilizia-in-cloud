import { useState, useMemo, useCallback, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllOrderRows } from "@/lib/orders/listScope";
import { useFiltriUrl } from "@/hooks/useFiltriUrl";
import { useAuth } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";
import { toast } from "sonner";
import { format, startOfWeek, endOfWeek, addWeeks } from "date-fns";
import { exportToCSV as exportCsvUtil } from "@/lib/csvExport";
import { STATUS_CONFIG } from "@/types/warehouse";
import type { OrderItemStatus, WarehouseItem, OrderWithItems } from "@/types/warehouse";
import { useWarehouses } from "@/hooks/useWarehouses";

/** Gli articoli delle commesse li modifica chi ha «Modifica commesse» (regola del database su
 * order_items). Prima il magazzino diceva «Stato aggiornato» anche quando non scriveva niente. */
const ARTICOLI_NEGATI = "Gli articoli delle commesse li aggiorna chi ha il permesso «Modifica commesse». Chiedi al titolare dell'azienda di darti l'accesso.";

export type ViewMode = "list" | "purchase_list" | "kanban" | "calendar" | "stock" | "lotti" | "ddt" | "uscite" | "valuation" | "scadenze" | "movements" | "ritiri";
export type GroupBy = "order" | "date" | "status" | "supplier";
export type QuickFilter = "all" | "active" | "urgent" | "overdue" | "thisWeek" | "nextWeek";

const PAGE_SIZE = 50;

export function useWarehouseData(canViewCosts = false) {
  const { effectiveCompany } = useAuth();
  const queryClient = useQueryClient();
  const companyId = effectiveCompany?.id;

  // View and filter states
  const [viewMode, setViewMode] = useState<ViewMode>("stock");
  // I filtri stanno nell'indirizzo e si ricordano (26/11/2026): aprendo un articolo e
  // tornando all'elenco, la ricerca è ancora lì. Fuori restano la vista, il
  // raggruppamento e la scelta del magazzino: sono modi di guardare e una preselezione
  // automatica, non filtri che uno ha scritto.
  const filtriUrl = useFiltriUrl("magazzino", {
    cerca: "", stato: "all", ordine: "all", fornitore: "all", sezione: "all",
    lotto: "all", rapido: "active",
  });
  const { imposta } = filtriUrl;
  const searchQuery = filtriUrl.valori.cerca;
  const statusFilter = filtriUrl.valori.stato;
  const orderFilter = filtriUrl.valori.ordine;
  const supplierFilter = filtriUrl.valori.fornitore;
  const sectionFilter = filtriUrl.valori.sezione;
  const [warehouseChoice, setWarehouseFilter] = useState<{ companyId: string | undefined; id: string | null } | null>(null);
  const lottoFilter = filtriUrl.valori.lotto;
  const [groupBy, setGroupBy] = useState<GroupBy>("order");
  const quickFilter = filtriUrl.valori.rapido as QuickFilter;
  const [page, setPage] = useState(0);

  // Pre-selezione automatica del magazzino quando l'utente ha esattamente
  // un magazzino visibile (es. magazziniere assegnato a un solo warehouse).
  // Non sovrascrive MAI una selezione già effettuata dall'utente.
  // Chi non è assegnato a nessun magazzino parte da «Tutti»: preselezionargli l'unico
  // dell'azienda nasconderebbe gli articoli delle commesse ancora senza destinazione.
  const { warehouses: visibleWarehouses, senzaAssegnazioni } = useWarehouses(true);
  const warehouseFilter = warehouseChoice && warehouseChoice.companyId === companyId
    ? warehouseChoice.id
    : visibleWarehouses.length === 1 && !senzaAssegnazioni ? visibleWarehouses[0].id : null;

  // Reset page when filters change
  const setSearchQueryWithReset = useCallback((v: string) => { imposta("cerca", v); setPage(0); }, [imposta]);
  const setStatusFilterWithReset = useCallback((v: string) => { imposta("stato", v); setPage(0); }, [imposta]);
  const setOrderFilterWithReset = useCallback((v: string) => { imposta("ordine", v); setPage(0); }, [imposta]);
  const setSupplierFilterWithReset = useCallback((v: string) => { imposta("fornitore", v); setPage(0); }, [imposta]);
  const setSectionFilterWithReset = useCallback((v: string) => { imposta("sezione", v); setPage(0); }, [imposta]);
  const setWarehouseFilterWithReset = useCallback((v: string | null) => { setWarehouseFilter({companyId,id:v}); setPage(0); }, [companyId]);
  const setQuickFilterWithReset = useCallback((v: QuickFilter) => { imposta("rapido", v); setPage(0); }, [imposta]);
  const setLottoFilterWithReset = useCallback((v: string) => { imposta("lotto", v); setPage(0); }, [imposta]);

  // Fetch suppliers
  const {
    data: suppliers = [],
    isLoading: isLoadingSuppliers,
    isError: isErrorSuppliers,
  } = useQuery({
    queryKey: queryKeys.suppliers.list(companyId),
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("suppliers")
        .select("id, name, payment_method")
        .eq("company_id", companyId)
        .order("name");
      if (error) throw error;
      return data || [];
    },
    enabled: !!companyId,
    staleTime: 10 * 60 * 1000,
  });

  // Memoized supplier map for O(1) lookups
  const supplierMap = useMemo(
    () => new Map(suppliers.map(s => [s.id, s.name])),
    [suppliers]
  );

  // Fetch lotti (per popolare il dropdown filtro lotto).
  // Lista compatta: solo id + codice + descrizione + scadenza, no quantita
  // (quella la calcoliamo lato join se serve). staleTime alto: i lotti
  // cambiano raramente, no senso refetch frequente.
  const { data: lotti = [] } = useQuery({
    queryKey: ["warehouse-lotti-list", companyId],
    enabled: !!companyId,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("stock_lotti")
        .select("id, codice_lotto, descrizione, data_scadenza")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        codice_lotto: string;
        descrizione: string | null;
        data_scadenza: string | null;
      }>;
    },
  });

  // Fetch stock items for matching
  const { data: stockItems = [], isLoading: isStockLoading, isError: isStockError, refetch: refetchStock } = useQuery({
    queryKey: [...queryKeys.warehouse.stockNames(companyId), canViewCosts],
    queryFn: async () => {
      if (!companyId) return [];
      type Riga = {
        id: string; name: string; quantity: number; unit_cost: number; min_stock_level: number;
        supplier_id: string | null; warehouse_id: string | null;
        vat_rate: number | null; section_id: string | null; barcode: string | null; internal_code: string | null;
      };
      // tutte le pagine: oltre mille articoli il resto spariva da abbinamenti, lista acquisti ed esportazione
      return readAllOrderRows<Riga>((da, a) => supabase
        .from("warehouse_stock")
        // IVA, zona e codici servono all'esportazione dell'inventario: senza, quelle colonne uscivano vuote
        .select(canViewCosts ? "id, name, quantity, unit_cost, min_stock_level, supplier_id, warehouse_id, vat_rate, section_id, barcode, internal_code" : "id, name, quantity, min_stock_level, supplier_id, warehouse_id, section_id, barcode, internal_code")
        .eq("company_id", companyId)
        .order("name")
        .order("id")
        .range(da, a) as unknown as PromiseLike<{ data: Riga[] | null; error: unknown }>);
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
  });

  // Fetch order statuses to determine the last phase
  const { data: orderStatuses = [] } = useQuery({
    queryKey: queryKeys.orders.lastStatus(companyId),
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("order_statuses")
        .select("id, position")
        .eq("company_id", companyId)
        .order("position", { ascending: false })
        .limit(1);
      if (error) throw error;
      return data || [];
    },
    enabled: !!companyId,
    staleTime: 10 * 60 * 1000,
  });

  const lastStatusId = useMemo(() => {
    return orderStatuses.length > 0 ? orderStatuses[0].id : null;
  }, [orderStatuses]);

  // Build date filter helpers
  const dateFilters = useMemo(() => {
    // date in ora locale: toISOString() le porta in UTC, e il lunedì a mezzanotte
    // italiana diventava domenica (la settimana partiva un giorno prima)
    const giorno = (d: Date) => format(d, "yyyy-MM-dd");
    const today = new Date();
    const todayStr = giorno(today);
    const sevenDaysStr = giorno(new Date(today.getTime() + 7 * 86400000));
    const weekStart = giorno(startOfWeek(today, { weekStartsOn: 1 }));
    const weekEnd = giorno(endOfWeek(today, { weekStartsOn: 1 }));
    const nextWeekStart = giorno(startOfWeek(addWeeks(today, 1), { weekStartsOn: 1 }));
    const nextWeekEnd = giorno(endOfWeek(addWeeks(today, 1), { weekStartsOn: 1 }));
    return { todayStr, sevenDaysStr, weekStart, weekEnd, nextWeekStart, nextWeekEnd };
  }, []);

  // Main items query with server-side filtering
  const {
    data: queryResult,
    isLoading: isLoadingItems,
    isError: isErrorItems,
    refetch: refetchItems,
  } = useQuery({
    queryKey: [...queryKeys.warehouse.items(companyId, searchQuery, statusFilter, orderFilter, supplierFilter, sectionFilter, quickFilter, page, warehouseFilter), lottoFilter, canViewCosts],
    queryFn: async () => {
      if (!companyId) return { items: [] as WarehouseItem[], totalCount: 0 };

      let query = supabase
        .from("order_items")
        .select(`
          id,
          name,
          description,
          quantity,
          status,
          supplier_id,
          ${canViewCosts ? "purchase_price," : ""}
          notes,
          updated_at,
          section_id,
          destination_warehouse_id,
          fulfillment_status,
          stock_item_id,
          unita_misura,
          warehouse_reserved_quantity,
          order:orders!inner(
            id,
            order_code,
            expected_date,
            work_start_date,
            work_end_date,
            warehouse_arrival_date,
            company_id,
            current_status_id,
            deleted_at,
            customer:profiles!orders_customer_id_fkey(first_name, last_name)
          )
        `, { count: "estimated" }) // "exact" su tabella grande rallenta il primo render (mobile): la stima basta per la paginazione
        .eq("order.company_id", companyId)
        // le commesse nel cestino non hanno merce da gestire (stessa regola dei riquadri)
        .is("order.deleted_at", null);

      // Server-side filters
      if (statusFilter !== "all") {
        query = query.eq("status", statusFilter);
      }

      if (searchQuery) {
        // Multi-field search: nome + product_code (codice articolo della riga
        // commessa). NOTA: questa query parte da order_items, non da
        // warehouse_stock — quindi internal_code/barcode del catalogo magazzino
        // non sono qui. Per cercare per codice articolo del catalogo o seriale,
        // l'utente userà /azienda/magazzino-manager (con WarehouseManager + ricerca
        // catalogo). Qui invece cerchiamo nelle righe commessa.
        // Escape virgola/parentesi per evitare injection sintassi PostgREST.
        const escaped = searchQuery.replace(/[(),]/g, " ").trim();
        if (escaped) {
          query = query.or(
            `name.ilike.%${escaped}%,product_code.ilike.%${escaped}%`,
          );
        }
      }

      if (supplierFilter !== "all") {
        query = query.eq("supplier_id", supplierFilter);
      }

      if (sectionFilter !== "all") {
        if (sectionFilter === "__none__") {
          query = query.is("section_id", null);
        } else {
          query = query.eq("section_id", sectionFilter);
        }
      }

      // Warehouse filter
      if (warehouseFilter) {
        query = query.eq("destination_warehouse_id", warehouseFilter);
      }

      // Lotto filter: order_items NON ha lotto_id direttamente — il lotto vive
      // su stock_units. Risolviamo via 2-step: trova gli stock_item_id che
      // contengono unità del lotto selezionato, poi filtra order_items.
      // Caso d'uso fotovoltaico: utente cerca "tutti gli articoli del bancale
      // ricevuto a giugno (lotto LOT-2026-0042)".
      if (lottoFilter !== "all") {
        const { data: unitsInLotto } = await supabase
          .from("stock_units")
          .select("stock_item_id")
          .eq("company_id", companyId)
          .eq("lotto_id", lottoFilter);
        const stockItemIds = Array.from(
          new Set(
            (unitsInLotto ?? [])
              .map((u: { stock_item_id: string | null }) => u.stock_item_id)
              .filter((id): id is string => !!id),
          ),
        );
        if (stockItemIds.length === 0) {
          // Nessuna unità in quel lotto → nessun match possibile
          return { items: [] as WarehouseItem[], totalCount: 0 };
        }
        query = query.in("stock_item_id", stockItemIds);
      }

      // Quick filters that exclude statuses
      if (quickFilter === "active") {
        query = query.neq("status", "installato");
        if (lastStatusId) {
          query = query.neq("order.current_status_id", lastStatusId);
        }
      } else if (quickFilter === "urgent") {
        query = query.not("status", "in", '("in_magazzino","installato")');
        query = query.gte("order.expected_date", dateFilters.todayStr).lte("order.expected_date", dateFilters.sevenDaysStr);
      } else if (quickFilter === "overdue") {
        query = query.not("status", "in", '("in_magazzino","installato")');
        // stessa regola del riquadro e del segno sulle righe: la posa, o
        // l'inizio lavori se la posa non c'è (prima qui contava solo la posa)
        query = query.or(
          `expected_date.lt.${dateFilters.todayStr},and(expected_date.is.null,work_start_date.lt.${dateFilters.todayStr})`,
          { referencedTable: "order" },
        );
      } else if (quickFilter === "thisWeek") {
        query = query.gte("order.expected_date", dateFilters.weekStart).lte("order.expected_date", dateFilters.weekEnd);
      } else if (quickFilter === "nextWeek") {
        query = query.gte("order.expected_date", dateFilters.nextWeekStart).lte("order.expected_date", dateFilters.nextWeekEnd);
      }

      // Order filter (specific order)
      if (orderFilter !== "all") {
        query = query.eq("order.id", orderFilter);
      }

      // Pagination
      const from = page * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      query = query.order("created_at", { ascending: false }).range(from, to);

      const { data, error, count } = await query;
      if (error) throw error;

      return {
        items: (data || []) as unknown as WarehouseItem[],
        totalCount: count || 0,
      };
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
  });

  const items = queryResult?.items ?? [];
  const totalCount = queryResult?.totalCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const { data: purchaseItems = [], isLoading: loadingPurchases, isError: purchaseError, refetch: reloadPurchases } = useQuery({
    queryKey: ["warehouse-purchase-items", companyId, warehouseFilter, canViewCosts],
    queryFn: async () => {
      if (!companyId) return [] as WarehouseItem[];

      return readAllOrderRows<WarehouseItem>((da, a) => {
        let query = supabase
          .from("order_items")
          .select(`
            id,
            name,
            description,
            quantity,
            status,
            supplier_id,
            ${canViewCosts ? "purchase_price," : ""}
            notes,
            updated_at,
            section_id,
            destination_warehouse_id,
            fulfillment_status,
            stock_item_id,
            unita_misura,
            warehouse_reserved_quantity,
            order:orders!inner(
              id,
              order_code,
              expected_date,
              work_start_date,
              work_end_date,
              warehouse_arrival_date,
              company_id,
              current_status_id,
              deleted_at,
              customer:profiles!orders_customer_id_fkey(first_name, last_name)
            )
          `)
          .eq("order.company_id", companyId)
          .is("order.deleted_at", null)
          .in("status", ["da_ordinare", "ordinato", "in_arrivo", "in_magazzino"])
          .order("created_at", { ascending: false })
          .order("id");

        if (warehouseFilter) {
          query = query.eq("destination_warehouse_id", warehouseFilter);
        }

        return query.range(da, a) as unknown as PromiseLike<{ data: WarehouseItem[] | null; error: unknown }>;
      });
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
  });

  // Badge counts - lightweight COUNT queries
  const { data: badgeCounts } = useQuery({
    queryKey: queryKeys.warehouse.badgeCounts(companyId, lastStatusId),
    queryFn: async () => {
      if (!companyId) return { active: 0, urgent: 0, overdue: 0 };

      const [activeRes, urgentRes, overdueRes] = await Promise.all([
        // Active: not installato, not last status
        (() => {
          // Note: can't filter on joined table in head query easily, so we use a simpler approach
          return supabase
            .from("order_items")
            .select(`id, order:orders!inner(company_id, current_status_id, deleted_at)`, { count: "exact", head: true })
            .eq("order.company_id", companyId)
            .is("order.deleted_at", null)
            .neq("status", "installato");
        })(),
        // Urgent: not ready, expected_date within 7 days
        supabase
          .from("order_items")
          .select(`id, order:orders!inner(company_id, expected_date, deleted_at)`, { count: "exact", head: true })
          .eq("order.company_id", companyId)
            .is("order.deleted_at", null)
          .not("status", "in", '("in_magazzino","installato")')
          .gte("order.expected_date", dateFilters.todayStr)
          .lte("order.expected_date", dateFilters.sevenDaysStr),
        // Overdue: not ready, expected_date in past
        supabase
          .from("order_items")
          .select(`id, order:orders!inner(company_id, expected_date, work_start_date, deleted_at)`, { count: "exact", head: true })
          .eq("order.company_id", companyId)
            .is("order.deleted_at", null)
          .not("status", "in", '("in_magazzino","installato")')
          .or(
            `expected_date.lt.${dateFilters.todayStr},and(expected_date.is.null,work_start_date.lt.${dateFilters.todayStr})`,
            { referencedTable: "order" },
          ),
      ]);

      return {
        active: activeRes.count || 0,
        urgent: urgentRes.count || 0,
        overdue: overdueRes.count || 0,
      };
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
  });

  const activeItemsCount = badgeCounts?.active ?? 0;
  const urgentItemsCount = badgeCounts?.urgent ?? 0;
  const overdueItemsCount = badgeCounts?.overdue ?? 0;

  // Unique orders for filter dropdown (lightweight query)
  const { data: uniqueOrders = [] } = useQuery({
    queryKey: queryKeys.warehouse.uniqueOrders(companyId),
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("orders")
        .select("id, order_code, customer:profiles!orders_customer_id_fkey(first_name, last_name)")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      type OrderRow = {
        id: string;
        order_code: string | null;
        customer: { first_name: string | null; last_name: string | null } | null;
      };
      return ((data || []) as unknown as OrderRow[]).map((o) => ({
        id: o.id,
        code: o.order_code || "N/A",
        customer: `${o.customer?.first_name || ""} ${o.customer?.last_name || ""}`.trim(),
      }));
    },
    enabled: !!companyId,
    staleTime: 10 * 60 * 1000,
  });

  const isLoading = isLoadingItems || isLoadingSuppliers;
  const isError = isErrorItems || isErrorSuppliers;
  const refetch = () => { refetchItems(); };

  // Use items directly (already filtered server-side) as filteredItems
  const filteredItems = items;

  // Group items
  const filteredGroups = useMemo(() => {
    const sortedItems = [...filteredItems];

    if (groupBy === "date") {
      sortedItems.sort((a, b) => {
        const dateA = a.order.expected_date || a.order.work_start_date || "";
        const dateB = b.order.expected_date || b.order.work_start_date || "";
        return dateA.localeCompare(dateB);
      });
    } else if (groupBy === "status") {
      const statusOrder: OrderItemStatus[] = ["da_ordinare", "ordinato", "in_arrivo", "in_magazzino", "prenotato", "installato"];
      sortedItems.sort((a, b) => statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status));
    } else if (groupBy === "supplier") {
      sortedItems.sort((a, b) => (a.supplier_id || "").localeCompare(b.supplier_id || ""));
    }

    if (groupBy === "supplier") {
      const supplierGrouped = new Map<string, OrderWithItems>();
      sortedItems.forEach((item) => {
        const key = item.supplier_id || "__no_supplier__";
        if (!supplierGrouped.has(key)) {
          const name = item.supplier_id
            ? (supplierMap.get(item.supplier_id) || "Fornitore sconosciuto")
            : "Senza fornitore";
          supplierGrouped.set(key, {
            orderId: key,
            orderCode: name,
            customerName: "",
            expectedDate: null,
            items: [],
          });
        }
        supplierGrouped.get(key)!.items.push(item);
      });
      return Array.from(supplierGrouped.values());
    }

    const grouped = new Map<string, OrderWithItems>();
    sortedItems.forEach((item) => {
      const orderId = item.order.id;
      if (!grouped.has(orderId)) {
        grouped.set(orderId, {
          orderId,
          orderCode: item.order.order_code,
          customerName: `${item.order.customer?.first_name ?? ""} ${item.order.customer?.last_name ?? ""}`.trim() || "Cliente non disponibile",
          expectedDate: item.order.expected_date || item.order.work_start_date,
          items: [],
        });
      }
      grouped.get(orderId)!.items.push(item);
    });

    const result = Array.from(grouped.values());
    if (groupBy === "date") {
      result.sort((a, b) => (a.expectedDate || "").localeCompare(b.expectedDate || ""));
    }

    return result;
  }, [filteredItems, groupBy, supplierMap]);

  // Mutations
  const updateItemStatusMutation = useMutation({
    mutationFn: async ({ itemId, status }: { itemId: string; status: OrderItemStatus }) => {
      const { data: righe, error } = await supabase
        .from("order_items")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", itemId)
        .select("id");
      if (error) throw error;
      if (!righe?.length) throw new Error(ARTICOLI_NEGATI);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.itemsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.badgeCountsAll });
      queryClient.invalidateQueries({ queryKey: ["warehouse-purchase-items"] });
      toast.success("Stato aggiornato", { description: "Lo stato dell'articolo è stato aggiornato." });
    },
    onError: (e: unknown) => {
      toast.error("Errore", { description: (e as { message?: string } | null)?.message || "Impossibile aggiornare lo stato dell'articolo." });
    },
  });

  const batchUpdateMutation = useMutation({
    mutationFn: async ({ itemIds, status }: { itemIds: string[]; status: OrderItemStatus }) => {
      const { data: righe, error } = await supabase
        .from("order_items")
        .update({ status, updated_at: new Date().toISOString() })
        .in("id", itemIds)
        .select("id");
      if (error) throw error;
      if ((righe?.length ?? 0) < itemIds.length) throw new Error(righe?.length ? `Aggiornati ${righe.length} articoli su ${itemIds.length}. ${ARTICOLI_NEGATI}` : ARTICOLI_NEGATI);
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.itemsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.badgeCountsAll });
      queryClient.invalidateQueries({ queryKey: ["warehouse-purchase-items"] });
      toast.success("Articoli aggiornati", { description: `${variables.itemIds.length} articoli sono stati aggiornati.` });
    },
    onError: (e: unknown) => {
      toast.error("Errore", { description: (e as { message?: string } | null)?.message || "Impossibile aggiornare gli articoli." });
    },
  });

  const updateItemNotesMutation = useMutation({
    mutationFn: async ({ itemId, notes }: { itemId: string; notes: string | null }) => {
      const { data: righe, error } = await supabase
        .from("order_items")
        .update({ notes, updated_at: new Date().toISOString() })
        .eq("id", itemId)
        .select("id");
      if (error) throw error;
      if (!righe?.length) throw new Error(ARTICOLI_NEGATI);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.itemsAll });
      toast.success("Nota aggiornata");
    },
    onError: (e: unknown) => {
      toast.error("Errore", { description: (e as { message?: string } | null)?.message || "Impossibile aggiornare la nota." });
    },
  });

  const batchUpdateSectionMutation = useMutation({
    mutationFn: async ({ itemIds, sectionId }: { itemIds: string[]; sectionId: string | null }) => {
      const { data: righe, error } = await supabase
        .from("order_items")
        .update({ section_id: sectionId, updated_at: new Date().toISOString() })
        .in("id", itemIds)
        .select("id");
      if (error) throw error;
      if ((righe?.length ?? 0) < itemIds.length) throw new Error(righe?.length ? `Aggiornati ${righe.length} articoli su ${itemIds.length}. ${ARTICOLI_NEGATI}` : ARTICOLI_NEGATI);
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.itemsAll });
      const count = variables.itemIds.length;
      toast.success("Articoli spostati", { description: `${count} articol${count === 1 ? "o" : "i"} spostat${count === 1 ? "o" : "i"} nella zona.` });
    },
    onError: (e: unknown) => {
      toast.error("Errore", { description: (e as { message?: string } | null)?.message || "Impossibile spostare gli articoli." });
    },
  });

  const handleStatusChange = (itemId: string, status: OrderItemStatus) => {
    updateItemStatusMutation.mutate({ itemId, status });
  };

  const handleMarkAllInstalled = (orderItems: WarehouseItem[]) => {
    batchUpdateMutation.mutate({ itemIds: orderItems.map((i) => i.id), status: "installato" });
  };

  const handleBatchStatusChange = (itemIds: string[], status: OrderItemStatus) => {
    batchUpdateMutation.mutate({ itemIds, status });
  };

  const getSupplierName = (supplierId: string | null) => {
    if (!supplierId) return null;
    return supplierMap.get(supplierId) || null;
  };

  const clearFilters = () => {
    filtriUrl.impostaPiu({ cerca: "", stato: "all", ordine: "all", fornitore: "all", sezione: "all", rapido: "all", lotto: "all" });
    setPage(0);
  };

  const hasActiveFilters =
    searchQuery || statusFilter !== "all" || orderFilter !== "all" || supplierFilter !== "all" || sectionFilter !== "all" || quickFilter !== "all" || lottoFilter !== "all";

  const exportToCSV = () => {
    const columns = [
      { key: "articolo", label: "Articolo" },
      { key: "quantita", label: "Quantità" },
      { key: "stato", label: "Stato" },
      { key: "fornitore", label: "Fornitore" },
      { key: "ordine", label: "Commessa" },
      { key: "cliente", label: "Cliente" },
      { key: "data_posa", label: "Data Lavori" },
    ];
    const rows = filteredItems.map((item) => ({
      articolo: item.name,
      quantita: String(item.quantity || 1),
      stato: STATUS_CONFIG[item.status].label,
      fornitore: getSupplierName(item.supplier_id) || "",
      ordine: item.order.order_code || "",
      cliente: `${item.order.customer?.first_name ?? ""} ${item.order.customer?.last_name ?? ""}`.trim() || "Cliente non disponibile",
      data_posa: item.order.expected_date || item.order.work_start_date || "",
    }));
    exportCsvUtil(rows, columns, `magazzino_${format(new Date(), "yyyy-MM-dd")}.csv`);
    toast.success("Esportazione completata", { description: `${filteredItems.length} articoli esportati.` });
  };

  // M6/B9 — Real-time subscription: invalidate warehouse items on any change
  // Debounced to avoid excessive invalidations from rapid multi-row updates
  useEffect(() => {
    if (!companyId) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`warehouse-items-rt-${companyId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "order_items" }, () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.itemsAll });
          queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.badgeCountsAll });
          queryClient.invalidateQueries({ queryKey: ["warehouse-purchase-items"] });
        }, 500);
      })
      .subscribe();
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, [companyId, queryClient]);

  const isUpdating = updateItemStatusMutation.isPending || batchUpdateMutation.isPending || batchUpdateSectionMutation.isPending;

  const handleBatchSectionChange = (itemIds: string[], sectionId: string | null) => {
    batchUpdateSectionMutation.mutate({ itemIds, sectionId });
  };

  return {
    // Data
    items,
    filteredItems,
    filteredGroups,
    purchaseItems, loadingPurchases, purchaseError, reloadPurchases,
    suppliers,
    stockItems,
    isStockLoading,
    isStockError,
    refetchStock,
    uniqueOrders,
    urgentItemsCount,
    overdueItemsCount,
    activeItemsCount,
    // Pagination
    page,
    setPage,
    totalPages,
    totalCount,
    pageSize: PAGE_SIZE,
    // State
    viewMode,
    setViewMode,
    searchQuery,
    setSearchQuery: setSearchQueryWithReset,
    statusFilter,
    setStatusFilter: setStatusFilterWithReset,
    orderFilter,
    setOrderFilter: setOrderFilterWithReset,
    supplierFilter,
    setSupplierFilter: setSupplierFilterWithReset,
    sectionFilter,
    setSectionFilter: setSectionFilterWithReset,
    warehouseFilter,
    setWarehouseFilter: setWarehouseFilterWithReset,
    groupBy,
    setGroupBy,
    quickFilter,
    setQuickFilter: setQuickFilterWithReset,
    lottoFilter,
    setLottoFilter: setLottoFilterWithReset,
    lotti,
    // Status
    isLoading,
    isError,
    isUpdating,
    hasActiveFilters,
    // Actions
    handleStatusChange,
    handleMarkAllInstalled,
    handleBatchStatusChange,
    handleBatchSectionChange,
    handleUpdateNotes: (itemId: string, notes: string | null) => updateItemNotesMutation.mutate({ itemId, notes }),
    getSupplierName,
    clearFilters,
    exportToCSV,
    refetch,
    effectiveCompany,
  };
}
