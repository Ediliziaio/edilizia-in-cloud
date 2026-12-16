import { UniformSelect } from "@/components/ui/uniform-select";
import {reminder,useMailMarks,tones} from "../hooks/useMailMarks";
/**
 * EmailList — lista threads filtrati per cartella + account
 *
 * Renderizza una riga per thread:
 *   - Avatar from
 *   - From + counter messaggi nel thread
 *   - Subject + preview
 *   - Time relativo
 *   - Star toggle, attachment indicator, unread bold
 *
 * Mostra empty states diversi per cartella (Inbox vuoto vs Sent vuoto).
 */
import { emailReadErrorMessage } from "@/lib/email/clientStatus";
import { cleanMailText } from "../lib/mailPresentation";
import { useState, useMemo } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { Star, Paperclip, Inbox, Send, FileEdit, ShieldAlert, Trash2, AlertTriangle, ChevronDown, Loader2, Flame, MailOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import type { EmailFilter, EmailSmartCategory } from "../EmailLayout";
import { categoryMatchesPrediction, predictEmailReconciliation } from "../lib/predictiveReconciliation";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface ThreadRow {
  id: string;
  subject_normalized: string;
  last_subject: string | null;
  last_from_email: string | null;
  last_from_name: string | null;
  participants: string[];
  message_count: number;
  unread_count: number;
  has_starred: boolean;
  has_attachments: boolean;
  last_received_at: string;
  preview: string | null;
  ai_category: string | null;
  ai_priority: string | null;
}

interface EmailListProps {
  filter: EmailFilter;
  scopedAccountIds?: string[];
  selectedThreadId: string | null;
  onSelectThread: (threadId: string) => void;
}

interface ThreadPage {
  threads: ThreadRow[];
  totalCount: number | null;
  hasMore: boolean;
  nextOffset: number;
  source: "rpc" | "fallback";
}

const THREAD_PAGE_SIZE = 50;
const FALLBACK_RAW_PAGE_SIZE = 300;

function MailTime({value}:{value:string}) {
  const date=new Date(value);
  if (!Number.isFinite(date.getTime())) return <span className="ml-auto">—</span>;
  return <time dateTime={date.toISOString()} title={format(date,"dd/MM/yyyy HH:mm:ss")}
    className="ml-auto shrink-0 whitespace-nowrap text-right text-[11px] font-medium tabular-nums text-slate-600">
    {format(date,date.getFullYear()===new Date().getFullYear()?"dd/MM · HH:mm":"dd/MM/yy · HH:mm")}
  </time>;
}

function avatarInitial(name: string | null, email: string | null): string {
  const src = (name || email || "?").trim();
  return src.charAt(0).toUpperCase();
}

function avatarColor(seed: string | null): string {
  if (!seed) return "bg-slate-500";
  const hash = Array.from(seed).reduce((acc, c) => acc + c.charCodeAt(0), 0);
  const colors = [
    "bg-rose-500", "bg-orange-500", "bg-amber-500", "bg-emerald-500",
    "bg-teal-500", "bg-sky-500", "bg-blue-700", "bg-slate-600",
  ];
  return colors[hash % colors.length];
}

function isHighPriority(priority: string | null | undefined): boolean {
  return priority === "alta" || priority === "high";
}

function mergePriority(current: string | null, next: unknown): string | null {
  const incoming = typeof next === "string" ? next : null;
  if (isHighPriority(current) || isHighPriority(incoming)) return "alta";
  if (current === "media" || incoming === "media" || incoming === "medium") return "media";
  if (current === "bassa" || incoming === "bassa" || incoming === "low") return "bassa";
  return current ?? incoming;
}

function categoryValues(category: EmailSmartCategory): string[] {
  switch (category) {
    case "lead":
      return ["lead", "lead_new", "lead_followup"];
    case "quote":
      return ["quote_request", "preventivo", "richiesta_preventivo"];
    case "customer":
      return ["cliente_esistente", "customer"];
    case "supplier":
      return ["fornitore", "supplier", "ddt"];
    case "invoice":
      return ["fattura", "invoice"];
    case "admin":
      return ["pratica_amministrativa", "admin", "documento_amministrativo"];
    case "support":
      return ["support", "assistenza", "ticket"];
    case "spam":
      return ["spam"];
    case "other":
      return ["altro", "other"];
    case "priority":
      return [];
  }
}

function categoryLabel(category: string | null | undefined): string | null {
  switch (category) {
    case "lead":
    case "lead_new":
    case "lead_followup":
      return "Lead";
    case "quote_request":
    case "quote":
    case "preventivo":
    case "richiesta_preventivo":
      return "Preventivo";
    case "cliente_esistente":
    case "customer":
      return "Cliente";
    case "fornitore":
    case "supplier":
    case "ddt":
      return "Fornitore";
    case "fattura":
    case "invoice":
      return "Fattura";
    case "pratica_amministrativa":
    case "admin":
    case "documento_amministrativo":
      return "Pratica";
    case "support":
    case "assistenza":
    case "ticket":
      return "Supporto";
    case "spam":
      return "Spam";
    case "altro":
    case "other":
      return "Altro";
    case "pending":
    case null:
    case undefined:
      return null;
    default:
      return category.replaceAll("_", " ");
  }
}

function hasEffectiveSearch(search: EmailFilter["search"]): boolean {
  if (!search) return false;
  return Object.entries(search).some(([key, value]) => key !== "raw" && value !== undefined && value !== null && value !== false && value !== "");
}

function safeText(value: string | undefined): string | null {
  const cleaned = value?.replace(/[,%()]/g, " ").replace(/\s+/g, " ").trim();
  return cleaned || null;
}

function toIsoOrNull(value: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function isRpcUnavailable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: string; message?: string; details?: string };
  const text = `${err.message ?? ""} ${err.details ?? ""}`.toLowerCase();
  return err.code === "PGRST202" || text.includes("could not find the function") || text.includes("schema cache");
}

function normalizeThreadRows(rows: Array<Record<string, unknown>>, totalFallback: number | null): ThreadRow[] {
  return rows.map((row) => ({
    id: String(row.id),
    subject_normalized: (row.subject_normalized as string) ?? "",
    last_subject: (row.last_subject as string) ?? null,
    last_from_email: (row.last_from_email as string) ?? null,
    last_from_name: (row.last_from_name as string) ?? null,
    participants: Array.isArray(row.participants) ? (row.participants as string[]) : [],
    message_count: Number(row.message_count ?? 1),
    unread_count: Number(row.unread_count ?? 0),
    has_starred: !!row.has_starred,
    has_attachments: !!row.has_attachments,
    last_received_at: (row.last_received_at as string) ?? "",
    preview: (row.preview as string) ?? null,
    ai_category: (row.ai_category as string) ?? null,
    ai_priority: (row.ai_priority as string) ?? null,
  })).slice(0, totalFallback ?? undefined);
}

function predictThread(thread: ThreadRow) {
  return predictEmailReconciliation({
    subject: thread.last_subject || thread.subject_normalized,
    fromEmail: thread.last_from_email,
    fromName: thread.last_from_name,
    preview: thread.preview,
  });
}

function threadIsHighPriority(thread: ThreadRow): boolean {
  if (isHighPriority(thread.ai_priority)) return true;
  return predictThread(thread).priority === "alta";
}

function threadMatchesCategory(thread: ThreadRow, category: EmailSmartCategory | undefined): boolean {
  if (!category) return true;
  if (category === "priority") return threadIsHighPriority(thread);
  const prediction = predictThread(thread);
  const aiValues = categoryValues(category);
  if (thread.ai_category && aiValues.includes(thread.ai_category)) return true;
  return categoryMatchesPrediction(prediction, category);
}

function groupRawMessages(data: Array<Record<string, unknown>>, search: EmailFilter["search"]): ThreadRow[] {
  const byThread = new Map<string, ThreadRow>();
  for (const m of data) {
    const tid = m.thread_id as string | null;
    if (!tid) continue;
    if (search?.hasAttachment) {
      const at = m.attachments;
      if (!Array.isArray(at) || at.length === 0) continue;
    }
    const existing = byThread.get(tid);
    if (existing) {
      existing.message_count += 1;
      existing.unread_count += m.is_read ? 0 : 1;
      existing.has_starred = existing.has_starred || !!m.is_starred;
      existing.has_attachments = existing.has_attachments || (Array.isArray(m.attachments) && m.attachments.length > 0);
      existing.ai_priority = mergePriority(existing.ai_priority, m.ai_priority);
      existing.ai_category = existing.ai_category ?? ((m.ai_category as string) ?? null);
      continue;
    }
    byThread.set(tid, {
      id: tid,
      subject_normalized: (m.subject as string) ?? "",
      last_subject: (m.subject as string) ?? null,
      last_from_email: (m.from_email as string) ?? null,
      last_from_name: (m.from_name as string) ?? null,
      participants: [],
      message_count: 1,
      unread_count: m.is_read ? 0 : 1,
      has_starred: !!m.is_starred,
      has_attachments: Array.isArray(m.attachments) && m.attachments.length > 0,
      last_received_at: (m.received_at as string) ?? "",
      preview: (m.preview as string) ?? null,
      ai_category: (m.ai_category as string) ?? null,
      ai_priority: (m.ai_priority as string) ?? null,
    });
  }
  return Array.from(byThread.values());
}

async function fetchThreadsFallback(filter: EmailFilter, offset: number, scopedAccountIds?: string[], owner?:string): Promise<ThreadPage> {
  const folderKey = filter.folder.type === "system" ? filter.folder.key : null;
  const search = filter.search;
  const hasSearch = hasEffectiveSearch(search);
  const hasScopedAccounts = Array.isArray(scopedAccountIds);

  if (!filter.accountId && hasScopedAccounts && scopedAccountIds.length === 0) {
    return { threads: [], totalCount: 0, hasMore: false, nextOffset: offset, source: "fallback" };
  }

  const searchBody = !!search?.text && !!owner;
  // Fallback compatibile con Supabase non ancora migrati: pagina messaggi grezzi,
  // poi raggruppa client-side. La RPC server-side resta il percorso production.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q = (supabase as any)
    .from(searchBody ? "email_inbox" : "v_my_email_inbox")
    .select("thread_id, subject, from_email, from_name, to_email, received_at, attachments, is_read, is_starred, is_archived, is_trashed, mailbox_folder, oauth_connection_id, status, ai_category, ai_priority" + (searchBody ? "" : ", preview"))
    .not("thread_id", "is", null)
    .order("received_at", { ascending: false })
    .range(offset, offset + FALLBACK_RAW_PAGE_SIZE - 1);

  if (searchBody) q = q.eq("user_id", owner);
  if (filter.accountId) {
    q = q.eq("oauth_connection_id", filter.accountId);
  } else if (hasScopedAccounts) {
    q = q.in("oauth_connection_id", scopedAccountIds);
  }

  if (folderKey === "inbox") {
    q = q.eq("mailbox_folder", "inbox").eq("is_archived", false).eq("is_trashed", false);
  } else if (folderKey === "sent") {
    q = q.eq("mailbox_folder", "sent");
  } else if (folderKey === "starred") {
    q = q.eq("is_starred", true).eq("is_trashed", false);
  } else if (folderKey === "spam") {
    q = q.or("mailbox_folder.eq.spam,status.eq.spam");
  } else if (folderKey === "trash") {
    q = q.eq("is_trashed", true);
  } else if (folderKey === "archive") {
    q = q.eq("is_archived", true).eq("is_trashed", false);
  } else if (folderKey === "drafts") {
    return { threads: [], totalCount: 0, hasMore: false, nextOffset: offset, source: "fallback" };
  }

  // Non filtriamo le categorie lato DB nel fallback: molte email storiche non
  // hanno ancora ai_category/ai_priority, quindi la riconciliazione predittiva
  // client-side deve poter valutare la pagina completa.

  if (hasSearch && search) {
    const from = safeText(search.from);
    const to = safeText(search.to);
    const subject = safeText(search.subject);
    const text = safeText(search.text);
    if (from) q = q.ilike("from_email", `%${from}%`);
    if (to) q = q.ilike("to_email", `%${to}%`);
    if (subject) q = q.ilike("subject", `%${subject}%`);
    if (text) q = q.or(`subject.ilike.%${text}%,from_email.ilike.%${text}%,from_name.ilike.%${text}%,to_email.ilike.%${text}%,raw_text.ilike.%${text}%`);
    if (search.hasStar) q = q.eq("is_starred", true);
    if (search.isUnread) q = q.eq("is_read", false);
    const before = toIsoOrNull(search.before);
    const after = toIsoOrNull(search.after);
    if (before) q = q.lt("received_at", before);
    if (after) q = q.gt("received_at", after);
  }

  const { data, error } = await q;
  if (error) throw error;

  const rawRows = (data ?? []) as Array<Record<string, unknown>>;
  return {
    threads: groupRawMessages(rawRows, search),
    totalCount: null,
    hasMore: rawRows.length === FALLBACK_RAW_PAGE_SIZE,
    nextOffset: offset + rawRows.length,
    source: "fallback",
  };
}

async function fetchThreadPage(filter: EmailFilter, offset: number, scopedAccountIds?: string[], owner?:string): Promise<ThreadPage> {
  if (!filter.accountId && scopedAccountIds?.length === 1 && !filter.search?.text) {
    filter = {...filter,accountId:scopedAccountIds[0]};
  }
  const folderKey = filter.folder.type === "system" ? filter.folder.key : "inbox";
  const search = filter.search;
  // I filtri client-side (categoria + filtri rapidi) riducono le righe visibili,
  // quindi chiediamo una pagina più ampia per non mostrare liste quasi vuote.
  const hasClientFilter = !!filter.category || !!filter.unreadOnly || !!filter.priorityOnly;
  const pageLimit = hasClientFilter ? 150 : THREAD_PAGE_SIZE;

  if (folderKey === "drafts") {
    return { threads: [], totalCount: 0, hasMore: false, nextOffset: offset, source: "rpc" };
  }

  // Lo scope superadmin usa le stesse viste personali, ma deve restare isolato
  // alle caselle del workspace interno. La RPC corrente filtra solo account
  // singolo: per "Tutte le caselle" usiamo il fallback con IN(account_ids).
  if (filter.accountId && scopedAccountIds && !scopedAccountIds.includes(filter.accountId))
    return {threads:[],totalCount:0,hasMore:false,nextOffset:offset,source:"fallback"};
  if (search?.text || (!filter.accountId && Array.isArray(scopedAccountIds))) {
    return fetchThreadsFallback(filter, offset, scopedAccountIds, owner);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc("email_list_threads", {
    p_folder: folderKey,
    p_account_id: filter.accountId ?? null,
    // Le categorie vengono rifinite anche lato client con regole predittive
    // senza AI, quindi chiediamo una pagina ampia e poi filtriamo localmente.
    p_category: null,
    p_search_text: safeText(search?.text),
    p_from: safeText(search?.from),
    p_to: safeText(search?.to),
    p_subject: safeText(search?.subject),
    p_has_attachment: !!search?.hasAttachment,
    p_has_star: !!search?.hasStar,
    p_is_unread: !!search?.isUnread,
    p_before: toIsoOrNull(search?.before),
    p_after: toIsoOrNull(search?.after),
    p_limit: pageLimit,
    p_offset: offset,
  });

  if (error) {
    if (isRpcUnavailable(error)) return fetchThreadsFallback(filter, offset, scopedAccountIds, owner);
    throw error;
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const totalCount = rows.length > 0 ? Number(rows[0].total_count ?? rows.length) : 0;
  return {
    threads: normalizeThreadRows(rows, pageLimit),
    totalCount,
    hasMore: offset + rows.length < totalCount,
    nextOffset: offset + rows.length,
    source: "rpc",
  };
}

export function EmailList({ filter, scopedAccountIds, selectedThreadId, onSelectThread }: EmailListProps) {
  const tr = useT();
  const { user } = useAuth();
  const userId = user?.id;
  const scopeKey = scopedAccountIds?.join("|") ?? "all";

  // 2026-05-26 (audit fix P1-7): queryKey deve essere stabile su identità.
  // Prima passavamo `filter` come oggetto → ogni render del parent creava una
  // nuova identità → React Query trattava ogni render come query diversa →
  // refetch a cascata + cache miss anche quando l'utente faceva avanti/indietro
  // tra categorie. Serializzando in una stringa canonica risolviamo entrambi.
  const filterKey = useMemo(() => {
    return JSON.stringify({
      folderType: filter.folder.type,
      folderKey: filter.folder.type === "system" ? filter.folder.key : null,
      folderId: filter.folder.type === "folder" ? filter.folder.folderId : null,
      labelId: filter.folder.type === "label" ? filter.folder.labelId : null,
      accountId: filter.accountId ?? null,
      category: filter.category ?? null,
      unreadOnly: filter.unreadOnly ?? false,
      priorityOnly: filter.priorityOnly ?? false,
      search: filter.search?.raw ?? null,
    });
  }, [filter]);

  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetching,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ["email-threads", userId, filterKey, scopeKey],
    enabled: !!userId,
    initialPageParam: 0,
    staleTime: 20_000,
    gcTime: 5 * 60_000,
    refetchInterval: 60_000,
    queryFn: ({ pageParam }) => fetchThreadPage(filter, Number(pageParam ?? 0), scopedAccountIds, userId),
    getNextPageParam: (lastPage) => lastPage.hasMore ? lastPage.nextOffset : undefined,
  });

  const pages = data?.pages ?? [];
  const byId = new Map<string,ThreadRow>();
  for (const row of pages.flatMap(page=>page.threads)) {
    const current = byId.get(row.id);
    if (!current) byId.set(row.id,{...row});
    else if (pages[0]?.source === "fallback") {
      current.has_starred ||= row.has_starred;
      current.has_attachments ||= row.has_attachments;
      current.message_count += row.message_count;
      current.unread_count += row.unread_count;
    }
  }
  const {marks,now}=useMailMarks();
  const [view,setView]=useState("");
  const allThreads = Array.from(byId.values());
  const threads = allThreads.filter((thread) => {
    const mark=marks[thread.id];
    const state=reminder(mark,thread.last_received_at,now);
    if(view ? view.startsWith("tag:") ? mark?.label!==view.slice(4) : state!==view : state==="Posticipata"&&!filter.search?.raw)return false;
    if (!threadMatchesCategory(thread, filter.category)) return false;
    if (filter.unreadOnly && thread.unread_count === 0) return false;
    if (filter.priorityOnly && !threadIsHighPriority(thread)) return false;
    return true;
  });
  // Con qualsiasi filtro client-side il conteggio totale del server non è più
  // rappresentativo (filtriamo dopo il fetch) → mostriamo solo i thread visibili.
  const hasClientFilter = !!view || Object.keys(marks).length>0 || !!filter.category || !!filter.unreadOnly || !!filter.priorityOnly;
  const totalCount = hasClientFilter ? null : pages.find((page) => page.totalCount !== null)?.totalCount ?? null;
  const qc = useQueryClient();
  const [picked,setPicked] = useState<string[]>([]);
  const [busy,setBusy] = useState(false);
  const [feedback,setFeedback] = useState("");
  const selection = threads.filter(row=>picked.includes(row.id));
  const applyBulk = async (flag:"read"|"archived"|"trashed"|"starred") => {
    if (busy || !userId || !selection.length) return;
    if (flag==="trashed" && !window.confirm(tr("Spostare le conversazioni selezionate nel cestino?"))) return;
    setBusy(true);
    setFeedback("");
    try {
      const accounts = filter.accountId ? [filter.accountId] : scopedAccountIds;
      if (!accounts?.length) throw new Error();
      const {data,error,count} = await supabase.from("email_inbox").select("id",{count:"exact"})
        .eq("user_id",userId).in("oauth_connection_id",accounts).in("thread_id",selection.map(row=>row.id));
      if (error || !data?.length || count !== data.length) throw new Error();
      for (const message of data) {
        const result = await supabase.rpc("email_inbox_toggle_flag",{p_email_id:message.id,p_flag:flag,p_value:true});
        if (result.error || result.data !== true) throw result.error ?? new Error();
      }
      setFeedback(tr("Conversazioni aggiornate"));
      setPicked([]);
    } catch {
      setFeedback(tr("Operazione incompleta. Verifica le conversazioni prima di riprovare."));
    } finally {
      setBusy(false);
      for (const key of ["email-threads","email-folder-counts","email-thread-messages","unread-email-count","email-ai-command-center"])
        void qc.invalidateQueries({queryKey:[key]});
    }
  };
  const isEmpty = !isLoading && threads.length === 0 && !hasNextPage;

  return (
    <>
    {(view||Object.keys(marks).length>0)&&<UniformSelect aria-label="Mostra promemoria o etichetta" className="mx-3 my-1 rounded border p-1 text-xs" value={view} onChange={e=>setView(e.target.value)}>
      <option value="">Cartella corrente</option><option>Posticipata</option><option>In attesa</option><option>Da seguire</option>
      {[...new Set(Object.values(marks).map(m=>m.label).filter(Boolean))].map(l=><option key={l} value={"tag:"+l}>{l}</option>)}
    </UniformSelect>}
    {!!selection.length && <div className="flex flex-wrap items-center gap-3 border-b bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800">
      <span>{selection.length} {tr("selezionate")}</span>
      <button disabled={busy} onClick={()=>void applyBulk("read")}>{tr("Segna come lette")}</button>
      <button disabled={busy} onClick={()=>void applyBulk("starred")}>{tr("Contrassegna")}</button>
      <button disabled={busy} onClick={()=>void applyBulk("archived")}>{tr("Archivia")}</button>
      <button disabled={busy} onClick={()=>void applyBulk("trashed")}>{tr("Cestino")}</button>
      <button disabled={busy} onClick={()=>setPicked([])}>{tr("Annulla")}</button>
    </div>}
    {(feedback || busy) && <p role="status" className="px-4 py-2 text-xs">{busy ? tr("Aggiornamento…") : feedback}</p>}
    <div className="min-h-0 w-full min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain bg-white">
      {isLoading ? (
        <div className="p-3 space-y-2">
          {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-[88px] rounded-2xl" />)}
        </div>
      ) : isError ? (
        <div className="m-3 space-y-3 rounded-2xl border border-rose-100 bg-rose-50 p-4 text-sm text-rose-700">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">{tr("Errore caricamento email")}</p>
              <p className="mt-0.5 text-rose-600">
                {emailReadErrorMessage(error)}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 rounded-xl border-rose-200 bg-white text-rose-700 hover:bg-rose-100"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            {isFetching && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
            {tr("Riprova")}
          </Button>
        </div>
      ) : isEmpty ? (
        <ListEmptyState filter={filter} />
      ) : (
        // Mobile: lista a righe separate da una linea, come un client di posta,
        // invece di una card con bordo e ombra per ogni email.
        <div className="divide-y divide-slate-100 [&>div:first-child]:px-4 [&>div:first-child]:py-2">
          <div className="flex items-center justify-between px-1 pb-1 text-[11px] text-slate-500 max-sm:hidden">
            <span>
              {totalCount !== null
                ? tr("Conversazioni · {n} di {totalCount}", { n: threads.length, totalCount: String(totalCount ?? "") })
                : tr("Conversazioni · {n}", { n: threads.length })}
            </span>
            {isFetching && !isFetchingNextPage && (
              <span className="inline-flex items-center gap-1 text-blue-600">
                <Loader2 className="h-3 w-3 animate-spin" />
                {tr("Aggiorno")}
              </span>
            )}
          </div>

          {filter.category && (
            <div className="mx-2 mb-2 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-[11px] text-blue-800 max-sm:hidden">
              {tr("Regola automatica")}
            </div>
          )}

          {threads.map((t) => (
            <div key={t.id} className="flex min-w-0 items-center pl-3 hover:bg-slate-50">
              <input type="checkbox" className="shrink-0 accent-blue-600" disabled={busy} aria-label={tr("Seleziona") + " " + cleanMailText(t.last_subject || t.id)}
                checked={picked.includes(t.id)} onChange={()=>{setFeedback("");setPicked(ids=>ids.includes(t.id)?ids.filter(id=>id!==t.id):[...ids,t.id]);}} />
            <div className="min-w-0 flex-1">
            {marks[t.id]&&<div className="flex gap-2 px-3 pt-1 text-[11px] text-amber-800">{marks[t.id].label&&<span className={"truncate rounded px-2 "+tones[marks[t.id].tone??"Blu"]}>{marks[t.id].label}</span>}{reminder(marks[t.id],t.last_received_at,now)}</div>}
            <ThreadRowItem
              thread={t}
              selected={t.id === selectedThreadId}
              onClick={() => onSelectThread(t.id)}
            /></div></div>
          ))}

          {hasNextPage && (
            <div className="px-2 py-3">
              <Button
                type="button"
                variant="outline"
                className="h-10 w-full rounded-xl border-blue-100 bg-white text-sm text-blue-700 hover:bg-blue-50"
                onClick={() => void fetchNextPage()}
                disabled={isFetchingNextPage}
              >
                {isFetchingNextPage ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <ChevronDown className="mr-2 h-4 w-4" />
                )}
                {tr("Carica email precedenti")}
              </Button>
            </div>
          )}
        </div>
      )}
    </div></>
  );
}

function ThreadRowItem({
  thread,
  selected,
  onClick,
}: {
  thread: ThreadRow;
  selected: boolean;
  onClick: () => void;
}) {
  const t = useT();
  const unread = thread.unread_count > 0;
  const senderLabel = thread.last_from_name || thread.last_from_email || t("(sconosciuto)");
  const subject = cleanMailText(thread.last_subject || thread.subject_normalized || t("(senza oggetto)"));
  const preview = cleanMailText(thread.preview || "") || t("Apri per leggere il messaggio");
  const prediction = predictThread(thread);
  const predictiveCategory = thread.ai_category ? null : prediction.category;
  const category = categoryLabel(thread.ai_category ?? predictiveCategory);
  const highPriority = isHighPriority(thread.ai_priority) || prediction.priority === "alta";

  // 2026-05-28: layout allineato al mockup "Demo casella email operativa"
  //   - avatar quadrato 10×10 con colore brand (più visibile sui cantieri)
  //   - badge categoria SEMPRE sulla prima riga accanto al mittente (gerarchia chiara)
  //   - dot blu unread come indicatore primario di "DA LEGGERE"
  //   - paperclip count compatto in coda alla preview
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group relative block w-full min-w-0 border-l-2 px-3 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500",
        selected
          ? "border-blue-600 bg-blue-50"
          : unread
            ? "border-transparent bg-blue-50/40 hover:bg-blue-50"
            : "border-transparent hover:bg-slate-50",
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <div
          className={cn(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white shadow-sm",
            avatarColor(thread.last_from_email),
          )}
        >
          {avatarInitial(thread.last_from_name, thread.last_from_email)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-nowrap items-center gap-1.5 leading-tight">
            <p title={senderLabel} className={cn("min-w-0 truncate text-sm text-slate-950", unread ? "font-bold" : "font-semibold")}>
              {senderLabel}
            </p>
            {thread.message_count > 1 && (
              <span className="rounded-full bg-slate-100 px-1.5 text-[10px] text-slate-500">
                {thread.message_count}
              </span>
            )}
            {thread.has_starred && <Star className="h-3.5 w-3.5 shrink-0 fill-amber-300 text-amber-400" />}
            {unread && (
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-blue-500"
                title={t("Da leggere")}
                aria-label={t("Da leggere")}
              />
            )}
            <MailTime value={thread.last_received_at}/>
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <p className={cn("min-w-0 flex-1 truncate text-xs leading-snug max-md:text-[13px]", unread ? "font-semibold text-slate-800" : "text-slate-600")}>
              {subject}
            </p>
            {category && (
              <Badge
                variant="outline"
                title={thread.ai_category
                  ? t("Categoria salvata sulla email")
                  : t("Categoria predittiva senza AI ({n}%): {motivi}", { n: Math.round(prediction.confidence * 100), motivi: prediction.reasons.join(", ") || t("pattern contenuto") })}
                className={cn(
                  "h-4 min-w-0 max-w-[45%] whitespace-nowrap overflow-hidden rounded-full border-blue-100 bg-blue-50 px-2 text-[10px] font-semibold text-blue-700",
                  highPriority && "border-orange-100 bg-orange-50 text-orange-700",
                )}
              >
                <span className="truncate">{thread.ai_category ? t(category) : <><span className="max-sm:hidden">{t("Regole ·")} </span>{t(category)}</>}</span>
              </Badge>
            )}
            {highPriority && !category && (
              <Badge className="h-4 shrink-0 gap-1 rounded-full border border-orange-100 bg-orange-50 px-2 text-[10px] font-semibold text-orange-700 hover:bg-orange-50">
                <AlertTriangle className="h-2.5 w-2.5" />
                {t("Priorità")}
              </Badge>
            )}
          </div>
          <div className="mt-1 flex items-center gap-2 text-xs text-slate-600">
            <span className="min-w-0 flex-1 truncate">{preview}</span>
            {thread.has_attachments && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-1.5 py-0.5">
                <Paperclip aria-label={t("Con allegati")} className="h-3 w-3" />
              </span>
            )}
            {!thread.ai_priority && prediction.priority === "media" && prediction.targets.length > 0 && (
              <Badge
                variant="outline"
                title={prediction.targets.map((target) => `${target.label} ${Math.round(target.confidence * 100)}%`).join(" · ")}
                className="h-4 rounded-full border-emerald-100 bg-emerald-50 px-1.5 text-[9px] font-semibold text-emerald-700"
              >
                {t("Riconcilia")}
              </Badge>
            )}
          </div>
        </div>
      </div>
    </button>
  );
}

function ListEmptyState({ filter }: { filter: EmailFilter }) {
  const t = useT();
  const isInbox = filter.folder.type === "system" && filter.folder.key === "inbox";
  const isStarred = filter.folder.type === "system" && filter.folder.key === "starred";
  const isSent = filter.folder.type === "system" && filter.folder.key === "sent";
  const isDrafts = filter.folder.type === "system" && filter.folder.key === "drafts";
  const isSpam = filter.folder.type === "system" && filter.folder.key === "spam";
  const isTrash = filter.folder.type === "system" && filter.folder.key === "trash";

  let icon: React.ComponentType<{ className?: string }> = Inbox;
  let title = "Nessun thread";
  let desc = "";

  if (filter.priorityOnly) {
    icon = Flame;
    title = "Nessuna email prioritaria";
    desc = "Non ci sono thread ad alta priorità in questa vista. Disattiva il filtro rapido «Prioritarie» per vedere tutte le email.";
  } else if (filter.unreadOnly) {
    icon = MailOpen;
    title = "Tutto letto";
    desc = "Non ci sono email da leggere in questa vista. Disattiva il filtro rapido «Non lette» per rivedere tutte le email.";
  } else if (filter.category) {
    icon = filter.category === "priority" ? AlertTriangle : Inbox;
    title = "Nessuna email in questa vista";
    desc = "Prova a cambiare categoria, account o ricerca. Le email vengono riconciliate prima con regole predittive e poi, se disponibile, con AI.";
  } else if (isInbox) {
    icon = Inbox;
    title = "Inbox vuota";
    desc = "Nessun messaggio in attesa. Le nuove email arrivano qui da sole, ogni 10 minuti.";
  } else if (isStarred) {
    icon = Star;
    title = "Nessun thread importante";
    desc = "Aggiungi una stella ai messaggi importanti per ritrovarli qui rapidamente.";
  } else if (isSent) {
    icon = Send;
    title = "Nessun inviato";
    desc = "Le email inviate dal client compariranno qui automaticamente.";
  } else if (isDrafts) {
    icon = FileEdit;
    title = "Nessuna bozza";
    desc = "Le bozze auto-salvate sono protette nell'outbox personale.";
  } else if (isSpam) {
    icon = ShieldAlert;
    title = "Nessun spam";
    desc = "Qui trovi la posta indesiderata.";
  } else if (isTrash) {
    icon = Trash2;
    title = "Cestino vuoto";
  }

  const Icon = icon;
  return (
    <div className="p-8 text-center">
      <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-blue-100 bg-blue-50">
        <Icon className="h-6 w-6 text-blue-600" />
      </div>
      <p className="text-sm font-semibold text-slate-900">{t(title)}</p>
      {desc && <p className="mx-auto mt-1 max-w-[280px] text-xs text-slate-500">{t(desc)}</p>}
    </div>
  );
}
