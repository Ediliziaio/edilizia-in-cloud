import { BulkScheduleWizard } from "@/components/automazioni/BulkScheduleWizard";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { useNavigate } from "react-router-dom";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { useIsMobile } from "@/hooks/use-mobile";
import { withClientTimeout, retryListQuery } from "@/lib/query-timeout";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  Zap, Plus, MoreHorizontal, Pencil, Copy, Archive, Trash2,
  ChevronLeft, ChevronRight, ChevronDown, Folder, FolderOpen,
  List, Grid3X3, Play, Pause, AlertTriangle, RefreshCw,
} from "lucide-react";
import { Fragment, useEffect, useState, useMemo, type ReactNode } from "react";
import type { AutomationFlow } from "@/types/automationBuilder";
import { campiVuoti, leggiAutomazione, leggiProgrammata, type CollegamentoFrase } from "@/lib/automations/fraseAutomazione";
import { FraseInRiga } from "@/components/automazioni/FraseAutomazione";
import { PrimaDiAccendere } from "@/components/automazioni/PrimaDiAccendere";
import { Switch } from "@/components/ui/switch";

import { ConfermaQuantita, useConfermaQuantita } from "@/components/shared/ConfermaQuantita";
import { AutomazioniCestinoDialog } from "./AutomazioniCestinoDialog";
import { filterErrors } from "../../../../supabase/functions/_shared/automationFilters";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
type AutomationNodeRow = {
  id?: string;
  flow_id?: string;
  node_type: string;
  label?: string | null;
  config_json: Record<string, unknown> | null;
};

const PUBLISHABLE_NODE_TYPES = new Set(["action", "condition", "delay", "goal", "split"]);

function hasDelayDuration(config: Record<string, unknown> | null | undefined): boolean {
  const c = config ?? {};
  // "Fino alle HH:MM" (builder, delay_tipo=fino_a): la durata non serve.
  if (c.delay_tipo === "fino_a" && typeof c.delay_orario === "string" && /^\d{1,2}:\d{2}$/.test(c.delay_orario)) {
    return true;
  }
  // Schema builder (delay_durata) / legacy (delay_value): invalida SOLO se
  // impostata esplicitamente a un valore non valido.
  const value = c.delay_durata ?? c.delay_value;
  if (value != null && value !== "") {
    const numericValue = Number(value);
    return Number.isFinite(numericValue) && numericValue > 0;
  }
  // Schema catalogo/template (giorni/ore/minuti): il motore lo supporta, ma
  // PRIMA questa validazione bloccava il publish di TUTTI i template con
  // attese ("Deal perso", "Solleciti fattura scaduta", ecc.).
  // Nessuna durata configurata = ok: il motore applica il default sicuro (1h).
  return true;
}

function validateAutomationForPublish(nodes: AutomationNodeRow[] | null | undefined): string[] {
  const rows = nodes ?? [];
  const errors: string[] = [];
  const hasTrigger = rows.some(n => n.node_type === "trigger");
  const hasPublishableStep = rows.some(n => PUBLISHABLE_NODE_TYPES.has(n.node_type));

  // Senza trigger il flusso è "ricevente": si pubblica se ha almeno uno step
  // (ci si entra dall'azione "Passa a un'altra automazione").
  if (!hasTrigger && !hasPublishableStep) errors.push("Il flusso è vuoto: scegli da cosa parte e aggiungi almeno un'azione.");
  if (hasTrigger && !hasPublishableStep) errors.push("Aggiungi almeno un'azione dopo la partenza.");

  const incompleteAction = rows.find(n => {
    if (n.node_type !== "action") return false;
    const config = n.config_json ?? {};
    return !config.itemId && !config.item_id && !config.action_type;
  });
  if (incompleteAction) errors.push("Completa tutte le azioni prima di pubblicare.");
  for (const node of rows) errors.push(...filterErrors((node.config_json?.trigger_filters ?? node.config_json?.filters) as any));

  const incompleteDelay = rows.find(n => n.node_type === "delay" && !hasDelayDuration(n.config_json));
  if (incompleteDelay) errors.push("Imposta una durata valida per tutte le attese.");

  return errors;
}

// Tutto ciò che l'elenco sa di un'automazione dai suoi passi: la frase e cosa manca per accenderla.
function leggiPassi(nodi: AutomationNodeRow[] | undefined, collegamenti: CollegamentoFrase[] | undefined, t: ReturnType<typeof useT>) {
  const righe = nodi ?? [];
  // I campi obbligatori vuoti li ferma già l'editor: qui si dicono anche a chi accende dall'elenco.
  const mancano = [...new Set([...validateAutomationForPublish(righe).map((e) => t(e)), ...campiVuoti(righe, t)])];
  return { frase: leggiAutomazione(righe, collegamenti ?? [], t), mancano };
}
type Passi = ReturnType<typeof leggiPassi>;

/** C'è almeno una partenza o un'azione: altrimenti non c'è una frase da leggere. */
const conPassi = (l: { frase: { quando: string[] | null; fai: string[] } }) => !!l.frase.quando || l.frase.fai.length > 0;
const programmata = (flow: AutomationFlow) => !!(flow as unknown as { bulk_trigger_config?: unknown }).bulk_trigger_config;

// «oggi, 13:06», «ieri, 18:40», «12 set», «12 set 2025»: si legge prima di
// «19 set 2026» ripetuto su ogni riga. La data completa va nel title.
function quando(iso: string, adessoMs: number, t: ReturnType<typeof useT>): string {
  const d = new Date(iso);
  const adesso = new Date(adessoMs);
  const ieri = new Date(adessoMs);
  ieri.setDate(ieri.getDate() - 1);
  const ora = d.toLocaleTimeString(intlCampo(), { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === adesso.toDateString()) return t("oggi, {ora}", { ora });
  if (d.toDateString() === ieri.toDateString()) return t("ieri, {ora}", { ora });
  return d.toLocaleDateString(intlCampo(), d.getFullYear() === adesso.getFullYear()
    ? { day: "numeric", month: "short" }
    : { day: "numeric", month: "short", year: "numeric" });
}

function dataCompleta(iso: string): string {
  return new Date(iso).toLocaleString(intlCampo(), {
    day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

// Una riga di automazioni_attivita (la funzione non è nei tipi generati).
type RigaAttivita = {
  flow_id: string;
  ultima_esecuzione: string | null;
  esecuzioni_7gg: number | null;
  errori_7gg: number | null;
  ultimo_errore: string | null;
};

type AttivitaFlusso = {
  ultima: string | null;
  esecuzioni7: number;
  errori7: number;
  ultimoErrore: string | null;
};

// --- Status filter chips config ---
type StatusChip = "all" | "draft" | "published" | "archived" | "needs_review";
const STATUS_CHIPS: { key: StatusChip; label: string; icon: ReactNode }[] = [
  { key: "all", label: "Tutte", icon: <Zap className="h-3.5 w-3.5" /> },
  { key: "published", label: "Accese", icon: <Play className="h-3.5 w-3.5" /> },
  { key: "draft", label: "Spente", icon: <Pause className="h-3.5 w-3.5" /> },
  { key: "needs_review", label: "Da completare", icon: <AlertTriangle className="h-3.5 w-3.5" /> },
  { key: "archived", label: "Archiviate", icon: <Archive className="h-3.5 w-3.5" /> },
];

// Accesa o spenta: è l'unica cosa che conta per chi legge (bozza e pubblicata sono parole dell'editor).
const STATO: Record<string, { label: string; className: string }> = {
  published: { label: "Accesa", className: "text-emerald-700 dark:text-emerald-300" },
  draft: { label: "Spenta", className: "text-muted-foreground" },
  archived: { label: "Archiviata", className: "text-muted-foreground" },
};

interface Props {
  statusFilter?: string;
  searchQuery?: string;
  folderId?: string | null;
  onNavigateFolder?: (folderId: string | null) => void;
  categoryFilter?: string | null;
  onResetFilters?: () => void;
}

export function AutomationFlowsList({ statusFilter: externalStatus, searchQuery = "", folderId = null, onNavigateFolder, categoryFilter = null, onResetFilters }: Props) {
  const t = useT();
  const { effectiveCompany, user, role } = useAuth();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const routePrefix = useMarketingRoutePrefix();
  const queryClient = useQueryClient();

  // Internal state
  const [internalStatusFilter, setInternalStatusFilter] = useState<StatusChip>("all");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteFolderId, setDeleteFolderId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // Un messaggio programmato non ha passi: si corregge nella sua procedura, non nell'editor vuoto.
  const [programmatoAperto, setProgrammatoAperto] = useState<AutomationFlow | null>(null);
  const apri = (flow: AutomationFlow) => programmata(flow) ? (setDaAccendere(null), setProgrammatoAperto(flow)) : navigate(`${routePrefix}/automazioni/${flow.id}`);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [cestinoOpen, setCestinoOpen] = useState(false);
  const confermaBulk = useConfermaQuantita(selectedIds.size, bulkDeleteOpen);
  const [page, setPage] = useState(1);
  // 25 per pagina: con 10 una ventina di automazioni finiva su tre pagine.
  const [pageSize, setPageSize] = useState(25);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  // Su mobile la tabella a 11 colonne è inservibile → parti dalla vista card.
  const [viewMode, setViewMode] = useState<"list" | "grid">(isMobile ? "grid" : "list");
  // Telefono: le automazioni si guardano, non si modificano (regola dell'utente,
  // 25/09/2026): sempre a schede, senza aprire il builder, senza cestino né selezione.
  const vista = isMobile ? "grid" : viewMode;

  // Use internal filter chips (ignore external sub-tab status)
  const activeStatusFilter = externalStatus && externalStatus !== "all" ? externalStatus : (internalStatusFilter === "all" ? "all" : internalStatusFilter);

  // Load ALL folders (not just current level — we show flat with accordion)
  const {
    data: allFolders,
    isError: foldersError,
    error: foldersQueryError,
    refetch: refetchFolders,
    isFetching: foldersFetching,
  } = useQuery({
    queryKey: ["automation-folders-all", effectiveCompany?.id],
    queryFn: async () => {
      const { data, error } = await withClientTimeout(
        supabase
        .from("automation_folders")
        .select("id, name, parent_id, created_at")
        .eq("company_id", effectiveCompany!.id)
        .order("name"),
        "Caricamento cartelle automazioni",
      );
      if (error) throw error;
      return data;
    },
    enabled: !!effectiveCompany?.id,
    retry: retryListQuery,
    // Vedi la query dei flussi qui sotto.
    refetchOnMount: "always",
  });

  // Load ALL flows (flat, we group client-side)
  const {
    data: allFlows,
    isLoading,
    isError: flowsError,
    error: flowsQueryError,
    refetch: refetchFlows,
    isFetching: flowsFetching,
  } = useQuery({
    queryKey: ["automation-flows", effectiveCompany?.id, categoryFilter],
    queryFn: async () => {
      let query = supabase
        .from("automation_flows")
        // config_json + bulk_trigger_config servono a "Duplica" (prima la
        // copia li perdeva sempre: flow.config_json era undefined) e alla
        // publish-guard dei flussi bulk (0 nodi by-design).
        .select("id, name, description, status, folder_id, company_id, created_at, updated_at, created_by, category, config_json, bulk_trigger_config")
        .eq("company_id", effectiveCompany!.id)
        // Quelle nel cestino si vedono solo dal Cestino.
        .is("deleted_at", null)
        .order("updated_at", { ascending: false });

      if (categoryFilter) {
        query = query.eq("category", categoryFilter);
      }

      const { data, error } = await withClientTimeout(query, "Caricamento flussi automazione");
      if (error) throw error;
      return data as unknown as AutomationFlow[];
    },
    enabled: !!effectiveCompany?.id,
    retry: retryListQuery,
    // Si ricarica a ogni apertura, e intanto resta a schermo la copia salvata
    // nel browser (queryPersister). Con i 5 minuti di staleTime dell'app, chi
    // pubblicava o rinominava nel builder e tornava all'elenco vedeva la copia
    // vecchia: il builder invalida ["automations"], non queste chiavi.
    refetchOnMount: "always",
  });

  // Enrollment counts
  const { data: enrollmentCounts } = useQuery({
    queryKey: ["automation-enrollment-counts", effectiveCompany?.id],
    queryFn: async () => {
      const { data, error } = await withClientTimeout(
        supabase
        .from("automation_enrollments")
        .select("flow_id, status")
        .eq("company_id", effectiveCompany!.id)
        .limit(5000),
        "Caricamento iscritti automazioni",
      );
      if (error) throw error;
      const counts: Record<string, { total: number; active: number }> = {};
      for (const e of data || []) {
        if (!counts[e.flow_id]) counts[e.flow_id] = { total: 0, active: 0 };
        counts[e.flow_id].total++;
        if (e.status === "active") counts[e.flow_id].active++;
      }
      return counts;
    },
    enabled: !!effectiveCompany?.id,
    retry: retryListQuery,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  const { data: passi, isError: passiInErrore } = useQuery({
    // La frase è già nella lingua di chi legge: la lingua sta nella chiave. I testi dei messaggi non si tengono in
    // cache (possono essere lunghi): li rilegge la conferma, quando si accende.
    queryKey: ["automation-node-summaries", effectiveCompany?.id, "frase", intlCampo()],
    queryFn: async () => {
      const [nodi, collegamenti] = await Promise.all([
        withClientTimeout(supabase.from("automation_nodes").select("id, flow_id, node_type, label, config_json")
          .eq("company_id", effectiveCompany!.id).limit(10000), "Caricamento struttura automazioni"),
        withClientTimeout(supabase.from("automation_connections").select("flow_id, from_node_id, to_node_id, label")
          .eq("company_id", effectiveCompany!.id).limit(10000), "Caricamento collegamenti automazioni"),
      ]);
      if (nodi.error) throw nodi.error;
      if (collegamenti.error) throw collegamenti.error;
      const nodiDi: Record<string, AutomationNodeRow[]> = {};
      for (const n of (nodi.data ?? []) as AutomationNodeRow[]) if (n.flow_id) (nodiDi[n.flow_id] ??= []).push(n);
      const collegamentiDi: Record<string, CollegamentoFrase[]> = {};
      for (const c of (collegamenti.data ?? []) as (CollegamentoFrase & { flow_id: string })[]) (collegamentiDi[c.flow_id] ??= []).push(c);
      return Object.fromEntries(Object.entries(nodiDi).map(([id, righe]) => {
        const letti = leggiPassi(righe, collegamentiDi[id], t);
        return [id, { ...letti, frase: { ...letti.frase, messaggi: [] as typeof letti.frase.messaggi } }];
      })) as Record<string, Passi>;
    },
    enabled: !!effectiveCompany?.id,
    retry: retryListQuery,
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
  // undefined = passi non ancora letti (o lettura fallita): niente frase, non una frase vuota.
  const passiDi = (flow: AutomationFlow): Passi | undefined =>
    programmata(flow) ? { frase: leggiProgrammata((flow as unknown as { bulk_trigger_config: unknown }).bulk_trigger_config, t), mancano: [] }
      : passi ? passi[flow.id] ?? leggiPassi([], [], t) : undefined;

  // Prima di accendere si rileggono i passi come sono scritti adesso, coi testi dei messaggi.
  const [daAccendere, setDaAccendere] = useState<AutomationFlow | null>(null);
  const conferma = useQuery({
    queryKey: ["automation-prima-di-accendere", effectiveCompany?.id, daAccendere?.id, intlCampo()],
    queryFn: async () => {
      if (programmata(daAccendere!)) return passiDi(daAccendere!)!;
      const [nodi, collegamenti] = await Promise.all([
        withClientTimeout(supabase.from("automation_nodes").select("id, node_type, label, config_json")
          .eq("company_id", effectiveCompany!.id).eq("flow_id", daAccendere!.id), "Caricamento passi"),
        withClientTimeout(supabase.from("automation_connections").select("from_node_id, to_node_id, label")
          .eq("company_id", effectiveCompany!.id).eq("flow_id", daAccendere!.id), "Caricamento collegamenti"),
      ]);
      if (nodi.error) throw nodi.error;
      if (collegamenti.error) throw collegamenti.error;
      return leggiPassi((nodi.data ?? []) as AutomationNodeRow[], (collegamenti.data ?? []) as CollegamentoFrase[], t);
    },
    enabled: !!daAccendere && !!effectiveCompany?.id,
    staleTime: 0,
    gcTime: 0,
  });

  // Quando ha lavorato l'ultima volta ogni automazione, e gli errori della
  // settimana. automazioni_attivita legge con i permessi di chi chiama, come il
  // registro. Senza, una pubblicata mai partita sembrava uguale a una che gira.
  const { data: attivita } = useQuery({
    queryKey: ["automation-activity", effectiveCompany?.id],
    queryFn: async () => {
      const { data, error } = await withClientTimeout(
        supabase.rpc("automazioni_attivita" as never, { p_company_id: effectiveCompany!.id } as never),
        "Caricamento esecuzioni automazioni",
      );
      if (error) throw error;
      const perFlusso: Record<string, AttivitaFlusso> = {};
      for (const r of ((data ?? []) as unknown as RigaAttivita[])) {
        perFlusso[r.flow_id] = {
          ultima: r.ultima_esecuzione,
          esecuzioni7: r.esecuzioni_7gg ?? 0,
          errori7: r.errori_7gg ?? 0,
          ultimoErrore: r.ultimo_errore,
        };
      }
      return perFlusso;
    },
    enabled: !!effectiveCompany?.id,
    retry: retryListQuery,
    staleTime: 60 * 1000,
    refetchOnMount: "always",
  });

  // L'ora di riferimento per «oggi» e «ieri»: letta una volta, non a ogni render.
  const [adessoMs] = useState(() => Date.now());

  // Invalidation unica per tutte le mutation: prima ogni mutation invalidava
  // solo "automation-flows" e i KPI (automation-overview-stats), la struttura
  // e gli iscritti restavano stale — es. "Flussi totali" fermo al valore
  // precedente dopo un'eliminazione.
  const invalidateAutomationData = () => {
    void queryClient.invalidateQueries({ queryKey: ["automation-flows"] });
    void queryClient.invalidateQueries({ queryKey: ["automation-overview-stats"] });
    void queryClient.invalidateQueries({ queryKey: ["automation-node-summaries"] });
    void queryClient.invalidateQueries({ queryKey: ["automation-enrollment-counts"] });
    void queryClient.invalidateQueries({ queryKey: ["automation-activity"] });
  };

  // --- Mutations (kept from original) ---
  const deleteMutation = useMutation({
    mutationFn: async (flowId: string) => {
      const { data: flow } = await supabase
        .from("automation_flows")
        .select("name")
        .eq("id", flowId)
        .eq("company_id", effectiveCompany!.id)
        .maybeSingle();
      // Nel cestino, non via per sempre (19/09/2026: 20 automazioni cancellate
      // per sbaglio, senza copia). Il database mette in pausa coda e iscrizioni.
      const { error } = await supabase
        .from("automation_flows")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", flowId)
        .eq("company_id", effectiveCompany!.id);
      if (error) throw error;
      if (role === "super_admin" && user?.id) {
        await supabase.from("admin_audit_log").insert({
          user_id: user.id, action: "delete_automation", target_type: "automation_flow",
          target_id: flowId, details: { flow_name: flow?.name, company_id: effectiveCompany?.id },
        });
      }
    },
    onSuccess: () => {
      invalidateAutomationData();
      toast({ title: t("Spostata nel cestino"), description: t("La ritrovi in Cestino: da lì si ripristina con un clic.") });
      setDeleteId(null);
    },
    onError: (err: any) => toast({ title: t("Errore"), description: messaggioErrore(err), variant: "destructive" }),
  });

  const deleteFolderMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error: detachError } = await supabase
        .from("automation_flows")
        .update({ folder_id: null })
        .eq("folder_id", id)
        .eq("company_id", effectiveCompany!.id);
      if (detachError) throw detachError;
      const { error } = await supabase
        .from("automation_folders")
        .delete()
        .eq("id", id)
        .eq("company_id", effectiveCompany!.id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["automation-folders-all"] });
      queryClient.invalidateQueries({ queryKey: ["automation-flows"] });
      toast({ title: t("Cartella eliminata") });
      setDeleteFolderId(null);
    },
    onError: (err: any) => toast({ title: t("Errore"), description: messaggioErrore(err), variant: "destructive" }),
  });

  const duplicateMutation = useMutation({
    mutationFn: async (flow: AutomationFlow) => {
      const { data, error } = await supabase
        .from("automation_flows")
        .insert({
          company_id: effectiveCompany!.id,
          name: `${flow.name} (copia)`,
          description: flow.description,
          status: "draft",
          created_by: user!.id,
          folder_id: flow.folder_id,
          category: flow.category,
          config_json: flow.config_json ?? null,
          // Senza questa riga duplicare un "Messaggio programmato" produceva
          // un flusso inerte (0 nodi e nessuna config bulk).
          bulk_trigger_config: ((flow as unknown as { bulk_trigger_config?: unknown }).bulk_trigger_config ?? null) as never,
        })
        .select()
        .single();
      if (error) throw error;
      const { data: nodes } = await supabase
        .from("automation_nodes")
        .select("*")
        .eq("flow_id", flow.id)
        .eq("company_id", effectiveCompany!.id);
      if (nodes && nodes.length > 0) {
        const idMap: Record<string, string> = {};
        const newNodes = nodes.map(n => {
          const newId = crypto.randomUUID();
          idMap[n.id] = newId;
          return { id: newId, flow_id: data.id, company_id: effectiveCompany!.id, node_type: n.node_type, position_x: n.position_x, position_y: n.position_y, config_json: n.config_json, label: n.label };
        });
        const { error: nodesErr } = await supabase.from("automation_nodes").insert(newNodes);
        if (nodesErr) throw nodesErr;
        const { data: conns } = await supabase
          .from("automation_connections")
          .select("*")
          .eq("flow_id", flow.id)
          .eq("company_id", effectiveCompany!.id);
        if (conns && conns.length > 0) {
          const newConns = conns.map(c => ({
            flow_id: data.id,
            company_id: effectiveCompany!.id,
            from_node_id: idMap[c.from_node_id],
            to_node_id: idMap[c.to_node_id],
            label: c.label,
          })).filter(c => c.from_node_id && c.to_node_id);
          if (newConns.length > 0) {
            const { error: connErr } = await supabase.from("automation_connections").insert(newConns);
            if (connErr) throw connErr;
          }
        }
      }
      return data;
    },
    onSuccess: () => {
      invalidateAutomationData();
      toast({ title: t("Automazione duplicata") });
    },
    onError: (err: any) => toast({ title: t("Errore"), description: messaggioErrore(err), variant: "destructive" }),
  });

  useEffect(() => {
    setPage(1);
    setSelectedIds(new Set());
  }, [searchQuery, categoryFilter, activeStatusFilter]);

  const toggleStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      if (status === "published") {
        // I flussi bulk ("Messaggio programmato") hanno 0 nodi BY-DESIGN
        // (il runner legge bulk_trigger_config): la validazione trigger+step
        // li bloccava per sempre una volta messi in bozza.
        const { data: flowRow } = await supabase
          .from("automation_flows")
          .select("bulk_trigger_config")
          .eq("id", id)
          .eq("company_id", effectiveCompany!.id)
          .maybeSingle();
        const isBulkFlow = !!flowRow?.bulk_trigger_config;
        if (!isBulkFlow) {
          const { data: nodeRows } = await supabase
            .from("automation_nodes")
            .select("node_type, config_json")
            .eq("flow_id", id)
            .eq("company_id", effectiveCompany!.id);
          const validationErrors = validateAutomationForPublish(nodeRows as AutomationNodeRow[]);
          if (validationErrors.length > 0) throw new Error(validationErrors[0]);
        }
      }
      const { data: flow } = await supabase
        .from("automation_flows")
        .select("name, status")
        .eq("id", id)
        .eq("company_id", effectiveCompany!.id)
        .maybeSingle();
      const { error } = await supabase
        .from("automation_flows")
        .update({ status })
        .eq("id", id)
        .eq("company_id", effectiveCompany!.id);
      if (error) throw error;
      if (role === "super_admin" && user?.id) {
        await supabase.from("admin_audit_log").insert({
          user_id: user.id, action: "change_automation_status", target_type: "automation_flow",
          target_id: id, details: { flow_name: flow?.name, old_status: flow?.status, new_status: status, company_id: effectiveCompany?.id },
        });
      }
    },
    onSuccess: (_dati, { status }) => {
      invalidateAutomationData();
      setDaAccendere(null);
      toast({ title: status === "published" ? t("Automazione accesa") : status === "archived" ? t("Automazione archiviata") : t("Automazione spenta") });
    },
    onError: (err: any) => toast({ title: t("Errore"), description: messaggioErrore(err), variant: "destructive" }),
  });
  // Accendere passa sempre dalla conferma; spegnere è immediato.
  const cambiaStato = (flow: AutomationFlow) => {
    if (flow.status === "published") toggleStatusMutation.mutate({ id: flow.id, status: "draft" });
    else setDaAccendere(flow);
  };

  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase
        .from("automation_flows")
        .update({ deleted_at: new Date().toISOString() })
        .eq("company_id", effectiveCompany!.id)
        .in("id", ids);
      if (error) throw error;
      if (role === "super_admin" && user?.id) {
        await supabase.from("admin_audit_log").insert({
          user_id: user.id, action: "bulk_delete_automations", target_type: "automation_flow",
          target_id: null, details: { flow_ids: ids, count: ids.length, company_id: effectiveCompany?.id },
        });
      }
    },
    onSuccess: () => {
      invalidateAutomationData();
      toast({ title: t("Spostate nel cestino"), description: t("Le ritrovi in Cestino: da lì si ripristinano con un clic.") });
      setSelectedIds(new Set());
      setBulkDeleteOpen(false);
    },
    onError: (err: any) => toast({ title: t("Errore"), description: messaggioErrore(err), variant: "destructive" }),
  });

  // Folder lookup map
  const folderMap = useMemo(() => {
    const map: Record<string, string> = {};
    allFolders?.forEach(f => { map[f.id] = f.name; });
    return map;
  }, [allFolders]);

  // "Necessita revisione" = flussi con problemi REALI di struttura (prima era
  // un duplicato esatto del chip "Bozza"). I flussi bulk (0 nodi by-design)
  // sono esclusi: per loro la validazione a nodi non ha senso.
  const flowNeedsReview = useMemo(() => {
    return (f: AutomationFlow) => {
      if (f.status === "archived") return false;
      return !programmata(f) && (passi?.[f.id]?.mancano.length ?? (passi ? 1 : 0)) > 0;
    };
  }, [passi]);

  // --- Filtering ---
  const filtered = useMemo(() => {
    if (!allFlows) return [];
    let result = allFlows;
    if (activeStatusFilter !== "all") {
      if (activeStatusFilter === "needs_review") {
        result = result.filter(flowNeedsReview);
      } else {
        result = result.filter(f => f.status === activeStatusFilter);
      }
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      result = result.filter(f => {
        const folderName = (f.folder_id ? folderMap[f.folder_id] : "") ?? "";
        return (
          f.name.toLowerCase().includes(q) ||
          (f.description ?? "").toLowerCase().includes(q) ||
          (f.category ?? "").toLowerCase().includes(q) ||
          folderName.toLowerCase().includes(q)
        );
      });
    }
    // In fondo le bozze mai scritte e le archiviate. L'ordine non dipende da accesa/spenta: la riga non scappa mentre la tocchi.
    const inFondo = (f: AutomationFlow) => f.status === "archived" || (!programmata(f) && !!passi && (!passi[f.id] || !conPassi(passi[f.id])));
    return [...result].sort((a, b) => Number(inFondo(a)) - Number(inFondo(b)));
  }, [allFlows, activeStatusFilter, searchQuery, folderMap, flowNeedsReview, passi]);

  // Status counts for chips
  const statusCounts = useMemo(() => {
    if (!allFlows) return {} as Record<StatusChip, number>;
    return {
      all: allFlows.length,
      draft: allFlows.filter(f => f.status === "draft").length,
      published: allFlows.filter(f => f.status === "published").length,
      archived: allFlows.filter(f => f.status === "archived").length,
      needs_review: allFlows.filter(flowNeedsReview).length,
    };
  }, [allFlows, flowNeedsReview]);

  // Group flows by folder for accordion view
  const { folderedGroups, unfolderedFlows } = useMemo(() => {
    const byFolder: Record<string, AutomationFlow[]> = {};
    const noFolder: AutomationFlow[] = [];
    filtered.forEach(f => {
      if (f.folder_id && folderMap[f.folder_id]) {
        if (!byFolder[f.folder_id]) byFolder[f.folder_id] = [];
        byFolder[f.folder_id].push(f);
      } else {
        noFolder.push(f);
      }
    });
    return { folderedGroups: byFolder, unfolderedFlows: noFolder };
  }, [filtered, folderMap]);

  // Pagination for unfoldered (flat list below folders)
  const totalPages = Math.max(1, Math.ceil(unfolderedFlows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedUnfoldered = unfolderedFlows.slice((safePage - 1) * pageSize, safePage * pageSize);
  const primoDellaPagina = unfolderedFlows.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const ultimoDellaPagina = Math.min(safePage * pageSize, unfolderedFlows.length);
  // Al massimo 5 numeri, intorno alla pagina corrente: prima erano sempre i primi
  // 5, e dalla sesta pagina in poi non si vedeva più dove si era.
  const primaPaginaVisibile = Math.max(1, Math.min(safePage - 2, totalPages - 4));
  const pagineVisibili = Array.from(
    { length: Math.min(5, totalPages) },
    (_, i) => primaPaginaVisibile + i,
  );

  const toggleFolder = (id: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  // Select helpers
  const allVisibleFlows = useMemo(() => {
    const inFolders = Object.values(folderedGroups).flat().filter(f => expandedFolders.has(f.folder_id!));
    return [...inFolders, ...paginatedUnfoldered];
  }, [folderedGroups, expandedFolders, paginatedUnfoldered]);

  const allSelected = allVisibleFlows.length > 0 && allVisibleFlows.every(f => selectedIds.has(f.id));
  const toggleAll = () => {
    if (allSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(allVisibleFlows.map(f => f.id)));
  };
  const toggleOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelectedIds(next);
  };

  // Ultima esecuzione: la data; «Mai» per una pubblicata che non ha ancora
  // eseguito un passaggio; «—» per bozze e archiviate mai partite.
  // null = dati non ancora arrivati.
  const esecuzioneDi = (flow: AutomationFlow) => {
    if (!attivita) return null;
    const a = attivita[flow.id];
    const passaggi = a ? t(a.esecuzioni7 === 1 ? "{n} passaggio in 7 giorni" : "{n} passaggi in 7 giorni", { n: a.esecuzioni7 }) : "";
    return {
      testo: a?.ultima ? quando(a.ultima, adessoMs, t) : flow.status === "published" ? t("Mai") : "—",
      titolo: a?.ultima
        ? `${dataCompleta(a.ultima)} · ${passaggi}`
        : flow.status === "published" ? t("È accesa, ma non è ancora mai partita") : undefined,
      mai: !a?.ultima,
      errori: a?.errori7 ?? 0,
      ultimoErrore: a?.ultimoErrore ?? null,
    };
  };

  if (isLoading) {
    return <div className="space-y-2">{[1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}</div>;
  }

  const hasContent = (allFolders && allFolders.length > 0) || (allFlows && allFlows.length > 0);
  const inErrore = flowsError || foldersError;
  const erroreElenco = (flowsQueryError as Error | null)?.message || (foldersQueryError as Error | null)?.message || t("Impossibile caricare le automazioni.");
  const inAggiornamento = flowsFetching || foldersFetching;
  const riprova = () => {
    void refetchFlows();
    void refetchFolders();
    // Anche struttura e iscritti: se erano in errore, senza questo il
    // retry lasciava tutte le righe a "0 trigger · 0 step".
    void queryClient.invalidateQueries({ queryKey: ["automation-node-summaries"] });
    void queryClient.invalidateQueries({ queryKey: ["automation-enrollment-counts"] });
  };

  // «Nessuna automazione» solo quando il database l'ha detto. Prima bastava non
  // avere dati: mentre il browser rimette in cache la copia salvata le query
  // restano ferme (niente dati e niente isLoading), e una copia vuota ma recente
  // non veniva ricaricata. Il 19/09 l'elenco della piattaforma, con 27
  // automazioni, è rimasto per minuti su «Crea la tua prima automazione».
  const datiArrivati = allFlows !== undefined && allFolders !== undefined;
  if (!hasContent && !inErrore && (inAggiornamento || (!datiArrivati && !!effectiveCompany?.id))) {
    return <div className="space-y-2">{[1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}</div>;
  }

  // La scheda d'errore solo se non c'è niente da mostrare. Con una copia già in
  // cache l'elenco resta, e l'avviso sta sopra (vedi il render principale).
  if (inErrore && !hasContent) {
    return (
      <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-6 text-center">
        <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-destructive" />
        <h3 className="font-semibold">{t("Automazioni non caricate")}</h3>
        <p className="mx-auto mt-1 max-w-xl text-sm text-muted-foreground">
          {erroreElenco}
        </p>
        <Button
          variant="outline"
          className="mt-4"
          disabled={inAggiornamento}
          onClick={riprova}
        >
          <RefreshCw className={cn("mr-2 h-4 w-4", inAggiornamento && "animate-spin")} />
          {t("Riprova")}
        </Button>
      </div>
    );
  }

  if (!hasContent) {
    if (categoryFilter) return <div className="space-y-3 rounded-xl border bg-card py-12 text-center">
      <h3 className="text-sm font-medium">{t("Nessuna automazione in questa categoria")}</h3>
      <p className="text-sm text-muted-foreground">{t("Rimuovi il filtro per vedere gli altri flussi.")}</p>
      {onResetFilters && <Button variant="outline" onClick={onResetFilters}>{t("Azzera filtri")}</Button>}
    </div>;
    return (
      <div className="rounded-xl border bg-card px-4 py-14 text-center">
        <Zap aria-hidden="true" className="eic-icona-vuoto mx-auto mb-4" />
        <h3 className="mb-1 text-lg font-bold text-[color:var(--blu)] max-md:text-sm">{t("Nessuna automazione")}</h3>
        <p className="text-sm text-muted-foreground mb-4 max-md:hidden">{t("Crea la tua prima automazione visuale.")}</p>
        {isMobile && <p className="text-[11px] text-muted-foreground">{t("si crea da computer o tablet")}</p>}
        <div className="flex items-center justify-center gap-2 max-md:hidden">
          <Button onClick={() => navigate(`${routePrefix}/automazioni/nuova`)}>
            <Plus className="h-4 w-4 mr-2" /> {t("Crea Automazione")}
          </Button>
          <Button variant="outline" onClick={() => setCestinoOpen(true)}>
            <Trash2 className="h-4 w-4 mr-2" /> {t("Cestino")}
          </Button>
        </div>
        <AutomazioniCestinoDialog open={cestinoOpen} onOpenChange={setCestinoOpen} companyId={effectiveCompany?.id} />
      </div>
    );
  }

  // «3 errori: il numero non è valido»: il perché si legge senza aprire niente, e un clic porta al registro.
  const problemi = (flow: AutomationFlow) => {
    const e = esecuzioneDi(flow);
    if (!e || e.errori === 0) return null;
    const quanti = t(e.errori === 1 ? "{n} errore in 7 giorni" : "{n} errori in 7 giorni", { n: e.errori });
    return { quanti, perche: e.ultimoErrore };
  };

  // --- Render a single flow row ---
  const renderFlowRow = (flow: AutomationFlow, indented = false) => {
    const stato = STATO[flow.status] || STATO.draft;
    const accesa = flow.status === "published";
    const counts = enrollmentCounts?.[flow.id] || { total: 0, active: 0 };
    const letti = passiDi(flow);
    const manca = flow.status === "archived" ? undefined : letti?.mancano[0];
    const esecuzione = esecuzioneDi(flow);
    const rotta = problemi(flow);

    return (
      <TableRow
        key={flow.id}
        className="cursor-pointer hover:bg-muted/40 transition-colors"
        onClick={() => apri(flow)}
      >
        <TableCell className="py-2" onClick={e => e.stopPropagation()}>
          <Checkbox checked={selectedIds.has(flow.id)} onCheckedChange={() => toggleOne(flow.id)} aria-label={t("Seleziona {nome}", { nome: flow.name })} />
        </TableCell>
        <TableCell className="py-2" onClick={e => e.stopPropagation()}>
          <span className="flex items-center gap-2 whitespace-nowrap">
            {flow.status !== "archived" && <Switch checked={accesa} disabled={toggleStatusMutation.isPending} onCheckedChange={() => cambiaStato(flow)}
              aria-label={accesa ? t("Spegni {nome}", { nome: flow.name }) : t("Accendi {nome}", { nome: flow.name })} />}
            <span className={cn("text-xs font-medium", stato.className)}>{t(stato.label)}</span>
          </span>
        </TableCell>
        {/* «tabella-libera»: la frase va letta intera, quindi nome e frase stanno uno sopra l'altra. */}
        <TableCell className="w-full max-w-0 py-1.5">
          <div className={cn(indented && "pl-6")}>
            <p className="truncate font-medium" title={flow.name}>{flow.name}</p>
            {letti && conPassi(letti) ? <FraseInRiga frase={letti.frase} className="line-clamp-2 text-[13px] leading-snug text-foreground/75" />
              : <p className="truncate text-xs text-muted-foreground">{manca ?? (passiInErrore ? t("Passi non letti") : "…")}</p>}
          </div>
        </TableCell>
        <TableCell className="whitespace-nowrap py-2 text-sm">
          {esecuzione && (
            <span className={cn(esecuzione.mai && "text-muted-foreground")} title={esecuzione.titolo}>
              {esecuzione.testo}
            </span>
          )}
        </TableCell>
        <TableCell className="whitespace-nowrap py-2 text-right tabular-nums">
          {counts.total > 0 ? counts.total.toLocaleString(intlCampo()) : <span className="text-muted-foreground">0</span>}
          {counts.active > 0 && (
            <span className="ml-1 text-xs text-muted-foreground">{`· ${t("{n} in corso", { n: counts.active.toLocaleString(intlCampo()) })}`}</span>
          )}
        </TableCell>
        <TableCell className="py-2 text-xs" onClick={rotta ? e => e.stopPropagation() : undefined}>
          {rotta ? (
            <button type="button" onClick={() => navigate(`${routePrefix}/automazioni/${flow.id}?tab=registro`)} title={rotta.perche ?? undefined}
              className="block max-w-[11rem] truncate 2xl:max-w-[18rem] text-left font-medium text-destructive hover:underline">
              {rotta.quanti}{rotta.perche && <span className="font-normal">: {rotta.perche}</span>}
            </button>
          ) : manca ? (
            <span className="block max-w-[11rem] truncate 2xl:max-w-[18rem] font-medium text-orange-700 dark:text-orange-300" title={letti!.mancano.join("\n")}>
              {t("Da completare")}{conPassi(letti!) && <span className="font-normal">: {manca}</span>}
            </span>
          ) : <span className="text-muted-foreground">{esecuzione && !esecuzione.mai ? t("Nessuno") : "—"}</span>}
        </TableCell>
        <TableCell
          className="hidden whitespace-nowrap py-2 text-sm text-muted-foreground 2xl:table-cell"
          title={dataCompleta(flow.updated_at)}
        >
          {quando(flow.updated_at, adessoMs, t)}
        </TableCell>
        <TableCell className="py-2" onClick={e => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t("Azioni di {nome}", { nome: flow.name })}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => apri(flow)}>
                <Pencil className="h-3.5 w-3.5 mr-2" /> {t("Modifica")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => duplicateMutation.mutate(flow)}>
                <Copy className="h-3.5 w-3.5 mr-2" /> {t("Duplica")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => cambiaStato(flow)}>
                {flow.status === "published" ? <Pause className="h-3.5 w-3.5 mr-2" /> : <Play className="h-3.5 w-3.5 mr-2" />}
                {flow.status === "published" ? t("Spegni") : t("Accendi")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => toggleStatusMutation.mutate({ id: flow.id, status: "archived" })}>
                <Archive className="h-3.5 w-3.5 mr-2" /> {t("Archivia")}
              </DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" onClick={() => setDeleteId(flow.id)}>
                <Trash2 className="h-3.5 w-3.5 mr-2" /> {t("Elimina")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </TableCell>
      </TableRow>
    );
  };

  // --- Grid card ---
  const renderFlowCard = (flow: AutomationFlow) => {
    const stato = STATO[flow.status] || STATO.draft;
    const accesa = flow.status === "published";
    const counts = enrollmentCounts?.[flow.id] || { total: 0, active: 0 };
    const letti = passiDi(flow);
    const manca = flow.status === "archived" ? undefined : letti?.mancano[0];
    const esecuzione = esecuzioneDi(flow);
    const rotta = problemi(flow);
    return (
      <div
        key={flow.id}
        // Dal telefono si apre da leggere; i messaggi programmati hanno solo la finestra da computer.
        onClick={isMobile && programmata(flow) ? undefined : () => apri(flow)}
        className={cn("flex flex-col rounded-xl border bg-card p-3", !(isMobile && programmata(flow)) && "cursor-pointer")}
      >
        <div className="mb-1.5 flex items-start justify-between gap-3">
          <h3 className="line-clamp-2 min-w-0 text-sm font-semibold">{flow.name}</h3>
          <span className="flex shrink-0 items-center gap-2" onClick={e => e.stopPropagation()}>
            <span className={cn("text-xs font-medium", stato.className)}>{t(stato.label)}</span>
            {!isMobile && flow.status !== "archived" && <Switch checked={accesa} disabled={toggleStatusMutation.isPending} onCheckedChange={() => cambiaStato(flow)}
              aria-label={accesa ? t("Spegni {nome}", { nome: flow.name }) : t("Accendi {nome}", { nome: flow.name })} />}
          </span>
        </div>
        {letti && conPassi(letti) && <FraseInRiga frase={letti.frase} className="mb-2 line-clamp-4 text-[13px] leading-snug text-foreground/80" />}
        {manca && <p className="mb-2 flex items-start gap-1.5 text-xs text-orange-700 dark:text-orange-300">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="line-clamp-2">{manca}</span>
        </p>}
        {rotta && <p className="mb-2 line-clamp-2 text-xs font-medium text-destructive">{rotta.quanti}{rotta.perche && <span className="font-normal">: {rotta.perche}</span>}</p>}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 text-xs text-muted-foreground">
          <span title={esecuzione?.titolo}>
            {esecuzione && !esecuzione.mai ? t("Partita {quando}", { quando: esecuzione.testo }) : accesa ? t("Mai partita") : t("Modificata {quando}", { quando: quando(flow.updated_at, adessoMs, t) })}
          </span>
          {counts.total > 0 && <span className="tabular-nums">{t(counts.total === 1 ? "{n} volta" : "{n} volte", { n: counts.total.toLocaleString(intlCampo()) })}</span>}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {inErrore && (
        <div className="flex items-center gap-2 rounded-md border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs text-orange-800 dark:border-orange-900/50 dark:bg-orange-950/30 dark:text-orange-300">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{t("Elenco non aggiornato: {errore}", { errore: erroreElenco })}</span>
          <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" disabled={inAggiornamento} onClick={riprova}>
            <RefreshCw className={cn("mr-1 h-3 w-3", inAggiornamento && "animate-spin")} />
            {t("Riprova")}
          </Button>
        </div>
      )}
      {/* Filter chips toolbar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap max-md:w-full max-md:flex-nowrap max-md:overflow-x-auto max-md:[scrollbar-width:none] max-md:[&>*]:shrink-0">
          {/* Una pastiglia a zero non filtra niente: compare quando serve (resta
              visibile quella scelta, e sempre «Tutti»). */}
          {STATUS_CHIPS.filter(chip => chip.key === "all" || chip.key === internalStatusFilter || (statusCounts[chip.key] ?? 0) > 0).map(chip => {
            const isActive = internalStatusFilter === chip.key;
            const count = statusCounts[chip.key] ?? 0;
            return (
              <button
                key={chip.key}
                onClick={() => { setInternalStatusFilter(chip.key); setPage(1); }}
                className={cn(
                  "flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-all border",
                  isActive
                    ? "border-[color:var(--scelta-bordo)] bg-[color:var(--scelta-fondo)] font-semibold text-[color:var(--scelta-testo)]"
                    : "text-muted-foreground border-transparent hover:bg-muted"
                )}
              >
                {chip.icon}
                {t(chip.label)}
                {/* Il numero su ogni pastiglia: si vede subito quante bozze o
                    quante da sistemare ci sono, senza doverle aprire una a una. */}
                <span className={"ml-0.5 tabular-nums"}>{count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 max-md:hidden">
        <Button variant="ghost" size="sm" className="h-8 text-xs text-muted-foreground" onClick={() => setCestinoOpen(true)}>
          <Trash2 className="h-3.5 w-3.5 mr-1.5" /> {t("Cestino")}
        </Button>
        {/* View toggle */}
        <div className="flex items-center border rounded-md overflow-hidden">
          <button
            onClick={() => setViewMode("list")}
            aria-label={t("Vista elenco")}
            title={t("Vista elenco")}
            aria-pressed={viewMode === "list"}
            className={cn("p-1.5 transition-colors", viewMode === "list" ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "text-muted-foreground hover:bg-muted")}
          >
            <List className="h-4 w-4" />
          </button>
          <button
            onClick={() => setViewMode("grid")}
            aria-label={t("Vista a schede")}
            title={t("Vista a schede")}
            aria-pressed={viewMode === "grid"}
            className={cn("p-1.5 transition-colors", viewMode === "grid" ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : "text-muted-foreground hover:bg-muted")}
          >
            <Grid3X3 className="h-4 w-4" />
          </button>
        </div>
        </div>
      </div>

      {/* Bulk actions */}
      {selectedIds.size > 0 && (
        <div className="flex items-center gap-3 px-4 py-2 border rounded-lg bg-muted/30">
          <span className="text-sm font-medium">{t(selectedIds.size === 1 ? "{n} selezionato" : "{n} selezionati", { n: selectedIds.size })}</span>
          <Button variant="destructive" size="sm" className="h-7 text-xs" onClick={() => setBulkDeleteOpen(true)}>
            <Trash2 className="h-3.5 w-3.5 mr-1" /> {t("Elimina selezionati")}
          </Button>
        </div>
      )}

      {/* TABLE VIEW */}
      {vista === "list" && (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="overflow-x-auto">
            {/* Se le colonne non ci stanno la tabella scorre. Solo da 768 (sotto, schede). */}
            <Table className="tabella-libera [&_th]:text-xs [&_th]:font-semibold [&_td]:px-3 [&_th]:px-3 xl:[&_td]:px-4 xl:[&_th]:px-4">
              <TableHeader>
                <TableRow className="bg-muted/20">
                  <TableHead className="h-9 w-10"><Checkbox checked={allSelected} onCheckedChange={toggleAll} /></TableHead>
                  <TableHead className="h-9 w-32">{t("Stato")}</TableHead>
                  <TableHead className="h-9 min-w-[24rem]">{t("Nome e cosa fa")}</TableHead>
                  <TableHead className="h-9 whitespace-nowrap">{t("Ultima volta")}</TableHead>
                  <TableHead className="h-9 whitespace-nowrap text-right" title={t("Quante volte è partita, da sempre")}>{t("Volte")}</TableHead>
                  <TableHead className="h-9 whitespace-nowrap">{t("Problemi")}</TableHead>
                  <TableHead className="hidden h-9 whitespace-nowrap 2xl:table-cell">{t("Modificata")}</TableHead>
                  <TableHead className="h-9 w-14"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {/* Cartelle: solo in prima pagina, sopra le automazioni sciolte.
                    Prima si ripetevano in cima a ogni pagina. */}
                {safePage === 1 && allFolders?.filter(f => folderedGroups[f.id] && folderedGroups[f.id].length > 0).map(folder => {
                  const isExpanded = expandedFolders.has(folder.id);
                  const folderFlows = folderedGroups[folder.id] || [];
                  const pubblicate = folderFlows.filter(f => f.status === "published").length;
                  return (
                    <Fragment key={`folder-group-${folder.id}`}>
                      <TableRow
                        key={`folder-${folder.id}`}
                        className="cursor-pointer bg-muted/20 hover:bg-muted/40"
                        aria-expanded={isExpanded}
                        onClick={() => toggleFolder(folder.id)}
                      >
                        <TableCell className="py-2" onClick={e => e.stopPropagation()} />
                        {/* Stesse colonne dell'intestazione a ogni larghezza: con le
                            colonne fisse una colonna in più ruba spazio al nome. */}
                        <TableCell className="py-2" colSpan={5}>
                          <div className="flex items-center gap-2">
                            {isExpanded ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                            {isExpanded ? <FolderOpen className="h-4 w-4 text-primary" /> : <Folder className="h-4 w-4 text-primary" />}
                            <span className="font-medium">{folder.name}</span>
                            <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{folderFlows.length}</span>
                            {pubblicate > 0 && (
                              <span className="text-xs text-muted-foreground">
                                {t(pubblicate === 1 ? "{n} accesa" : "{n} accese", { n: pubblicate })}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="hidden py-2 2xl:table-cell" />
                        <TableCell className="py-2" onClick={e => e.stopPropagation()}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-7 w-7">
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem className="text-destructive" onClick={() => setDeleteFolderId(folder.id)}>
                                <Trash2 className="h-3.5 w-3.5 mr-2" /> {t("Elimina cartella")}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                      {isExpanded && folderFlows.map(flow => renderFlowRow(flow, true))}
                    </Fragment>
                  );
                })}

                {/* Unfoldered flows */}
                {paginatedUnfoldered.map(flow => renderFlowRow(flow))}

                {/* Empty state */}
                {filtered.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center py-12">
                      <Zap aria-hidden="true" className="eic-icona-vuoto mx-auto mb-3" />
                      <p className="text-sm text-muted-foreground">{t("Nessuna automazione con questi filtri")}</p>
                    </TableCell>
                    <TableCell className="hidden 2xl:table-cell" />
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          {/* Pagination */}
          {unfolderedFlows.length > pageSize && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/10 px-4 py-2">
              <span className="text-xs tabular-nums text-muted-foreground">{t("{da}–{a} di {totale}", { da: primoDellaPagina, a: ultimoDellaPagina, totale: unfolderedFlows.length })}</span>
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="sm" className="h-7 text-xs" disabled={safePage <= 1} onClick={() => setPage(p => p - 1)}>
                    <ChevronLeft className="h-3.5 w-3.5 mr-1" /> {t("Prec")}
                  </Button>
                  {pagineVisibili.map(p => (
                    <Button key={p} variant={safePage === p ? "scelta" : "outline"} size="sm" className="h-7 w-7 text-xs p-0" onClick={() => setPage(p)}>
                      {p}
                    </Button>
                  ))}
                  <Button variant="outline" size="sm" className="h-7 text-xs" disabled={safePage >= totalPages} onClick={() => setPage(p => p + 1)}>
                    {t("Succ")} <ChevronRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                </div>
                <Select value={String(pageSize)} onValueChange={v => { setPageSize(Number(v)); setPage(1); }}>
                  <SelectTrigger className="h-7 w-24 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">{t("10 / pagina")}</SelectItem>
                    <SelectItem value="25">{t("25 / pagina")}</SelectItem>
                    <SelectItem value="50">{t("50 / pagina")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
        </div>
      )}

      {/* GRID VIEW */}
      {vista === "grid" && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
          {filtered.map(flow => renderFlowCard(flow))}
          {filtered.length === 0 && (
            <div className="col-span-full rounded-xl border bg-card py-12 text-center">
              <Zap aria-hidden="true" className="eic-icona-vuoto mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">{t("Nessuna automazione con questi filtri")}</p>
            </div>
          )}
        </div>
      )}

      {/* Dialogs */}
      <AutomazioniCestinoDialog open={cestinoOpen} onOpenChange={setCestinoOpen} companyId={effectiveCompany?.id} />
      <PrimaDiAccendere
        aperta={!!daAccendere}
        onChiudi={() => setDaAccendere(null)}
        nome={daAccendere?.name ?? ""}
        frase={conferma.data?.frase ?? null}
        caricamento={conferma.isFetching}
        errore={conferma.isError ? t("Non riesco a leggere i passi: chiudi e riprova.") : null}
        mancano={conferma.data?.mancano}
        inCorso={toggleStatusMutation.isPending}
        onAccendi={() => daAccendere && toggleStatusMutation.mutate({ id: daAccendere.id, status: "published" })}
        onModifica={() => daAccendere && apri(daAccendere)}
      />
      <AlertDialog open={!!deleteId} onOpenChange={o => !o && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Elimina automazione")}</AlertDialogTitle>
            <AlertDialogDescription>{t("Finisce nel cestino e si ferma. Da lì si ripristina com'era, passaggi e contatti compresi.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteId && deleteMutation.mutate(deleteId)}>{t("Elimina")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteFolderId} onOpenChange={o => !o && setDeleteFolderId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Elimina cartella")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Verrà eliminata solo la cartella. I flussi contenuti resteranno salvati e verranno spostati fuori cartella.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteFolderId && deleteFolderMutation.mutate(deleteFolderId)}>{t("Elimina")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <BulkScheduleWizard
        open={!!programmatoAperto}
        onClose={() => setProgrammatoAperto(null)}
        daModificare={programmatoAperto && { id: programmatoAperto.id, name: programmatoAperto.name, config: (programmatoAperto as unknown as { bulk_trigger_config: never }).bulk_trigger_config }}
      />
      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t(selectedIds.size === 1 ? "Elimina {n} automazione" : "Elimina {n} automazioni", { n: selectedIds.size })}</AlertDialogTitle>
            <AlertDialogDescription>{t("Finiscono nel cestino e si fermano. Da lì si ripristinano com'erano.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <ConfermaQuantita stato={confermaBulk} cosa="automazioni" />
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={!confermaBulk.valida}
              onClick={(e) => {
                if (!confermaBulk.valida) { e.preventDefault(); return; }
                bulkDeleteMutation.mutate(Array.from(selectedIds));
              }}
            >
              {t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
