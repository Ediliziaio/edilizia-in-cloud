import { oraRomaHM } from "@/lib/oraLocaleCalendario";
import { AnteprimaAssistenza } from "@/components/tickets/AgendaAssistenza";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO, RICERCA_BARRA } from "@/components/orders/TestataScheda";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import React, { Fragment, useState, useMemo, type ReactNode } from "react";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { createPortal } from "react-dom";
import { TICKET_STATI, TICKET_STATI_CHIUSI, TICKET_FASI } from "@/types/tickets";
import { chiudeUnaVisita, proponiVisitaFatta } from "@/lib/manutenzione/visitaDaSegnare";
import { calcolaFermo, CLASSI_FERMO } from "@/lib/assistenzaSla";
import { AssistenzaPipeline } from "@/components/tickets/AssistenzaPipeline";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Link, useSearchParams, useNavigate } from "react-router-dom";
import { useFiltriUrl } from "@/hooks/useFiltriUrl";
import { NuovoTicketDialog } from "@/components/tickets/NuovoTicketDialog";
import { type StatTileTone } from "@/components/common/StatTile";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Enums } from "@/integrations/supabase/types";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useIsMobile } from "@/hooks/use-mobile";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  MessageSquare,
  Search,
  Filter,
  ChevronRight,
  Package,
  AlertCircle,
  RefreshCw,
  Plus,
  LifeBuoy,
  Wrench,
  AlertTriangle,
  ClipboardList,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  CheckSquare,
  Euro,
  BriefcaseBusiness,
  LayoutList,
  Columns3,
  SlidersHorizontal,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { ExportButton } from "@/components/shared/ExportButton";
import {
  formatRelativeTime,
  getTicketStatusColor,
  getTicketStatusLabel,
  getTicketPriorityColor,
  getTicketPriorityLabel,
} from "@/lib/formatters";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue, SelectGroup, SelectLabel } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { TicketListItem } from "@/types/tickets";
import { useUnreadTicketCounts } from "@/hooks/useUnreadTicketCounts";
import { type StaffUser, useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { toast } from "sonner";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const TIPO_LABEL: Record<string, string> = {
  supporto: "Supporto",
  intervento: "Intervento",
  emergenza: "Emergenza",
};

const TIPO_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  supporto: LifeBuoy,
  intervento: Wrench,
  emergenza: AlertTriangle,
};

const TIPO_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  supporto:  { bg: "#eff6ff", text: "#1e40af", border: "#bfdbfe" },
  intervento:{ bg: "#fef3c7", text: "#92400e", border: "#fcd34d" },
  emergenza: { bg: "#fee2e2", text: "#991b1b", border: "#fca5a5" },
};

const TICKETS_FETCH_LIMIT = 500;
const TICKETS_QUERY_TIMEOUT_MS = 12_000;
const KEEP_VALUE = "__keep__";
const UNASSIGNED_VALUE = "__unassigned__";

// Unica fonte degli stati: src/types/tickets.ts (prima questa lista viveva qui
// e ne ometteva metà rispetto al database).
const TICKET_STATUS_OPTIONS = TICKET_STATI.map(({ value, label }) => ({ value, label }));

/** Le voci di stato raggruppate per fase: con 15 stati una lista piatta
 *  diventa illeggibile. */
/** Le celle di una riga nell'ordine delle colonne scelte. */
function inOrdine(chiavi: string[], celle: Record<string, ReactNode>) {
  return chiavi.map((k) => <Fragment key={k}>{celle[k]}</Fragment>);
}

function StatoOptionsRaggruppate() {
  const t = useT();
  return (
    <>
      {TICKET_FASI.map((fase) => {
        const stati = TICKET_STATI.filter((s) => s.fase === fase.key);
        if (stati.length === 0) return null;
        return (
          <SelectGroup key={fase.key}>
            <SelectLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {t(fase.label)}
            </SelectLabel>
            {stati.map((s) => (
              <SelectItem key={s.value} value={s.value}>{t(s.label)}</SelectItem>
            ))}
          </SelectGroup>
        );
      })}
    </>
  );
}


type TicketSortKey = "tipo" | "cliente" | "priority" | "scadenza" | "status" | "assigned" | "order" | "updated";
type SortDirection = "asc" | "desc";

function safeText(value: string | null | undefined): string {
  return value ?? "";
}

/** Categorizza la data_intervento_prevista in rispetto a oggi */
type ScadenzaBucket = "scaduto" | "oggi" | "settimana" | "futuro" | "nessuna";

function bucketScadenza(iso: string | null | undefined): ScadenzaBucket {
  if (!iso) return "nessuna";
  const now = new Date();
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "nessuna";
  const oggi0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const d0 = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const deltaDays = Math.round((d0.getTime() - oggi0.getTime()) / (86400 * 1000));
  if (deltaDays < 0) return "scaduto";
  if (deltaDays === 0) return "oggi";
  if (deltaDays <= 7) return "settimana";
  return "futuro";
}

function formatScadenza(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  // v8.6.75 (SCADENZA-BADGE-FIX-v2) — Formato numerico compatto dd/mm/yy
  // (es. "22/04/26") invece di "22 apr 26" che con tab stretta wrappava in
  // 3 righe. dd/mm/yy = 8 caratteri totali, sicuramente single-line nel pill.
  return d.toLocaleDateString(intlCampo(), { timeZone:"Europe/Rome", day: "2-digit", month: "2-digit", year: "2-digit" });
}

function compareSortValues(a: string | number, b: string | number): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "it", { numeric: true, sensitivity: "base" });
}

// «Assistenza» vive dentro AssistenzaPage, che in cima mostra le due schede
// grandi (Assistenza | Manutenzioni). Qui restano i soli ticket. `incorporata`:
// la testata grande la dà AssistenzaPage, così non la ripetiamo.
const TicketsList = React.forwardRef<HTMLDivElement, { incorporata?: boolean; actionsSlot?: HTMLElement | null }>(({ incorporata = false, actionsSlot = null }, ref) => {
  const tr = useT();
  const { effectiveCompany, user } = useAuth();
  const permissions = usePermissions();
  const modifica = !!permissions.canEditTickets && !permissions.solaLettura;
  const [anteprima, apri] = useState("");
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [tabella, setTabella] = useState<HTMLDivElement | null>(null);
  const [nuovoOpen, setNuovoOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  // I filtri stanno nell'indirizzo e si ricordano (26/11/2026): aprendo un ticket e
  // tornando all'elenco, la ricerca e i filtri sono ancora quelli.
  const filtriUrl = useFiltriUrl("ticket", {
    cerca: "", stato: "all", priorita: "all", merce: "tutte", pagamento: "tutti",
    richiami: "0", fonte: "tutti", scadenza: "tutte", assegnato: "tutti",
  });
  const searchQuery = filtriUrl.valori.cerca;
  const setSearchQuery = (v: string) => filtriUrl.imposta("cerca", v);
  const statusFilter = filtriUrl.valori.stato;
  const setStatusFilter = (v: string) => filtriUrl.imposta("stato", v);
  const priorityFilter = filtriUrl.valori.priorita;
  const setPriorityFilter = (v: string) => filtriUrl.imposta("priorita", v);
  // Filtri chiesti da Ke Bei: merce (da arrivare / arrivata / incompleta) e
  // assistenza a pagamento o gratuita.
  const merceFilter = filtriUrl.valori.merce as "tutte" | "in_arrivo" | "incompleta" | "arrivata";
  const setMerceFilter = (v: typeof merceFilter) => filtriUrl.imposta("merce", v);
  const pagamentoFilter = filtriUrl.valori.pagamento as "tutti" | "pagamento" | "gratis";
  const setPagamentoFilter = (v: typeof pagamentoFilter) => filtriUrl.imposta("pagamento", v);
  /** Solo chi ha sollecitato almeno 3 volte: i clienti che stanno aspettando troppo. */
  const soloRichiami = filtriUrl.valori.richiami === "1";
  /** Accetta anche `set(prima => dopo)`, come il `useState` che ha sostituito. */
  const setSoloRichiami = (v: boolean | ((prima: boolean) => boolean)) =>
    filtriUrl.imposta("richiami", (typeof v === "function" ? v(soloRichiami) : v) ? "1" : "0");
  const fonteFilter = filtriUrl.valori.fonte;
  const setFonteFilter = (v: string) => filtriUrl.imposta("fonte", v);
  const scadenzaFilter = filtriUrl.valori.scadenza;
  const setScadenzaFilter = (v: string) => filtriUrl.imposta("scadenza", v);
  const assegnatoFilter = filtriUrl.valori.assegnato;
  const setAssegnatoFilter = (v: string) => filtriUrl.imposta("assegnato", v);
  const [sort, setSort] = useState<{ key: TicketSortKey; direction: SortDirection }>({
    key: "updated",
    direction: "desc",
  });
  const [selectedTicketIds, setSelectedTicketIds] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkStatus, setBulkStatus] = useState(KEEP_VALUE);
  const [bulkAssignee, setBulkAssignee] = useState(KEEP_VALUE);
  const [fetchLimit, setFetchLimit] = useState(TICKETS_FETCH_LIMIT);
  // Filtro tipo da URL (?tipo=intervento) o default = all (retrocompatibilità redirect)
  const tipoFilter = searchParams.get("tipo") ?? "all";
  const setTipoFilter = (v: string) => {
    const next = new URLSearchParams(searchParams);
    if (v === "all") next.delete("tipo");
    else next.set("tipo", v);
    setSearchParams(next, { replace: true });
  };
  const { unreadByTicket, totalUnread } = useUnreadTicketCounts();

  const { data: queryResult, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: [...queryKeys.companyTickets.list(effectiveCompany?.id), tipoFilter, statusFilter, priorityFilter, permissions.onlyAssignedWork, user?.id, fetchLimit, !!permissions.canViewCosts],
    queryFn: async () => {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), TICKETS_QUERY_TIMEOUT_MS);
      let query = supabase
        .from("tickets")
        .select(`
          id, subject, descrizione, durata_ore, impianto_id, note_tecnico, status, priority, fonte, tipo, created_at, updated_at, last_message_at,
          order_id, assigned_to, category,
          a_pagamento, merce_stato, merce_mancante, richiami_count, ultimo_richiamo_at, serve_entro,
          ${permissions.canViewCosts ? "documento_fiscale_id, motivo_gratuito, importo_preventivato, importo_finale, pagato," : ""}
          data_intervento_prevista, data_intervento_effettiva, indirizzo_intervento,
          customer:profiles!tickets_customer_id_fkey(first_name, last_name, email, phone),
          order:orders(description),
          assignee:profiles!tickets_assigned_to_fkey(first_name, last_name)
        `, { count: "exact" })
        .eq("company_id", effectiveCompany?.id ?? "")
        .order("last_message_at", { ascending: false, nullsFirst: false }).order("id");
      if (tipoFilter !== "all") {
        query = query.eq("tipo", tipoFilter);
      }
      if (statusFilter !== "all") query = query.eq("status", statusFilter as Enums<"ticket_status">);
      if (priorityFilter === "bassa" || priorityFilter === "normale" || priorityFilter === "alta" || priorityFilter === "urgente") query = query.eq("priority", priorityFilter);

      // 2026-05-27 (Security audit): tecnico/sopralluoghista con
      // only_assigned=true deve vedere SOLO i suoi ticket. RLS già filtra a
      // monte (check_staff_visibility), ma applichiamo anche qui per ridurre
      // banda + caricamento (no count completo dell'azienda).
      if (permissions.onlyAssignedWork && user?.id) {
        query = query.eq("assigned_to", user.id);
      }

      try {
        const tickets: TicketListItem[] = [];
        let totalCount = 0;
        do {
          const {data,error,count} = await query.abortSignal(controller.signal)
            .range(tickets.length, Math.min(fetchLimit,tickets.length+TICKETS_FETCH_LIMIT)-1);
          if(error) throw error;
          totalCount = count ?? tickets.length + (data?.length ?? 0);
          if(!data?.length) break;
          tickets.push(...(data as unknown as TicketListItem[]));
        } while(tickets.length < Math.min(totalCount,fetchLimit));
        return { tickets, totalCount };
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          throw new Error("Il caricamento dei ticket sta impiegando troppo tempo. Riprova o restringi i filtri.", { cause: error });
        }
        throw error;
      } finally {
        window.clearTimeout(timeoutId);
      }
    },
    enabled: !!effectiveCompany?.id,
    staleTime: 2 * 60 * 1000,
  });

  const tickets = useMemo(() => queryResult?.tickets ?? [], [queryResult]);
  const totalTickets = queryResult?.totalCount ?? tickets.length;
  const hasMoreTickets = totalTickets > tickets.length;

  const { data: staffList = [] } = useCompanyStaffUsers(effectiveCompany?.id);

  // Filtro "ferme": non è uno stato, è una condizione di tempo — sta a parte.
  // Va dichiarato QUI, sopra filteredTickets che lo legge: dichiararlo più in
  // basso lo rende inaccessibile durante il render (temporal dead zone) e la
  // pagina esplode senza che TypeScript possa accorgersene.
  const [soloFerme, setSoloFerme] = useState(false);
  // Mobile: i sette menu dei filtri stanno chiusi dietro un bottone accanto
  // alla ricerca (prima erano quattro righe prima della lista).
  const [filtriMobileAperti, setFiltriMobileAperti] = useState(false);
  const nFiltriMobile = [
    tipoFilter !== "all", statusFilter !== "all", priorityFilter !== "all",
    scadenzaFilter !== "tutte", assegnatoFilter !== "tutti",
  ].filter(Boolean).length;
  const isMobile = useIsMobile();

  // Vista tabella o pipeline, come in Commesse. Su mobile il trascinamento non
  // è usabile: lì resta sempre la tabella.
  const [vista, setVista] = useState<"tabella" | "pipeline">("tabella");
  const cambiaVista = (v: "tabella" | "pipeline") => {
    setVista(v);
  };

  // Filtri client-side: fonte, scadenza, assegnato, ricerca testuale
  const filteredTickets = useMemo(() => tickets.filter((ticket) => {
    if (soloFerme) {
      const f = calcolaFermo(ticket as never);
      if (!f || f.livello === "ok") return false;
    }
    if (fonteFilter !== "tutti" && ticket.fonte !== fonteFilter) return false;

    // Merce: «da arrivare» include ordinata e arrivata incompleta.
    if (merceFilter !== "tutte") {
      const ms = (ticket as { merce_stato?: string | null }).merce_stato ?? null;
      if (merceFilter === "in_arrivo" && !(ms === "da_ordinare" || ms === "ordinata" || ms === "arrivata_parziale")) return false;
      if (merceFilter === "incompleta" && ms !== "arrivata_parziale") return false;
      if (merceFilter === "arrivata" && ms !== "arrivata") return false;
    }
    if (soloRichiami && ((ticket as { richiami_count?: number | null }).richiami_count ?? 0) < 3) return false;
    if (pagamentoFilter !== "tutti") {
      const pag = Boolean((ticket as { a_pagamento?: boolean | null }).a_pagamento);
      if (pagamentoFilter === "pagamento" && !pag) return false;
      if (pagamentoFilter === "gratis" && pag) return false;
    }
    if (assegnatoFilter === "unassigned" && ticket.assigned_to) return false;
    if (assegnatoFilter !== "tutti" && assegnatoFilter !== "unassigned" && ticket.assigned_to !== assegnatoFilter) return false;

    if (scadenzaFilter !== "tutte") {
      const bucket = bucketScadenza(ticket.data_intervento_prevista);
      if (scadenzaFilter === "scaduto_oggi" && !(bucket === "scaduto" || bucket === "oggi")) return false;
      if (scadenzaFilter === "settimana" && bucket !== "settimana") return false;
      if (scadenzaFilter === "futuro" && bucket !== "futuro") return false;
      if (scadenzaFilter === "senza" && bucket !== "nessuna") return false;
    }

    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      safeText(ticket.subject).toLowerCase().includes(q) ||
      ticket.customer?.first_name?.toLowerCase().includes(q) ||
      ticket.customer?.last_name?.toLowerCase().includes(q) ||
      ticket.customer?.email?.toLowerCase().includes(q) ||
      ticket.assignee?.first_name?.toLowerCase().includes(q) ||
      ticket.assignee?.last_name?.toLowerCase().includes(q) ||
      ticket.order?.description?.toLowerCase().includes(q)
    );
  }), [tickets, fonteFilter, assegnatoFilter, scadenzaFilter, searchQuery, soloFerme, merceFilter, pagamentoFilter, soloRichiami]);

  const sortedTickets = useMemo(() => {
    const priorityRank: Record<string, number> = { urgente: 4, alta: 3, normale: 2, media: 2, bassa: 1 };
    const statusRank: Record<string, number> = Object.fromEntries(TICKET_STATI.map((s, i) => [s.value, i + 1]));
    const getSortValue = (ticket: TicketListItem, key: TicketSortKey): string | number => {
      switch (key) {
        case "tipo":
          return safeText(ticket.tipo);
        case "cliente":
          return `${safeText(ticket.customer?.last_name)} ${safeText(ticket.customer?.first_name)} ${safeText(ticket.customer?.email)}`;
        case "priority":
          return priorityRank[ticket.priority] ?? 0;
        case "scadenza": {
          const raw = ticket.data_intervento_prevista;
          const date = raw ? new Date(raw).getTime() : Number.MAX_SAFE_INTEGER;
          return Number.isFinite(date) ? date : Number.MAX_SAFE_INTEGER;
        }
        case "status":
          return statusRank[ticket.status] ?? 0;
        case "assigned":
          return `${safeText(ticket.assignee?.last_name)} ${safeText(ticket.assignee?.first_name)}`;
        case "order":
          return safeText(ticket.order?.description);
        case "updated": {
          const date = new Date(ticket.last_message_at || ticket.updated_at || ticket.created_at).getTime();
          return Number.isFinite(date) ? date : 0;
        }
        default:
          return "";
      }
    };

    const chiuso = (t: TicketListItem) => (TICKET_STATI_CHIUSI.includes(t.status as never) ? 1 : 0);
    return [...filteredTickets].sort((a, b) => {
      // Gli interventi chiusi vanno in fondo (tranne quando si ordina per stato): prima c'era
      // in testa un «Chiuso» aggiornato di recente e gli aperti finivano sotto.
      if (sort.key !== "status" && chiuso(a) !== chiuso(b)) return chiuso(a) - chiuso(b);
      const order = compareSortValues(getSortValue(a, sort.key), getSortValue(b, sort.key));
      return sort.direction === "asc" ? order : -order;
    });
  }, [filteredTickets, sort]);
  // Colonne a scelta (07/12/2026): l'ordinamento resta quello delle teste che c'era già.
  const colonneTicket = useColonneTabella("ticket_assistenza", [
    { chiave: "tipo", etichetta: tr("Tipo") },
    { chiave: "cliente", etichetta: tr("Cliente") },
    { chiave: "oggetto", etichetta: tr("Oggetto"), fissa: true },
    { chiave: "priorita", etichetta: tr("Priorità") },
    { chiave: "scadenza", etichetta: tr("Scadenza") },
    { chiave: "stato", etichetta: tr("Stato") },
    { chiave: "assegnato", etichetta: tr("Assegnato") },
    { chiave: "ordine", etichetta: tr("Ordine") },
    { chiave: "aggiornato", etichetta: tr("Aggiornato") },
    { chiave: "apri", etichetta: tr("Apri"), fissa: true, ancorata: "fine" },
  ]);
  const chiaviTicket = colonneTicket.colonne.map((c) => c.chiave);

  const selectedTickets = useMemo(
    () => sortedTickets.filter((ticket) => selectedTicketIds.has(ticket.id)),
    [selectedTicketIds, sortedTickets],
  );
  const selectedAllVisible = sortedTickets.length > 0 && sortedTickets.every((ticket) => selectedTicketIds.has(ticket.id));
  const selectedHasOrder = selectedTickets.filter((ticket) => ticket.order_id).length;
  const selectedOpen = selectedTickets.filter((ticket) => !TICKET_STATI_CHIUSI.includes(ticket.status as never)).length;

  const invalidateTickets = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.companyTickets.all }),
    ...["storico-rapportini-impianto","visite-pianificate","interventi-impianto","admin-ticket","programmazione"]
      .map(key=>queryClient.invalidateQueries({queryKey:[key]})),
  ]);

  const updateTicketsMutation = useMutation({
    mutationFn: async ({ ids, updates }: { ids: string[]; updates: Record<string, unknown> }) => {
      if (!modifica || !effectiveCompany?.id || !ids.length) throw new Error(tr("Modifica non consentita"));
      const { data, error } = await supabase
        .from("tickets")
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq("company_id", effectiveCompany.id)
        .in("id", ids).select("id");
      if (error) throw error;
      if(data?.length !== ids.length) {
        await invalidateTickets();
        throw new Error(tr("Alcune richieste non sono state aggiornate. Controlla l’elenco."));
      }
    },
    onSuccess: async (_data, variables) => {
      // Lo stato di prima si legge qui: dopo l'aggiornamento l'elenco ha già quello nuovo.
      const chiusi = tickets.filter((r) => variables.ids.includes(r.id) && chiudeUnaVisita(r.status, variables.updates.status)).map((r) => r.id);
      await invalidateTickets();
      if (effectiveCompany?.id) void proponiVisitaFatta({ companyId: effectiveCompany.id, ids: chiusi, t: tr, queryClient });
      toast.success(variables.ids.length === 1 ? tr("Ticket aggiornato") : tr("{n} ticket aggiornati", { n: variables.ids.length }));
    },
    onError: (error: Error) => toast.error(error.message || tr("Aggiornamento non riuscito")),
  });

  const toggleTicketSelection = (ticketId: string) => {
    setSelectedTicketIds((current) => {
      const next = new Set(current);
      if (next.has(ticketId)) next.delete(ticketId);
      else next.add(ticketId);
      return next;
    });
  };

  const toggleAllVisible = () => {
    setSelectedTicketIds((current) => {
      const next = new Set(current);
      if (selectedAllVisible) {
        sortedTickets.forEach((ticket) => next.delete(ticket.id));
      } else {
        sortedTickets.forEach((ticket) => next.add(ticket.id));
      }
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedTicketIds(new Set());
    setBulkStatus(KEEP_VALUE);
    setBulkAssignee(KEEP_VALUE);
  };

  const updateTicketStatus = (ticketId: string, status: string) => {
    const updates: Record<string, unknown> = { status };
    if (status==="risolto" || status==="da_fatturare") {
      updates.data_intervento_effettiva = new Date().toISOString();
    }
    updateTicketsMutation.mutate({ ids: [ticketId], updates });
  };

  const updateTicketAssignee = (ticketId: string, assigneeId: string) => {
    updateTicketsMutation.mutate({
      ids: [ticketId],
      updates: { assigned_to: assigneeId === UNASSIGNED_VALUE ? null : assigneeId },
    });
  };

  const applyBulkUpdates = () => {
    const ids = Array.from(selectedTicketIds);
    const updates: Record<string, unknown> = {};
    if (bulkStatus !== KEEP_VALUE) {
      updates.status = bulkStatus;
      if (bulkStatus==="risolto" || bulkStatus==="da_fatturare") {
        updates.data_intervento_effettiva = new Date().toISOString();
      }
    }
    if (bulkAssignee !== KEEP_VALUE) {
      updates.assigned_to = bulkAssignee === UNASSIGNED_VALUE ? null : bulkAssignee;
    }
    if (ids.length === 0 || Object.keys(updates).length === 0) {
      toast.info(tr("Seleziona almeno una modifica da applicare"));
      return;
    }
    updateTicketsMutation.mutate(
      { ids, updates },
      {
        onSuccess: () => {
          clearSelection();
          setBulkOpen(false);
        },
      },
    );
  };

  const handleSort = (key: TicketSortKey) => {
    setSort((current) => ({
      key,
      direction: current.key === key && current.direction === "asc" ? "desc" : "asc",
    }));
  };

  // Metriche aggregate (basate su TUTTI i ticket azienda, non filtrati)
  // Numeri per i filtri rapidi di merce e solleciti.
  const metricheMerce = useMemo(() => {
    let inArrivo = 0, incomplete = 0, solleciti = 0;
    for (const t of tickets as { merce_stato?: string | null; richiami_count?: number | null }[]) {
      const ms = t.merce_stato ?? null;
      if (ms === "da_ordinare" || ms === "ordinata" || ms === "arrivata_parziale") inArrivo++;
      if (ms === "arrivata_parziale") incomplete++;
      if ((t.richiami_count ?? 0) >= 3) solleciti++;
    }
    return { inArrivo, incomplete, solleciti };
  }, [tickets]);

  const metrics = useMemo(() => {
    const aperti = tickets.filter(t => t.status === "aperto" || t.status === "in_lavorazione").length;
    const urgenti = tickets.filter(t => (t.priority === "urgente" || t.priority === "alta") && !TICKET_STATI_CHIUSI.includes(t.status as never)).length;
    const inScadenza = tickets.filter(t => {
      if (TICKET_STATI_CHIUSI.includes(t.status as never)) return false;
      const b = bucketScadenza(t.data_intervento_prevista);
      return b === "scaduto" || b === "oggi" || b === "settimana";
    }).length;
    const nonAssegnati = tickets.filter(t => !t.assigned_to && !TICKET_STATI_CHIUSI.includes(t.status as never)).length;
    const risolti = tickets.filter(t => t.status === "risolto").length;
    // "aperti" da solo non dice niente quando sono 137: quello che serve sapere
    // è quante stanno ferme oltre il tempo che ci si è dati.
    const ferme = tickets.filter(t => {
      const f = calcolaFermo(t as never);
      return f !== null && f.livello !== "ok";
    }).length;
    return { totale: tickets.length, aperti, urgenti, inScadenza, nonAssegnati, risolti, ferme };
  }, [tickets]);

  // Conteggio per OGNI stato: il filtro ne elencava tre su quindici, quindi gli
  // altri erano di fatto irraggiungibili dalla tendina.
  const statusCounts = useMemo(() => {
    const c: Record<string, number> = { all: tickets.length };
    TICKET_STATI.forEach((st) => {
      c[st.value] = tickets.filter((t) => t.status === st.value).length;
    });
    return c;
  }, [tickets]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">{tr("Assistenza")}</h1>
          <p className="sr-only">{tr("Caricamento ticket, interventi e richieste clienti...")}</p>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">{tr("Assistenza")}</h1>
          <p className="sr-only">{tr("Gestisci ticket di supporto e interventi sul campo")}</p>
        </div>
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="flex items-center justify-between">
            {tr("Errore nel caricamento dei ticket.")}
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              <RefreshCw className="h-4 w-4 mr-2" /> {tr("Riprova")}
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  // Filtri dentro «Altri filtri» (da tablet): quanti sono attivi.
  const nAltriFiltri = [
    scadenzaFilter !== "tutte",
    fonteFilter !== "tutti",
    pagamentoFilter !== "tutti",
    merceFilter !== "tutte",
  ].filter(Boolean).length;

  // I pulsanti azione: dentro Assistenza vanno a destra della riga delle schede
  // (portal nello slot), da soli hanno la loro testata.
  const azioni = (
    <>
      {modifica && selectedTicketIds.size > 0 && (
        <Button variant="outline" size="sm" onClick={() => setBulkOpen(true)} className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")}>
          <CheckSquare />
          {selectedTicketIds.size} {tr("selezionati")}
        </Button>
      )}
      {/* Mobile no: niente esportazioni da telefono. */}
      <div className="hidden sm:contents">
        <ExportButton
          getData={() => filteredTickets.map((t) => ({
            id: t.id?.slice(0, 8) || "",
            subject: t.subject || "",
            tipo: TIPO_LABEL[t.tipo ?? "supporto"] ?? t.tipo ?? "",
            status: getTicketStatusLabel(t.status) || t.status || "",
            priority: getTicketPriorityLabel(t.priority) || t.priority || "",
            customer: t.customer ? `${t.customer.first_name || ""} ${t.customer.last_name || ""}`.trim() : "",
            assigned: t.assignee ? `${t.assignee.first_name || ""} ${t.assignee.last_name || ""}`.trim() : "",
            order: t.order?.description || "",
            scadenza: t.data_intervento_prevista ?? "",
            created: t.created_at ? new Date(t.created_at).toLocaleDateString("it-IT") : "",
          }))}
          columns={[
            { key: "id", label: "ID" },
            { key: "subject", label: "Oggetto" },
            { key: "tipo", label: "Tipo" },
            { key: "status", label: "Stato" },
            { key: "priority", label: "Priorità" },
            { key: "customer", label: "Cliente" },
            { key: "assigned", label: "Assegnato" },
            { key: "order", label: "Ordine" },
            { key: "scadenza", label: "Scadenza" },
            { key: "created", label: "Creato il" },
          ]}
          filename="assistenza-interventi"
          className={BOTTONE_SECONDARIO}
        />
      </div>
      <Button
        size="sm"
        disabled={!modifica} onClick={() => setNuovoOpen(true)}
        className={cn(BOTTONE_NUOVO, "max-sm:h-9 max-sm:w-9 max-sm:rounded-full max-sm:p-0")}
        aria-label={tr("Nuovo Ticket")}
      >
        <Plus className="h-4 w-4" />
        <span className="hidden sm:inline">{tr("Nuovo Ticket")}</span>
      </Button>
    </>
  );

  return (
    <div ref={ref} className="space-y-6 max-sm:space-y-3">
      {/* Dentro AssistenzaPage i pulsanti stanno sulla riga delle schede (a
          destra): niente riga vuota qui. Da soli, la testata con titolo. */}
      {incorporata && actionsSlot ? (
        createPortal(azioni, actionsSlot)
      ) : (
        <div className={incorporata ? "flex items-center justify-end gap-2" : "testata-pagina"}>
          <div className={incorporata ? "flex items-center gap-2" : "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"}>
            {!incorporata && (
              <div className="flex min-w-0 items-center gap-2">
                <LifeBuoy className="h-5 w-5 shrink-0 text-orange-500" aria-hidden="true" />
                <div className="min-w-0">
                  <h1 className="text-xl font-bold tracking-tight">{tr("Assistenza")}</h1>
                  <p className="sr-only">
                    {tr("Ticket clienti, interventi collegati alle commesse, responsabilita e costi da tenere sotto controllo.")}
                  </p>
                </div>
              </div>
            )}
            <div className="flex items-center gap-2">{azioni}</div>
          </div>
        </div>
      )}

      <AnteprimaAssistenza key={anteprima+"-"+tickets.find(r=>r.id===anteprima)?.updated_at} economia={!!permissions.canViewCosts} elenco={tickets} staff={staffList} ticket={tickets.find(r=>r.id===anteprima)} chiudi={()=>apri("")}
        modifica={modifica} salva={(id,updates)=>updateTicketsMutation.mutate({ids:[id],updates})} busy={updateTicketsMutation.isPending} />
      {/* Apertura assistenza in finestra, come «Nuovo Impianto». */}
      <NuovoTicketDialog
        open={nuovoOpen && modifica}
        onOpenChange={setNuovoOpen}
        initial={tipoFilter !== "all" ? { tipo: tipoFilter } : undefined}
        onCreated={(id) => navigate(`/azienda/assistenza/${id}`)}
      />

      {/* Tab tipo (supporto / intervento / emergenza / tutti) */}
      {/* Mobile: il tipo sta nel pannello dei filtri (una riga di pillole in meno). */}
      <div className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 shadow-sm max-sm:hidden dark:border-white/15 dark:bg-white/5">
        {[
          { value: "all",           label: tr("Tutti"),        icon: ClipboardList },
          { value: "supporto",      label: tr("Supporto"),     icon: LifeBuoy },
          { value: "intervento",    label: tr("Interventi"),   icon: Wrench },
          { value: "emergenza",     label: tr("Emergenze"),    icon: AlertTriangle },
        ].map(tab => {
          const Icon = tab.icon;
          const active = tipoFilter === tab.value;
          return (
            <button
              key={tab.value}
              onClick={() => setTipoFilter(tab.value)}
              className={cn(
                "tap-compact flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-all whitespace-nowrap max-sm:h-8 max-sm:rounded-full max-sm:border max-sm:px-3 max-sm:py-0 max-sm:text-xs",
                active
                  ? "bg-orange-50 text-orange-700 shadow-sm ring-1 ring-orange-100"
                  : "text-muted-foreground hover:bg-slate-50 hover:text-slate-900"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Scorciatoie secondarie su telefono; i quattro indicatori principali sono nel riepilogo comune. */}
      <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] sm:hidden">
        {[
          { key: "ferme", label: "Ferme", n: metrics.ferme, attivo: soloFerme, tono: "text-red-600", onClick: () => setSoloFerme((v) => !v) },
          { key: "merce", label: "Merce in arrivo", n: metricheMerce.inArrivo, attivo: merceFilter !== "tutte", tono: "", onClick: () => setMerceFilter(merceFilter === "tutte" ? "in_arrivo" : "tutte") },
          { key: "richiami", label: "Richiamano", n: metricheMerce.solleciti, attivo: soloRichiami, tono: "text-amber-600", onClick: () => setSoloRichiami((v) => !v) },
        ].filter((f) => f.n > 0 || f.attivo).map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={f.onClick}
            aria-pressed={f.attivo}
            className={cn(
              "tap-compact flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium",
              f.attivo ? "border-orange-200 bg-orange-50 text-orange-700" : "bg-white text-slate-700 dark:bg-white/5 dark:text-slate-200",
            )}
          >
            {f.label}
            <span className={cn("font-bold tabular-nums", !f.attivo && f.tono)}>{f.n}</span>
          </button>
        ))}
      </div>

      {/* Stesso riepilogo su desktop e telefono, con i filtri originali. */}
      <OperationalSummary compatto label={tr("Riepilogo assistenza")} title={tr("Gli interventi da seguire")} icon={LifeBuoy} note={tr("Indicatori dell’assistenza nel perimetro caricato.")}>
        {([
          { key: "aperti", label: tr("Da lavorare"), n: metrics.aperti, tono: "red", attivo: statusFilter === "aperto", onClick: () => setStatusFilter(statusFilter === "aperto" ? "all" : "aperto") },
          { key: "urgenti", label: tr("Urgenti"), n: metrics.urgenti, tono: "amber", attivo: priorityFilter === "urgente" || priorityFilter === "alta", onClick: () => setPriorityFilter(priorityFilter === "urgente" ? "all" : "urgente") },
          { key: "scadenza", label: tr("In scadenza"), n: metrics.inScadenza, tono: "amber", attivo: scadenzaFilter === "scaduto_oggi" || scadenzaFilter === "settimana", onClick: () => setScadenzaFilter(scadenzaFilter === "scaduto_oggi" ? "tutte" : "scaduto_oggi") },
          { key: "nonassegnati", label: tr("Senza tecnico"), n: metrics.nonAssegnati, tono: "blue", attivo: assegnatoFilter === "unassigned", onClick: () => setAssegnatoFilter(assegnatoFilter === "unassigned" ? "tutti" : "unassigned") },
        ] as { key: string; label: string; n: number; tono: StatTileTone; attivo: boolean; onClick: () => void }[]).map((t) => (
          <OperationalSummaryMetric
            key={t.key}
            label={t.label}
            value={t.n}
            tone={t.n > 0 ? t.tono : "neutral"}
            active={t.attivo}
            onClick={t.onClick}
          />
        ))}
      </OperationalSummary>

      {modifica && selectedTicketIds.size > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-blue-200 bg-blue-50/80 p-3 text-sm text-blue-950 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-blue-600">{tr("{size} selezionati", { size: String(selectedTicketIds.size ?? "") })}</Badge>
            <span>{tr("{selectedOpen} ancora aperti", { selectedOpen: String(selectedOpen ?? "") })}</span>
            <span className="hidden sm:inline">·</span>
            <span>{tr("{selectedHasOrder} collegati a commesse", { selectedHasOrder: String(selectedHasOrder ?? "") })}</span>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={clearSelection}>{tr("Annulla selezione")}</Button>
            <Button size="sm" onClick={() => setBulkOpen(true)}>{tr("Azioni massive")}</Button>
          </div>
        </div>
      )}

      {/* Filters row. Da tablet una riga sullo sfondo: ricerca, stato,
          priorità e assegnato; scadenza, fonte, pagamento e merce stanno in
          «Altri filtri». Prima erano un riquadro con sette tendine su due
          righe sotto la ricerca. */}
      <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
        {/* Fino a 1024 (telefono e tablet): ricerca + «Filtri» su una riga; a 768 le tre tendine
            e «Altri filtri» andavano su due righe (segnalazione del founder). */}
        <div className="flex items-center gap-2 lg:contents">
          <div className={cn(RICERCA_BARRA, "max-lg:w-auto max-lg:min-w-0 max-lg:flex-1 max-lg:shrink")}>
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder={isMobile ? tr("Cerca") : tr("Cerca per cliente, oggetto o email…")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 max-sm:h-9 max-sm:bg-white sm:h-8 sm:bg-white sm:text-xs"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="tap-compact relative h-9 w-9 shrink-0 bg-white lg:hidden dark:bg-white/5"
            onClick={() => setFiltriMobileAperti(true)}
            aria-label={tr("Filtri")}
          >
            <SlidersHorizontal className="h-4 w-4" />
            {nFiltriMobile > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-orange-500 text-[10px] font-bold text-white">
                {nFiltriMobile}
              </span>
            )}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-lg:hidden lg:contents">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger aria-label={tr("Filtra assistenze per stato")} className="flex-1 sm:h-8 sm:w-[180px] sm:flex-none sm:text-xs"><SelectValue placeholder={tr("Stato")} /></SelectTrigger>
            <SelectContent className="max-h-[380px]">
              <SelectItem value="all">{tr("Tutti gli stati ({all})", { all: String(statusCounts.all ?? "") })}</SelectItem>
              {TICKET_FASI.map((fase) => {
                // Si mostrano solo gli stati che hanno almeno un'assistenza:
                // una tendina con quindici voci quasi tutte a zero è rumore.
                const stati = TICKET_STATI.filter((st) => st.fase === fase.key && (statusCounts[st.value] ?? 0) > 0);
                if (stati.length === 0) return null;
                return (
                  <SelectGroup key={fase.key}>
                    <SelectLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                      {tr(fase.label)}
                    </SelectLabel>
                    {stati.map((st) => (
                      <SelectItem key={st.value} value={st.value}>
                        {tr(st.label)} ({statusCounts[st.value]})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                );
              })}
            </SelectContent>
          </Select>
          <Select value={priorityFilter} onValueChange={setPriorityFilter}>
            <SelectTrigger aria-label={tr("Filtra assistenze per priorità")} className="flex-1 sm:h-8 sm:w-auto sm:flex-none sm:text-xs"><SelectValue placeholder={tr("Priorità")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("Tutte le priorità")}</SelectItem>
              <SelectItem value="urgente">{tr("🔴 Urgente")}</SelectItem>
              <SelectItem value="alta">{tr("🟠 Alta")}</SelectItem>
              <SelectItem value="normale">{tr("🟡 Normale")}</SelectItem>
              <SelectItem value="bassa">{tr("⚪️ Bassa")}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={assegnatoFilter} onValueChange={setAssegnatoFilter}>
            <SelectTrigger aria-label={tr("Filtra assistenze per assegnatario")} className="flex-1 sm:h-8 sm:w-auto sm:flex-none sm:text-xs"><SelectValue placeholder={tr("Assegnato a")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">{tr("Tutti (assegnato o no)")}</SelectItem>
              <SelectItem value="unassigned">{tr("Non assegnato")}</SelectItem>
              {staffList.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {[s.first_name, s.last_name].filter(Boolean).join(" ") || tr("Senza nome")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* Gli altri quattro filtri, usati di rado, in un pannello: col
              numero di quelli attivi sul bottone. */}
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-xs">
                <Filter className="h-3.5 w-3.5" />
                {tr("Altri filtri")}
                {nAltriFiltri > 0 && (
                  <span className="rounded-full bg-primary px-1.5 text-[10px] font-semibold leading-4 text-primary-foreground">{nAltriFiltri}</span>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 space-y-2 p-3">
              <Select value={scadenzaFilter} onValueChange={setScadenzaFilter}>
                <SelectTrigger className="w-full"><SelectValue placeholder={tr("Scadenza")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="tutte">{tr("Tutte le scadenze")}</SelectItem>
                  <SelectItem value="scaduto_oggi">{tr("Scaduti / Oggi")}</SelectItem>
                  <SelectItem value="settimana">{tr("Entro 7 giorni")}</SelectItem>
                  <SelectItem value="futuro">{tr("Oltre 7 giorni")}</SelectItem>
                  <SelectItem value="senza">{tr("Senza scadenza")}</SelectItem>
                </SelectContent>
              </Select>
              <Select value={fonteFilter} onValueChange={setFonteFilter}>
                <SelectTrigger className="w-full"><SelectValue placeholder={tr("Fonte")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="tutti">{tr("Tutte le fonti")}</SelectItem>
                  <SelectItem value="ufficio">{tr("Da ufficio")}</SelectItem>
                  <SelectItem value="campo">{tr("📍 Da campo")}</SelectItem>
                  <SelectItem value="cliente">{tr("Da cliente")}</SelectItem>
                </SelectContent>
              </Select>
              <Select value={pagamentoFilter} onValueChange={(v) => setPagamentoFilter(v as typeof pagamentoFilter)}>
                <SelectTrigger className="w-full"><SelectValue placeholder={tr("Pagamento")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="tutti">{tr("A pagamento e gratis")}</SelectItem>
                  <SelectItem value="pagamento">{tr("Solo a pagamento")}</SelectItem>
                  <SelectItem value="gratis">{tr("Solo gratuite")}</SelectItem>
                </SelectContent>
              </Select>
              <Select value={merceFilter} onValueChange={(v) => setMerceFilter(v as typeof merceFilter)}>
                <SelectTrigger className="w-full"><SelectValue placeholder={tr("Merce")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="tutte">{tr("Merce: tutte")}</SelectItem>
                  <SelectItem value="in_arrivo">{tr("Merce da arrivare")}</SelectItem>
                  <SelectItem value="incompleta">{tr("Bolla incompleta")}</SelectItem>
                  <SelectItem value="arrivata">{tr("Merce arrivata")}</SelectItem>
                </SelectContent>
              </Select>
              {/* Interruttori: prima erano due delle nove caselle blu. */}
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                <span>{tr("Solo ferme troppo")} {metrics.ferme > 0 && <span className="font-semibold text-red-600">({metrics.ferme})</span>}</span>
                <Checkbox checked={soloFerme} onCheckedChange={() => setSoloFerme((v) => !v)} />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                <span>{tr("Solo chi richiama")} {metricheMerce.solleciti > 0 && <span className="font-semibold text-amber-600">({metricheMerce.solleciti})</span>}</span>
                <Checkbox checked={soloRichiami} onCheckedChange={() => setSoloRichiami((v) => !v)} />
              </label>
            </PopoverContent>
          </Popover>
          <ToggleGroup
            type="single"
            value={vista}
            onValueChange={(v) => v && cambiaVista(v as "tabella" | "pipeline")}
            className="ml-auto hidden rounded-md border lg:flex"
          >
            <ToggleGroupItem value="tabella" aria-label={tr("Vista elenco")} className="h-8 px-2.5">
              <LayoutList className="h-3.5 w-3.5" />
            </ToggleGroupItem>
            <ToggleGroupItem value="pipeline" aria-label={tr("Vista pipeline")} className="h-8 px-2.5">
              <Columns3 className="h-3.5 w-3.5" />
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>

      {hasMoreTickets && (
        <Alert className="border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span>{tr("Vista limitata ai primi {n} ticket su {totalTickets}. Usa filtri e ricerca per lavorare con precisione su archivi molto grandi.", { n: tickets.length.toLocaleString(intlCampo()), totalTickets: totalTickets.toLocaleString(intlCampo()) })}</span>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 border-amber-300 bg-white dark:border-amber-500/40 dark:bg-white/5"
              disabled={isFetching}
              onClick={() => setFetchLimit((n) => n + TICKETS_FETCH_LIMIT)}
            >
              {isFetching ? tr("Caricamento…") : tr("Carica altri")}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* Pipeline: stessa lista filtrata, disposta per fase */}
      {vista === "pipeline" ? (
        <div className="hidden lg:block">
          <AssistenzaPipeline tickets={sortedTickets as never} onStatusChange={updateTicketStatus} />
          {sortedTickets.length === 0 && (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {tr("Nessuna assistenza con questi filtri.")}
            </p>
          )}
        </div>
      ) : null}

      {/* Tabella (sempre su mobile) */}
      <div className={vista === "pipeline" ? "lg:hidden" : undefined}>
      {sortedTickets.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <MessageSquare className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium">{tr("Nessun ticket trovato")}</h3>
            <p className="text-muted-foreground text-center mt-2">
              {searchQuery || statusFilter !== "all" || priorityFilter !== "all" || tipoFilter !== "all" || scadenzaFilter !== "tutte" || assegnatoFilter !== "tutti"
                ? tr("Prova a modificare i filtri di ricerca")
                : tr("Non ci sono ancora ticket di assistenza")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          {/* Righe da telefono e da tablet (fino a 1024): a 768 la tabella scorreva di lato
              e l'oggetto restava tagliato (collaudo tablet 23/11/2026). */}
          <div className="lg:hidden divide-y">
            {sortedTickets.map((ticket) => (
              <MobileTicketRow apri={apri}
                key={ticket.id}
                ticket={ticket}
                unreadCount={unreadByTicket[ticket.id]}
              />
            ))}
          </div>

          {/* Desktop table. Scadenza e Assegnato da 1280, Aggiornato e Ordine
              da 1536, celle più strette sotto: con le tendine di stato e
              assegnato a larghezza fissa la tabella usciva dalla pagina anche
              a 1440 e l'oggetto restava di 70px. */}
          <div className="hidden lg:block">
            <div className="flex justify-end px-3 pt-2"><SceltaColonne colonne={colonneTicket} compatto /></div>
            <BarraScorrimentoOrizzontale contenitore={tabella} className="mx-3" />
            <Table wrapperRef={setTabella} className="whitespace-nowrap [&_td]:px-3 [&_td]:py-1.5 [&_th]:px-3">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox checked={selectedAllVisible} onCheckedChange={toggleAllVisible} aria-label={tr("Seleziona ticket visibili")} />
                  </TableHead>
                  {inOrdine(chiaviTicket, {
                    tipo: <SortableTableHead className="w-24" active={sort.key === "tipo"} direction={sort.direction} onClick={() => handleSort("tipo")}>{tr("Tipo")}</SortableTableHead>,
                    cliente: <SortableTableHead active={sort.key === "cliente"} direction={sort.direction} onClick={() => handleSort("cliente")}>{tr("Cliente")}</SortableTableHead>,
                    oggetto: <TableHead>{tr("Oggetto")}</TableHead>,
                    priorita: <SortableTableHead active={sort.key === "priority"} direction={sort.direction} onClick={() => handleSort("priority")}>{tr("Priorità")}</SortableTableHead>,
                    scadenza: <SortableTableHead active={sort.key === "scadenza"} direction={sort.direction} onClick={() => handleSort("scadenza")}>{tr("Scadenza")}</SortableTableHead>,
                    stato: <SortableTableHead active={sort.key === "status"} direction={sort.direction} onClick={() => handleSort("status")}>{tr("Stato")}</SortableTableHead>,
                    assegnato: <SortableTableHead active={sort.key === "assigned"} direction={sort.direction} onClick={() => handleSort("assigned")}>{tr("Assegnato")}</SortableTableHead>,
                    ordine: <SortableTableHead active={sort.key === "order"} direction={sort.direction} onClick={() => handleSort("order")}>{tr("Ordine")}</SortableTableHead>,
                    aggiornato: <SortableTableHead active={sort.key === "updated"} direction={sort.direction} onClick={() => handleSort("updated")}>{tr("Aggiornato")}</SortableTableHead>,
                    apri: <TableHead className="w-10"><span className="sr-only">{tr("Apri")}</span></TableHead>,
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedTickets.map((ticket) => (
                  <DesktopTicketRow apri={apri}
                    key={ticket.id}
                    ticket={ticket}
                    unreadCount={unreadByTicket[ticket.id]}
                    selected={selectedTicketIds.has(ticket.id)}
                    onToggleSelected={() => toggleTicketSelection(ticket.id)}
                    onStatusChange={updateTicketStatus}
                    onAssigneeChange={updateTicketAssignee}
                    staffList={staffList}
                    isUpdating={!modifica || updateTicketsMutation.isPending}
                    colonne={chiaviTicket}
                  />
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}
      </div>

      {/* Mobile: i filtri in un pannello dal basso. Tipo, priorità e scadenza a
          pillole; stato e assegnatario a menu. Fonte, pagamento e merce restano
          al desktop (la merce ha la sua pillola col conteggio). */}
      <Sheet open={filtriMobileAperti} onOpenChange={setFiltriMobileAperti}>
        <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-2xl px-4 pb-6">
          <SheetHeader className="text-left">
            <SheetTitle>{tr("Filtri")}</SheetTitle>
          </SheetHeader>
          <div className="mt-3 space-y-4">
            <PilloleFiltro
              titolo={tr("Tipo")}
              valore={tipoFilter}
              onScegli={setTipoFilter}
              scelte={[
                { value: "all", label: tr("Tutti") },
                { value: "supporto", label: tr("Supporto") },
                { value: "intervento", label: tr("Interventi") },
                { value: "emergenza", label: tr("Emergenze") },
              ]}
            />
            <PilloleFiltro
              titolo={tr("Priorità")}
              valore={priorityFilter}
              onScegli={setPriorityFilter}
              scelte={[
                { value: "all", label: tr("Tutte") },
                { value: "urgente", label: tr("Urgente") },
                { value: "alta", label: tr("Alta") },
                { value: "normale", label: tr("Normale") },
                { value: "bassa", label: tr("Bassa") },
              ]}
            />
            <PilloleFiltro
              titolo={tr("Scadenza")}
              valore={scadenzaFilter}
              onScegli={setScadenzaFilter}
              scelte={[
                { value: "tutte", label: tr("Tutte") },
                { value: "scaduto_oggi", label: tr("Scaduti / oggi") },
                { value: "settimana", label: tr("Entro 7 giorni") },
                { value: "senza", label: tr("Senza scadenza") },
              ]}
            />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{tr("Stato")}</p>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="tap-compact h-9 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-[320px]">
                    <SelectItem value="all">{tr("Tutti ({all})", { all: String(statusCounts.all ?? "") })}</SelectItem>
                    {TICKET_STATI.filter((st) => (statusCounts[st.value] ?? 0) > 0).map((st) => (
                      <SelectItem key={st.value} value={st.value}>{tr(st.label)} ({statusCounts[st.value]})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{tr("Assegnato a")}</p>
                <Select value={assegnatoFilter} onValueChange={setAssegnatoFilter}>
                  <SelectTrigger className="tap-compact h-9 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="tutti">{tr("Tutti")}</SelectItem>
                    <SelectItem value="unassigned">{tr("Non assegnato")}</SelectItem>
                    {staffList.map((st) => (
                      <SelectItem key={st.id} value={st.id}>
                        {[st.first_name, st.last_name].filter(Boolean).join(" ") || tr("Senza nome")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <div className="mt-5 flex gap-2">
            {nFiltriMobile > 0 && (
              <Button
                variant="outline"
                className="h-11"
                onClick={() => {
                  setTipoFilter("all");
                  setStatusFilter("all");
                  setPriorityFilter("all");
                  setScadenzaFilter("tutte");
                  setAssegnatoFilter("tutti");
                }}
              >
                {tr("Azzera")}
              </Button>
            )}
            <Button className="h-11 flex-1" onClick={() => setFiltriMobileAperti(false)}>{tr("Mostra {n}", { n: sortedTickets.length })}</Button>
          </div>
        </SheetContent>
      </Sheet>

      <TicketBulkActionsSheet
        open={bulkOpen && modifica}
        onOpenChange={setBulkOpen}
        selectedTickets={selectedTickets}
        staffList={staffList}
        bulkStatus={bulkStatus}
        onBulkStatusChange={setBulkStatus}
        bulkAssignee={bulkAssignee}
        onBulkAssigneeChange={setBulkAssignee}
        onApply={applyBulkUpdates}
        onClear={clearSelection}
        isPending={updateTicketsMutation.isPending}
      />
    </div>
  );
});
TicketsList.displayName = "TicketsList";
export default TicketsList;

// =============================================================================
// Componenti atomici
// =============================================================================

function SortableTableHead({
  children,
  active,
  direction,
  onClick,
  className,
}: {
  children: React.ReactNode;
  active: boolean;
  direction: SortDirection;
  onClick: () => void;
  className?: string;
}) {
  const Icon = !active ? ArrowUpDown : direction === "asc" ? ArrowUp : ArrowDown;
  return (
    <TableHead className={className}>
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground"
      >
        {children}
        <Icon className="h-3.5 w-3.5" />
      </button>
    </TableHead>
  );
}

function TipoChip({ tipo }: { tipo: string | null | undefined }) {
  const t = useT();
  const key = (tipo ?? "supporto") as keyof typeof TIPO_LABEL;
  const Icon = TIPO_ICON[key] ?? LifeBuoy;
  const palette = TIPO_COLORS[key] ?? TIPO_COLORS.supporto;
  return (
    <Badge
      variant="outline"
      className="gap-1 text-[11px] font-medium"
      style={{ backgroundColor: palette.bg, color: palette.text, borderColor: palette.border }}
    >
      <Icon className="h-3 w-3" />
      {TIPO_LABEL[key] ? t(TIPO_LABEL[key]) : tipo}
    </Badge>
  );
}

function ScadenzaCell({ iso, chiuso = false }: { iso: string | null | undefined; chiuso?: boolean }) {
  const t = useT();
  const bucket = bucketScadenza(iso);
  if (bucket === "nessuna") return <span className="text-muted-foreground text-sm">—</span>;
  // Un intervento chiuso non è «scaduto»: la data resta, senza il rosso dell'allarme.
  if (chiuso) return <span className="text-sm tabular-nums text-muted-foreground">{formatScadenza(iso)}</span>;
  const styles: Record<ScadenzaBucket, string> = {
    scaduto: "bg-red-100 text-red-700 border-red-300 dark:bg-red-950 dark:text-red-300",
    oggi: "bg-allerta-100 text-allerta-800 border-allerta-300 dark:bg-allerta-950 dark:text-allerta-300",
    settimana: "bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300",
    futuro: "bg-muted text-muted-foreground border-transparent",
    nessuna: "",
  };
  const labelPrefix: Record<ScadenzaBucket, string> = {
    scaduto: "Scaduto",
    oggi: "Oggi",
    settimana: "",
    futuro: "",
    nessuna: "",
  };
  // v8.6.75 (SCADENZA-BADGE-FIX) — utente: "il bottone scaduto si vede male".
  // Causa: TableCell stretta + Badge senza whitespace-nowrap → testo wrappava
  // su 3 righe ("Scaduto"/"22 apr"/"26") e il padding del badge creava un
  // pseudo-cerchio rosso brutto. Fix:
  // - whitespace-nowrap forza tutto su 1 riga
  // - gap-1 al posto di mr-1 + bullet "·" per ridurre rumore visivo
  // - inline-flex per centrare verticalmente
  return (
    <Badge
      variant="outline"
      className={cn("text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap", styles[bucket])}
      title={iso ? new Date(iso).toLocaleDateString(intlCampo(), { day: "2-digit", month: "long", year: "numeric" }) : undefined}
    >
      {labelPrefix[bucket] ? <span>{t(labelPrefix[bucket])}</span> : null}
      <span className="tabular-nums">{formatScadenza(iso)}</span>
    </Badge>
  );
}

/**
 * Segnali che l'ufficio deve vedere senza aprire il ticket:
 * la bolla incompleta (in rosso, con cosa manca) e i solleciti del cliente.
 */
function BadgeMerceRichiami({ ticket }: { ticket: Record<string, unknown> }) {
  const t = useT();
  const merceStato = (ticket.merce_stato as string | null) ?? null;
  const mancante = (ticket.merce_mancante as string | null) ?? null;
  const richiami = (ticket.richiami_count as number | null) ?? 0;
  // «Serve entro» scelto dall'operaio in cantiere (24/11): oggi, domani, questa settimana.
  const serveEntro = (ticket.serve_entro as string | null) ?? null;
  const chiuso = TICKET_STATI_CHIUSI.includes(ticket.status as never);
  const entro = serveEntro && !chiuso ? serveEntro : null;
  const oggiIso = new Date().toLocaleDateString("sv-SE");
  if (merceStato !== "arrivata_parziale" && merceStato !== "ordinata" && merceStato !== "da_ordinare" && richiami === 0 && !entro) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {merceStato === "arrivata_parziale" && (
        <Badge
          className="bg-red-100 text-red-800 border border-red-200 text-[10px] px-1.5 py-0 dark:border-red-500/30"
          title={mancante ? t("Manca: {mancante}", { mancante: String(mancante ?? "") }) : t("Merce arrivata incompleta")}
        >
          {t("Bolla incompleta")}
        </Badge>
      )}
      {merceStato === "da_ordinare" && (
        <Badge className="bg-allerta-100 text-allerta-800 border border-allerta-200 text-[10px] px-1.5 py-0">
          Materiale da ordinare
        </Badge>
      )}
      {merceStato === "ordinata" && (
        <Badge className="bg-purple-100 text-purple-800 border border-purple-200 text-[10px] px-1.5 py-0">
          {t("Merce in arrivo")}
        </Badge>
      )}
      {entro && (
        <Badge className={`text-[10px] px-1.5 py-0 border ${entro <= oggiIso ? "bg-red-100 text-red-800 border-red-200 dark:border-red-500/30" : "bg-muted text-foreground border-transparent"}`}>
          Serve entro {new Date(`${entro}T12:00:00`).toLocaleDateString("it-IT", { day: "numeric", month: "short" })}
        </Badge>
      )}
      {richiami > 0 && (
        <Badge
          className={`text-[10px] px-1.5 py-0 border ${richiami >= 3 ? "bg-amber-100 text-amber-900 border-amber-300 dark:border-amber-500/40" : "bg-muted text-muted-foreground border-transparent"}`}
          title={t("Volte che il cliente ha sollecitato")}
        >{t("{richiami}× richiamo", { richiami: String(richiami ?? "") })}</Badge>
      )}
    </div>
  );
}

/**
 * Una riga da ~52px: pallino della priorità, oggetto (e messaggi non letti),
 * cliente · da quanto è ferma o aggiornata · scadenza, stato a destra. Prima:
 * casella di selezione, tipo, due badge impilati e tre righe di testo.
 */
function MobileTicketRow({
  apri,
  ticket,
  unreadCount,
}: {
  apri: (id:string)=>void;
  ticket: TicketListItem;
  unreadCount: number | undefined;
}) {
  const t = useT();
  const statusColor = getTicketStatusColor(ticket.status);
  const priorityColor = getTicketPriorityColor(ticket.priority);
  // Sul telefono la scadenza di un intervento chiuso non serve: era un «Scaduto» rosso su un lavoro finito.
  const scadenza = TICKET_STATI_CHIUSI.includes(ticket.status as never) ? null : ticket.data_intervento_prevista;
  const fermo = calcolaFermo(ticket as never);
  const cliente = `${ticket.customer?.first_name ?? ""} ${ticket.customer?.last_name ?? ""}`.trim();
  return (
    <Link
      onClick={e=>{if(!e.metaKey && !e.ctrlKey && !e.shiftKey){e.preventDefault();apri(ticket.id);}}}
      to={`/azienda/assistenza/${ticket.id}`}
      className="tap-compact flex items-center gap-2.5 px-3 py-2 hover:bg-muted/50 active:bg-muted transition-colors"
    >
      <span
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: priorityColor.text }}
        title={t(getTicketPriorityLabel(ticket.priority))}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-semibold leading-tight">{ticket.subject}</span>
          {unreadCount !== undefined && unreadCount > 0 && (
            <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
              {unreadCount}
            </span>
          )}
        </div>
        <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
          {cliente && <span className="truncate">{cliente}</span>}
          {cliente && <span aria-hidden>·</span>}
          {fermo
            ? <span className={cn("shrink-0", CLASSI_FERMO[fermo.livello])}>{fermo.etichetta}</span>
            : <span className="shrink-0">{formatRelativeTime(ticket.last_message_at || ticket.updated_at)}</span>}
          {scadenza && <span className="shrink-0"><ScadenzaCell iso={scadenza} /></span>}
        </div>
        {/* Bolla incompleta, merce in arrivo, richiami: una riga solo se c'è. */}
        <div className="mt-0.5 empty:hidden">
          <BadgeMerceRichiami ticket={ticket as unknown as Record<string, unknown>} />
        </div>
      </div>
      <span className="max-w-[4.5rem] shrink-0 text-right text-[11px] font-medium leading-tight" style={{ color: statusColor.text }}>
        {t(getTicketStatusLabel(ticket.status))}
      </span>
    </Link>
  );
}

function DesktopTicketRow({
  apri,
  ticket,
  unreadCount,
  selected,
  onToggleSelected,
  onStatusChange,
  onAssigneeChange,
  staffList,
  isUpdating,
  colonne,
}: {
  apri: (id:string)=>void;
  ticket: TicketListItem;
  unreadCount: number | undefined;
  selected: boolean;
  onToggleSelected: () => void;
  onStatusChange: (ticketId: string, status: string) => void;
  onAssigneeChange: (ticketId: string, assigneeId: string) => void;
  staffList: StaffUser[];
  isUpdating: boolean;
  /** Le colonne scelte, nell'ordine scelto. */
  colonne: string[];
}) {
  const t = useT();
  const priorityColor = getTicketPriorityColor(ticket.priority);
  const scadenza = ticket.data_intervento_prevista;
  const isUrgent = ticket.priority === "urgente";

  const bucketS = bucketScadenza(scadenza);
  const isOverdue = (bucketS === "scaduto" || bucketS === "oggi") && !TICKET_STATI_CHIUSI.includes(ticket.status as never);
  return (
    <TableRow tabIndex={0} onKeyDown={e=>{if(e.target===e.currentTarget && e.key==="Enter") apri(ticket.id)}} onClick={() => apri(ticket.id)} className={cn("cursor-pointer", isUrgent && "bg-red-50/50 dark:bg-red-950/10", isOverdue && !isUrgent && "bg-amber-50/50 dark:bg-amber-950/10")}>
      <TableCell onClick={(event) => event.stopPropagation()}>
        <Checkbox checked={selected} onCheckedChange={onToggleSelected} aria-label={t("Seleziona {subject}", { subject: String(ticket.subject ?? "") })} />
      </TableCell>
      {inOrdine(colonne, {
        tipo: (
      <TableCell><TipoChip tipo={ticket.tipo} /></TableCell>
        ),
        cliente: (
      <TableCell>{[ticket.customer?.first_name, ticket.customer?.last_name].filter(Boolean).join(" ") || "—"}</TableCell>
        ),
        oggetto: (
      <TableCell>
        <div className="flex items-center gap-2">
          <span className="max-w-80 truncate font-medium" title={ticket.subject}>{ticket.subject}</span>
          {ticket.fonte === "campo" && <span className="text-xs text-amber-600">{t("Campo")}</span>}
          {unreadCount !== undefined && unreadCount > 0 && (
            <span className="inline-flex items-center justify-center h-5 min-w-5 px-1.5 rounded-full bg-primary text-primary-foreground text-xs font-bold shrink-0">
              {unreadCount}
            </span>
          )}
        </div>
      </TableCell>
        ),
        priorita: (
      <TableCell>
        <Badge
          variant="outline"
          style={{ backgroundColor: priorityColor.bg, color: priorityColor.text, borderColor: priorityColor.border }}
        >
          {t(getTicketPriorityLabel(ticket.priority))}
        </Badge>
      </TableCell>
        ),
        scadenza: (
      <TableCell>
        <ScadenzaCell iso={scadenza} chiuso={TICKET_STATI_CHIUSI.includes(ticket.status as never)} />
        {scadenza && scadenza.includes("T") && <time dateTime={scadenza} className="mt-0.5 block text-xs tabular-nums text-muted-foreground">{oraRomaHM(scadenza)}</time>}
      </TableCell>
        ),
        stato: (
      <TableCell onClick={(event) => event.stopPropagation()}>
        <TicketStatusSelect value={ticket.status} disabled={isUpdating} onChange={(value) => onStatusChange(ticket.id, value)} />
      </TableCell>
        ),
        assegnato: (
      <TableCell onClick={(event) => event.stopPropagation()}>
        <TicketAssigneeSelect
          value={ticket.assigned_to || UNASSIGNED_VALUE}
          staffList={staffList}
          disabled={isUpdating}
          onChange={(value) => onAssigneeChange(ticket.id, value)}
        />
      </TableCell>
        ),
        ordine: (
      <TableCell>
        {ticket.order ? (
          <div className="flex items-center gap-1 text-sm text-muted-foreground">
            <Package className="h-3.5 w-3.5" />
            <span className="line-clamp-1 max-w-[150px]">{ticket.order.description}</span>
          </div>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
        ),
        aggiornato: (
      <TableCell className="text-sm">
        {(() => {
          // Sulle lavorazioni aperte conta da quanto sono ferme, non la data in
          // sé: "5 mesi fa" non dice se qualcuno se ne sta occupando.
          const fermo = calcolaFermo(ticket as never);
          if (!fermo) {
            return (
              <span className="text-muted-foreground">
                {formatRelativeTime(ticket.last_message_at || ticket.updated_at)}
              </span>
            );
          }
          return (
            <span className={`text-xs ${CLASSI_FERMO[fermo.livello]}`} title={t("Soglia {soglia} giorni per priorità {priorita}", { soglia: fermo.soglia, priorita: t(getTicketPriorityLabel(ticket.priority ?? "normale")) })}>
              {fermo.etichetta}
            </span>
          );
        })()}
      </TableCell>
        ),
        apri: (
      <TableCell onClick={(event) => event.stopPropagation()}>
        <Button variant="ghost" size="icon" asChild>
          <Link to={`/azienda/assistenza/${ticket.id}`} aria-label={t("Apri assistenza: {subject}", { subject: String(ticket.subject ?? "") })}>
            <ChevronRight className="h-4 w-4" />
          </Link>
        </Button>
      </TableCell>
        ),
      })}
    </TableRow>
  );
}

function TicketStatusSelect({ value, disabled, onChange }: { value: string; disabled?: boolean; onChange: (value: string) => void }) {
  const statusColor = getTicketStatusColor(value);
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger
        className="h-8 w-[138px] border px-2 text-xs font-medium"
        style={{ backgroundColor: statusColor.bg, color: statusColor.text, borderColor: statusColor.border }}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-[380px]">
        <StatoOptionsRaggruppate />
      </SelectContent>
    </Select>
  );
}

function TicketAssigneeSelect({
  value,
  staffList,
  disabled,
  onChange,
}: {
  value: string;
  staffList: StaffUser[];
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const t = useT();
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className="h-8 w-[170px] px-2 text-xs">
        <SelectValue placeholder={t("Assegna")} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={UNASSIGNED_VALUE}>{t("Non assegnato")}</SelectItem>
        {staffList.map((staff) => (
          <SelectItem key={staff.id} value={staff.id}>
            {[staff.first_name, staff.last_name].filter(Boolean).join(" ") || t("Senza nome")}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function TicketBulkActionsSheet({
  open,
  onOpenChange,
  selectedTickets,
  staffList,
  bulkStatus,
  onBulkStatusChange,
  bulkAssignee,
  onBulkAssigneeChange,
  onApply,
  onClear,
  isPending,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedTickets: TicketListItem[];
  staffList: StaffUser[];
  bulkStatus: string;
  onBulkStatusChange: (value: string) => void;
  bulkAssignee: string;
  onBulkAssigneeChange: (value: string) => void;
  onApply: () => void;
  onClear: () => void;
  isPending: boolean;
}) {
  const t = useT();
  const selectedOpen = selectedTickets.filter((ticket) => !TICKET_STATI_CHIUSI.includes(ticket.status as never)).length;
  const selectedResolved = selectedTickets.length - selectedOpen;
  const linkedOrders = selectedTickets.filter((ticket) => ticket.order_id).length;
  const priorityCount = selectedTickets.filter((ticket) => ticket.priority === "urgente" || ticket.priority === "alta").length;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{t("Azioni assistenza")}</SheetTitle>
          <SheetDescription>
            {t("Cambia stato e responsabile dei ticket selezionati senza entrare uno per uno.")}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-5">
          <div className="grid grid-cols-2 gap-3">
            <BulkStat icon={<CheckSquare className="h-4 w-4" />} label={t("Selezionati")} value={selectedTickets.length} />
            <BulkStat icon={<AlertCircle className="h-4 w-4" />} label={t("Aperti")} value={selectedOpen} />
            <BulkStat icon={<BriefcaseBusiness className="h-4 w-4" />} label={t("Commesse")} value={linkedOrders} />
            <BulkStat icon={<Euro className="h-4 w-4" />} label={t("Priorita alta")} value={priorityCount} />
          </div>

          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              {t("I costi assistenza si consolidano su commessa tramite rapportini, anomalie e consuntivi. Qui gestisci il flusso operativo: stato, responsabilita e chiusura.")}
            </AlertDescription>
          </Alert>

          <Separator />

          <div className="space-y-2">
            <label className="text-sm font-medium">{t("Nuovo stato")}</label>
            <Select value={bulkStatus} onValueChange={onBulkStatusChange}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent className="max-h-[380px]">
                <SelectItem value={KEEP_VALUE}>{t("Non cambiare stato")}</SelectItem>
                <StatoOptionsRaggruppate />
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium">{t("Responsabile")}</label>
            <Select value={bulkAssignee} onValueChange={onBulkAssigneeChange}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={KEEP_VALUE}>{t("Non cambiare responsabile")}</SelectItem>
                <SelectItem value={UNASSIGNED_VALUE}>{t("Rimuovi assegnazione")}</SelectItem>
                {staffList.map((staff) => (
                  <SelectItem key={staff.id} value={staff.id}>
                    {[staff.first_name, staff.last_name].filter(Boolean).join(" ") || t("Senza nome")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="rounded-lg border bg-muted/40 p-3 text-sm">
            <div className="font-medium">{t("Riepilogo impatto")}</div>
            <p className="mt-1 text-muted-foreground">{t("{selectedResolved} gia risolti/chiusi, {linkedOrders} con commessa collegata. La data effettiva viene impostata solo per Risolto e Da fatturare.", { selectedResolved: String(selectedResolved ?? ""), linkedOrders: String(linkedOrders ?? "") })}</p>
          </div>
        </div>

        <SheetFooter className="mt-6 gap-2 sm:flex-col">
          <Button onClick={onApply} disabled={isPending || selectedTickets.length === 0}>
            {isPending ? t("Aggiornamento...") : t("Applica modifiche")}
          </Button>
          <Button variant="outline" onClick={onClear} disabled={isPending}>{t("Svuota selezione")}</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function BulkStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="flex items-center gap-2 text-muted-foreground">
        {icon}
        <span className="text-xs">{label}</span>
      </div>
      <div className="mt-1 text-xl font-bold">{value}</div>
    </div>
  );
}

/** Una fila di pillole per il pannello filtri su telefono. */
function PilloleFiltro({ titolo, valore, onScegli, scelte }: {
  titolo: string;
  valore: string;
  onScegli: (v: string) => void;
  scelte: { value: string; label: string }[];
}) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{titolo}</p>
      <div className="flex flex-wrap gap-1.5">
        {scelte.map((c) => {
          const attiva = valore === c.value;
          return (
            <button
              key={c.value}
              type="button"
              onClick={() => onScegli(c.value)}
              aria-pressed={attiva}
              className={cn(
                "tap-compact h-8 rounded-full border px-3 text-xs font-medium transition-colors",
                attiva ? "border-orange-200 bg-orange-50 text-orange-700" : "bg-background text-slate-700 dark:text-slate-200",
              )}
            >
              {c.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
