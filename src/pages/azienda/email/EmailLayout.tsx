import {PlannedMail} from "./components/PlannedMail";
/**
 * EmailLayout — client email 3-pane
 *
 * 3-pane responsive Gmail-style:
 *   ┌─────────┬─────────────┬──────────────────────┐
 *   │ Sidebar │ Thread list │ Thread viewer        │
 *   │ folders │ scrollable  │ messages + actions   │
 *   │ labels  │ unread bold │ reply/forward        │
 *   └─────────┴─────────────┴──────────────────────┘
 *
 * Mobile: stack layout, navigazione tra pannelli con pulsanti back.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { emailClientStatus } from "@/lib/email/clientStatus";
import { emailSyncPending } from "@/lib/email/syncPending";
import { EmailSidebar } from "./components/EmailSidebar";
import { EmailAiCommandCenter } from "./components/EmailAiCommandCenter";
// EmailConnectionHealthPanel rimosso dalla center column 2026-05-26 → manteniamo
// solo il TIPO `EmailConnectionHealth` perché esteso da EmailConnectionSummary (r.77).
import { type EmailConnectionHealth } from "./components/EmailConnectionHealthPanel";
import { EmailDraftList } from "./components/EmailDraftList";
import { EmailList } from "./components/EmailList";
import { EmailViewer } from "./components/EmailViewer";
import { EmailComposeDialog, type ComposeContext } from "./components/EmailComposeDialog";
import { EmailSearchBar, type SearchQuery } from "./components/EmailSearchBar";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
// NOTA 2026-05-26: react-resizable-panels v4 ha rinominato gli export (PanelGroup→Group,
// PanelResizeHandle→Separator). Il wrapper shadcn `@/components/ui/resizable` usa la
// vecchia API e quindi rende componenti `undefined` → React crash "Element type is invalid"
// → ErrorBoundary. Sostituito con flex layout statico (la feature drag-to-resize sarà
// riaggiunta in un commit dedicato dopo aver allineato il wrapper alla nuova API).
import { useMutation } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  FileText,
  Flame,
  Inbox,
  LifeBuoy,
  Loader2,
  Mail,
  Menu,
  PenLine,
  ReceiptText,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Truck,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { spiegaErroreCasella } from "@/lib/email/spiegaErroreCasella";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type FolderFilter =
  | { type: "system"; key: "inbox" | "sent" | "drafts" | "starred" | "spam" | "trash" | "archive" }
  | { type: "folder"; folderId: string }
  | { type: "label"; labelId: string };

export type EmailSmartCategory =
  | "priority"
  | "lead"
  | "quote"
  | "customer"
  | "supplier"
  | "invoice"
  | "admin"
  | "support"
  | "spam"
  | "other";

export interface EmailFilter {
  folder: FolderFilter;
  search?: SearchQuery | null;
  accountId?: string; // filtro per oauth_connection_id
  category?: EmailSmartCategory;
  // Filtri rapidi trasversali — combinabili con qualsiasi categoria (AND).
  unreadOnly?: boolean; // mostra solo thread con messaggi da leggere
  priorityOnly?: boolean; // mostra solo thread ad alta priorità
}

export interface EmailConnectionSummary extends EmailConnectionHealth {
  id: string;
  provider: string;
  email_address: string;
  status: string;
}

interface EmailLayoutProps {
  initialFilter?: FolderFilter;
  companyIdOverride?: string | null;
  settingsPath?: string;
  aiSettingsPath?: string | null;
  scopedAccountIds?: string[];
}

export function EmailLayout({
  initialFilter,
  companyIdOverride,
  settingsPath = "/azienda/impostazioni/mio-profilo",
  scopedAccountIds,
  aiSettingsPath,
}: EmailLayoutProps = {}) {
  const t = useT();
  const { user, effectiveCompany } = useAuth();
  const [searchParams] = useSearchParams();
  const queryThreadId = searchParams.get("thread_id");
  const queryCustomerEmail = searchParams.get("customer_email")?.trim() || "";
  const [filter, setFilter] = useState<EmailFilter>({
    folder: initialFilter ?? { type: "system", key: "inbox" },
    search: queryCustomerEmail ? { raw: queryCustomerEmail, text: queryCustomerEmail } : undefined,
  });
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(queryThreadId);
  const [mobilePane, setMobilePane] = useState<"sidebar" | "list" | "viewer">(queryThreadId ? "viewer" : "list");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeContext, setComposeContext] = useState<ComposeContext>({ mode: "new" });

  const openCompose = useCallback((ctx: ComposeContext) => {
    setComposeContext({ ...ctx, mailboxSettings:settingsPath,
      initialAccountId: ctx.initialAccountId ?? filter.accountId });

    setComposeOpen(true);
  }, [filter.accountId,settingsPath]);

  const handleSearch = useCallback((q: SearchQuery | null) => {
    setFilter(f => (f.search?.raw ?? "") === (q?.raw ?? "") ? f : {...f, search:q});
  }, []);

  const applyFilter = useCallback((next: EmailFilter | ((current: EmailFilter) => EmailFilter)) => {
    setFilter((current) => typeof next === "function" ? next(current) : next);
    setSelectedThreadId(null);
    setMobilePane("list");
  }, []);

  const userId = user?.id;
  const companyId = companyIdOverride ?? effectiveCompany?.id;
  const qc = useQueryClient();
  const isDrafts = filter.folder.type === "system" && filter.folder.key === "drafts";

  // Manual sync — invoca email-poll-inbox (function pubblica con x-cron-secret)
  // e invalida le query email per refetch immediato.
  const forceSync = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("email-poll-inbox", {
        body: { source: "manual_force_layout" },
      });
      if (error) throw new Error(error.message);
      return data as {
        connections_checked?: number;
        emails_fetched?: number;
        emails_stored?: number;
        reads_reconciled?: number;
        errors?: Array<{ connection_id: string; error: string }>;
      };
    },
    onSuccess: (data) => {
      // Anche un sync parziale può aver scaricato qualcosa → invalida sempre.
      void qc.invalidateQueries({ queryKey: ["email-threads"] });
      void qc.invalidateQueries({ queryKey: ["email-folder-counts"] });
      void qc.invalidateQueries({ queryKey: ["email-oauth-connections"] });
      void qc.invalidateQueries({ queryKey: ["email-client-connections",userId,companyId] });
      if (selectedThreadId) void qc.invalidateQueries({queryKey:["email-thread-messages",selectedThreadId]});
      void qc.invalidateQueries({ queryKey: ["email-ai-command-center",userId,companyId] });

      const stored = data?.emails_stored ?? 0;
      const checked = data?.connections_checked ?? 0;
      const failed = data?.errors ?? [];

      // Caselle in errore: NON fingere "completato" — mostra il motivo reale + come risolvere.
      if (failed.length > 0) {
        toast.error(
          t(failed.length === 1 ? "{n} casella non sincronizzata" : "{n} caselle non sincronizzate", { n: failed.length }),
          {
            description: t("{error} — verifica o riconnetti l'account in Impostazioni.", { error: describeEmailSyncError(failed[0].error, t) }),
            duration: 8000,
          },
        );
        return;
      }
      // Nessuna casella processata (tutte disconnesse/revocate).
      if (checked === 0) {
        toast.warning(t("Nessuna casella da sincronizzare"), {
          description: t("Le caselle potrebbero essere disconnesse: riconnettile in Impostazioni → Il mio profilo → Email."),
          duration: 7000,
        });
        return;
      }
      const reconciled = data?.reads_reconciled ?? 0;
      const pending = emailSyncPending(data);
      const notify = pending ? toast.info : toast.success;
      notify(pending ? t("Recupero email in corso") : t("Sync completato"), {
        description: [
          stored === 0 ? t("Nessuna nuova email.") : t("{n} nuova email scaricata.", { n: stored }),
          pending ? t("Il recupero dello storico continua nei prossimi giri.") : "",
          reconciled > 0 ? t("{n} segnate come lette (aperte altrove).", { n: reconciled }) : "",
        ].filter(Boolean).join(" "),
      });
    },
    onError: (e) => toast.error(t("Errore sync"), { description: String(e) }),
  });

  const [lastRoute,setLastRoute] = useState({queryCustomerEmail,queryThreadId});
  if (queryCustomerEmail !== lastRoute.queryCustomerEmail || queryThreadId !== lastRoute.queryThreadId) {
    setLastRoute({queryCustomerEmail,queryThreadId});
    if (queryCustomerEmail !== lastRoute.queryCustomerEmail) {
      setFilter((current) => {
        if (current.search?.raw === queryCustomerEmail) return current;
        return {
          ...current,
          folder: { type: "system", key: "inbox" },
          search: queryCustomerEmail ? { raw: queryCustomerEmail, text: queryCustomerEmail } : null,
        };
      });
    }
    setSelectedThreadId(queryThreadId);
    setMobilePane(queryThreadId ? "viewer" : "list");
  }

  // Connessioni email dell'utente
  const { data: connections, isLoading: connectionsLoading, isError: connectionsFailed, refetch: retryConnections } = useQuery({
    queryKey: ["email-client-connections", userId, companyId],
    enabled: !!userId && !!companyId,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("v_email_oauth_connections_meta")
        .select("id, provider, provider_label, email_address, status, last_synced_at, last_sync_error, consecutive_errors, emails_fetched_total, poll_enabled, poll_interval_minutes, expires_at, last_test_ok, last_test_error")
        .eq("company_id", companyId!)
        .eq("user_id", userId!);
      if (error) throw error;
      return (data ?? []) as EmailConnectionSummary[];
    },
  });

  const visibleConnections = filter.accountId ? (connections ?? []).filter(c => c.id === filter.accountId) : (connections ?? []);
  const scopedIds = (connections ?? []).map(c=>c.id).filter(id=>!scopedAccountIds || scopedAccountIds.includes(id));
  const accountKey = scopedIds.slice().sort().join("|");
  const latestSync = Math.max(0,...visibleConnections.map(c=>Date.parse(c.last_synced_at || "") || 0));
  // Realtime: nuova email arrivata → invalidate query + toast.
  // 2026-05-27 (perf fix P1): channel ref-stable.
  // PRIMA: `selectedThreadId` era nelle deps → ogni click su un thread
  // diverso scatenava un cleanup channel + new subscribe (handshake WS
  // round-trip Supabase Realtime, ~200-500ms). Su navigazione veloce
  // tra thread = WS in costante rinegoziazione + memory leak teorico.
  // ORA: channel creato una volta sola per utente. `selectedThreadId`
  // letto via useRef.current dentro l'handler → niente più re-sub.
  // Debounce 800ms preservato.
  const selectedThreadIdRef = useRef(selectedThreadId);
  useEffect(() => {
    selectedThreadIdRef.current = selectedThreadId;
  }, [selectedThreadId]);

  useEffect(() => {
    if (!userId || !companyId || !accountKey) return;
    const allowed = new Set(accountKey.split("|"));
    let countersTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleCountersInvalidation = () => {
      if (countersTimer) clearTimeout(countersTimer);
      countersTimer = setTimeout(() => {
        void qc.invalidateQueries({ queryKey: ["email-threads"] });
        void qc.invalidateQueries({ queryKey: ["email-folder-counts"] });
        void qc.invalidateQueries({ queryKey: ["unread-email-count"] });
      }, 800);
    };
    const channel = supabase
      .channel(`email-inbox-realtime-${companyId}-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "email_inbox",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const m = payload.new as any;
          const row = payload.new as {company_id?:string;oauth_connection_id?:string;thread_id?:string};
          if (!allowed.has(row.oauth_connection_id ?? "") || (row.company_id && row.company_id !== companyId)) return;
          scheduleCountersInvalidation();
          if (row.thread_id && row.thread_id === selectedThreadIdRef.current)
            void qc.invalidateQueries({queryKey:["email-thread-messages",row.thread_id]});
          const receivedAt = m?.received_at ? new Date(m.received_at).getTime() : 0;
          const isRecent = receivedAt > Date.now() - 60_000;
          if (isRecent && (m?.from_name || m?.from_email)) {
            toast.message(t("Nuova email"), {
              description: `Da: ${m.from_name || m.from_email}${m.subject ? ` — ${m.subject}` : ""}`,
              duration: 5000,
            });
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "email_inbox",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new as {company_id?:string;oauth_connection_id?:string;thread_id?:string};
          if (!allowed.has(row.oauth_connection_id ?? "") || (row.company_id && row.company_id !== companyId)) return;
          scheduleCountersInvalidation();
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const updatedThreadId = (payload.new as any)?.thread_id ?? null;
          // Read da ref → handler funziona senza re-subscribe quando
          // l'utente cambia thread aperto.
          const currentThread = selectedThreadIdRef.current;
          if (currentThread && updatedThreadId === currentThread) {
            void qc.invalidateQueries({ queryKey: ["email-thread-messages", currentThread] });
          }
        },
      )
      .subscribe();
    return () => {
      if (countersTimer) clearTimeout(countersTimer);
      void supabase.removeChannel(channel);
    };
  }, [userId, companyId, accountKey, qc, t]);

  const syncState = emailClientStatus(visibleConnections, connectionsLoading, connectionsFailed, forceSync.isPending, forceSync.isError);

  const handleSelectThread = (threadId: string) => {
    setSelectedThreadId(threadId);
    setMobilePane("viewer");
    // 2026-05-27 (fix utente "se ci clicco non me la segna come letta"):
    // PRIMA: chiamavamo RPC fire-and-forget senza invalidate → la lista
    // restava graficamente "non letta" anche se il DB era aggiornato,
    // finché refresh ogni 60s non scattava.
    // ORA: optimistic update via invalidate immediato + log eventuali errori.
    void supabase.rpc("email_mark_thread_read", { p_thread_id: threadId })
      .then((res) => {
        if (res.error) {
          console.warn("[email] mark-read RPC failed:", res.error.message);
          return;
        }
        // Refresh liste thread (toglie il dot blu unread) + counters sidebar
        void qc.invalidateQueries({ queryKey: ["email-threads"] });
        void qc.invalidateQueries({ queryKey: ["email-folder-counts"] });
        void qc.invalidateQueries({ queryKey: ["unread-email-count"] });
      });
  };

  // Keyboard shortcuts (Gmail-style)
  // c = compose, r = reply (when viewer aperto), e = archive, /  = focus search
  // j/k = navigate threads (down/up)
  React.useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Ignora se l'utente sta scrivendo in un input/textarea
      if (composeOpen || e.defaultPrevented) return;
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "c") {
        e.preventDefault();
        openCompose({ mode: "new" });
      } else if (e.key === "/") {
        e.preventDefault();
        const input = document.querySelector<HTMLInputElement>('input[data-mail-search]');
        input?.focus();
      } else if (e.key === "Escape" && selectedThreadId) {
        setSelectedThreadId(null);
        setMobilePane("list");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [openCompose, selectedThreadId, composeOpen]);

  // Contenuto della list pane condiviso tra il render con ResizablePanel
  // (thread selezionato) e quello con <section> normale (nessun thread).
  // Estratto in funzione per evitare duplicazione e mantenere closures stabili.
  const renderListPaneContent = () => (
    <>
      {/* Mobile header — hamburger + folder title + account label + sync */}
      <div className="md:hidden p-2 border-b flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={() => setSidebarOpen(true)} aria-label={t("Apri caselle")}>
          <Menu className="h-4 w-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-tight truncate">
            <FolderTitle filter={filter.folder} />
          </p>
          <p role="status" className="text-xs text-muted-foreground">{t(syncState.label)}</p>
          {/* Sotto il titolo solo la casella scelta; «2 caselle» non serviva. */}
          {connections && connections.length > 0 && filter.accountId && (
            <p className="truncate text-[10px] text-slate-500">
              {connections.find((c) => c.id === filter.accountId)?.email_address ?? t("Tutte le caselle")}
              {syncState.warning && latestSync > 0 && <span className="ml-2 shrink-0 whitespace-nowrap tabular-nums" title={new Date(latestSync).toLocaleString("it-IT")}>· Sync {new Date(latestSync).toLocaleString("it-IT",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}</span>}
            </p>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => forceSync.mutate()}
          disabled={forceSync.isPending}
          aria-label={t("Sincronizza ora")}
        >
          {forceSync.isPending
            ? <Loader2 className="h-4 w-4 animate-spin" />
            : <RefreshCw className="h-4 w-4" />}
        </Button>
      </div>

      {/* Desktop header — titolo bold grande + Sync badge + sottotitolo casella, sul modello del mockup demo */}
      <div className="hidden md:flex items-start justify-between gap-3 p-4 border-b border-blue-100 bg-white">
        {/* Sotto i 1280px, con un'email aperta, le caselle sono nascoste: il ☰ le apre. */}
        {selectedThreadId && (
          <Button variant="ghost" size="icon" className="-ml-2 h-9 w-9 shrink-0 xl:hidden" onClick={() => setSidebarOpen(true)} aria-label={t("Apri caselle")}>
            <Menu className="h-4 w-4" />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-lg font-bold text-slate-950">
              <FolderTitle filter={filter.folder} />
            </p>
            <span role="status"
              className={cn(
                "rounded-full px-2 py-0.5 text-xs font-medium",
                syncState.warning ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600",
              )}
            >
              {t(syncState.label)}
            </span>
          </div>
          {connections && connections.length > 0 && (
            <p className="mt-0.5 flex min-w-0 items-center text-xs text-slate-500">
              <span className="truncate">{filter.accountId
                ? connections.find((c) => c.id === filter.accountId)?.email_address ?? t("Tutte le caselle")
                : t(connections.length === 1 ? "{n} casella collegata" : "{n} caselle collegate", { n: connections.length })}</span>
              {syncState.warning && latestSync > 0 && <span className="ml-2 shrink-0 whitespace-nowrap tabular-nums" title={new Date(latestSync).toLocaleString("it-IT")}>· Sync {new Date(latestSync).toLocaleString("it-IT",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}</span>}
            </p>
          )}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => forceSync.mutate()}
          disabled={forceSync.isPending}
          title={t("Sincronizza ora le caselle email")}
          className="shrink-0 rounded-xl"
        >
          {forceSync.isPending
            ? <Loader2 className="h-4 w-4 animate-spin 2xl:mr-1" />
            : <RefreshCw className="h-4 w-4 2xl:mr-1" />}
          {/* La scritta solo sugli schermi larghi: nella colonna da 320px
              accanto all'email tagliava il nome della cartella («Casell…»). */}
          <span className="hidden 2xl:inline">{t("Aggiorna")}</span>
        </Button>
      </div>

      <PlannedMail company={companyId??""} user={userId??""} accounts={scopedIds.filter(id=>!filter.accountId||id===filter.accountId)}/>
      {!isDrafts && <>
      <EmailMailboxToolbar
        filter={filter}
        onFilterChange={applyFilter}
      />
      {/* EmailConnectionHealthPanel rimosso 2026-05-26: lo stato sync è ora
          in fondo alla sidebar (SyncStatusPanel). La diagnostica completa
          resta accessibile via Impostazioni → Mio profilo → Email. */}
      <EmailAiCommandCenter accountId={filter.accountId}
        companyIdOverride={companyId}
        onSelectThread={handleSelectThread}
        onFilterCategory={(category) => applyFilter((current) => ({
          ...current,
          category,
          folder: { type: "system", key: "inbox" },
        }))}
      />
      </>}
      <EmailSearchBar key={queryCustomerEmail}
        drafts={isDrafts}
        initialValue={filter.search?.raw ?? ""}
        onSearch={handleSearch}
      />
      {connectionsFailed ? (
        <div role="alert" className="m-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
          <p>{t("Non è stato possibile verificare le caselle collegate.")}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={() => void retryConnections()}>{t("Riprova caselle")}</Button>
        </div>
      ) : connectionsLoading ? <p role="status" className="p-4 text-sm text-muted-foreground">{t("Caricamento caselle…")}</p> : (
      isDrafts ? <EmailDraftList userId={userId ?? ""} companyId={companyId ?? ""}
        accounts={scopedIds.filter(id=>!filter.accountId || filter.accountId===id)}
        search={filter.search?.raw ?? ""} onOpen={openCompose} /> :
      <EmailList key={JSON.stringify([filter,accountKey])}
        filter={filter}
        scopedAccountIds={scopedIds}
        selectedThreadId={selectedThreadId}
        onSelectThread={handleSelectThread}
      />
      )}
    </>
  );

  return (
    // Sotto i 768px <main> ha già il margine per la barra in basso: con
    // 100vh-4rem la barra di risposta finiva sotto la navigazione dell'app.
    // Da tablet <main> è ad altezza bloccata e senza margine (CompanyLayout):
    // h-full lo riempie, i bottoni di risposta restano sopra la piega.
    <div className="flex h-full min-h-0 overflow-hidden bg-slate-50">
      {/* Backdrop mobile — chiude sidebar al click esterno */}
      {sidebarOpen && (
        <button
          type="button"
          aria-label={t("Chiudi sidebar")}
          className="fixed inset-0 z-40 bg-black/40 xl:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      {/* Sidebar — fixed on desktop, sheet on mobile */}
      <aside
        className={cn(
          "border-r border-blue-100 bg-white flex-shrink-0 flex flex-col transition-all",
          // Desktop: 224/256px (erano 288/320, un terzo di un tablet). Sotto i
          // 1280px, con un'email aperta, lascia il posto a lista e lettura: a
          // 1024 le tre colonne davano 220px alla lista e 330 all'email.
          "hidden md:flex md:w-56 xl:w-64",
          selectedThreadId && !sidebarOpen && "md:hidden xl:flex",
          // Mobile sheet (e da tablet, aperta dal ☰ sopra la lista)
          sidebarOpen && "fixed inset-y-0 left-0 z-50 w-[85vw] max-w-xs flex shadow-xl bg-white xl:static xl:z-auto xl:w-64 xl:max-w-none xl:shadow-none",
        )}
      >
        <div className="md:hidden p-2 flex justify-end border-b">
          <Button variant="ghost" size="icon" onClick={() => setSidebarOpen(false)} aria-label={t("Chiudi")}>
            <X className="h-4 w-4" />
          </Button>
        </div>
        <EmailSidebar
          filter={filter}
          onFilterChange={(f) => {
            applyFilter(f);
            setSidebarOpen(false);
          }}
          onCompose={() => openCompose({ mode: "new" })}
          connections={connections ?? []}
          settingsPath={settingsPath}
          aiSettingsPath={aiSettingsPath}
          documentiPath={companyIdOverride ? null : "/azienda/email/documenti"}
        />
      </aside>

      {/* Fix 2026-05-26: il wrapper @/components/ui/resizable usa la vecchia API di
          react-resizable-panels (PanelGroup/PanelResizeHandle), ma la v4 installata
          esporta solo Group/Separator. Risultato: ResizablePrimitive.PanelGroup === undefined
          → React lancia "Element type is invalid" → ErrorBoundary → "Errore nel caricamento
          della pagina". Soluzione definitiva: flex layout statico, niente drag-to-resize.
          La feature draggable verrà ripristinata in un commit dedicato dopo aver migrato
          il wrapper alla nuova API. */}
      {selectedThreadId ? (
        <div className="flex-1 flex min-h-0 min-w-0 overflow-hidden">
          <section
            className={cn(
              "bg-white border-r border-blue-100 flex flex-col min-h-0 min-w-0 overflow-hidden",
              // Larghezza fissa: al 38% a 1440 restava più stretta della
              // colonna caselle e il riquadro di Silvio andava su sei righe.
              "md:w-[300px] md:shrink-0 lg:w-[320px] xl:w-[340px] 2xl:w-[400px]",
              mobilePane === "list" ? "flex-1" : "hidden md:flex",
            )}
          >
            {renderListPaneContent()}
          </section>
          <section
            className={cn(
              "flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-white",
              mobilePane !== "viewer" && "hidden md:flex",
            )}
          >
            <EmailViewer admin={!!companyIdOverride} key={selectedThreadId}
              threadId={selectedThreadId}
              scopedAccountIds={scopedIds.filter(id=>!filter.accountId || filter.accountId===id)}
              onBack={() => setMobilePane("list")}
              onClose={() => {
                setSelectedThreadId(null);
                setMobilePane("list");
              }}
              onReply={(src, mode) => openCompose({ mode, source: src, initialAccountId: src.oauth_connection_id ?? undefined })}
              onAiDraftReady={(src, draft) =>
                openCompose({
                  mode: "reply",
                  source: src,
                  initialAccountId: src.oauth_connection_id ?? undefined,
                  initialSubject: draft.oggetto,
                  initialBody: draft.corpo,
                })
              }
            />
          </section>
        </div>
      ) : (
        // Nessun thread selezionato → list pane occupa tutta la larghezza.
        <section className={cn(
          "flex-1 bg-white flex flex-col min-h-0 min-w-0 overflow-hidden",
          mobilePane !== "list" && "hidden md:flex",
        )}>
          {renderListPaneContent()}
        </section>
      )}

      {composeOpen && <EmailComposeDialog mailboxTools
        open={composeOpen}
        onOpenChange={setComposeOpen}
        context={composeContext}
        companyIdOverride={companyId}
      />}

      {/* FAB compose — visibile solo su mobile e solo quando l'utente è nella lista, rispetta safe area */}
      {mobilePane === "list" && !composeOpen && (
        <Button
          onClick={() => openCompose({ mode: "new" })}
          aria-label={t("Scrivi nuova email")}
          className="md:hidden fixed right-5 z-30 h-14 w-14 rounded-full p-0 bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-200"
          // Sopra la bottom-nav flottante (64px pillola + 8px margine + gap),
          // mai sovrapposta al menu (richiesta utente).
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 88px)" }}
        >
          <PenLine className="h-6 w-6" />
        </Button>
      )}
    </div>
  );
}

const CATEGORY_FILTERS: Array<{
  key: "all" | EmailSmartCategory;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: "all", label: "Tutte", icon: Inbox },
  { key: "priority", label: "Da fare", icon: AlertTriangle },
  { key: "lead", label: "Lead", icon: Sparkles },
  { key: "quote", label: "Preventivi", icon: FileText },
  { key: "customer", label: "Clienti", icon: Users },
  { key: "supplier", label: "Fornitori", icon: Truck },
  { key: "invoice", label: "Fatture", icon: ReceiptText },
  { key: "admin", label: "Pratiche", icon: Building2 },
  { key: "support", label: "Supporto", icon: LifeBuoy },
  { key: "spam", label: "Spam", icon: ShieldAlert },
];

function EmailMailboxToolbar({
  filter,
  onFilterChange,
}: {
  filter: EmailFilter;
  onFilterChange: (filter: EmailFilter | ((current: EmailFilter) => EmailFilter)) => void;
}) {
  const t = useT();
  // 2026-05-28: header secondario rimosso (era ridondante con header principale + folder title).
  // Manteniamo solo le pillole categoria, allineate al mockup "Demo casella email operativa".
  // 2026-06-01 (richiesta utente): aggiunta riga "Filtri rapidi" sopra le categorie con
  // toggle "Non lette" e "Prioritarie" — ispirati ai client email moderni (Gmail/Outlook).
  // Sono toggle TRASVERSALI: si combinano (AND) con qualsiasi categoria selezionata sotto.
  const anyQuickActive = !!filter.unreadOnly || !!filter.priorityOnly;
  return (
    // Mobile: una riga sola che scorre (filtri rapidi e poi categorie), senza
    // l'etichetta «Filtri rapidi».
    // Da tablet una riga sola: la categoria in una tendina (dieci pillole in
    // una colonna da 340px ne mostravano tre, le altre da scorrere di lato
    // senza barra) e accanto «Non lette» e «Prioritarie».
    <div className="space-y-2 border-b border-blue-100 bg-gradient-to-r from-white via-blue-50/40 to-orange-50/30 px-3 py-2 sm:px-4 max-sm:flex max-sm:gap-1.5 max-sm:space-y-0 max-sm:overflow-x-auto max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden">
      {/* Filtri rapidi — toggle indipendenti, combinabili con le categorie */}
      <div className="flex items-center gap-1.5 max-sm:contents">
        <Select
          value={filter.category ?? "all"}
          onValueChange={(v) => onFilterChange((current) => ({
            ...current,
            category: v === "all" ? undefined : (v as EmailSmartCategory),
          }))}
        >
          <SelectTrigger className="hidden h-7 w-auto shrink-0 gap-1.5 rounded-full border-blue-200 bg-white px-2.5 text-xs font-medium text-blue-700 sm:flex" aria-label={t("Categoria")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CATEGORY_FILTERS.map((category) => (
              <SelectItem key={category.key} value={category.key}>{t(category.label)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <button
          type="button"
          aria-pressed={!!filter.unreadOnly}
          title={t("Mostra solo le email da leggere")}
          className={cn(
            "tap-compact inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors max-sm:h-8",
            filter.unreadOnly
              ? "border-blue-600 bg-blue-600 font-semibold text-white shadow-sm shadow-blue-200"
              : "border-blue-200 bg-white/80 text-blue-700 hover:bg-blue-50",
          )}
          onClick={() => onFilterChange((current) => ({
            ...current,
            unreadOnly: current.unreadOnly ? undefined : true,
          }))}
        >
          <Mail className="h-3.5 w-3.5" />
          {t("Non lette")}
        </button>
        <button
          type="button"
          aria-pressed={!!filter.priorityOnly}
          title={t("Mostra solo le email ad alta priorità")}
          className={cn(
            "tap-compact inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors max-sm:h-8",
            filter.priorityOnly
              ? "border-orange-500 bg-orange-500 font-semibold text-white shadow-sm shadow-orange-200"
              : "border-orange-200 bg-white/80 text-orange-700 hover:bg-orange-50",
          )}
          onClick={() => onFilterChange((current) => ({
            ...current,
            priorityOnly: current.priorityOnly ? undefined : true,
          }))}
        >
          <Flame className="h-3.5 w-3.5" />
          {t("Prioritarie")}
        </button>
        {anyQuickActive && (
          <button
            type="button"
            title={t("Azzera i filtri rapidi")}
            className="ml-0.5 inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-slate-400 transition-colors hover:text-slate-700"
            onClick={() => onFilterChange((current) => ({
              ...current,
              unreadOnly: undefined,
              priorityOnly: undefined,
            }))}
          >
            <X className="h-3.5 w-3.5" />
            {t("Azzera")}
          </button>
        )}
      </div>

      {/* Categorie: pillole su telefono (nella riga che scorre); da tablet la tendina qui sopra */}
      <div className="flex gap-1.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-sm:contents sm:hidden">
        {CATEGORY_FILTERS.map((category) => {
          const active = category.key === "all" ? !filter.category : filter.category === category.key;
          const Icon = category.icon;
          return (
            <button
              key={category.key}
              type="button"
              className={cn(
                "tap-compact inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors",
                active
                  ? "bg-blue-600 font-semibold text-white shadow-sm shadow-blue-200"
                  : "bg-white/70 text-slate-600 hover:bg-white hover:text-slate-900",
              )}
              onClick={() => onFilterChange((current) => ({
                ...current,
                category: category.key === "all" ? undefined : category.key,
              }))}
            >
              <Icon className="h-3.5 w-3.5" />
              {t(category.label)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** L'errore di una casella in parole semplici: la frase sta in @/lib/email/spiegaErroreCasella (condivisa con le altre pagine della posta). */
function describeEmailSyncError(raw: string, t: (testo: string) => string): string {
  return t(spiegaErroreCasella(raw) || "Questa casella non si aggiorna più. Premi «Riconnetti» per sistemarla.");
}

function folderTitleText(filter: FolderFilter): string {
  if (filter.type === "system") {
    const labels = {
      inbox: "Casella postale",
      sent: "Inviati",
      drafts: "Bozze",
      starred: "Contrassegnata",
      spam: "Spam",
      trash: "Cestino",
      archive: "Archiviate",
    } as const;
    return labels[filter.key];
  }
  return "Cartella";
}

function FolderTitle({ filter }: { filter: FolderFilter }) {
  const t = useT();
  return <>{t(folderTitleText(filter))}</>;
}
