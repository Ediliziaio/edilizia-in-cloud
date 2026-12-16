import { UniformSelect } from "@/components/ui/uniform-select";
import { ThreadDesk } from "./ThreadDesk";
import { useAuth } from "@/contexts/AuthContext";
import { isDemoCompanyId } from "@/lib/constants/demoCompany";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, formatDistance } from "date-fns";
import { it } from "date-fns/locale";
import { MessageCircle, Ticket, AlertTriangle, BarChart3, ChevronRight, Loader2, MoreHorizontal, Plus, Search, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import styles from "./SupportDesk.module.css";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent,
  DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useDebounce } from "@/hooks/useDebounce";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { cn } from "@/lib/utils";
import { SupportFilters } from "./SupportFilters";
import { SupportStats } from "./SupportStats";
import {
  formatSupportHours, isSupportActive, supportMessagePreview, supportPriorityLabels,
  supportStatusLabels, supportTicketLookupCode, type SupportTicketMessage,
} from "./supportInbox";

const AdminSupportChatSheet = lazy(() => import("./AdminSupportChatSheet").then(({ AdminSupportChatSheet }) => ({ default: AdminSupportChatSheet })));
const NewTaskDialog = lazy(() => import("@/components/admin/tasks/NewTaskDialog").then(({ NewTaskDialog }) => ({ default: NewTaskDialog })));

type Queue = "active" | "unanswered" | "all";
type Conversation = {
  assignedTo?: string | null;
  companyId: string;
  companyName: string;
  lastMessage: string;
  ticketPreview: ReturnType<typeof supportMessagePreview>;
  lastMessageDate: string | null;
  unansweredByAdmin: boolean;
  status: string;
  priority: string;
  resolvedAt: string | null;
  agingHours: number;
  matchedTicket?: SupportTicketMessage;
  historicalMatch?: boolean;
};

const priorityOrder: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

function needsReply(conversation: Conversation) {
  return conversation.unansweredByAdmin && isSupportActive(conversation.status);
}

export function AdminSupportChatList() {
  const { user } = useAuth();
  const [owner, setOwner] = useState("all");
  const [compact, setCompact] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [queue, setQueue] = useState<Queue>("active");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [sortBy, setSortBy] = useState("triage");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [taskPrefill, setTaskPrefill] = useState<Conversation | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    const channel = supabase.channel("assistenza-coda-admin")
      .on("postgres_changes", { event: "INSERT", table: "support_messages", schema: "public" }, () => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.admin.supportMessages });
        void queryClient.invalidateQueries({ queryKey: queryKeys.admin.supportConversations });
      }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [queryClient]);

  const messagesQuery = useQuery({
    queryKey: queryKeys.admin.supportMessages,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("support_messages")
        .select("id, company_id, sender_role, message, created_at")
        .order("created_at", { ascending: false })
        .limit(2000);
      if (error) throw error;
      return data;
    },
    staleTime: 30_000,
    refetchInterval: 120_000,
    refetchIntervalInBackground: false,
  });
  const companiesQuery = useQuery({
    queryKey: queryKeys.admin.companiesForSupport,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select("id, name")
        .eq("is_platform_admin_company", false)
        .order("name");
      if (error) throw error;
      return data;
    },
    staleTime: 600_000,
  });
  const conversationsQuery = useQuery({
    queryKey: queryKeys.admin.supportConversations,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("support_conversations")
        .select("company_id, status, priority, assigned_to, resolved_at, updated_at");
      if (error) throw error;
      return data;
    },
    staleTime: 30_000,
    refetchInterval: 120_000,
    refetchIntervalInBackground: false,
  });
  const activityQuery = useQuery({
    queryKey: [...queryKeys.admin.supportConversations, "last-activity"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_support_last_message_by_company");
      if (error) throw error;
      return data;
    },
    staleTime: 30_000,
    refetchInterval: 120_000,
    refetchIntervalInBackground: false,
    retry: false,
  });

  const { data: messages } = messagesQuery;
  const { data: companies } = companiesQuery;
  const { data: savedConversations } = conversationsQuery;
  const { data: lastActivities } = activityQuery;
  const observedAt = Math.max(messagesQuery.dataUpdatedAt, conversationsQuery.dataUpdatedAt, activityQuery.dataUpdatedAt);
  const ticketsByCompany = useMemo(() => {
    const byCompany = new Map<string, Array<SupportTicketMessage & { code: string; title: string }>>();
    for (const message of messages ?? []) {
      if (message.sender_role !== "company") continue;
      const { code, title } = supportMessagePreview(message.message);
      if (!code) continue;
      const tickets = byCompany.get(message.company_id) ?? [];
      tickets.push({ ...message, code, title });
      byCompany.set(message.company_id, tickets);
    }
    return byCompany;
  }, [messages]);
  const [threads, setThreads] = useState(false);
  const topics = useQuery({
    queryKey: ["support-topics-waiting", user?.id],
    queryFn: async () => {
      const { data,error } = await supabase.from("platform_support_threads").select("company_id").eq("status","open");
      if (error) throw error;
      return data.filter(r => !isDemoCompanyId(r.company_id)).length;
    },
    enabled: !threads && !!user,
    refetchInterval: 30000,
    staleTime: 0,
    retry: false,
  });
  const [demo, setDemo] = useState(false);
  const allConversations = useMemo(() => {
    const companyNames = new Map(companies?.map((company) => [company.id, company.name]));
    const saved = new Map(savedConversations?.map((conversation) => [conversation.company_id, conversation]));
    const recent = new Map<string, NonNullable<typeof messages>[number]>();
    for (const message of messages ?? []) {
      if (!recent.has(message.company_id)) recent.set(message.company_id, message);
    }
    const latest = new Map(lastActivities?.map((message) => [message.company_id, message]));

    return [...new Set([...saved.keys(), ...recent.keys(), ...latest.keys()])].map((companyId): Conversation => {
      const conversation = saved.get(companyId);
      const recentMessage = recent.get(companyId);
      const activity = latest.get(companyId);
      const lastMessage = activity && (!recentMessage || Date.parse(activity.created_at) > Date.parse(recentMessage.created_at))
        ? activity
        : recentMessage;
      const unansweredByAdmin = Boolean(lastMessage && lastMessage.sender_role !== "super_admin");
      const lastMessageText = lastMessage === recentMessage ? recentMessage?.message ?? "" : "";
      const ticket = ticketsByCompany.get(companyId)?.[0];
      const reopened = isSupportActive(conversation?.status ?? "open") && conversation?.resolved_at;
      const ticketText = ticket && (!reopened || Date.parse(ticket.created_at) >= Date.parse(reopened))
        ? ticket.message
        : lastMessageText;
      return {
        companyId,
        assignedTo: conversation?.assigned_to,
        companyName: companyNames.get(companyId) ?? "Azienda sconosciuta",
        lastMessage: lastMessageText,
        ticketPreview: supportMessagePreview(ticketText),
        lastMessageDate: lastMessage?.created_at ?? conversation?.updated_at ?? null,
        unansweredByAdmin,
        status: conversation?.status ?? "open",
        priority: conversation?.priority ?? "normal",
        resolvedAt: conversation?.resolved_at ?? null,
        agingHours: lastMessage && unansweredByAdmin ? Math.max(0, (observedAt - Date.parse(lastMessage.created_at)) / 3_600_000) : 0,
      };
    });
  }, [companies, lastActivities, messages, observedAt, savedConversations, ticketsByCompany]);

  const conversations = allConversations.filter(c => isDemoCompanyId(c.companyId) === demo);
  const counts = {
    active: conversations.filter((conversation) => isSupportActive(conversation.status)).length,
    unanswered: conversations.filter(needsReply).length,
    all: conversations.length,
  };
  const queues: Array<{ id: Queue; label: string }> = [
    { id: "active", label: "Da gestire" },
    { id: "unanswered", label: "Da rispondere" },
    { id: "all", label: "Tutti" },
  ];

  const term = search.trim().toLocaleLowerCase("it");
  const ticketCode = supportTicketLookupCode(search);
  const debouncedCode = useDebounce(ticketCode, 300);
  const exactCode = ticketCode ? "#" + ticketCode : null;
  const hasLocalTicket = exactCode !== null && Array.from(ticketsByCompany.values()).some((tickets) =>
    tickets.some((ticket) => ticket.code.toUpperCase() === exactCode),
  );
  const lookupEnabled = ticketCode !== null && !hasLocalTicket && ticketCode === debouncedCode;
  const ticketLookup = useQuery({
    queryKey: queryKeys.admin.supportTicketByCode(debouncedCode),
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("support_messages")
        .select("id, company_id, message, created_at")
        .eq("sender_role", "company")
        .ilike("message", "## 🎫 Ticket #" + debouncedCode + " %")
        .order("created_at", { ascending: false })
        .limit(5)
        .abortSignal(signal);
      if (error) throw error;
      return (data ?? []).filter((message) => supportMessagePreview(message.message).code?.toUpperCase() === "#" + debouncedCode);
    },
    enabled: lookupEnabled,
    staleTime: 60_000,
    retry: false,
  });
  const remoteTickets = lookupEnabled ? ticketLookup.data : undefined;
  const lookingUp = ticketCode !== null && !hasLocalTicket && (ticketCode !== debouncedCode || ticketLookup.isFetching);
  const advancedCount = Number(owner !== "all") + Number(statusFilter !== "all") + Number(priorityFilter !== "all") + Number(overdueOnly) + Number(sortBy !== "triage");
  const hasFilters = Boolean(term || advancedCount);
  const filtered = conversations.flatMap((conversation): Conversation[] => {
    if (owner === "mine" && (!user || conversation.assignedTo !== user.id)) return [];
    if (owner === "free" && conversation.assignedTo) return [];
    if (queue === "active" && !isSupportActive(conversation.status)) return [];
    if (queue === "unanswered" && !needsReply(conversation)) return [];
    if (statusFilter !== "all" && conversation.status !== statusFilter) return [];
    if (priorityFilter === "high_or_urgent" && !["high", "urgent"].includes(conversation.priority)) return [];
    if (priorityFilter !== "all" && priorityFilter !== "high_or_urgent" && priorityFilter !== conversation.priority) return [];
    if (overdueOnly && (!needsReply(conversation) || conversation.agingHours <= 4)) return [];
    if (!term) return [conversation];

    const localTicket = ticketsByCompany.get(conversation.companyId)?.find(({ code, title }) =>
      exactCode ? code.toUpperCase() === exactCode
        : [code, title].some((value) => value.toLocaleLowerCase("it").includes(term)),
    );
    const matchedTicket = localTicket ?? remoteTickets?.find((ticket) => ticket.company_id === conversation.companyId);
    if (matchedTicket) {
      const ticketPreview = supportMessagePreview(matchedTicket.message);
      return [{ ...conversation, matchedTicket, ticketPreview, historicalMatch: ticketPreview.code !== conversation.ticketPreview.code }];
    }
    if (exactCode) return [];

    return [conversation.companyName, conversation.lastMessage].some((value) => value.toLocaleLowerCase("it").includes(term))
      ? [conversation]
      : [];
  }).sort((a, b) => {
    const byDate = (Date.parse(b.lastMessageDate ?? "") || 0) - (Date.parse(a.lastMessageDate ?? "") || 0);
    if (sortBy === "triage") {
      const byReply = Number(needsReply(b)) - Number(needsReply(a));
      const priority = (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2);
      return byReply || priority || (needsReply(a) ? -byDate : byDate);
    }
    if (sortBy === "oldest") return -byDate;
    if (sortBy === "priority") return (priorityOrder[a.priority] ?? 2) - (priorityOrder[b.priority] ?? 2) || byDate;
    return byDate;
  });

  const isLoading = messagesQuery.isLoading || companiesQuery.isLoading || conversationsQuery.isLoading;
  const hasError = messagesQuery.isError || companiesQuery.isError || conversationsQuery.isError;

  function resetFilters() {
    setOwner("all");
    setSearch("");
    setStatusFilter("all");
    setPriorityFilter("all");
    setSortBy("triage");
    setOverdueOnly(false);
  }

  async function updateConversation(companyId: string, field: "status" | "priority", value: string) {
    const now = new Date().toISOString();
    const updates = field === "status"
      ? { status: value, updated_at: now, resolved_at: value === "resolved" ? now : null }
      : { priority: value, updated_at: now };
    const { error } = await supabase
      .from("support_conversations")
      .upsert({ company_id: companyId, ...updates }, { onConflict: "company_id" });
    if (error) toast.error(error.message);
    else {
      toast.success("Ticket aggiornato");
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.supportConversations });
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.supportConversationDetail(companyId) });
    }
  }

  return (
    <>
      <div className="mb-2 flex gap-2" role="group" aria-label="Canale assistenza">
        <Button size="sm" variant={!threads ? "default" : "outline"} aria-pressed={!threads} onClick={() => setThreads(false)}>Chat generale</Button>
        <Button size="sm" variant={threads ? "default" : "outline"} aria-pressed={threads} onClick={() => setThreads(true)}>Richieste per argomento{!threads && !!topics.data && <span className="rounded-full bg-primary/10 px-2 text-xs">{topics.data}</span>}</Button>
      </div>
      {threads ? <ThreadDesk key={user?.id} companies={companies ?? []} /> :
    <section aria-label="Elenco ticket di assistenza" className={cn(styles.desk, "min-w-0 overflow-hidden rounded-xl border bg-card shadow-sm")}>
      {showStats && !isLoading && !hasError && <SupportStats conversations={conversations} messages={(messages ?? []).filter(m => isDemoCompanyId(m.company_id) === demo)} observedAt={observedAt} />}

      <div className={styles.workspace} data-open={!!selected}>
      <aside className={cn(styles.queue, "border-border")} aria-label="Coda assistenza">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/25 px-3 py-2 text-sm">
        <span className="font-semibold">{demo ? "Prove" : "Conversazioni"}</span>
        <div className="ml-auto flex rounded-lg bg-muted p-0.5" role="group" aria-label="Densità elenco">
          {[true, false].map(one => (
            <button type="button" key={String(one)} aria-pressed={compact === one} onClick={() => setCompact(one)}
              className="rounded-md px-2 py-1 text-xs font-medium text-muted-foreground aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-sm">
              {one ? "1 riga" : "2 righe"}
            </button>
          ))}
        </div>
        <UniformSelect aria-label="Apri chat aziendale" value="" className="h-8 w-full min-w-0 rounded-md border bg-background px-2 text-xs"
          onChange={event => {
            const company = companies?.find(c => c.id === event.target.value && isDemoCompanyId(c.id) === demo);
            if (company) setSelected(conversations.find(c => c.companyId === company.id) ?? {
              companyId: company.id, companyName: company.name, lastMessage: "", ticketPreview: supportMessagePreview(""),
              lastMessageDate: null, unansweredByAdmin: false, status: "open", priority: "normal", resolvedAt: null, agingHours: 0,
            });
          }}>
          <option value="">Apri chat con…</option>
          {companies?.filter(c => isDemoCompanyId(c.id) === demo).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </UniformSelect>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 border-b px-2 py-2">
        <div className="flex w-full items-center justify-between overflow-x-auto" role="group" aria-label="Vista ticket">
          {queues.map(({ id, label }) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant={id === queue ? "secondary" : "ghost"}
              aria-pressed={id === queue}
              className="h-8 gap-1 whitespace-nowrap px-1 text-xs"
              onClick={() => { setQueue(id); setStatusFilter("all"); }}
            >
              {label}
              {!isLoading && !hasError && <span className="rounded-full bg-muted-foreground/10 px-1 text-[11px] tabular-nums">{counts[id]}</span>}
            </Button>
          ))}
        </div>
        <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-1">
          <div className="relative w-full">
            <Search aria-hidden="true" className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label="Cerca ticket"
              placeholder="Azienda, codice o messaggio"
              value={search}
              onChange={(event) => {
                const value = event.target.value;
                setSearch(value);
                if (supportTicketLookupCode(value)) setQueue("all");
              }}
              className="h-9 pl-9"
            />
          </div>
          <Button size="sm" className="h-8 px-2 text-xs" variant={demo ? "secondary" : "outline"} aria-pressed={demo}
            onClick={() => { setSelected(null); setDemo(!demo); resetFilters(); setQueue("active"); }}>{demo ? "Torna ai clienti" : "Demo"}</Button>
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" size="sm" variant="outline" className="h-8 gap-1 px-2 text-xs">
                <SlidersHorizontal aria-hidden="true" className="h-4 w-4" /> Filtri
                {advancedCount > 0 && <span className="text-xs tabular-nums">{advancedCount}</span>}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72">
              <label className="mb-4 block text-sm font-medium">Presa in carico
                <UniformSelect className="mt-1 block h-9 w-full rounded-md border bg-background px-2" value={owner} onChange={event => setOwner(event.target.value)}>
                  <option value="all">Tutti</option>
                  <option value="mine">In carico a me</option>
                  <option value="free">Da assegnare</option>
                </UniformSelect>
              </label>
              <SupportFilters
                statusFilter={statusFilter}
                onStatusChange={(value) => { setStatusFilter(value); if (value !== "all") setQueue("all"); }}
                priorityFilter={priorityFilter}
                onPriorityChange={setPriorityFilter}
                sortBy={sortBy}
                onSortChange={setSortBy}
                overdueOnly={overdueOnly}
                onOverdueChange={setOverdueOnly}
              />
              <Button type="button" size="sm" variant="ghost" className="mt-3 px-1" onClick={resetFilters} disabled={!hasFilters}>Azzera filtri</Button>
            </PopoverContent>
          </Popover>
          <Button
            type="button"
            size="sm"
            variant={showStats ? "secondary" : "ghost"}
            aria-expanded={showStats}
            onClick={() => setShowStats((value) => !value)}
            className="h-8 gap-1 px-2 text-xs"
          >
            <BarChart3 aria-hidden="true" className="h-4 w-4" /> Statistiche
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {hasError ? (
        <Alert variant="destructive" className="m-3 w-auto">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            Errore nel caricamento dei ticket.
            <Button type="button" size="sm" variant="outline" onClick={() => {
              void messagesQuery.refetch();
              void companiesQuery.refetch();
              void queryClient.invalidateQueries({ queryKey: queryKeys.admin.supportConversations });
            }}>Riprova</Button>
          </AlertDescription>
        </Alert>
      ) : isLoading || (lookingUp && filtered.length === 0) ? (
        <div role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          {isLoading ? "Caricamento ticket…" : "Ricerca nello storico…"}
        </div>
      ) : lookupEnabled && ticketLookup.isError && filtered.length === 0 ? (
        <div role="alert" className="space-y-2 px-4 py-10 text-center text-sm">
          <p>Impossibile cercare il codice nello storico.</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void ticketLookup.refetch()}>Riprova</Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="space-y-2 px-4 py-10 text-center text-sm">
          <p className="font-medium">{hasFilters ? "Nessun ticket corrisponde ai filtri" : queue === "unanswered" ? "Nessun ticket da rispondere" : queue === "active" ? "Nessun ticket da gestire" : "Nessun ticket"}</p>
          {hasFilters && <Button type="button" size="sm" variant="outline" onClick={resetFilters}>Azzera filtri</Button>}
          {!hasFilters && queue !== "all" && counts.all > 0 && (
            <Button type="button" size="sm" variant="outline" onClick={() => setQueue("all")}>Vedi tutti i ticket</Button>
          )}
        </div>
      ) : (
        <div className="divide-y">
          {filtered.map((conversation) => {
              const { companyId, companyName, ticketPreview: preview, lastMessageDate, priority, status, agingHours, historicalMatch } = conversation;
              const updated = lastMessageDate ? formatDistance(new Date(lastMessageDate), new Date(observedAt), { addSuffix: true, locale: it }) : "—";
              const waiting = !historicalMatch && needsReply(conversation);
              const priorityLabel = supportPriorityLabels[priority as keyof typeof supportPriorityLabels] ?? priority;
              const stateLabel = supportStatusLabels[status as keyof typeof supportStatusLabels] ?? status;
              const selectedRow = selected?.companyId === companyId;
              const age = historicalMatch ? "Storico" : waiting ? formatSupportHours(agingHours) : lastMessageDate ? format(new Date(lastMessageDate), "dd/MM") : "—";
              const label = historicalMatch ? "Nello storico" : waiting ? priorityLabel : status === "open" ? "Attesa cliente" : stateLabel;
              const Icon = preview.code ? Ticket : MessageCircle;
              return (
                <div key={companyId} className={cn("flex items-center border-l-[3px]", selectedRow ? "border-l-primary bg-primary/10" : "border-l-transparent hover:bg-muted/40")}>
                  <button type="button"
                    aria-label={"Apri ticket di " + companyName + " · " + preview.title + " · " + label + (waiting ? " · Da rispondere" : "")}
                    aria-pressed={selectedRow}
                    title={[companyName, preview.code, preview.title, label, waiting ? age + " di attesa" : updated].filter(Boolean).join(" · ")}
                    onClick={() => setSelected(conversation)}
                    className={cn("flex min-w-0 flex-1 items-center gap-2 pl-2 text-left focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", compact ? "h-11" : "h-16")}>
                    <span className={cn("relative shrink-0 text-primary", !compact && "grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-xs font-semibold")}>
                      {!compact && companyName.split(/\s+/).slice(0,2).map(w => w[0]).join("").toUpperCase()}
                      <Icon aria-hidden className={cn("h-4 w-4", !compact && "absolute -bottom-1 -right-1 rounded-full bg-card p-0.5")} />
                    </span>
                    <span className={cn("min-w-0 flex-1", compact ? "flex items-center gap-1.5" : "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-1 gap-y-1")}>
                      <span className={cn("truncate font-semibold", compact ? "max-w-[40%] text-xs" : "text-[13px]")}>{companyName}</span>
                      <span className={cn("flex shrink-0 items-center justify-end gap-1 text-[11px] tabular-nums", compact && "order-last", waiting && agingHours > 4 ? "font-semibold text-orange-700 dark:text-orange-300" : "text-muted-foreground")}>
                        {age}{waiting && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">{preview.title}</span>
                      {!compact && <span className={cn("justify-self-end rounded px-1.5 py-0.5 text-[10px] font-medium", waiting && ["urgent","high"].includes(priority) ? "bg-orange-500/10 text-orange-700 dark:text-orange-300" : !isSupportActive(status) ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground")}>{label}</span>}
                    </span>
                  </button>
                    {!historicalMatch && <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={"Azioni ticket di " + companyName}>
                          <MoreHorizontal aria-hidden="true" className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem onSelect={() => setSelected(conversation)}>
                          <ChevronRight aria-hidden="true" className="mr-2 h-4 w-4" /> Apri ticket
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setTaskPrefill(conversation)}>
                          <Plus aria-hidden="true" className="mr-2 h-4 w-4" /> Crea attività
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuSub>
                          <DropdownMenuSubTrigger>Cambia stato</DropdownMenuSubTrigger>
                          <DropdownMenuSubContent>
                            <DropdownMenuRadioGroup value={status} onValueChange={(value) => void updateConversation(companyId, "status", value)}>
                              {Object.entries(supportStatusLabels).map(([value, label]) => (
                                <DropdownMenuRadioItem key={value} value={value}>{label}</DropdownMenuRadioItem>
                              ))}
                            </DropdownMenuRadioGroup>
                          </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuSub>
                          <DropdownMenuSubTrigger>Cambia priorità</DropdownMenuSubTrigger>
                          <DropdownMenuSubContent>
                            <DropdownMenuRadioGroup value={priority} onValueChange={(value) => void updateConversation(companyId, "priority", value)}>
                              {Object.entries(supportPriorityLabels).map(([value, label]) => (
                                <DropdownMenuRadioItem key={value} value={value}>{label}</DropdownMenuRadioItem>
                              ))}
                            </DropdownMenuRadioGroup>
                          </DropdownMenuSubContent>
                        </DropdownMenuSub>
                      </DropdownMenuContent>
                    </DropdownMenu>}
                </div>
              );
            })}
        </div>
      )}
      {hasFilters && !isLoading && !hasError && filtered.length > 0 && (
        <div role="status" className="border-t px-4 py-2 text-xs text-muted-foreground">{filtered.length} di {counts[queue]} ticket</div>
      )}

      </div>
      </aside>
      <Suspense fallback={<div role="status" className="p-5">Caricamento conversazione…</div>}>
        {selected ? (
          <AdminSupportChatSheet
            key={user?.id + ":" + selected.companyId + ":" + (selected.matchedTicket?.id ?? "")}
            draft={drafts[user?.id + ":" + selected.companyId] ?? ""}
            onDraftChange={change => {
              const id = user?.id + ":" + selected.companyId;
              setDrafts(prev => ({ ...prev, [id]: change(prev[id] ?? "") }));
            }}
            open
            companyId={selected.companyId}
            companyName={selected.companyName}
            requestedTicket={selected.matchedTicket}
            onOpenChange={(open) => {
              if (open) return;
              setSelected(null);
              void queryClient.invalidateQueries({ queryKey: queryKeys.admin.supportMessages });
              void queryClient.invalidateQueries({ queryKey: queryKeys.admin.supportConversations });
            }}
          />
        ) : (
          <div className={cn(styles.empty, "flex-col items-center justify-center gap-3 bg-muted/20 p-5 text-center")}>
            <MessageCircle className="h-9 w-9 text-primary" />
            <h2 className="text-lg font-semibold">Seleziona una conversazione</h2>
            <p className="text-sm text-muted-foreground">Scegli un ticket o apri una chat con un’azienda.</p>
            {filtered[0] && <Button variant="outline" onClick={() => setSelected(filtered[0])}>Apri {filtered[0].companyName}</Button>}
          </div>
        )}
      </Suspense>
      </div>
      <Suspense fallback={null}>
        {taskPrefill && (
          <NewTaskDialog
            open
            onOpenChange={(open) => { if (!open) setTaskPrefill(null); }}
            prefill={{
              companyId: taskPrefill.companyId,
              type: "support",
              title: "Follow-up assistenza: " + taskPrefill.companyName,
              description: taskPrefill.lastMessage
                ? "Contesto dalla chat:\n\"" + taskPrefill.lastMessage.slice(0, 300) + (taskPrefill.lastMessage.length > 300 ? "…" : "") + "\""
                : undefined,
            }}
          />
        )}
      </Suspense>
    </section>}
    </>
  );
}
