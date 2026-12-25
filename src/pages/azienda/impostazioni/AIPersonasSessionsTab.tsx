/**
 * Assistente AI → scheda «Conversazioni precedenti»: le chat di chi guarda, con ogni assistente (Silvio compreso).
 *
 * L'elenco arriva a pagine di 50 dal database, con ricerca e filtri fatti lì; i totali vengono da
 * `ai_persona_sessions_stats`. Aprendo una conversazione si può continuarla, scaricarla, archiviarla o salvare una frase
 * tra i ricordi dell'assistente.
 *
 * 22/12/2026: tolti i voti inventati («salute», «QA 65%», «copertura») e i filtri che lavoravano solo sulla prima pagina;
 * le chat con Silvio non comparivano e un errore di lettura diceva «nessuna sessione».
 */
import { createElement, useMemo, useState, useEffect, useRef, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { correzioni, esitiMemoria, preferenzaRipetuta } from "../../../../supabase/functions/_shared/memorySelection";
import { useAuth } from "@/contexts/AuthContext";
import { useDebounce } from "@/hooks/useDebounce";
import { isDemoCompanyId } from "@/lib/constants/demoCompany";
import {
  DEMO_AI_PERSONAS,
  DEMO_MEMORIES,
  isOrchestratorPersonaKey,
  resolveDemoPersonaKey,
} from "@/components/ai/brainGraphDemoMemories";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { MessaggioPerUtente, motivoDelRifiuto } from "@/lib/impostazioni/erroriPerUtente";
import { TIPI_RICORDO, type TipoRicordo } from "@/lib/ai/tipiRicordo";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from "@/components/ui/sheet";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getPersonaIcon, getPersonaColorRing } from "@/lib/personaVisuals";
import { Archive, ArchiveRestore, Brain, Download, ExternalLink, Loader2, Search, UserIcon } from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

// ─── Constants & helpers ─────────────────────────────────────────────────────

const PAGE_SIZE = 50;

const PERIOD_OPTIONS = [
  { key: "7d",  label: "Ultimi 7 giorni",  days: 7 },
  { key: "30d", label: "Ultimi 30 giorni", days: 30 },
  { key: "90d", label: "Ultimi 90 giorni", days: 90 },
  { key: "all", label: "Tutte",            days: null as number | null },
] as const;

type PeriodKey = (typeof PERIOD_OPTIONS)[number]["key"];

function periodToDays(p: PeriodKey): number | null {
  return PERIOD_OPTIONS.find((o) => o.key === p)?.days ?? null;
}

function periodToCutoffIso(p: PeriodKey): string | null {
  const days = periodToDays(p);
  if (days == null) return null;
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString();
}

function fmtRelative(iso: string, t: (testo: string, valori?: Record<string, string | number>) => string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60_000);
  if (min < 1) return t("ora");
  if (min < 60) return t("{n} min fa", { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return t("{n}h fa", { n: h });
  const d = Math.floor(h / 24);
  if (d < 7) return t("{n}g fa", { n: d });
  return new Date(iso).toLocaleDateString(intlCampo(), { day: "2-digit", month: "short" });
}

function fmtEur(n: number | null | undefined, decimals = 4): string {
  if (n == null) return "—";
  return `€ ${Number(n).toLocaleString(intlCampo(), { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

function isDemoSession(session: SessionRow | null | undefined) {
  return !!session?.isDemoPreview || session?.id.startsWith("demo-session-");
}

function buildDemoSessionTitle(persona: PersonaLite, memoryCount: number) {
  const topic = persona.category === "finance"
    ? "cassa, margini e scadenze"
    : persona.category === "operations"
      ? "cantieri, squadre e rischi"
      : persona.category === "sales"
        ? "pipeline, lead e preventivi"
        : persona.category === "compliance"
          ? "controlli, contratti e sicurezza"
          : "decisioni operative";
  return `${persona.display_name} · ${topic} (${memoryCount} spunti)`;
}

function scaricaTesto(session: SessionRow, messages: MessageRow[], assistente: string, t: ReturnType<typeof useT>): void {
  const quando = (iso: string) => new Date(iso).toLocaleString(intlCampo(), { dateStyle: "short", timeStyle: "short" });
  const lines: string[] = [];
  lines.push(session.title);
  lines.push("");
  lines.push(`${t("Assistente")}: ${assistente}`);
  lines.push(quando(session.created_at));
  lines.push("");
  lines.push("---");
  lines.push("");
  for (const m of messages) {
    if (m.role === "system" || m.role === "tool") continue;
    const who = m.role === "user" ? t("Tu") : assistente;
    lines.push(`${who}, ${quando(m.created_at)}`);
    lines.push("");
    lines.push(m.content);
    lines.push("");
  }
  const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const safeTitle = session.title.replace(/[^a-z0-9-_]+/gi, "_").slice(0, 60);
  a.download = `chat-${safeTitle}-${session.id.slice(0, 8)}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ─── Types ───────────────────────────────────────────────────────────────────

interface SessionRow {
  id: string;
  persona_key: string;
  title: string;
  message_count: number;
  total_cost_billed_eur: number;
  last_message_at: string;
  archived: boolean;
  created_at: string;
  isDemoPreview?: boolean;
}

interface MessageRow {
  richiamati?: string | null;
  giudizio?: string | null;
  id: string;
  role: "user" | "assistant" | "tool" | "system";
  content: string;
  cost_billed_eur: number | null;
  created_at: string;
  isDemoPreview?: boolean;
}

interface PersonaLite {
  persona_key: string;
  display_name: string;
  category: string | null;
  color: string | null;
  icon: string | null;
}

interface StatsRow {
  sessions_count: number;
  messages_count: number;
  total_cost_eur: number;
}

type MemoryType = TipoRicordo;
// ─── Component ───────────────────────────────────────────────────────────────

export default function AIPersonasSessionsTab() {
  const t = useT();
  const qc = useQueryClient();
  const { effectiveCompany, user, role } = useAuth();
  const puoCondividere = role === "company_admin" || role === "super_admin";
  const [searchParams, setSearchParams] = useSearchParams();

  // ── Filter state ──────────────────────────────────────────────────────────
  const [avvio] = useState(Date.now);
  const [filterPersona, setFilterPersona] = useState<string>(() => searchParams.get("persona") || "all");
  const [filterPeriod, setFilterPeriod] = useState<PeriodKey>("30d");
  const [showArchived, setShowArchived] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const debouncedSearch = useDebounce(searchInput.trim(), 300);

  // ── Selection state (bulk archive) ────────────────────────────────────────
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // ── Drawer state ──────────────────────────────────────────────────────────
  const [openSessionId, setOpenSessionId] = useState<string | null>(null);

  // ── Promote state (memoria) ───────────────────────────────────────────────
  const [promoteState, setPromoteState] = useState<{
    condividi?: boolean;
    sessionId: string;
    personaKey: string;
    memoryType: MemoryType;
    content: string;
  } | null>(null);

  // ── Selection-to-promote (highlight passage) ──────────────────────────────
  // Floating button mostrato quando l'utente seleziona del testo dentro un
  // bubble assistant nel drawer.
  const [selectionPopover, setSelectionPopover] = useState<{
    x: number;
    y: number;
    text: string;
    messageId: string;
  } | null>(null);

  // ── Personas catalog ──────────────────────────────────────────────────────
  const isDemoCompany = isDemoCompanyId(effectiveCompany?.id);
  const { data: personas = [], isSuccess: catalogoLetto, isError: catalogoNonLetto, refetch: rileggiCatalogo } = useQuery({
    queryKey: ["sessions-personas-catalog"],
    queryFn: async (): Promise<PersonaLite[]> => {
      const { data, error } = await supabase
        .from("ai_personas_public")
        .select("persona_key, display_name, category, color, icon");
      if (error) throw error;
      return ((data ?? []) as unknown as PersonaLite[])
        .filter((persona) => persona.persona_key === "silvio" || !isOrchestratorPersonaKey(persona.persona_key));
    },
    staleTime: 5 * 60 * 1000,
  });

  const personasForSessions = useMemo<PersonaLite[]>(
    // Gli assistenti d'esempio solo nell'azienda demo: altrove facevano sparire Silvio mentre l'elenco si caricava.
    () => personas.length > 0 || !isDemoCompany
      ? personas
      : DEMO_AI_PERSONAS.filter((persona) => !isOrchestratorPersonaKey(persona.persona_key)),
    [personas, isDemoCompany],
  );

  const knownPersonaKeys = useMemo(
    () => new Set(personasForSessions.map((persona) => persona.persona_key)),
    [personasForSessions],
  );

  const personaByKey = useMemo(() => {
    const m = new Map<string, PersonaLite>();
    for (const p of personasForSessions) m.set(p.persona_key, p);
    return m;
  }, [personasForSessions]);
  const nomeAssistente = useCallback(
    (chiave: string) => personaByKey.get(chiave)?.display_name ?? (catalogoLetto ? t("Assistente non più attivo") : t("Assistente")),
    [personaByKey, catalogoLetto, t],
  );

  // Totali del periodo, contati nel database. Se non arrivano, la riga dei totali non si mostra.
  const { data: stats } = useQuery({
    queryKey: ["ai-persona-sessions-stats", user?.id, effectiveCompany?.id, filterPersona, filterPeriod, showArchived],
    enabled: !!user?.id && !!effectiveCompany?.id,
    retry: false,
    staleTime: 30_000,
    queryFn: async (): Promise<StatsRow> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rpcResult = await (supabase as any).rpc("ai_persona_sessions_stats", {
        p_company_id: effectiveCompany?.id,
        p_persona_key: filterPersona === "all" ? null : filterPersona,
        p_period_days: periodToDays(filterPeriod),
        p_include_archived: showArchived,
      });

      if (rpcResult.error) throw rpcResult.error;
      const row = Array.isArray(rpcResult.data) ? rpcResult.data[0] : rpcResult.data;
      return {
        sessions_count: Number(row?.sessions_count ?? 0),
        messages_count: Number(row?.messages_count ?? 0),
        total_cost_eur: Number(row?.total_cost_eur ?? 0),
      };
    },
  });

  // ── Paginated sessions (infinite scroll) ──────────────────────────────────
  const sessionsQ = useInfiniteQuery({
    queryKey: ["ai-persona-sessions-paginated", user?.id, effectiveCompany?.id, filterPersona, filterPeriod, showArchived, debouncedSearch],
    enabled: !!user?.id && !!effectiveCompany?.id,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const from = (pageParam as number) * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;

      let q = supabase
        .from("ai_persona_sessions")
        .select("id, persona_key, title, message_count, total_cost_billed_eur, last_message_at, archived, created_at")
        // Solo QUESTA azienda (il super admin le vedeva tutte).
        .eq("company_id" as never, effectiveCompany?.id as never)
        .eq("user_id" as never, user?.id as never)
        .order("last_message_at", { ascending: false })
        .range(from, to);

      if (filterPersona !== "all") q = q.eq("persona_key", filterPersona);
      if (!showArchived) q = q.eq("archived", false);

      const cutoff = periodToCutoffIso(filterPeriod);
      if (cutoff) q = q.gte("last_message_at", cutoff);

      if (debouncedSearch) q = q.ilike("title", `%${debouncedSearch}%`);

      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as unknown as SessionRow[];
    },
    getNextPageParam: (lastPage, allPages) => {
      // Se l'ultima pagina è < PAGE_SIZE, abbiamo finito
      if (lastPage.length < PAGE_SIZE) return undefined;
      return allPages.length; // next page index
    },
  });

  const allSessions = useMemo<SessionRow[]>(() => sessionsQ.data?.pages.flat() ?? [], [sessionsQ.data]);


  const demoPreviewSessions = useMemo<SessionRow[]>(() => {
    if (!isDemoCompany || allSessions.length > 0 || personasForSessions.length === 0) return [];

    const memoriesByPersona = new Map<string, typeof DEMO_MEMORIES>();
    for (const memory of DEMO_MEMORIES) {
      const targetKey = resolveDemoPersonaKey(memory.persona_key, knownPersonaKeys);
      if (!targetKey) continue;
      const list = memoriesByPersona.get(targetKey);
      if (list) list.push(memory);
      else memoriesByPersona.set(targetKey, [memory]);
    }

    const cutoff = periodToCutoffIso(filterPeriod);
    const searchNeedle = debouncedSearch.toLowerCase();

    return personasForSessions
      .map((persona, index) => {
        const personaMemories = memoriesByPersona.get(persona.persona_key) ?? [];
        const createdAt = new Date(avvio - (index + 1) * 23 * 60 * 60 * 1000).toISOString();
        const session: SessionRow = {
          id: `demo-session-${persona.persona_key}`,
          persona_key: persona.persona_key,
          title: buildDemoSessionTitle(persona, personaMemories.length),
          message_count: 4 + Math.min(6, Math.max(1, Math.ceil(personaMemories.length / 4))),
          total_cost_billed_eur: 0.006 + index * 0.0017,
          last_message_at: createdAt,
          archived: false,
          created_at: createdAt,
          isDemoPreview: true,
        };
        return session;
      })
      .filter((session) => {
        if (filterPersona !== "all" && session.persona_key !== filterPersona) return false;
        if (cutoff && new Date(session.last_message_at).getTime() < new Date(cutoff).getTime()) return false;
        if (showArchived && session.archived) return true;
        if (!showArchived && session.archived) return false;
        if (!searchNeedle) return true;
        const personaName = personaByKey.get(session.persona_key)?.display_name.toLowerCase() ?? "";
        return session.title.toLowerCase().includes(searchNeedle)
          || personaName.includes(searchNeedle)
          || session.persona_key.toLowerCase().includes(searchNeedle);
      });
  }, [
    allSessions.length,
    avvio,
    debouncedSearch,
    filterPeriod,
    filterPersona,
    isDemoCompany,
    knownPersonaKeys,
    personaByKey,
    personasForSessions,
    showArchived,
  ]);

  const sessionsForView = allSessions.length > 0 ? allSessions : demoPreviewSessions;

  // ── Infinite scroll trigger via IntersectionObserver ──────────────────────
  // PERF: dipendiamo SOLO dai campi necessari (hasNextPage, isFetchingNextPage,
  // fetchNextPage). Se mettessimo l'intero `sessionsQ` come dep, l'observer
  // verrebbe ricreato ad ogni render (l'oggetto query cambia identita), con
  // overhead e potenziali race. fetchNextPage e' stabile per design react-query.
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage, isFetchNextPageError } = sessionsQ;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) {
          void fetchNextPage();
        }
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  // ── Reset selezione quando filtri cambiano ────────────────────────────────
  const contesto = JSON.stringify([filterPersona, filterPeriod, showArchived, debouncedSearch]);
  const [ultimoContesto, cambiaContesto] = useState(contesto);
  if (ultimoContesto !== contesto) {
    cambiaContesto(contesto);
    setSelectedIds(new Set());
  }

  // ── Open session messages (lazy on drawer open) ───────────────────────────
  // PERF: i messaggi sono IMMUTABILI dopo creazione -> staleTime Infinity.
  // Riaprire il drawer non rifa fetch. Memoria sotto controllo perche gcTime
  // default (5min) ripulisce le sessioni non aperte da tempo.
  const { data: openMessages = [], isLoading: messagesLoading, isError: messaggiNonLetti, refetch: rileggiMessaggi } = useQuery({
    queryKey: ["ai-persona-session-messages", effectiveCompany?.id, user?.id, openSessionId],
    enabled: !!openSessionId && !openSessionId.startsWith("demo-session-"),
    staleTime: 30000,
    queryFn: async (): Promise<MessageRow[]> => {
      const { data, error } = await supabase
        .from("ai_persona_messages" as never)
        .select("id, role, content, cost_billed_eur, created_at, richiamati:metadata->>persona_memory_count, giudizio:metadata->>memory_helpful")
        .eq("session_id", openSessionId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as MessageRow[];
    },
  });

  const openSession = useMemo(
    () => sessionsForView.find((s) => s.id === openSessionId) ?? null,
    [sessionsForView, openSessionId],
  );

  const demoOpenMessages = useMemo<MessageRow[]>(() => {
    if (!openSession || !isDemoSession(openSession)) return [];
    const persona = personaByKey.get(openSession.persona_key);
    const personaMemories = DEMO_MEMORIES
      .filter((memory) => resolveDemoPersonaKey(memory.persona_key, knownPersonaKeys) === openSession.persona_key)
      .slice(0, 4);
    const started = new Date(openSession.created_at).getTime();
    const mainInsight = personaMemories[0]?.content ?? "Questa persona ha memoria operativa collegata al cervello AI.";
    const secondInsight = personaMemories[1]?.content ?? "La conversazione puo' diventare una memoria persistente con un click.";
    return [
      {
        id: `${openSession.id}-user-1`,
        role: "user",
        content: `Fammi un briefing rapido per ${persona?.display_name ?? openSession.persona_key}: cosa devo sapere oggi?`,
        cost_billed_eur: null,
        created_at: new Date(started + 60_000).toISOString(),
        isDemoPreview: true,
      },
      {
        id: `${openSession.id}-assistant-1`,
        role: "assistant",
        content: `${mainInsight}\n\nAzione consigliata: trasformare questo punto in memoria se e' ancora valido, cosi' Silvio e le altre personas lo useranno nei prossimi prompt.`,
        cost_billed_eur: 0.0021,
        created_at: new Date(started + 140_000).toISOString(),
        isDemoPreview: true,
      },
      {
        id: `${openSession.id}-user-2`,
        role: "user",
        content: "Collegalo anche al contesto aziendale e dimmi che rischio devo controllare.",
        cost_billed_eur: null,
        created_at: new Date(started + 220_000).toISOString(),
        isDemoPreview: true,
      },
      {
        id: `${openSession.id}-assistant-2`,
        role: "assistant",
        content: `${secondInsight}\n\nControllo QA: questa sessione ha abbastanza contesto per generare memoria, insight nel Cervello e follow-up nella Chat.`,
        cost_billed_eur: 0.0026,
        created_at: new Date(started + 330_000).toISOString(),
        isDemoPreview: true,
      },
    ];
  }, [knownPersonaKeys, openSession, personaByKey]);

  const messagesForOpenSession = isDemoSession(openSession) ? demoOpenMessages : openMessages;
  const regole = useMemo(()=>[...correzioni(messagesForOpenSession).values()], [messagesForOpenSession]);
  const esiti = useMemo(()=>esitiMemoria(messagesForOpenSession), [messagesForOpenSession]);
  const suggerimento = regole.at(-1) ?? preferenzaRipetuta(messagesForOpenSession);
  const [ignorata, ignora] = useState<string | null>(null);
  const messagesAreLoading = isDemoSession(openSession) ? false : messagesLoading;

  // ── Mutations ─────────────────────────────────────────────────────────────

  const aggiornaArchivio = async (ids: string[], archived: boolean) => {
    if (!user?.id || !effectiveCompany?.id || !ids.length) throw new MessaggioPerUtente(t("Questa conversazione non è disponibile."));
    const { data, error } = await supabase.from("ai_persona_sessions")
      .update({ archived, updated_at: new Date().toISOString() })
      .eq("company_id", effectiveCompany.id)
      .eq("user_id", user.id)
      .in("id", ids)
      .select("id");
    if (error) throw error;
    if (!data?.length) throw new MessaggioPerUtente(t("Nessuna conversazione è stata aggiornata."));
    return data.length;
  };

  const archiveMut = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) => aggiornaArchivio([id], archived),
    onSuccess: (_d, vars) => {
      toast.success(vars.archived ? t("Conversazione archiviata") : t("Conversazione riattivata"));
      void qc.invalidateQueries({ queryKey: ["ai-persona-sessions-paginated"] });
      void qc.invalidateQueries({ queryKey: ["ai-persona-sessions-stats"] });
      void qc.invalidateQueries({ queryKey: ["my_persona_sessions"] });
    },
    onError: (e) => toast.error(t("Conversazione non aggiornata"), { description: motivoDelRifiuto(e, t("Riprova tra poco.")) }),
  });

  const bulkArchiveMut = useMutation({
    mutationFn: ({ ids, archived }: { ids: string[]; archived: boolean }) => aggiornaArchivio(ids, archived),
    onSuccess: (count, vars) => {
      toast.success(
        vars.archived
          ? t("Conversazioni archiviate: {n}", { n: count })
          : t("Conversazioni riattivate: {n}", { n: count }),
      );
      setSelectedIds(new Set());
      void qc.invalidateQueries({ queryKey: ["ai-persona-sessions-paginated"] });
      void qc.invalidateQueries({ queryKey: ["ai-persona-sessions-stats"] });
      void qc.invalidateQueries({ queryKey: ["my_persona_sessions"] });
    },
    onError: (e) => toast.error(t("Conversazioni non aggiornate"), { description: motivoDelRifiuto(e, t("Riprova tra poco.")) }),
  });

  const promoteMut = useMutation({
    mutationFn: async (input: {
      condividi?: boolean;
      personaKey: string;
      memoryType: MemoryType;
      content: string;
      sessionId: string;
    }) => {
      if (!effectiveCompany?.id) throw new Error("no_company");
      if (!user?.id || !openSession || openSession.id !== input.sessionId || isDemoSession(openSession) ||
        (input.condividi && !puoCondividere)) throw new MessaggioPerUtente(t("Questa conversazione non è disponibile."));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("record_persona_memory", {
        p_company_id: effectiveCompany.id,
        p_user_id: input.condividi ? null : user.id,
        p_persona_key: input.personaKey,
        p_memory_type: input.memoryType,
        p_content: input.content.trim(),
        p_source: `session:${input.sessionId}`,
        p_confidence: 0.9,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: () => {
      toast.success(t("Ricordo salvato"), {
        description: t("L’assistente potrà richiamarlo quando pertinente."),
      });
      if (openSession) ignora(openSession.id);
      setPromoteState(null);
      setSelectionPopover(null);
      void qc.invalidateQueries({ queryKey: ["ai-persona-memory"] });
    },
    onError: (e) => toast.error(t("Non sono riuscito a salvare il ricordo"), { description: motivoDelRifiuto(e, t("Riprova tra poco.")) }),
  });

  // ── Handlers ──────────────────────────────────────────────────────────────

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const selectAllVisible = useCallback(() => {
    setSelectedIds(new Set(sessionsForView.filter((s) => !isDemoSession(s)).map((s) => s.id)));
  }, [sessionsForView]);

  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  const handleResume = useCallback((s: SessionRow) => {
    // Auto-resume completo: la chat tab leggerà ?sessionId per attivare la sessione.
    // setSearchParams (router-native) e non pushState+popstate sintetico:
    // l'hack non aggiornava lo stato interno del router.
    setSearchParams((prev) => {
      const sp = new URLSearchParams(prev);
      sp.set("tab", "chat");
      sp.set("persona", s.persona_key);
      if (isDemoSession(s)) sp.delete("sessionId");
      else sp.set("sessionId", s.id);
      return sp;
    });
    if (isDemoSession(s)) {
      toast.info(t("Questo è un esempio"), { description: t("Apro una chat vera con lo stesso assistente.") });
    }
    setOpenSessionId(null);
  }, [setSearchParams, t]);

  const handleExport = useCallback((s: SessionRow) => {
    const messages = isDemoSession(s) ? demoOpenMessages : openMessages;
    if (messages.length === 0) {
      toast.info(t("Non ci sono messaggi da scaricare."));
      return;
    }
    scaricaTesto(s, messages, nomeAssistente(s.persona_key), t);
  }, [demoOpenMessages, openMessages, nomeAssistente, t]);

  const handlePromoteFull = useCallback((msg: MessageRow, session: SessionRow) => {
    setPromoteState({
      sessionId: session.id,
      personaKey: session.persona_key,
      memoryType: "fact",
      content: msg.content.slice(0, 500),
    });
  }, []);

  const handlePromoteSelection = useCallback(() => {
    if (!selectionPopover || !openSession) return;
    setPromoteState({
      sessionId: openSession.id,
      personaKey: openSession.persona_key,
      memoryType: "fact",
      content: selectionPopover.text,
    });
    setSelectionPopover(null);
  }, [selectionPopover, openSession]);

  // ── Selezione testo → "Promuovi selezione" popover ────────────────────────
  // PERF: usiamo 'mouseup' (1 fire per drag completo) anziche 'selectionchange'
  // (decine di fire al secondo durante un drag). Per selezione via tastiera
  // (Shift+Arrow) aggiungiamo 'keyup'. Early bail-out: se non c'e selezione o
  // < 12 char, niente DOM walk costoso (getBoundingClientRect + parentNode loop).
  useEffect(() => {
    if (!openSessionId || openSessionId.startsWith("demo-session-")) return;
    const handler = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        // niente selezione: clear solo se serve (evita re-render inutili)
        setSelectionPopover((prev) => (prev === null ? prev : null));
        return;
      }
      const text = sel.toString().trim();
      if (text.length < 12) {
        setSelectionPopover((prev) => (prev === null ? prev : null));
        return;
      }
      // DOM walk (max ~10 livelli, costo trascurabile a questo punto)
      const findBubble = (n: Node | null | undefined): HTMLElement | null => {
        let cur: Node | null = n ?? null;
        while (cur) {
          if (cur instanceof HTMLElement && cur.dataset.bubbleRole === "assistant") {
            return cur;
          }
          cur = cur.parentNode;
        }
        return null;
      };
      const bubble = findBubble(sel.anchorNode) ?? findBubble(sel.focusNode);
      if (!bubble) {
        setSelectionPopover((prev) => (prev === null ? prev : null));
        return;
      }
      const messageId = bubble.dataset.messageId;
      if (!messageId) return;
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      setSelectionPopover({
        x: rect.left + rect.width / 2,
        y: rect.top,
        text,
        messageId,
      });
    };
    document.addEventListener("mouseup", handler);
    document.addEventListener("keyup", handler);
    return () => {
      setSelectionPopover(null);
      document.removeEventListener("mouseup", handler);
      document.removeEventListener("keyup", handler);
    };
  }, [openSessionId]);

  const filtriAccesi = filterPersona !== "all" || filterPeriod !== "30d" || showArchived || !!debouncedSearch;
  const mostraTutte = filterPersona === "all" && filterPeriod === "all" && showArchived && !debouncedSearch;
  const scelte = sessionsForView.filter((s) => selectedIds.has(s.id));
  const daArchiviare = scelte.filter((s) => !s.archived).map((s) => s.id);
  const daRiattivare = scelte.filter((s) => s.archived).map((s) => s.id);
  // I totali contano tutto il periodo, non le righe caricate. Con una ricerca non valgono: riguardano tutte le chat.
  const riepilogo = stats && stats.sessions_count > 0 && !debouncedSearch
    ? [
        stats.sessions_count === 1 ? t("1 conversazione") : t("{n} conversazioni", { n: stats.sessions_count }),
        stats.messages_count === 1 ? t("1 messaggio") : t("{n} messaggi", { n: stats.messages_count }),
        t("{costo} dal credito AI", { costo: fmtEur(stats.total_cost_eur, 2) }),
      ].join(" · ")
    : null;

  // ─── RENDER ──────────────────────────────────────────────────────────────

  return (
    <div className="space-y-4">
      <SezioneImpostazione
        id="conversazioni"
        titolo={t("Conversazioni precedenti")}
        descrizione={riepilogo ?? t("Riaprile, continuale o salva una frase tra i ricordi dell'assistente.")}
      >
        <div className="grid grid-cols-2 gap-2 px-4 py-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,2fr)_auto]">
          <Select value={filterPersona} onValueChange={setFilterPersona}>
            <SelectTrigger className="h-9 text-sm max-md:h-11" aria-label={t("Assistente")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("Tutti gli assistenti")}</SelectItem>
              {personasForSessions.map((p) => (
                <SelectItem key={p.persona_key} value={p.persona_key}>{p.display_name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filterPeriod} onValueChange={(v) => setFilterPeriod(v as PeriodKey)}>
            <SelectTrigger className="h-9 text-sm max-md:h-11" aria-label={t("Periodo")}><SelectValue /></SelectTrigger>
            <SelectContent>
              {PERIOD_OPTIONS.map((p) => (
                <SelectItem key={p.key} value={p.key}>{t(p.label)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="relative max-lg:col-span-2">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              placeholder={t("Cerca per titolo…")}
              aria-label={t("Cerca per titolo…")}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-9 pl-8 text-sm max-md:h-11"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm max-lg:col-span-2 max-md:min-h-11">
            <Checkbox checked={showArchived} onCheckedChange={(v) => setShowArchived(v === true)} />
            {t("Mostra archiviate")}
          </label>
        </div>

        {scelte.length > 0 && (
          <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 bg-muted px-4 py-2 text-sm">
            <span className="mr-auto font-medium">
              {scelte.length === 1 ? t("1 selezionata") : t("{n} selezionate", { n: scelte.length })}
            </span>
            <Button size="sm" variant="ghost" onClick={selectAllVisible} className="h-8 max-md:h-11">{t("Seleziona quelle in elenco")}</Button>
            <Button size="sm" variant="ghost" onClick={clearSelection} className="h-8 max-md:h-11">{t("Annulla")}</Button>
            {daArchiviare.length > 0 && (
              <Button size="sm" variant="outline" disabled={bulkArchiveMut.isPending} className="h-8 gap-1.5 max-md:h-11"
                onClick={() => bulkArchiveMut.mutate({ ids: daArchiviare, archived: true })}>
                <Archive className="h-4 w-4" /> {t("Archivia")}
              </Button>
            )}
            {daRiattivare.length > 0 && (
              <Button size="sm" variant="outline" disabled={bulkArchiveMut.isPending} className="h-8 gap-1.5 max-md:h-11"
                onClick={() => bulkArchiveMut.mutate({ ids: daRiattivare, archived: false })}>
                <ArchiveRestore className="h-4 w-4" /> {t("Riattiva")}
              </Button>
            )}
          </div>
        )}

        {catalogoNonLetto && personas.length === 0 && !sessionsQ.isError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 bg-orange-50 px-4 py-3 text-sm text-orange-900">
            <span>{t("Non riesco a leggere i nomi degli assistenti.")}</span>
            <Button size="sm" variant="outline" className="max-md:h-11" onClick={() => void rileggiCatalogo()}>{t("Riprova")}</Button>
          </div>
        )}
        {sessionsQ.isError && allSessions.length === 0 && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 bg-orange-50 px-4 py-3 text-sm text-orange-900">
            <span>{t("Non riesco a leggere le conversazioni in questo momento.")}</span>
            <Button size="sm" variant="outline" className="max-md:h-11" onClick={() => void sessionsQ.refetch()}>{t("Riprova")}</Button>
          </div>
        )}

        {sessionsQ.isLoading ? (
          <div className="space-y-2 px-4 py-3">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : sessionsForView.length === 0 ? (!sessionsQ.isError && (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">
            <p>{mostraTutte ? t("Ancora nessuna conversazione.") : filtriAccesi ? t("Nessuna conversazione con questi filtri.") : t("Nessuna conversazione negli ultimi 30 giorni.")}</p>
            {!mostraTutte && <Button size="sm" variant="link" className="max-md:h-11" onClick={() => {
              setFilterPersona("all"); setFilterPeriod("all"); setShowArchived(true); setSearchInput("");
            }}>{t("Mostrale tutte")}</Button>}
          </div>
        )) : (
          sessionsForView.map((s) => (
            <RigaConversazione
              key={s.id}
              session={s}
              persona={personaByKey.get(s.persona_key) ?? null}
              nome={nomeAssistente(s.persona_key)}
              selected={selectedIds.has(s.id)}
              onToggleSelect={() => toggleSelect(s.id)}
              onOpen={() => setOpenSessionId(s.id)}
              onResume={() => handleResume(s)}
              onArchive={() => archiveMut.mutate({ id: s.id, archived: !s.archived })}
              archivePending={archiveMut.isPending}
            />
          ))
        )}
        {isFetchNextPageError && !isFetchingNextPage && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 bg-orange-50 px-4 py-3 text-sm text-orange-900">
            <span>{t("Non riesco a leggere le conversazioni in questo momento.")}</span>
            <Button size="sm" variant="outline" className="max-md:h-11" onClick={() => void fetchNextPage()}>{t("Riprova")}</Button>
          </div>
        )}
        {sessionsQ.isFetchingNextPage && (
          <p className="flex items-center justify-center gap-2 px-4 py-3 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t("Carico altre conversazioni…")}
          </p>
        )}
      </SezioneImpostazione>
      <div ref={sentinelRef} className="h-1" />

      {/* Drawer dettaglio sessione */}
      <Sheet open={!!openSessionId} onOpenChange={(v) => !v && setOpenSessionId(null)}>
        <SheetContent side="right" className="w-full sm:max-w-2xl p-0 flex flex-col">
          <SheetHeader className="p-4 border-b">
            <SheetTitle className="text-base flex items-center gap-2">
              {openSession?.title ?? t("Conversazione")}
            </SheetTitle>
            <SheetDescription className="text-xs">
              {openSession ? (
                <>
                  {nomeAssistente(openSession.persona_key)} ·{" "}
                  {t("{n} messaggi · {costo} · iniziata {quando}", { n: openSession.message_count, costo: fmtEur(openSession.total_cost_billed_eur, 2), quando: fmtRelative(openSession.created_at, t) })}
                </>
              ) : t("Caricamento…")}
            </SheetDescription>
          </SheetHeader>

          <div className="px-4 py-2 border-b flex flex-wrap items-center gap-2 max-md:[&_button]:h-11">
            <Button
              size="sm"
              variant="outline"
              onClick={() => openSession && handleResume(openSession)}
              className="gap-2"
              disabled={!openSession}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {t("Continua")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => openSession && handleExport(openSession)}
              className="gap-2"
              disabled={!openSession || messagesForOpenSession.length === 0}
            >
              <Download className="h-3.5 w-3.5" />
              {t("Scarica")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => openSession && archiveMut.mutate({ id: openSession.id, archived: !openSession.archived }, {
                // Archiviata esce dall'elenco: il pannello restava aperto e vuoto.
                onSuccess: () => { if (!openSession.archived && !showArchived) setOpenSessionId(null); },
              })}
              className="gap-2 ml-auto"
              disabled={!openSession || archiveMut.isPending || isDemoSession(openSession)}
            >
              {openSession?.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
              {openSession?.archived ? t("Riattiva") : t("Archivia")}
            </Button>
          </div>

          {openSession && !isDemoSession(openSession) && esiti.risposte>0 &&
            <div className="border-b p-3 text-sm">
              <strong>{t("Risposte con ricordi")} · {esiti.risposte}</strong>
              <p>{t("Utili")} · {esiti.utili} — {t("Non utili")} · {esiti.inutili}</p>
              <p className="text-muted-foreground">{t("Valutazioni esplicite sulle risposte con ricordi caricati.")}</p>
            </div>}
          {openSession && !isDemoSession(openSession) && ignorata !== openSession.id && suggerimento &&
            <div className="border-b bg-muted/40 p-3 text-sm">
              <strong>{regole.length?t("Preferenza detta in questa conversazione"):t("Preferenza ripetuta nella conversazione")}</strong>
              <p>{suggerimento}</p>
              <Button size="sm" className="max-md:h-11" onClick={() => setPromoteState({sessionId:openSession.id, personaKey:openSession.persona_key,
                memoryType:"preference",content:suggerimento})}>{t("Rivedi e salva")}</Button>
              <Button size="sm" variant="ghost" className="max-md:h-11" onClick={() => ignora(openSession.id)}>{t("Ignora")}</Button>
            </div>}
          <p className="border-b px-4 py-2 text-xs text-muted-foreground max-md:hidden">
            {t("Per salvare solo una frase tra i ricordi, selezionala con il mouse.")}
          </p>

          <ScrollArea className="flex-1">
            <div className="p-4 space-y-4">
              {messagesAreLoading ? (
                <div className="space-y-3">
                  {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
                </div>
              ) : messaggiNonLetti && messagesForOpenSession.length === 0 ? (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-orange-50 p-3 text-sm text-orange-900">
                  <span>{t("Non riesco a leggere i messaggi in questo momento.")}</span>
                  <Button size="sm" variant="outline" className="max-md:h-11" onClick={() => void rileggiMessaggi()}>{t("Riprova")}</Button>
                </div>
              ) : messagesForOpenSession.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-12">
                  {t("Nessun messaggio in questa conversazione.")}
                </p>
              ) : (
                messagesForOpenSession
                  .filter((m) => m.role !== "system" && m.role !== "tool")
                  .map((m) => (
                    <SessionMessageBubble
                      key={m.id}
                      message={m}
                      persona={openSession ? personaByKey.get(openSession.persona_key) ?? null : null}
                      onPromote={openSession && !isDemoSession(openSession) ? () => handlePromoteFull(m, openSession) : undefined}
                    />
                  ))
              )}
            </div>
          </ScrollArea>
          {/* Dentro il pannello: fuori, il pannello gli toglieva il clic e il pulsante non faceva niente. */}
          {selectionPopover && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onMouseUp={(e) => e.nativeEvent.stopImmediatePropagation()}
              onClick={handlePromoteSelection}
              className="fixed z-[60] flex -translate-x-1/2 -translate-y-full items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-xs text-primary-foreground shadow-lg hover:bg-primary/90 max-md:min-h-11"
              style={{ left: selectionPopover.x, top: selectionPopover.y - 8 }}
            >
              <Brain className="h-3 w-3" />
              {t("Salva questa frase tra i ricordi")}
            </button>
          )}
        </SheetContent>
      </Sheet>

      {/* Promote-to-memory dialog */}
      <Dialog
        open={!!promoteState}
        onOpenChange={(v) => !v && setPromoteState(null)}
      >
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Salva tra i ricordi")}</DialogTitle>
            <DialogDescription>
              {t("Controlla il testo prima di salvarlo per {assistente}. Lo vedi solo tu, a meno che non lo condividi.", { assistente: promoteState ? personaByKey.get(promoteState.personaKey)?.display_name ?? "" : "" })}
            </DialogDescription>
          </DialogHeader>

          {promoteState && (
            <div className="space-y-3">
              <div>
                {puoCondividere && <label className="mb-3 block text-sm"><input type="checkbox" checked={!!promoteState.condividi}
                  onChange={e => setPromoteState({...promoteState, condividi:e.target.checked})} /> {t("Condividi con l’azienda solo informazioni non riservate")}</label>}
                <Label className="text-xs">{t("Tipo")}</Label>
                <Select
                  value={promoteState.memoryType}
                  onValueChange={(v) => setPromoteState({ ...promoteState, memoryType: v as MemoryType })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(TIPI_RICORDO).map(([k, label]) => (
                      <SelectItem key={k} value={k}>{t(label)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs">{t("Contenuto")}</Label>
                <Textarea
                  value={promoteState.content}
                  onChange={(e) => setPromoteState({ ...promoteState, content: e.target.value })}
                  rows={5}
                  className="text-sm"
                />
                <p className="text-[10px] text-muted-foreground mt-1">
                  {t("Scrivi una frase chiara e breve: l'assistente la leggerà prima di rispondere.")}
                </p>
              </div>

            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setPromoteState(null)}>{t("Annulla")}</Button>
            <Button
              onClick={() =>
                promoteState && promoteMut.mutate({
                  condividi: promoteState.condividi,
                  personaKey: promoteState.personaKey,
                  memoryType: promoteState.memoryType,
                  content: promoteState.content,
                  sessionId: promoteState.sessionId,
                })
              }
              disabled={!promoteState || promoteMut.isPending || !promoteState.content.trim()}
              className="gap-2"
            >
              {promoteMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Brain className="h-4 w-4" />}
              {t("Salva ricordo")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function RigaConversazione({
  session, persona, nome, selected, onToggleSelect, onOpen, onResume, onArchive, archivePending,
}: {
  session: SessionRow;
  persona: PersonaLite | null;
  nome: string;
  selected: boolean;
  onToggleSelect: () => void;
  onOpen: () => void;
  onResume: () => void;
  onArchive: () => void;
  archivePending: boolean;
}) {
  const t = useT();
  const demo = isDemoSession(session);
  return (
    <div className={cn("flex items-center gap-2 px-4 py-2", selected && "bg-muted/50")}>
      <label className="flex shrink-0 cursor-pointer items-center justify-center max-md:-ml-3 max-md:size-11">
        <Checkbox checked={selected} onCheckedChange={onToggleSelect} aria-label={t("Seleziona «{titolo}»", { titolo: session.title })} disabled={demo} />
      </label>
      <button type="button" onClick={onOpen} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left">
        <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-md ring-1 max-sm:hidden", getPersonaColorRing(persona?.color))}>
          {createElement(getPersonaIcon(persona?.icon), { className: "h-4 w-4" })}
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm font-medium [overflow-wrap:anywhere] sm:line-clamp-1">{session.title}</span>
          <span className="block text-xs text-muted-foreground">
            {[
              nome,
              session.message_count === 1 ? t("1 messaggio") : t("{n} messaggi", { n: session.message_count ?? 0 }),
              fmtRelative(session.last_message_at, t),
              ...(session.archived ? [t("archiviata")] : []),
              ...(demo ? [t("esempio")] : []),
            ].join(" · ")}
          </span>
        </span>
      </button>
      <Button size="sm" variant="ghost" onClick={onResume} className="h-8 shrink-0 max-md:hidden">{t("Continua")}</Button>
      <Button size="icon" variant="ghost" onClick={onArchive} disabled={archivePending || demo} className="h-8 w-8 shrink-0 max-md:size-11"
        title={session.archived ? t("Riattiva") : t("Archivia")} aria-label={session.archived ? t("Riattiva") : t("Archivia")}>
        {session.archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
      </Button>
    </div>
  );
}

function SessionMessageBubble({
  message, persona, onPromote,
}: {
  message: MessageRow;
  persona: PersonaLite | null;
  onPromote?: () => void;
}) {
  const t = useT();
  const isUser = message.role === "user";
  const PIcon = getPersonaIcon(persona?.icon);
  const personaColorCls = getPersonaColorRing(persona?.color);
  return (
    <div className={cn("flex gap-2", isUser && "flex-row-reverse")}>
      <div className={cn(
        "shrink-0 h-7 w-7 rounded-md flex items-center justify-center ring-1",
        isUser
          ? "bg-slate-700 text-white ring-slate-600"
          : personaColorCls,
      )}>
        {isUser ? <UserIcon className="h-3.5 w-3.5" /> : createElement(PIcon,{className:"h-3.5 w-3.5"})}
      </div>
      <div
        data-bubble-role={isUser ? "user" : "assistant"}
        data-message-id={message.id}
        className={cn(
          "rounded-lg px-3 py-2 max-w-[85%] text-sm whitespace-pre-wrap break-words",
          isUser
            ? "bg-slate-800 text-slate-50 dark:bg-slate-700"
            : "bg-muted",
        )}
      >
        <div className="text-[10px] opacity-70 mb-1">
          {isUser ? t("Tu") : persona?.display_name ?? t("Assistente")}
          {" · "}
          {new Date(message.created_at).toLocaleString(intlCampo(), {
            day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
          })}
        </div>
        {message.content}
        {!isUser && (
          <div className="mt-2 pt-2 border-t border-foreground/10 flex items-center justify-end gap-2 text-xs opacity-80">
            {onPromote && <button
              type="button"
              onClick={onPromote}
              className="inline-flex items-center gap-1 hover:bg-foreground/10 rounded px-1.5 py-1 max-md:min-h-11 transition-colors"
              title={t("Rivedi i primi 500 caratteri prima di salvare")}
            >
              <Brain className="h-3 w-3" />
              {t("Salva tra i ricordi")}
            </button>}
          </div>
        )}
      </div>
    </div>
  );
}
