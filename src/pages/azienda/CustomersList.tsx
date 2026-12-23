import { ordinaElementiTabella } from "@/lib/tabelle/ordinaElementiTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useColonneTabella, type TraduciPreferenza } from "@/hooks/useColonneTabella";
import { RICERCA_BARRA } from "@/components/orders/TestataScheda";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
import { useState, useCallback, useMemo, useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useFiltriUrl } from "@/hooks/useFiltriUrl";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Users, Plus, Search, Mail, Phone, ClipboardList, KeyRound, Copy, Check,
  Pencil, Trash2, Download, Upload, MoreVertical, AlertTriangle, ArrowUpDown,
  Calendar, UserCheck, ChevronLeft, ChevronRight,
  UserPlus, ShoppingBag, ShieldOff, Filter, FileSpreadsheet,
  FileText, ChevronDown, X, CreditCard, HardHat, MapPin, StickyNote, Sparkles, MoreHorizontal,
  TrendingUp,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { getAvatarColor } from "@/lib/contactUtils";
import { escapeCsvCell, neutralizeXlsxCell } from "@/lib/csvExport";
import { messaggioEsportazioneNonRiuscita, registraEsportazioneCrm } from "@/lib/export/esportazioniCrm";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useAppaltatoreModuleEnabled } from "@/hooks/useAppaltatoreModule";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
  DropdownMenuSeparator, DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  CustomerImportDialog,
  type ImportOptions,
} from "@/components/clients/CustomerImportDialog";
import { logger } from "@/utils/logger";
// MP-CAN-001 Fase 2 — types/constants/formatters/anomalies estratti
import type {
  Salesperson, CustomerWithOrders, PaginatedResult, CustomerStats,
  ResetPasswordResult, SortField, SortDir, YesNoAll, PortalState,
  CustomerAnomalySeverity,
} from "./CustomersList/types";
import {
  PAGE_SIZES, CUSTOMER_IMPORT_FIELDS, ALL_COLUMNS, COLUMN_STORAGE_KEY,
  type ColumnKey,
} from "./CustomersList/constants";
import { formatDisplayName, formatInitials, formatLocality,
  formatPhone, formatCustomerEmail, truncate,
} from "./CustomersList/formatters";
import { getCustomerAnomalies, getWorstSeverity } from "./CustomersList/anomalies";



import { useIsMobile } from "@/hooks/use-mobile";
import { ConfermaQuantita, useConfermaQuantita } from "@/components/shared/ConfermaQuantita";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
const COLONNE_CLIENTI = ALL_COLUMNS.filter(c => c.key !== "avatar" && c.key !== "actions").map(c => ({
  chiave: c.key, etichetta: c.label, fissa: c.key === "name", spentaDiSerie: !c.defaultVisible,
}));
const VECCHIE_COLONNE_CLIENTI = [COLUMN_STORAGE_KEY] as const;
const traduciColonneClienti: TraduciPreferenza = (valore) => {
  if (!valore || typeof valore !== "object" || Array.isArray(valore)) return null;
  const precedenti = valore as Record<string, boolean>;
  return {
    ordine: COLONNE_CLIENTI.filter(c => c.fissa || (precedenti[c.chiave] ?? !c.spentaDiSerie)).map(c => c.chiave),
    nascoste: COLONNE_CLIENTI.filter(c => !c.fissa && !(precedenti[c.chiave] ?? !c.spentaDiSerie)).map(c => c.chiave),
  };
};
/* ─── KPI Card ──────────────────────────────────────────────────── */
/* ─── Main ──────────────────────────────────────────────────────── */
function CustomersListInner() {
  const t = useT();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  /**
   * Clienti e committenti sono due elenchi, non due filtri (28/10/2026).
   * Un committente e' un'impresa che ti passa lavori in appalto: ha un
   * contratto, un listino suo e una scheda sua. Finche' il Modulo Appaltatori
   * e' spento la divisione non esiste e si vede solo «Clienti».
   * La divisione sta nell'URL (?tipo=committenti) con UNA scrittura sola:
   * due set di fila su useSearchParams si cancellano fra loro.
   */
  const moduloAppaltatori = useAppaltatoreModuleEnabled();
  const [searchParams, setSearchParams] = useSearchParams();
  const divisione: "privato" | "appaltatore" =
    moduloAppaltatori && searchParams.get("tipo") === "committenti" ? "appaltatore" : "privato";
  const sonoCommittenti = divisione === "appaltatore";
  const schedaBase = sonoCommittenti ? "/azienda/committenti" : "/azienda/clienti";
  const cambiaDivisione = (v: "privato" | "appaltatore") => {
    const next = new URLSearchParams(searchParams);
    if (v === "appaltatore") next.set("tipo", "committenti"); else next.delete("tipo");
    setSearchParams(next, { replace: true });
    setPage(0);
  };
  // I filtri stanno nell'indirizzo e si ricordano (26/11/2026): cercando un cliente,
  // entrando nella sua scheda e tornando indietro, la ricerca è ancora lì.
  const filtriUrl = useFiltriUrl("clienti", {
    cerca: "", venditore: "all", ordini: "all", telefono: "all", cf: "all",
    sito: "all", portale: "all", dal: "", al: "", ordina: "name", verso: "asc",
  });
  const searchQuery = filtriUrl.valori.cerca;
  const setSearchQuery = (v: string) => filtriUrl.imposta("cerca", v);
  const filterSalesperson = filtriUrl.valori.venditore;
  const setFilterSalesperson = (v: string) => filtriUrl.imposta("venditore", v);
  const filterOrders = filtriUrl.valori.ordini;
  const setFilterOrders = (v: string) => filtriUrl.imposta("ordini", v);
  // Filtri quick mobile collapsible (uniformato a pattern OrdersFilters)
  const [quickFiltersOpen, setQuickFiltersOpen] = useState(false);

  // Advanced filters
  const filterHasPhone = filtriUrl.valori.telefono as YesNoAll;
  const setFilterHasPhone = (v: YesNoAll) => filtriUrl.imposta("telefono", v);
  const filterHasFC = filtriUrl.valori.cf as YesNoAll;
  const setFilterHasFC = (v: YesNoAll) => filtriUrl.imposta("cf", v);
  const filterHasSite = filtriUrl.valori.sito as YesNoAll;
  const setFilterHasSite = (v: YesNoAll) => filtriUrl.imposta("sito", v);
  const filterPortal = filtriUrl.valori.portale as PortalState;
  const setFilterPortal = (v: PortalState) => filtriUrl.imposta("portale", v);
  const filterDateFrom = filtriUrl.valori.dal;
  const setFilterDateFrom = (v: string) => filtriUrl.imposta("dal", v);
  const filterDateTo = filtriUrl.valori.al;
  const setFilterDateTo = (v: string) => filtriUrl.imposta("al", v);
  const [advOpen, setAdvOpen] = useState(false);

  const sortField = filtriUrl.valori.ordina as SortField;
  const setSortField = (v: SortField) => filtriUrl.imposta("ordina", v);
  const sortDir = filtriUrl.valori.verso as SortDir;
  const setSortDir = (v: SortDir) => filtriUrl.imposta("verso", v);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [importOpen, setImportOpen] = useState(false);

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const confermaBulk = useConfermaQuantita(selectedIds.size, bulkDeleteOpen);
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [bulkAssignValue, setBulkAssignValue] = useState<string>("none");

  const [resetPasswordDialog, setResetPasswordDialog] = useState<{
    open: boolean;
    customer: CustomerWithOrders | null;
    newPassword: string | null;
    copied: boolean;
  }>({ open: false, customer: null, newPassword: null, copied: false });

  const { effectiveCompany } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [tabellaClienti, setTabellaClienti] = useState<HTMLDivElement | null>(null);
  const colonneClienti = useColonneTabella("clienti", COLONNE_CLIENTI, VECCHIE_COLONNE_CLIENTI, traduciColonneClienti);
  const visible = Object.fromEntries(ALL_COLUMNS.map(c => [c.key, c.key === "avatar" || c.key === "actions" || colonneClienti.visibili.has(c.key)])) as Record<ColumnKey, boolean>;

  // 2026-05-27 (audit UX role-based): gating dei pulsanti Elimina/Assegna
  // — prima erano visibili a chi non aveva can_edit_customers, generando
  // 403 al click. Adesso nascosti del tutto se non hai i permessi.
  const customerPermissions = usePermissions();
  const canEditCustomers = customerPermissions.isAdmin || customerPermissions.canEditCustomers;
  // «Esporta Clienti»: senza, nessuna delle voci di esportazione (gli
  // amministratori ce l'hanno sempre). Il database lo ricontrolla.
  const canExportClients = customerPermissions.canExportClients;

  const portalEnabled = (effectiveCompany as { customer_portal_enabled?: boolean } | null)
    ?.customer_portal_enabled === true;

  // ── Salespeople ────────────────────────────────────────
  const { data: salespeople = [] } = useQuery({
    queryKey: queryKeys.salespeople.active(effectiveCompany?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("salespeople")
        .select("id, first_name, last_name")
        .eq("company_id", effectiveCompany!.id)
        .eq("is_active", true)
        .order("last_name");
      if (error) throw error;
      return data as Salesperson[];
    },
    enabled: !!effectiveCompany?.id,
  });

  const salespersonMap = useMemo(
    () => new Map(salespeople.map(sp => [sp.id, sp])),
    [salespeople]
  );

  // ── KPI Stats ──────────────────────────────────────────
  const { data: stats, isLoading: statsLoading, error: statsError } = useQuery({
    queryKey: queryKeys.customersList.stats(effectiveCompany?.id),
    queryFn: async (): Promise<CustomerStats> => {
      if (!effectiveCompany?.id) {
        return { total: 0, month_current: 0, month_previous: 0, with_orders: 0, without_orders: 0, portal_disabled: 0 };
      }
      const { data, error } = await supabase.rpc("get_customer_stats" as never, {
        p_company_id: effectiveCompany.id,
      } as never);
      if (error) throw error;
      return data as unknown as CustomerStats;
    },
    enabled: !!effectiveCompany?.id,
    staleTime: 2 * 60 * 1000,
  });

  // log eventuale errore KPI (aiuta debug se la RPC non è deployata)
  useEffect(() => {
    if (statsError) logger.error("KPI stats error:", statsError);
  }, [statsError]);

  // ── Reset page on filter change ────────────────────────
  const resetPage = () => setPage(0);
  const wrapSet = <T,>(setter: (v: T) => void) => (v: T) => { setter(v); resetPage(); };

  // ── RPC params ─────────────────────────────────────────
  const rpcParams = useMemo(() => ({
    p_company_id: effectiveCompany?.id ?? "",
    p_search: searchQuery || null,
    p_salesperson_id: filterSalesperson !== "all" && filterSalesperson !== "none" ? filterSalesperson : null,
    p_salesperson_none: filterSalesperson === "none",
    p_has_orders: filterOrders,
    p_sort_field: sortField,
    p_sort_dir: sortDir,
    p_offset: page * pageSize,
    p_limit: pageSize,
    p_date_from: filterDateFrom ? new Date(filterDateFrom + "T00:00:00").toISOString() : null,
    p_date_to: filterDateTo ? new Date(filterDateTo + "T23:59:59").toISOString() : null,
    p_has_phone: filterHasPhone,
    p_has_fiscal_code: filterHasFC,
    p_has_site_address: filterHasSite,
    p_portal_state: filterPortal,
    p_customer_type: divisione,
  }), [
    effectiveCompany?.id,
    divisione,
    searchQuery,
    filterSalesperson,
    filterOrders,
    sortField,
    sortDir,
    page,
    pageSize,
    filterDateFrom,
    filterDateTo,
    filterHasPhone,
    filterHasFC,
    filterHasSite,
    filterPortal,
  ]);

  const { data: paginatedData, isLoading, isError, error: listError } = useQuery({
    queryKey: queryKeys.customersList.list(
      effectiveCompany?.id, searchQuery, filterSalesperson, filterOrders,
      sortField, sortDir, page, pageSize,
      filterDateFrom, filterDateTo, filterHasPhone, filterHasFC, filterHasSite, filterPortal,
      divisione,
    ),
    queryFn: async (): Promise<PaginatedResult> => {
      if (!effectiveCompany?.id) return { rows: [], total_count: 0 };
      const { data, error } = await supabase.rpc("get_customers_paginated" as never, rpcParams as never);
      if (error) throw error;
      return data as unknown as PaginatedResult;
    },
    enabled: !!effectiveCompany?.id,
    staleTime: 3 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    placeholderData: (prev: PaginatedResult | undefined) => prev,
  });

  const customers = useMemo(() => paginatedData?.rows ?? [], [paginatedData?.rows]);
  const totalCount = paginatedData?.total_count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  // Clear selection on page change / data change
  useEffect(() => { setSelectedIds(new Set()); }, [page, pageSize, searchQuery, filterSalesperson, filterOrders, filterDateFrom, filterDateTo, filterHasPhone, filterHasFC, filterHasSite, filterPortal, divisione]);

  // ── Active filters count (for badge) ───────────────────
  const activeFiltersCount = useMemo(() => {
    let n = 0;
    if (filterSalesperson !== "all") n++;
    if (filterOrders !== "all") n++;
    if (filterDateFrom) n++;
    if (filterDateTo) n++;
    if (filterHasPhone !== "all") n++;
    if (filterHasFC !== "all") n++;
    if (filterHasSite !== "all") n++;
    if (filterPortal !== "all") n++;
    return n;
  }, [filterSalesperson, filterOrders, filterDateFrom, filterDateTo, filterHasPhone, filterHasFC, filterHasSite, filterPortal]);

  const clearAllFilters = () => {
    setSearchQuery("");
    setFilterSalesperson("all");
    setFilterOrders("all");
    setFilterDateFrom("");
    setFilterDateTo("");
    setFilterHasPhone("all");
    setFilterHasFC("all");
    setFilterHasSite("all");
    setFilterPortal("all");
    setPage(0);
  };

  // ── Inline salesperson assignment ──────────────────────
  const assignSalespersonMutation = useMutation({
    mutationFn: async ({ customerId, salespersonId }: { customerId: string; salespersonId: string | null }) => {
      const { error } = await supabase
        .from("profiles")
        .update({ salesperson_id: salespersonId })
        .eq("id", customerId)
        .eq("company_id", effectiveCompany!.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.customersList.all });
    },
    onError: (e) => {
      toast({
        title: t("Errore"),
        description: e instanceof Error ? e.message : t("Impossibile assegnare il venditore"),
        variant: "destructive",
      });
    },
  });

  // ── Bulk assign ────────────────────────────────────────
  const bulkAssignMutation = useMutation({
    mutationFn: async ({ ids, salespersonId }: { ids: string[]; salespersonId: string | null }) => {
      const { data, error } = await supabase.rpc("bulk_assign_salesperson" as never, {
        p_company_id: effectiveCompany!.id,
        p_customer_ids: ids,
        p_salesperson_id: salespersonId,
      } as never);
      if (error) throw error;
      return data as unknown as number;
    },
    onSuccess: (count) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.customersList.all });
      toast({
        title: t("Venditore assegnato"),
        description: `${count ?? 0} clienti aggiornati.`,
      });
      setBulkAssignOpen(false);
      setSelectedIds(new Set());
    },
    onError: (e) => {
      toast({
        title: t("Errore"),
        description: e instanceof Error ? e.message : t("Assegnazione massiva fallita"),
        variant: "destructive",
      });
    },
  });

  // ── Reset password ─────────────────────────────────────
  const resetPasswordMutation = useMutation({
    mutationFn: async (customerId: string) => {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Non autenticato");

      const response = await fetch(
        `${SUPABASE_URL}/functions/v1/reset-customer-password`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ customer_id: customerId }),
        }
      );
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "Errore durante il reset della password");
      return data as { success: boolean; newPassword: string; customer: ResetPasswordResult["customer"] };
    },
    onSuccess: (data, customerId) => {
      const customer = customers.find((c) => c.id === customerId);
      setResetPasswordDialog({ open: true, customer: customer || null, newPassword: data.newPassword, copied: false });
    },
    onError: (e) => {
      toast({
        title: t("Errore"),
        description: e instanceof Error ? e.message : t("Impossibile resettare la password"),
        variant: "destructive",
      });
    },
  });

  const handleCopyPassword = async () => {
    if (resetPasswordDialog.newPassword) {
      await navigator.clipboard.writeText(resetPasswordDialog.newPassword);
      setResetPasswordDialog((prev) => ({ ...prev, copied: true }));
      toast({ title: t("Copiato"), description: t("Password copiata negli appunti") });
    }
  };

  // ── Delete (single) ────────────────────────────────────
  const deleteCustomerMutation = useMutation({
    mutationFn: async (customerId: string) => {
      const { data, error } = await supabase.functions.invoke("delete-company-user", {
        body: { userId: customerId },
      });
      if (error) {
        let errorMessage = "Errore durante l'eliminazione";
        try {
          const ctx = (error as { context?: unknown }).context;
          let errBody: { error?: string } | null = null;
          if (ctx instanceof Response) errBody = await ctx.json();
          if (errBody?.error) errorMessage = errBody.error;
        } catch {
          if (error.message && !error.message.includes("non-2xx")) errorMessage = error.message;
        }
        throw new Error(errorMessage);
      }
      if (data?.error) throw new Error(data.error);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.customersList.all });
      toast({ title: t("Cliente eliminato"), description: t("Il cliente è stato eliminato con successo") });
    },
    onError: (e) => {
      toast({
        title: t("Errore"),
        description: e instanceof Error ? e.message : t("Impossibile eliminare il cliente"),
        variant: "destructive",
      });
    },
  });

  // ── Bulk delete ────────────────────────────────────────
  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const errors: string[] = [];
      let success = 0;
      for (const id of ids) {
        try {
          const { data, error } = await supabase.functions.invoke("delete-company-user", {
            body: { userId: id },
          });
          if (error) {
            let msg = "Errore";
            try {
              const ctx = (error as { context?: unknown }).context;
              if (ctx instanceof Response) {
                const body = await ctx.json();
                msg = body?.error ?? msg;
              }
            } catch { /* ignore */ }
            errors.push(msg);
            continue;
          }
          if (data?.error) { errors.push(String(data.error)); continue; }
          success++;
        } catch (e) {
          errors.push(e instanceof Error ? e.message : "Errore");
        }
      }
      return { success, errors };
    },
    onSuccess: ({ success, errors }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.customersList.all });
      setBulkDeleteOpen(false);
      setSelectedIds(new Set());
      // Il motivo vero arriva dal server (già in italiano): prima qui c'era una
      // frase fissa sugli «ordini associati» che copriva qualunque errore, e il
      // 21/12/2026 ha nascosto per tre settimane un guasto della cancellazione.
      const motivi = [...new Set(errors)];
      toast({
        title: t("Eliminati {n} clienti", { n: success }),
        description: errors.length > 0
          ? motivi.join(" · ")
          : t("Tutti i clienti selezionati sono stati eliminati."),
        variant: errors.length > 0 ? "destructive" : "default",
      });
    },
    onError: (e) => {
      toast({
        title: t("Errore"),
        description: e instanceof Error ? e.message : t("Eliminazione massiva fallita"),
        variant: "destructive",
      });
    },
  });

  // ── Sort toggle ────────────────────────────────────────
  const toggleSort = (field: SortField) => {
    // Cambiando colonna si scrivono colonna e verso insieme: una scrittura sola.
    if (sortField === field) filtriUrl.imposta("verso", sortDir === "asc" ? "desc" : "asc");
    else filtriUrl.impostaPiu({ ordina: field, verso: "asc" });
    setPage(0);
  };

  // ── Fetch all filtered customers (for export / bulk ops) ──
  const fetchAllFiltered = useCallback(async (): Promise<CustomerWithOrders[]> => {
    if (!effectiveCompany?.id) return [];
    const { data, error } = await supabase.rpc("get_customers_paginated" as never, {
      ...rpcParams,
      p_offset: 0,
      p_limit: 100000,
    } as never);
    if (error) throw error;
    return (data as unknown as PaginatedResult).rows ?? [];
  }, [effectiveCompany?.id, rpcParams]);

  // ── Export CSV ─────────────────────────────────────────
  const buildCsvRows = (rows: CustomerWithOrders[]) => {
    const header = [
      "Tipo", "Ragione sociale", "Nome", "Cognome", "Email", "Telefono", "Codice Fiscale / P.IVA",
      "Indirizzo", "CAP", "Città", "Provincia",
      "Indirizzo Cantiere", "CAP Cantiere", "Città Cantiere", "Provincia Cantiere",
      "Note", "N. Ordini", "Data Inserimento", "Venditore", "Accesso Portale",
    ];
    const csvRows = [header];
    rows.forEach((c) => {
      const sp = c.salesperson_id ? salespersonMap.get(c.salesperson_id) : null;
      const firstClean = (c.first_name ?? "").trim();
      const lastClean = (c.last_name ?? "").trim();
      csvRows.push([
        c.is_business ? "Azienda" : "Persona",
        c.business_name ?? "",
        (firstClean === "—" || firstClean === "-") ? "" : firstClean,
        (lastClean === "—" || lastClean === "-") ? "" : lastClean,
        formatCustomerEmail(c.email) ?? "",
        formatPhone(c.phone) ?? "",
        c.fiscal_code || "",
        c.address || "",
        c.postal_code || "",
        c.city || "",
        c.province || "",
        c.site_address || "",
        c.site_postal_code || "",
        c.site_city || "",
        c.site_province || "",
        c.notes || "",
        String(c.order_count),
        c.created_at ? format(new Date(c.created_at), "dd/MM/yyyy") : "",
        sp ? `${sp.first_name} ${sp.last_name}` : "",
        c.portal_disabled ? "No" : "Sì",
      ]);
    });
    return csvRows;
  };

  const downloadCSV = (rows: CustomerWithOrders[], fileName: string) => {
    const csvRows = buildCsvRows(rows);
    const csv = csvRows.map((r) => r.map((v) => escapeCsvCell(v, ";")).join(";")).join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadExcel = async (rows: CustomerWithOrders[], fileName: string) => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Clienti");
    const csvRows = buildCsvRows(rows);
    // Anti formula-injection anche su XLSX (come il path CSV): neutralizza le
    // celle "attive" (= + - @) prima di scriverle nel foglio.
    ws.addRows(csvRows.map((r) => r.map((v) => neutralizeXlsxCell(v))));
    // Header style
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEEEEE" } };
    ws.columns.forEach((col) => {
      let max = 10;
      if (col.eachCell) {
        col.eachCell({ includeEmpty: true }, (cell) => {
          const v = cell.value ? String(cell.value) : "";
          max = Math.max(max, Math.min(v.length + 2, 40));
        });
      }
      col.width = max;
    });
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadPDF = async (rows: CustomerWithOrders[], fileName: string) => {
    const jsPDFModule = await import("jspdf");
    const jsPDF = jsPDFModule.default ?? jsPDFModule.jsPDF;
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
    doc.setFontSize(14);
    doc.text(`Elenco Clienti — ${format(new Date(), "dd/MM/yyyy HH:mm", { locale: dateFnsCampo() })}`, 40, 40);
    doc.setFontSize(9);

    const columns = ["Nome", "Email", "Telefono", "CF", "N. Ordini"];
    const startY = 70;
    const colW = [160, 220, 130, 140, 60];
    let y = startY;

    // Header row
    doc.setFont("helvetica", "bold");
    let x = 40;
    columns.forEach((c, i) => {
      doc.text(c, x + 4, y);
      x += colW[i];
    });
    y += 16;
    doc.setFont("helvetica", "normal");

    rows.forEach((c) => {
      if (y > 550) {
        doc.addPage();
        y = startY;
      }
      x = 40;
      const line = [
        truncate(formatDisplayName(c), 30),
        truncate(formatCustomerEmail(c.email) ?? "", 35),
        truncate(formatPhone(c.phone) ?? "", 20),
        truncate(c.fiscal_code ?? "", 20),
        String(c.order_count),
      ];
      line.forEach((v, i) => {
        doc.text(v, x + 4, y);
        x += colW[i];
      });
      y += 14;
    });

    doc.save(fileName);
  };

  const handleExport = async (format: "csv" | "xlsx" | "pdf", scope: "page" | "all" | "selected") => {
    const companyId = effectiveCompany?.id;
    if (!canExportClients || !companyId) return;
    try {
      let rows: CustomerWithOrders[] = [];
      if (scope === "page") rows = customers;
      else if (scope === "selected") rows = customers.filter((c) => selectedIds.has(c.id));
      else rows = await fetchAllFiltered();

      if (!rows.length) {
        toast({ title: t("Nessun cliente"), description: t("Non ci sono clienti da esportare."), variant: "destructive" });
        return;
      }

      // Prima il registro, poi il file: senza registrazione non parte.
      const acceso = (valore: string) => (valore === "all" ? null : valore);
      await registraEsportazioneCrm({
        companyId,
        oggetto: "clienti",
        formato: format,
        righe: rows.length,
        filtri: {
          ambito: scope === "page" ? "pagina corrente" : scope === "selected" ? "selezionati" : "tutti i filtrati",
          ricerca: searchQuery,
          venditore: acceso(filterSalesperson),
          commesse: acceso(filterOrders),
          telefono: acceso(filterHasPhone),
          codice_fiscale: acceso(filterHasFC),
          cantiere: acceso(filterHasSite),
          portale: acceso(filterPortal),
          dal: filterDateFrom,
          al: filterDateTo,
        },
      });

      const stamp = formatDate(new Date(), "yyyy-MM-dd");
      const base = `clienti-${scope}-${stamp}`;
      if (format === "csv") downloadCSV(rows, `${base}.csv`);
      else if (format === "xlsx") await downloadExcel(rows, `${base}.xlsx`);
      else await downloadPDF(rows, `${base}.pdf`);

      toast({ title: t("Export generato"), description: t("{n} clienti esportati in {format}.", { n: rows.length, format: format.toUpperCase() }) });
    } catch (e) {
      toast({
        title: t("Errore export"),
        description: messaggioEsportazioneNonRiuscita(e),
        variant: "destructive",
      });
    }
  };

  // date-fns format wrapper (per non dover importare due volte)
  const formatDate = (d: Date, pattern: string) => format(d, pattern);

  // ── Import handler ─────────────────────────────────────
  const handleCustomersImport = useCallback(
    async (
      rows: Record<string, string>[],
      options: ImportOptions,
    ): Promise<{ success: number; errors: string[] }> => {
      if (!effectiveCompany?.id) return { success: 0, errors: ["Azienda non trovata"] };
      let success = 0;
      const errors: string[] = [];

      // Pre-fetch existing emails for dedup (solo se opzione attiva)
      let existingEmails = new Set<string>();
      if (options.skip_duplicates_by_email) {
        try {
          const { data } = await supabase
            .from("profiles")
            .select("email")
            .eq("company_id", effectiveCompany.id);
          existingEmails = new Set(
            (data ?? []).map((r) => String(r.email ?? "").toLowerCase()).filter(Boolean),
          );
        } catch { /* fallback: no dedup */ }
      }

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        try {
          // Detect azienda vs persona: se business_name è valorizzato → azienda
          const businessName = row.business_name?.trim();
          const isBusinessRow = !!businessName;

          if (!isBusinessRow) {
            if (!row.first_name?.trim()) { errors.push(`Riga ${i + 1}: Nome mancante (per aziende usa "Ragione Sociale")`); continue; }
            if (!row.last_name?.trim()) { errors.push(`Riga ${i + 1}: Cognome mancante`); continue; }
          }

          const emailLower = row.email?.trim().toLowerCase() || "";
          if (options.create_portal_account && !emailLower) {
            errors.push(`Riga ${i + 1}: Email mancante per creare l'accesso al portale`);
            continue;
          }
          if (emailLower && options.skip_duplicates_by_email && existingEmails.has(emailLower)) {
            continue;
          }

          const cleanPhone = row.phone
            ?.replace(/[\u200B-\u200D\uFEFF]/g, "")
            .replace(/\s+/g, " ")
            .trim() || null;

          const { data, error: fnError } = await supabase.functions.invoke("create-customer", {
            body: {
              is_business: isBusinessRow,
              business_name: businessName || null,
              first_name: row.first_name?.trim() || "",
              last_name: row.last_name?.trim() || "",
              email: emailLower || null,
              phone: cleanPhone,
              fiscal_code: row.fiscal_code?.trim() || null,
              vat_number: row.vat_number?.trim() || null,
              address: row.address?.trim() || null,
              city: row.city?.trim() || null,
              postal_code: row.postal_code?.trim() || null,
              province: row.province?.trim().toUpperCase() || null,
              country: row.country?.trim() || null,
              site_address: row.site_address?.trim() || null,
              site_city: row.site_city?.trim() || null,
              site_postal_code: row.site_postal_code?.trim() || null,
              site_province: row.site_province?.trim().toUpperCase() || null,
              notes: row.notes?.trim() || null,
              company_id: effectiveCompany.id,
              create_portal_account: options.create_portal_account,
              send_welcome_email: options.send_welcome_email,
            },
          });
          if (fnError) {
            let errBody: { error?: string; message?: string } | null = null;
            try {
              const ctx = (fnError as { context?: unknown }).context;
              if (ctx instanceof Response) errBody = await ctx.json();
            } catch { /* ignore */ }
            throw new Error(errBody?.error ?? errBody?.message ?? fnError.message ?? "Errore");
          }
          if (data?.error) throw new Error(data.error);
          if (emailLower) existingEmails.add(emailLower);
          success++;
        } catch (err) {
          errors.push(`Riga ${i + 1} (${row.email || ""}): ${err instanceof Error ? err.message : "Errore"}`);
        }
      }

      queryClient.invalidateQueries({ queryKey: queryKeys.customersList.all });
      return { success, errors };
    },
    [effectiveCompany?.id, queryClient],
  );

  const handleInlineSalesperson = (customerId: string, value: string) => {
    assignSalespersonMutation.mutate({
      customerId,
      salespersonId: value === "none" ? null : value,
    });
  };

  // ── Selection logic ────────────────────────────────────
  const allSelectedOnPage = customers.length > 0 && customers.every((c) => selectedIds.has(c.id));
  const someSelectedOnPage = customers.some((c) => selectedIds.has(c.id));
  const togglePageSelection = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelectedOnPage) {
        customers.forEach((c) => next.delete(c.id));
      } else {
        customers.forEach((c) => next.add(c.id));
      }
      return next;
    });
  };
  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  // ── Trend for KPI ─────────────────────────────────────
  const trend = useMemo(() => {
    if (!stats) return null;
    const { month_current, month_previous } = stats;
    if (month_previous === 0) {
      return month_current > 0 ? { value: 100, positive: true } : null;
    }
    const pct = Math.round(((month_current - month_previous) / month_previous) * 100);
    return { value: Math.abs(pct), positive: pct >= 0 };
  }, [stats]);

  const rangeStart = totalCount === 0 ? 0 : page * pageSize + 1;
  const rangeEnd = Math.min((page + 1) * pageSize, totalCount);
  const anomalyRows = useMemo(() => (
    customers
      .map((customer) => {
        const anomalies = getCustomerAnomalies(customer);
        return {
          customer,
          fullName: formatDisplayName(customer),
          anomalies,
          severity: getWorstSeverity(anomalies),
        };
      })
      .filter((row) => row.anomalies.length > 0)
  ), [customers]);
  const anomalyTotals = useMemo(() => ({
    total: anomalyRows.length,
    high: anomalyRows.filter((row) => row.severity === "high").length,
    medium: anomalyRows.filter((row) => row.severity === "medium").length,
    low: anomalyRows.filter((row) => row.severity === "low").length,
  }), [anomalyRows]);
  const topAnomalyRows = useMemo(() => {
    const weight: Record<CustomerAnomalySeverity | "ok", number> = { high: 0, medium: 1, low: 2, ok: 3 };
    return [...anomalyRows]
      .sort((a, b) => weight[a.severity] - weight[b.severity] || b.anomalies.length - a.anomalies.length)
      .slice(0, 3);
  }, [anomalyRows]);

  // ── Render ─────────────────────────────────────────────
  return (
    // 25/11/2026: blocchi a 16px l'uno dall'altro anche da tablet (erano 24).
    <div className="space-y-4">
      {/* Header */}
      <div className="testata-pagina rounded-2xl border border-slate-200 bg-gradient-to-br from-white via-white to-orange-50/40 px-3 py-3 sm:py-5 shadow-sm sm:px-6 dark:border-border">
        <div className="flex flex-col gap-3 sm:gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-eic-amber text-white shadow-[0_4px_12px_rgba(249,115,22,0.3)]">
              <Users className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            {/* Da tablet Clienti/Committenti sta accanto al titolo (25/11/2026): era una riga sotto. */}
            <div className="min-w-0 sm:flex sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-1">
              <h1 className="text-lg font-bold leading-tight tracking-tight text-foreground sm:text-xl">
                {sonoCommittenti ? t("Committenti") : t("Clienti")}
              </h1>
              <p className="hidden sm:block mt-0.5 text-sm text-slate-500 dark:text-muted-foreground">
                {sonoCommittenti
                  ? t("Le imprese che ti passano lavori in appalto: contratto, listino concordato e lavori che ti danno.")
                  : t("Gestisci anagrafica, ordini, accessi al portale e import da file o AI.")}
              </p>
              {moduloAppaltatori && (
                <div className="mt-2 inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-medium dark:border-white/15 dark:bg-transparent sm:mt-0">
                  {([
                    { v: "privato" as const, label: t("Clienti") },
                    { v: "appaltatore" as const, label: t("Committenti") },
                  ]).map(({ v, label }) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={divisione === v}
                      onClick={() => cambiaDivisione(v)}
                      className={cn(
                        "rounded-md border px-3 py-1.5 transition-colors sm:py-1 max-sm:min-h-9 max-sm:px-4 max-sm:text-[13px]",
                        divisione === v ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "border-transparent text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:bg-muted",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Importa ed Esporta in un menu solo (prima due bottoni). Niente
              export su telefono né senza «Esporta Clienti»; niente import da
              telefono (il menu si vede da 640px). */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" aria-label={t("Importa ed esporta clienti")} className="hidden h-8 w-8 sm:inline-flex">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onClick={() => setImportOpen(true)}>
                <Upload className="h-4 w-4 mr-2" /> {t("Importa clienti")}
                <Sparkles className="ml-auto h-3.5 w-3.5 text-primary" />
              </DropdownMenuItem>
              {!isMobile && canExportClients && (
                <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-[11px]">{t("Pagina corrente")}</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => handleExport("csv", "page")}>
                  <FileText className="h-4 w-4 mr-2" /> CSV
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport("xlsx", "page")}>
                  <FileSpreadsheet className="h-4 w-4 mr-2" /> Excel
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport("pdf", "page")}>
                  <FileText className="h-4 w-4 mr-2" /> PDF
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-[11px]">{t("Tutti i filtrati")}</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => handleExport("csv", "all")}>
                  <FileText className="h-4 w-4 mr-2" /> CSV
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport("xlsx", "all")}>
                  <FileSpreadsheet className="h-4 w-4 mr-2" /> Excel
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport("pdf", "all")}>
                  <FileText className="h-4 w-4 mr-2" /> PDF
                </DropdownMenuItem>
                {selectedIds.size > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel className="text-[11px]">{t("Solo {n} selezionati", { n: selectedIds.size })}</DropdownMenuLabel>
                    <DropdownMenuItem onClick={() => handleExport("csv", "selected")}>
                      <FileText className="h-4 w-4 mr-2" /> CSV
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => handleExport("xlsx", "selected")}>
                      <FileSpreadsheet className="h-4 w-4 mr-2" /> Excel
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => handleExport("pdf", "selected")}>
                      <FileText className="h-4 w-4 mr-2" /> PDF
                    </DropdownMenuItem>
                  </>
                )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* I numeri dell'appalto: ha senso solo nella divisione committenti, e
              solo per chi vede gli importi delle commesse (è la rotta a
              chiederlo). */}
          {sonoCommittenti && customerPermissions.canViewOrderAmounts && (
            <Button asChild size="sm" variant="outline">
              <Link to="/azienda/committenti/numeri">
                <TrendingUp className="mr-1.5 h-4 w-4" />
                <span className="hidden sm:inline">{t("I numeri")}</span>
              </Link>
            </Button>
          )}

          {/* New customer — la rotta chiede canEditCustomers: senza, il bottone
              portava a una pagina «Accesso negato». */}
          {canEditCustomers ? (
            <Button asChild size="sm" variant="brand" className="h-8 px-3 text-xs">
              <Link to={sonoCommittenti ? "/azienda/clienti/nuovo?tipo=committente" : "/azienda/clienti/nuovo"}>
                <Plus className="mr-1.5 h-4 w-4" />
                <span className="sm:hidden">{t("Nuovo")}</span>
                <span className="hidden sm:inline">{t("Nuovo Cliente")}</span>
              </Link>
            </Button>
          ) : (
            <Button size="sm" variant="brand" className="h-8 px-3 text-xs" disabled title={customerPermissions.solaLettura ? t("Sei in sola lettura") : t("Non hai il permesso di modifica")}>
              <Plus className="mr-1.5 h-4 w-4" />
              <span className="sm:hidden">{t("Nuovo")}</span>
              <span className="hidden sm:inline">{t("Nuovo Cliente")}</span>
            </Button>
          )}
          </div>
        </div>
      </div>

      {/* Testata navy famiglia (come Costi/Commesse/Personale/Assistenza):
          i numeri dell'anagrafica clienti. "Con ordini"/"Solo anagrafica"
          restano nascosti su mobile (una riga pulita coi 2 principali). */}
      {/* Mobile no: i numeri erano già nascosti e restava un riquadro blu vuoto
          con scritto «Clienti». */}
      {/* Senza l'etichetta «Clienti»: ripeteva il titolo della pagina. */}
      {/* 25/11/2026: i quattro numeri su una riga sola (87 → 34px); la nota di ogni
          numero è nel suo titolo, la variazione del mese resta scritta. */}
      <div className="eic-riepilogo hidden px-3 py-1.5 sm:block">
        {statsLoading ? (
          <div className="flex items-center gap-6 py-0.5">
            {[...Array(4)].map((_, i) => (
              <Skeleton key={i} className="h-4 w-28" />
            ))}
          </div>
        ) : statsError ? (
          <div className="flex items-center gap-2 text-sm">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
            <p className="font-semibold text-foreground">{t("Dashboard non disponibile")}</p>
            <p className="truncate text-xs text-muted-foreground">
              {statsError instanceof Error ? statsError.message : t("Errore statistiche")}
            </p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
            {([
              { label: t("Totale clienti"), value: stats?.total ?? 0, sub: "in anagrafica", icon: Users, tone: "text-muted-foreground" },
              {
                label: t("Nuovi questo mese"),
                value: stats?.month_current ?? 0,
                sub: trend != null ? `${trend.positive ? "+" : ""}${trend.value}% vs mese scorso` : "vs mese scorso",
                icon: UserPlus,
                tone: "text-emerald-600 dark:text-emerald-300",
                subScritta: trend != null,
              },
              { label: t("Con ordini"), value: stats?.with_orders ?? 0, sub: "almeno 1 ordine", icon: ShoppingBag, tone: "text-muted-foreground" },
              { label: t("Senza accesso al portale"), value: stats?.portal_disabled ?? 0, sub: "clienti con accesso disattivato", icon: ShieldOff, tone: "text-muted-foreground" },
            ]).map(({ label, value, sub, icon: Icon, tone, subScritta }) => (
              <span key={label} title={sub} className="flex min-w-0 items-center gap-2 text-sm">
                <Icon className={cn("h-3.5 w-3.5 shrink-0", tone)} />
                <span className="text-muted-foreground">{label}</span>
                <span className="text-lg font-semibold tabular-nums leading-6 text-[color:var(--blu)]">{value}</span>
                {subScritta && <span className="text-[11px] text-muted-foreground">{sub}</span>}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Search + Filters — pattern uniformato a OrdersFilters (Commesse):
          Mobile: search + Filtri avanzati sempre visibili → toggle "Filtri rapidi" mostra 2 select
          Desktop: tutto inline una riga */}
      {/* Da tablet una riga sola sullo sfondo, come in Commesse: era un
          riquadro su due righe per la ricerca e due tendine. */}
      <div className="sm:flex sm:items-center sm:gap-2 sm:overflow-x-auto sm:pb-1">
        {/* Riga 1: Search + Filtri avanzati button + Clear */}
        <div className="flex items-center gap-2 sm:contents">
          <div className={RICERCA_BARRA}>
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder={t("Cerca cliente…")}
              value={searchQuery}
              onChange={(e) => wrapSet(setSearchQuery)(e.target.value)}
              className="pl-8 pr-9 h-10 sm:h-8 sm:text-xs max-sm:h-9 max-sm:bg-white dark:max-sm:bg-card"
              aria-label={t("Cerca per nome, email, telefono o codice fiscale")}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => wrapSet(setSearchQuery)("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-muted"
                aria-label={t("Pulisci ricerca")}
              >
                <X className="h-3.5 w-3.5 text-muted-foreground" />
              </button>
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            className="tap-compact relative h-10 sm:h-8 sm:px-2.5 sm:text-xs shrink-0 max-sm:h-9 max-sm:bg-white sm:order-last dark:max-sm:bg-card"
            onClick={() => setAdvOpen(true)}
            aria-label={t("Apri filtri avanzati")}
            title={t("Filtri avanzati")}
          >
            <Filter className="h-4 w-4 sm:mr-1.5 sm:h-3.5 sm:w-3.5" />
            <span className="hidden sm:inline">{t("Filtri avanzati")}</span>
            {activeFiltersCount > 0 && (
              <Badge className="ml-1 sm:ml-2 h-5 min-w-[20px] px-1 text-[10px] bg-primary flex items-center justify-center">
                {activeFiltersCount}
              </Badge>
            )}
          </Button>
          {activeFiltersCount > 0 && (
            <Button
              variant="ghost"
              size="icon"
              onClick={clearAllFilters}
              className="text-muted-foreground h-10 w-10 sm:h-8 sm:w-8 shrink-0 sm:order-last"
              aria-label={t("Azzera tutti i filtri")}
              title={t("Azzera filtri")}
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>

        {/* Toggle "Filtri rapidi" — solo mobile (su desktop i 2 select sono sempre visibili) */}
        <button
          type="button"
          onClick={() => setQuickFiltersOpen((v) => !v)}
          // Mobile no: una riga in più sotto la ricerca per due filtri poco usati.
          className="mt-2 hidden w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:text-muted-foreground dark:hover:bg-muted"
          aria-expanded={quickFiltersOpen}
          aria-label={t("Apri filtri rapidi")}
        >
          <span className="flex items-center gap-1.5">
            <UserCheck className="h-3.5 w-3.5 text-slate-400" />
            {t("Filtri rapidi")}
            {(filterSalesperson !== "all" || filterOrders !== "all") && (
              <span className="bg-orange-500 text-white text-[10px] rounded-full w-4 h-4 inline-flex items-center justify-center font-bold">
                {[filterSalesperson !== "all", filterOrders !== "all"].filter(Boolean).length}
              </span>
            )}
          </span>
          <ChevronDown className={cn("h-3.5 w-3.5 text-slate-400 transition-transform", quickFiltersOpen && "rotate-180")} />
        </button>

        {/* Filtri rapidi (Venditore + Ordini): collapsed mobile, sempre visibili desktop */}
        <div className={cn(
          "mt-2 grid grid-cols-2 gap-2 sm:contents",
          !quickFiltersOpen && "max-sm:hidden",
        )}>
          <Select value={filterSalesperson} onValueChange={wrapSet(setFilterSalesperson)}>
            <SelectTrigger aria-label={t("Filtra clienti per venditore")} className="w-full h-10 sm:h-8 sm:w-[180px] sm:text-xs min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <UserCheck className="h-4 w-4 shrink-0 text-muted-foreground" />
                <SelectValue placeholder={t("Venditore")} />
              </div>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("Tutti i venditori")}</SelectItem>
              <SelectItem value="none">{t("Senza venditore")}</SelectItem>
              {salespeople.map((sp) => (
                <SelectItem key={sp.id} value={sp.id}>
                  {sp.first_name} {sp.last_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={filterOrders} onValueChange={wrapSet(setFilterOrders)}>
            <SelectTrigger aria-label={t("Filtra clienti per presenza di ordini")} className="w-full h-10 sm:h-8 sm:w-[160px] sm:text-xs min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <ClipboardList className="h-4 w-4 shrink-0 text-muted-foreground" />
                <SelectValue placeholder={t("Ordini")} />
              </div>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("Tutti")}</SelectItem>
              <SelectItem value="with">{t("Con ordini")}</SelectItem>
              <SelectItem value="without">{t("Senza ordini")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <span className="hidden shrink-0 sm:inline-flex"><SceltaColonne colonne={colonneClienti} compatto /></span>
      </div>

      <Sheet open={advOpen} onOpenChange={setAdvOpen}>
        <SheetContent side="right" className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b px-5 py-4 pr-12 text-left">
            <SheetTitle>{t("Filtri avanzati")}</SheetTitle>
            <SheetDescription>
              {t("Affina l'anagrafica clienti per dati di contatto, cantiere, portale e date di inserimento.")}
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto px-5 py-5">
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase text-muted-foreground">{t("Data dal")}</Label>
                  <Input
                    type="date"
                    value={filterDateFrom}
                    onChange={(e) => wrapSet(setFilterDateFrom)(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold uppercase text-muted-foreground">{t("Data al")}</Label>
                  <Input
                    type="date"
                    value={filterDateTo}
                    onChange={(e) => wrapSet(setFilterDateTo)(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase text-muted-foreground">{t("Telefono")}</Label>
                <Select value={filterHasPhone} onValueChange={wrapSet((v: string) => setFilterHasPhone(v as YesNoAll))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Tutti")}</SelectItem>
                    <SelectItem value="yes">{t("Con telefono")}</SelectItem>
                    <SelectItem value="no">{t("Senza telefono")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase text-muted-foreground">{t("Codice Fiscale / P.IVA")}</Label>
                <Select value={filterHasFC} onValueChange={wrapSet((v: string) => setFilterHasFC(v as YesNoAll))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Tutti")}</SelectItem>
                    <SelectItem value="yes">{t("Con CF/P.IVA")}</SelectItem>
                    <SelectItem value="no">{t("Senza CF/P.IVA")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase text-muted-foreground">{t("Indirizzo cantiere")}</Label>
                <Select value={filterHasSite} onValueChange={wrapSet((v: string) => setFilterHasSite(v as YesNoAll))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Tutti")}</SelectItem>
                    <SelectItem value="yes">{t("Con cantiere")}</SelectItem>
                    <SelectItem value="no">{t("Senza cantiere")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold uppercase text-muted-foreground">{t("Stato portale")}</Label>
                <Select value={filterPortal} onValueChange={wrapSet((v: string) => setFilterPortal(v as PortalState))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Tutti")}</SelectItem>
                    <SelectItem value="active">{t("Con accesso portale")}</SelectItem>
                    <SelectItem value="disabled">{t("Solo anagrafica")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <SheetFooter className="border-t px-5 py-4 sm:justify-between">
            <Button
              variant="outline"
              onClick={clearAllFilters}
              disabled={activeFiltersCount === 0 && !searchQuery}
            >
              {t("Azzera filtri")}
            </Button>
            <Button onClick={() => setAdvOpen(false)}>
              {t("Applica")}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {/* Analisi anomalie: strumento da scrivania → nascosto su mobile
          ("il troppo non va bene" sul telefono). */}
      {customers.length > 0 && anomalyTotals.total > 0 && (
        <Card className="hidden md:block border-amber-200 bg-amber-50/40 dark:border-amber-500/30 dark:bg-amber-950/10">
          {/* 25/11/2026: più bassa (77 → ~44px): ogni cliente su una riga sola. */}
          <CardContent className="py-1.5">
            <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-foreground" title={t("Controllo operativo sui clienti visibili: dati mancanti, portale, venditore e cantiere.")}>{t("Anomalie clienti")}</h2>
                  <Badge variant="outline" className="border-red-300 bg-white text-red-700 dark:border-red-500/30 dark:bg-card dark:text-red-300">{t("{n} critiche", { n: anomalyTotals.high ?? 0 })}</Badge>
                  <Badge variant="outline" className="border-amber-300 bg-white text-amber-700 dark:border-amber-500/30 dark:bg-card dark:text-amber-300">{t("{n} da gestire", { n: anomalyTotals.medium ?? 0 })}</Badge>
                  <Badge variant="outline" className="border-slate-300 bg-white text-slate-700 dark:border-border dark:bg-card dark:text-muted-foreground">{t("{n} leggere", { n: anomalyTotals.low ?? 0 })}</Badge>
                </div>
              </div>

              <div className="grid min-w-0 flex-1 gap-2 md:grid-cols-3">
                {topAnomalyRows.map((row) => {
                  const main = row.anomalies[0];
                  const Icon = main.icon;
                  const colorClass = row.severity === "high"
                    ? "border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200"
                    : row.severity === "medium"
                      ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
                      : "border-slate-200 bg-white text-slate-800 dark:border-border dark:bg-card dark:text-foreground";
                  return (
                    <button
                      key={row.customer.id}
                      type="button"
                      onClick={() => navigate(`${schedaBase}/${row.customer.id}`)}
                      className={`flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-1 text-left transition hover:shadow-sm ${colorClass}`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="shrink-0 truncate text-xs font-semibold max-w-[55%]">{row.fullName}</span>
                      <span className="min-w-0 truncate text-[11px] opacity-80">
                        {main.label}{row.anomalies.length > 1 ? ` +${row.anomalies.length - 1}` : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Bulk action bar */}
      {selectedIds.size > 0 && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="py-3 flex flex-wrap items-center gap-3 justify-between">
            <div className="flex items-center gap-2">
              <Badge className="bg-primary text-primary-foreground">{selectedIds.size}</Badge>
              <span className="text-sm font-medium">
                {selectedIds.size === 1 ? t("cliente selezionato") : t("clienti selezionati")}
              </span>
              <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setSelectedIds(new Set())}>
                {t("Deseleziona")}
              </Button>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {canEditCustomers && (
                <Button size="sm" variant="outline" onClick={() => setBulkAssignOpen(true)}>
                  <UserCheck className="h-4 w-4 mr-1.5" />
                  {t("Assegna venditore")}
                </Button>
              )}
              {/* Niente export su telefono, né senza «Esporta Clienti». */}
              {!isMobile && canExportClients && (
                <Button size="sm" variant="outline" onClick={() => handleExport("xlsx", "selected")}>
                  <Download className="h-4 w-4 mr-1.5" />
                  {t("Esporta Excel")}
                </Button>
              )}
              {canEditCustomers && (
                <Button size="sm" variant="destructive" onClick={() => setBulkDeleteOpen(true)}>
                  <Trash2 className="h-4 w-4 mr-1.5" />
                  {t("Elimina selezionati")}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Content */}
      {isError ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <AlertTriangle className="h-12 w-12 text-destructive mb-4" />
            <h3 className="text-lg font-medium">{t("Errore nel caricamento")}</h3>
            <p className="text-muted-foreground text-center mt-2 max-w-md">
              {listError instanceof Error ? listError.message : t("Impossibile caricare la lista clienti.")}
            </p>
            <Button
              variant="outline"
              className="mt-4"
              onClick={() => queryClient.invalidateQueries({ queryKey: queryKeys.customersList.all })}
            >
              {t("Riprova")}
            </Button>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <Card>
          <CardContent className="py-6 space-y-4">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="flex items-center gap-4">
                <Skeleton className="h-8 w-8 rounded-full" />
                <Skeleton className="h-5 w-[180px]" />
                <Skeleton className="h-5 w-[200px]" />
                <Skeleton className="h-5 w-[100px]" />
                <Skeleton className="h-5 w-[60px]" />
              </div>
            ))}
          </CardContent>
        </Card>
      ) : customers.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center mb-4">
              <Users className="h-6 w-6 text-primary" />
            </div>
            <h3 className="text-lg font-medium">{t("Nessun cliente trovato")}</h3>
            <p className="text-muted-foreground mt-2 max-w-md">
              {searchQuery || activeFiltersCount > 0
                ? t("Prova a modificare i filtri o i termini di ricerca.")
                : t("Non hai ancora clienti in anagrafica. Creane uno o importa da file / AI.")}
            </p>
            <div className="flex flex-wrap gap-2 mt-4 justify-center">
              {(searchQuery || activeFiltersCount > 0) ? (
                <Button variant="outline" onClick={clearAllFilters}>{t("Azzera filtri")}</Button>
              ) : (
                <>
                  <Button asChild>
                    <Link to={sonoCommittenti ? "/azienda/clienti/nuovo?tipo=committente" : "/azienda/clienti/nuovo"}>
                      <Plus className="mr-2 h-4 w-4" />
                      {t("Aggiungi Cliente")}
                    </Link>
                  </Button>
                  <Button variant="outline" onClick={() => setImportOpen(true)}>
                    <Upload className="mr-2 h-4 w-4" />
                    {t("Importa")}
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          {/* Mobile card list */}
          <div className="sm:hidden divide-y">
            {customers.map((customer) => {
              const initials = formatInitials(customer);
              const fullName = formatDisplayName(customer);
              const cleanPhone = formatPhone(customer.phone);
              const cleanEmail = formatCustomerEmail(customer.email);
              const anomalies = getCustomerAnomalies(customer);
              const severity = getWorstSeverity(anomalies);
              const avatarColor = getAvatarColor(fullName);
              return (
                // Una riga da ~52px: nome, contatto e città, anomalie e commesse
                // a destra. Via la casella di selezione (niente azioni in blocco
                // da telefono) e il badge «Anagrafica», che non serve per trovare
                // un cliente.
                <div key={customer.id} className="flex items-center hover:bg-muted/50 active:bg-muted transition-colors">
                  <Link to={`${schedaBase}/${customer.id}`} className="tap-compact flex flex-1 items-center gap-2.5 min-w-0 px-3 py-2">
                    <Avatar className={`h-8 w-8 shrink-0 ${avatarColor}`}>
                      <AvatarFallback className="text-[11px] font-bold text-white bg-transparent">
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-sm font-semibold leading-tight">{fullName}</p>
                      <p className={cn("truncate text-xs", cleanPhone || cleanEmail ? "text-muted-foreground" : "text-amber-700 dark:text-amber-300")}>
                        {cleanPhone || cleanEmail || t("Nessun contatto")}
                        {customer.city ? ` · ${customer.city}` : ""}
                      </p>
                    </div>
                    {severity !== "ok" && (
                      <span
                        className={cn(
                          "shrink-0 text-[11px] font-medium",
                          severity === "high" ? "text-red-600 dark:text-red-300" : severity === "medium" ? "text-amber-600 dark:text-amber-300" : "text-slate-500 dark:text-muted-foreground",
                        )}
                        title={anomalies.map((a) => a.label).join(", ")}
                      >
                        {/* In parole (collaudo 23/11/2026): «⚠ 4» da solo non diceva cosa fare. */}
                        ⚠ {anomalies.length === 1 ? anomalies[0].label : t("{n} da sistemare", { n: anomalies.length })}
                      </span>
                    )}
                    {customer.order_count > 0 && (
                      <span className="flex shrink-0 items-center gap-0.5 text-[11px] text-muted-foreground" title={`${customer.order_count} ${customer.order_count === 1 ? "commessa" : "commesse"}`}>
                        <ClipboardList className="h-3 w-3" aria-hidden="true" />
                        <span className="sr-only">{t("Commesse:")} </span>{customer.order_count}
                      </span>
                    )}
                  </Link>
                </div>
              );
            })}
          </div>

          <div className="hidden min-w-0 sm:block">
            <BarraScorrimentoOrizzontale contenitore={tabellaClienti} className="mx-3" />
          <Table wrapperRef={setTabellaClienti} className="whitespace-nowrap [&_td]:px-3 [&_td]:py-1.5 [&_th]:px-3">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={allSelectedOnPage ? true : (someSelectedOnPage ? "indeterminate" : false)}
                    onCheckedChange={togglePageSelection}
                    aria-label={t("Seleziona pagina")}
                  />
                </TableHead>
                {visible.avatar && <TableHead className="w-10"></TableHead>}
                {ordinaElementiTabella(<>
                {visible.name && (
                  <TableHead key="name">
                    <button className="flex items-center gap-1 hover:text-foreground transition-colors" onClick={() => toggleSort("name")}>
                      {t("Nome")} <ArrowUpDown className="h-3.5 w-3.5" />
                    </button>
                  </TableHead>
                )}
                {visible.locality && <TableHead key="locality">{t("Località")}</TableHead>}
                {visible.health && <TableHead key="health">{t("Salute")}</TableHead>}
                {visible.email && <TableHead key="email">Email</TableHead>}
                {visible.phone && <TableHead key="phone">{t("Telefono")}</TableHead>}
                {visible.fiscal_code && <TableHead key="fiscal_code">{t("CF / P.IVA")}</TableHead>}
                {visible.address && <TableHead key="address">{t("Indirizzo")}</TableHead>}
                {visible.site_address && <TableHead key="site_address">{t("Cantiere")}</TableHead>}
                {visible.notes && <TableHead key="notes">{t("Note")}</TableHead>}
                {visible.created_at && (
                  <TableHead key="created_at" className="whitespace-nowrap">
                    <button className="flex items-center gap-1 hover:text-foreground transition-colors" onClick={() => toggleSort("created_at")}>
                      <Calendar className="h-3.5 w-3.5" /> {t("Data")} <ArrowUpDown className="h-3.5 w-3.5" />
                    </button>
                  </TableHead>
                )}
                {visible.salesperson && <TableHead key="salesperson">{t("Venditore")}</TableHead>}
                {visible.orders && (
                  <TableHead key="orders" className="text-center">
                    <button className="flex items-center gap-1 hover:text-foreground transition-colors mx-auto" onClick={() => toggleSort("orders")}>
                      {t("Ordini")} <ArrowUpDown className="h-3.5 w-3.5" />
                    </button>
                  </TableHead>
                )}
                {visible.portal && <TableHead key="portal">{t("Portale")}</TableHead>}
                </>, colonneClienti.colonne.map(c => c.chiave))}
                <TableHead className="text-right">{t("Azioni")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {customers.map((customer) => {
                const initials = formatInitials(customer);
                const fullName = formatDisplayName(customer);
                const avatarColor = getAvatarColor(fullName);
                const cleanPhone = formatPhone(customer.phone);
                const cleanEmail = formatCustomerEmail(customer.email);
                const locality = formatLocality(customer.city, customer.postal_code, customer.province);
                const anomalies = getCustomerAnomalies(customer);
                const severity = getWorstSeverity(anomalies);
                const isSelected = selectedIds.has(customer.id);
                return (
                  <TableRow
                    key={customer.id}
                    data-state={isSelected ? "selected" : undefined}
                    className="cursor-pointer hover:bg-muted/40 transition-colors"
                    onClick={() => navigate(`${schedaBase}/${customer.id}`)}
                  >
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => toggleRow(customer.id)}
                        aria-label={t("Seleziona {nome}", { nome: fullName })}
                      />
                    </TableCell>
                    {visible.avatar && (
                      <TableCell>
                        <Avatar className={`h-8 w-8 shrink-0 ${avatarColor}`}>
                          <AvatarFallback className="text-xs font-bold text-white bg-transparent">
                            {initials}
                          </AvatarFallback>
                        </Avatar>
                      </TableCell>
                    )}
                    {ordinaElementiTabella(<>
                    {visible.name && (
                      <TableCell key="name">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Link to={`${schedaBase}/${customer.id}`} onClick={e => e.stopPropagation()} title={fullName} className="truncate max-w-[220px] font-semibold hover:underline">{fullName}</Link>
                            {customer.is_business && (
                              <Badge variant="outline" className="h-4 px-1 text-[9px] border-blue-500/40 text-blue-700 dark:text-blue-400">
                                {t("Azienda")}
                              </Badge>
                            )}
                            {customer.portal_disabled && (
                              <TooltipProvider delayDuration={200}>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <ShieldOff className="h-3.5 w-3.5 text-amber-600 shrink-0 dark:text-amber-300" />
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p className="text-xs max-w-[200px]">
                                      {t("Cliente solo anagrafica: nessun accesso al portale.")}
                                    </p>
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            )}
                          </div>

                        </div>
                      </TableCell>
                    )}
                    {visible.locality && <TableCell key="locality">{locality || "—"}</TableCell>}
                    {visible.health && (
                      <TableCell key="health">
                        {severity === "ok" ? (
                          <Badge variant="outline" className="border-emerald-500/40 text-emerald-700 dark:text-emerald-400">
                            OK
                          </Badge>
                        ) : (
                          <TooltipProvider delayDuration={200}>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Badge
                                  variant="outline"
                                  className={
                                    severity === "high"
                                      ? "border-red-500/40 bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300"
                                      : severity === "medium"
                                        ? "border-amber-500/40 bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
                                        : "border-slate-300 text-slate-700 dark:border-border dark:text-muted-foreground"
                                  }
                                >
                                  {severity === "high" ? t("Critico") : severity === "medium" ? t("Da gestire") : t("Da completare")}
                                </Badge>
                              </TooltipTrigger>
                              <TooltipContent>
                                <div className="max-w-[260px] space-y-1 text-xs">
                                  {anomalies.map((anomaly, index) => (
                                    <p key={`${anomaly.label}-${index}`}>
                                      <span className="font-semibold">{anomaly.label}:</span> {anomaly.action}
                                    </p>
                                  ))}
                                </div>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        )}
                      </TableCell>
                    )}
                    {visible.email && (
                      <TableCell key="email">
                        {cleanEmail ? (
                          <a
                            href={`mailto:${cleanEmail}`}
                            className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Mail className="h-4 w-4 shrink-0" />
                            <span className="truncate max-w-[200px]">{cleanEmail}</span>
                          </a>
                        ) : (
                          <span className="text-xs text-amber-700 dark:text-amber-300">{t("Email non inserita")}</span>
                        )}
                      </TableCell>
                    )}
                    {visible.phone && (
                      <TableCell key="phone">
                        {cleanPhone ? (
                          <a
                            href={`tel:${cleanPhone}`}
                            className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Phone className="h-4 w-4" />
                            {cleanPhone}
                          </a>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    )}
                    {visible.fiscal_code && (
                      <TableCell key="fiscal_code">
                        {customer.fiscal_code ? (
                          <span className="flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
                            <CreditCard className="h-3.5 w-3.5" />
                            {customer.fiscal_code}
                          </span>
                        ) : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                    )}
                    {visible.address && (
                      <TableCell key="address">
                        {customer.address ? (
                          <span className="flex items-center gap-1.5 text-xs text-muted-foreground truncate max-w-[220px]">
                            <MapPin className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{customer.address}</span>
                          </span>
                        ) : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                    )}
                    {visible.site_address && (
                      <TableCell key="site_address">
                        {customer.site_address ? (
                          <span className="flex items-center gap-1.5 text-xs text-muted-foreground truncate max-w-[220px]">
                            <HardHat className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{customer.site_address}</span>
                          </span>
                        ) : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                    )}
                    {visible.notes && (
                      <TableCell key="notes">
                        {customer.notes ? (
                          <TooltipProvider delayDuration={200}>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                  <StickyNote className="h-3.5 w-3.5" />
                                  <span className="truncate max-w-[180px]">{customer.notes}</span>
                                </span>
                              </TooltipTrigger>
                              <TooltipContent>
                                <p className="text-xs max-w-[300px] whitespace-pre-wrap">{customer.notes}</p>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        ) : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                    )}
                    {visible.created_at && (
                      <TableCell key="created_at" className="whitespace-nowrap">
                        <span className="text-sm text-muted-foreground">
                          {customer.created_at ? format(new Date(customer.created_at), "dd MMM yyyy", { locale: dateFnsCampo() }) : "—"}
                        </span>
                      </TableCell>
                    )}
                    {visible.salesperson && (
                      <TableCell key="salesperson" onClick={(e) => e.stopPropagation()}>
                        <Select
                          value={customer.salesperson_id || "none"}
                          onValueChange={(val) => handleInlineSalesperson(customer.id, val)}
                          disabled={assignSalespersonMutation.isPending}
                        >
                          <SelectTrigger className="h-8 w-[150px] text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none"><span className="text-muted-foreground">{t("Nessuno")}</span></SelectItem>
                            {salespeople.map((s) => (
                              <SelectItem key={s.id} value={s.id}>{s.first_name} {s.last_name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                    )}
                    {visible.orders && (
                      <TableCell key="orders" className="text-center">
                        {customer.order_count === 0 ? (
                          <span className="text-muted-foreground text-sm">—</span>
                        ) : (
                          <Badge
                            variant={customer.order_count > 3 ? "default" : "secondary"}
                            className={customer.order_count > 3 ? "bg-amber-100 text-amber-800 border-amber-200 font-bold dark:bg-amber-500/10 dark:text-amber-200 dark:border-amber-500/30" : ""}
                          >
                            {customer.order_count}
                          </Badge>
                        )}
                      </TableCell>
                    )}
                    {visible.portal && (
                      <TableCell key="portal">
                        {customer.portal_disabled ? (
                          <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-700 dark:text-amber-400">
                            <ShieldOff className="h-3 w-3 mr-1" />
                            {t("No")}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-700 dark:text-emerald-400">
                            {t("Sì")}
                          </Badge>
                        )}
                      </TableCell>
                    )}
                    </>, colonneClienti.colonne.map(c => c.chiave))}
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="outline" size="icon" className="h-8 w-8" aria-label={t("Azioni {nome}", { nome: fullName })}>
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          <DropdownMenuLabel>{t("Azioni cliente")}</DropdownMenuLabel>
                          <DropdownMenuItem onClick={() => navigate(`${schedaBase}/${customer.id}`)}>
                            <Pencil className="h-4 w-4 mr-2" />
                            {t("Apri scheda")}
                          </DropdownMenuItem>
                          {cleanEmail && (
                            <DropdownMenuItem onClick={() => window.location.href = `mailto:${cleanEmail}`}>
                              <Mail className="h-4 w-4 mr-2" />
                              {t("Scrivi email")}
                            </DropdownMenuItem>
                          )}
                          {cleanPhone && (
                            <DropdownMenuItem onClick={() => window.location.href = `tel:${cleanPhone}`}>
                              <Phone className="h-4 w-4 mr-2" />
                              {t("Chiama")}
                            </DropdownMenuItem>
                          )}
                          {!customer.portal_disabled && (
                            <>
                              <DropdownMenuSeparator />
                              <AlertDialog>
                                <AlertDialogTrigger asChild>
                                  <DropdownMenuItem
                                    onSelect={(e) => e.preventDefault()}
                                    disabled={resetPasswordMutation.isPending}
                                  >
                                    <KeyRound className="h-4 w-4 mr-2" />
                                    {t("Reset password")}
                                  </DropdownMenuItem>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                  <AlertDialogHeader>
                                    <AlertDialogTitle>{t("Reset Password")}</AlertDialogTitle>
                                    <AlertDialogDescription>
                                      {t("Vuoi resettare la password per {nome}?", { nome: fullName })}
                                      <br />
                                      <span className="text-muted-foreground">{t("Verrà generata una nuova password da comunicare al cliente.")}</span>
                                    </AlertDialogDescription>
                                  </AlertDialogHeader>
                                  <AlertDialogFooter>
                                    <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                                    <AlertDialogAction onClick={() => resetPasswordMutation.mutate(customer.id)}>{t("Conferma")}</AlertDialogAction>
                                  </AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                            </>
                          )}
                          {canEditCustomers && <DropdownMenuSeparator />}
                          {canEditCustomers && (
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <DropdownMenuItem
                                onSelect={(e) => e.preventDefault()}
                                disabled={deleteCustomerMutation.isPending}
                                className="text-destructive focus:text-destructive"
                              >
                                <Trash2 className="h-4 w-4 mr-2" />
                                {t("Elimina")}
                              </DropdownMenuItem>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>{t("Elimina Cliente")}</AlertDialogTitle>
                                <AlertDialogDescription>
                                  {customer.order_count > 0 ? (
                                    <>{t("Impossibile eliminare {nome} perché ha {n} ordini associati.", { nome: fullName, n: customer.order_count ?? 0 })}</>
                                  ) : (
                                    <>{t("Sei sicuro di voler eliminare {nome}? Questa azione non può essere annullata.", { nome: fullName })}</>
                                  )}
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                                {customer.order_count === 0 && (
                                  <AlertDialogAction
                                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                    onClick={() => deleteCustomerMutation.mutate(customer.id)}
                                  >
                                    {t("Elimina")}
                                  </AlertDialogAction>
                                )}
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-t flex-wrap">
            <p className="text-xs sm:text-sm text-muted-foreground">
              <span className="hidden sm:inline">{t("Mostrando {rangeStart}–{rangeEnd} di", { rangeStart: String(rangeStart ?? ""), rangeEnd: String(rangeEnd ?? "") })}{" "}</span>
              <span className="sm:hidden">{totalCount} </span>
              <span className="hidden sm:inline">{totalCount} </span>
              {t("clienti")}
            </p>
            <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
              <div className="hidden sm:flex items-center gap-2">
                <span className="text-sm text-muted-foreground">{t("Righe:")}</span>
                <Select value={String(pageSize)} onValueChange={(v) => { setPageSize(Number(v)); setPage(0); }}>
                  <SelectTrigger className="h-8 w-[80px] text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZES.map((s) => <SelectItem key={s} value={String(s)}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <span className="text-xs sm:text-sm text-muted-foreground">{page + 1} / {totalPages}</span>
              <div className="flex items-center gap-1">
                <Button variant="outline" size="icon" className="h-8 w-8" disabled={page === 0} onClick={() => setPage(p => p - 1)} aria-label={t("Pagina precedente")}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" className="h-8 w-8" disabled={page >= totalPages - 1} onClick={() => setPage(p => p + 1)} aria-label={t("Pagina successiva")}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* New Password Dialog */}
      <Dialog
        open={resetPasswordDialog.open}
        onOpenChange={(open) => {
          if (!open) setResetPasswordDialog({ open: false, customer: null, newPassword: null, copied: false });
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Password Resettata")}</DialogTitle>
            <DialogDescription>
              {t("La password per {nome} è stata resettata con successo.", { nome: resetPasswordDialog.customer ? formatDisplayName(resetPasswordDialog.customer) : "" })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-lg border bg-muted/50 p-4">
              <p className="text-sm text-muted-foreground mb-2">{t("Nuova Password:")}</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 rounded bg-background px-3 py-2 font-mono text-lg break-all">
                  {resetPasswordDialog.newPassword}
                </code>
                <Button variant="outline" size="icon" onClick={handleCopyPassword} aria-label={t("Copia password")}>
                  {resetPasswordDialog.copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
            </div>
            <div className="rounded-lg border border-orange-300/30 bg-orange-50/50 dark:bg-orange-900/10 p-4 dark:border-orange-500/30">
              <p className="text-sm">
                <strong>{t("Importante:")}</strong> {t("Comunica questa password al cliente in modo sicuro.")}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setResetPasswordDialog({ open: false, customer: null, newPassword: null, copied: false })}>
              {t("Ho Copiato la Password")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk delete */}
      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare {n} clienti?", { n: selectedIds.size })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Verranno eliminati {n} clienti. I clienti con ordini associati saranno saltati. Questa azione non può essere annullata.", { n: selectedIds.size })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {/* Sopra la soglia si scrive il numero: «seleziona tutti» più
              «Elimina» erano due clic. */}
          <ConfermaQuantita stato={confermaBulk} cosa="clienti" disabled={bulkDeleteMutation.isPending} />
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                if (!confermaBulk.valida) { e.preventDefault(); return; }
                bulkDeleteMutation.mutate(Array.from(selectedIds));
              }}
              disabled={bulkDeleteMutation.isPending || !confermaBulk.valida}
            >
              {t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk assign salesperson */}
      <Dialog open={bulkAssignOpen} onOpenChange={setBulkAssignOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Assegna venditore a {n} clienti", { n: selectedIds.size })}</DialogTitle>
            <DialogDescription>
              {t("Scegli il venditore da assegnare. Sovrascriverà eventuali assegnazioni esistenti.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>{t("Venditore")}</Label>
            <Select value={bulkAssignValue} onValueChange={setBulkAssignValue}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none"><span className="text-muted-foreground">{t("Rimuovi venditore")}</span></SelectItem>
                {salespeople.map((s) => (
                  <SelectItem key={s.id} value={s.id}>{s.first_name} {s.last_name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkAssignOpen(false)}>{t("Annulla")}</Button>
            <Button
              onClick={() => bulkAssignMutation.mutate({
                ids: Array.from(selectedIds),
                salespersonId: bulkAssignValue === "none" ? null : bulkAssignValue,
              })}
              disabled={bulkAssignMutation.isPending}
            >
              {t("Assegna")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Advanced Import */}
      <CustomerImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        fields={CUSTOMER_IMPORT_FIELDS}
        onImport={handleCustomersImport}
        portalEnabled={portalEnabled}
      />
    </div>
  );
}

export default function CustomersList() {
  const t = useT();
  return (
    <ErrorBoundary title={t("Errore nella lista clienti")}>
      <CustomersListInner />
    </ErrorBoundary>
  );
}
