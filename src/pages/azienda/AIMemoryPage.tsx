/**
 * AIMemoryPage — GAP 9b
 *
 * Pagina admin per gestire la memoria delle 18 personas AI.
 * Mostra le memory esistenti per persona + permette CRUD manuale.
 *
 * Le memory sono auto-popolate dal feedback loop ai-orchestrator (per ora
 * solo lettura), ma il company_admin può:
 *   - Aggiungere fact/preference/decision/pattern/avoid manuali
 *   - Editare content/type/confidence
 *   - Disabilitare/abilitare entry
 *   - Eliminare definitivamente
 *
 * Filtri: persona, memory_type, search content.
 *
 * 09/10/2026 (revisione impostazioni): le parole sono quelle di chi legge («ricordo», «assistente», «Abitudine»,
 * «Poco sicure»), non quelle del codice (memory, persona, pattern, confidence, hits, entries); un errore dice il
 * motivo (prima `String(e)`: «[object Object]» o il testo del database); modificare, disattivare o eliminare un
 * ricordo che le regole di accesso non lasciano toccare ora lo dice, invece di rispondere «eliminata» e non fare niente.
 * Le cinque scritte fissate dai test (Memorie demo, Centro controllo memoria, Includi disabilitate, Completa personas,
 * Vedi nel Cervello) sono rimaste com'erano.
 */
import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useDebounce } from "@/hooks/useDebounce";
import { DEMO_COMPANY_ID, isDemoCompanyId } from "@/lib/constants/demoCompany";
import {
  DEMO_AI_PERSONAS,
  DEMO_MEMORIES,
  isOrchestratorPersonaKey,
  resolveDemoPersonaKey,
} from "@/components/ai/brainGraphDemoMemories";
import {
  Card, CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MemoryDesk } from "@/components/ai/MemoryDesk";
import { memoryTerms, previewMemory } from "@/components/ai/memoryPreview";
import { ricordiDaConfrontare, chiaveRicordo } from "../../../supabase/functions/_shared/memorySelection";
import { stileAzienda } from "../../../supabase/functions/_shared/socialEditorial";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { MessaggioPerUtente, motivoDelRifiuto, righeToccate } from "@/lib/impostazioni/erroriPerUtente";
import {
  Activity, AlertCircle, Brain, ChevronDown, Clock3, Edit2, EyeOff, Eye,
  FilterX, Link2, Plus, Search, ShieldAlert, Sparkles, Trash2,
} from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface MemoryRow {
  expires_at?: string | null;
  shared_with_assistants?: boolean;
  id: string;
  company_id: string;
  user_id: string | null;
  persona_key: string;
  memory_type: "fact" | "preference" | "decision" | "pattern" | "avoid";
  content: string;
  source: string | null;
  confidence: number | null;
  enabled: boolean;
  hits_count: number;
  last_used_at: string | null;
  created_at: string;
  isDemoPreview?: boolean;
}

interface PersonaLite {
  persona_key: string;
  display_name: string;
  category: string;
}

const TYPE_LABEL: Record<MemoryRow["memory_type"], { label: string; color: string }> = {
  fact:       { label: "Fatto",        color: "bg-blue-100 text-blue-700 border-blue-300" },
  preference: { label: "Preferenza",    color: "bg-violet-100 text-violet-700 border-violet-300" },
  decision:   { label: "Decisione",     color: "bg-emerald-100 text-emerald-700 border-emerald-300" },
  pattern:    { label: "Abitudine",     color: "bg-amber-100 text-amber-700 border-amber-300" },
  avoid:      { label: "Da evitare",    color: "bg-rose-100 text-rose-700 border-rose-300" },
};

interface FormData {
  personale?: boolean;
  condivisa?: boolean;
  id?: string;
  persona_key: string;
  memory_type: MemoryRow["memory_type"];
  content: string;
  source: string;
  confidence: number;
}

const EMPTY_FORM: FormData = {
  persona_key: "",
  memory_type: "fact",
  content: "",
  source: "user_explicit",
  confidence: 1.0,
};

const MEMORY_QUERY_LIMIT = 1000;
const DEMO_MIN_MEMORIES_PER_PERSONA = 5;
const LOW_CONFIDENCE_THRESHOLD = 0.75;
const STALE_DAYS = 90;

type QualityFilter = "stale" | "compare" | "private" | "company" | "all" | "needs_attention" | "never_used" | "low_confidence" | "demo" | "recent";

function isManualMemory(memory: MemoryRow) {
  return !memory.source || memory.source === "user_explicit" || memory.source === "manual";
}

function isDemoMemory(memory: MemoryRow) {
  return memory.isDemoPreview || memory.source?.startsWith("demo_");
}

function isLowConfidence(memory: MemoryRow) {
  return (memory.confidence ?? 1) < LOW_CONFIDENCE_THRESHOLD;
}

function isNeverUsed(memory: MemoryRow) {
  return (memory.hits_count ?? 0) === 0;
}

function isRecent(memory: MemoryRow, now: number) {
  const age = now - Date.parse(memory.created_at);
  return age >= 0 && age <= 30 * 86400000 && memory.enabled &&
    (!memory.expires_at || Date.parse(memory.expires_at) > now) && !isDemoMemory(memory);
}

function isStale(memory: MemoryRow) {
  const staleBefore = Date.now() - STALE_DAYS * 24 * 60 * 60 * 1000;
  if(memory.expires_at && !(Date.parse(memory.expires_at)>Date.now())) return true;
  return new Date(memory.last_used_at ?? memory.created_at).getTime() < staleBefore;
}

function sourceLabel(memory: MemoryRow) {
  if (isDemoMemory(memory)) return "Demo";
  if (memory.source?.startsWith("session:")) return "Da sessione";
  if (isManualMemory(memory)) return "Manuale";
  return "AI";
}

interface AIMemoryPageProps {
  /** Quando true, nasconde l'header h1 + descrizione (utile se la pagina viene
   *  embeddata in un hub a tab dove l'header viene fornito dal parent). */
  embedded?: boolean;
}

export default function AIMemoryPage({ embedded = false }: AIMemoryPageProps = {}) {
  const tr = useT();
  const qc = useQueryClient();
  const { effectiveCompany, user, role } = useAuth();
  const condivisione = role === "super_admin" || role === "company_admin";
  const [filterPersona, setFilterPersona] = useState<string>(() => new URLSearchParams(window.location.search).get("persona") || "all");
  const [previewPersona, setPreviewPersona] = useState("");
  const [question, setQuestion] = useState("");
  const [simulate, setSimulate] = useState(false);
  const prompt = useDebounce(question.trim(), 180);
  const [filterType, setFilterType] = useState<string>("all");
  const [qualityFilter, setQualityFilter] = useState<QualityFilter>("all");
  const [search, setSearch] = useState("");
  // PERF: debounce search per evitare filter() ad ogni keystroke su liste grandi
  const debouncedSearch = useDebounce(search.trim().toLowerCase(), 200);
  const [showDisabled, setShowDisabled] = useState(false);
  const [demoExamplesCompany, setDemoExamplesCompany] = useState<string | null>(null);
  const showDemoExamples = !!effectiveCompany?.id && demoExamplesCompany === effectiveCompany.id;
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState<FormData>(EMPTY_FORM);
  const socialPreview = !form.id && !form.personale && ["direttore_marketing", "marketing"].includes(form.persona_key)
    && ["preference", "avoid", "decision"].includes(form.memory_type)
    ? stileAzienda(effectiveCompany?.id ?? "", [{
        ...form, company_id: effectiveCompany?.id ?? "", user_id: null, enabled: true,
        source: "user_explicit", expires_at: null,
      }])
    : null;

  const params = new URLSearchParams(window.location.hash.slice(1));
  const proposta = params.get("azienda") === effectiveCompany?.id && params.get("autore") === user?.id && condivisione
    ? ["Senza emoji","Testi brevi"].filter(v => params.get("stile")?.split(",").includes(v)).join(", ") : "";
  const [letta, segnaLetta] = useState(false);

  // Personas list
  const { data: personas = [] } = useQuery({
    queryKey: ["memory-personas",effectiveCompany?.id,user?.id],
    queryFn: async (): Promise<PersonaLite[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any)
        .from("ai_personas_public")
        .select("persona_key, display_name, category")
        .eq("enabled", true)
        .order("category");
      return ((data ?? []) as PersonaLite[]).filter((persona) => persona.persona_key === "silvio" || !isOrchestratorPersonaKey(persona.persona_key));
    },
    staleTime: 5 * 60 * 1000,
  });

  const personasForMemory = useMemo<PersonaLite[]>(
    () => personas.length > 0
      ? personas
      : DEMO_AI_PERSONAS.filter((persona) => !isOrchestratorPersonaKey(persona.persona_key)),
    [personas],
  );

  const knownPersonaKeys = useMemo(
    () => new Set(personasForMemory.map((persona) => persona.persona_key)),
    [personasForMemory],
  );

  // Memory rows
  const { data: realMemories = [], isLoading, isError: memoriesError, refetch: retryMemories } = useQuery({
    queryKey: ["ai-persona-memory", effectiveCompany?.id, user?.id, showDisabled],
    enabled: !!effectiveCompany?.id && !!user?.id,
    queryFn: async (): Promise<MemoryRow[]> => {
      const leggi = (conAmbito: boolean) => {
        const campi = "id, company_id, user_id, persona_key, memory_type, content, source, confidence, enabled, hits_count, last_used_at, created_at, expires_at";
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let q = (supabase as any).from("ai_persona_memory")
          .select(conAmbito ? campi + ", shared_with_assistants" : campi)
          .eq("company_id", effectiveCompany!.id)
          .or(`user_id.is.null,user_id.eq.${user!.id}`)
          .order("created_at", { ascending: false })
          .limit(MEMORY_QUERY_LIMIT);
        if (!showDisabled) q = q.eq("enabled", true);
        return q;
      };
      const prima = await leggi(true);
      const { data, error } = prima.error?.code === "42703" && prima.error.message?.includes("shared_with_assistants")
        ? await leggi(false) : prima;
      if (error) throw error;
      return (data ?? []) as MemoryRow[];
    },
    // PERF: memorie aziendali cambiano raramente (refresh viene dal realtime)
    // -> 30s staleTime evita refetch inutili a ogni re-mount/focus.
    staleTime: 30_000,
  });

  const normalizedSavedMemories = useMemo<MemoryRow[]>(
    () => realMemories.flatMap((memory) => {
      if (knownPersonaKeys.has(memory.persona_key) || !isDemoMemory(memory)) return [memory];
      const targetKey = resolveDemoPersonaKey(memory.persona_key, knownPersonaKeys);
      if (!targetKey) return [];
      return [{ ...memory, persona_key: targetKey }];
    }),
    [knownPersonaKeys, realMemories],
  );

  const normalizedRealMemories = useMemo(()=>normalizedSavedMemories.filter(m=>!isDemoMemory(m)),[normalizedSavedMemories]);
  const isDemoCompany = isDemoCompanyId(effectiveCompany?.id);

  const demoPreviewMemories = useMemo<MemoryRow[]>(() => {
    if (!isDemoCompany || personasForMemory.length === 0) return [];

    const existingByPersona = new Map<string, Set<string>>();
    const counts = new Map<string, number>();
    for (const memory of normalizedRealMemories) {
      if (!memory.enabled || !knownPersonaKeys.has(memory.persona_key)) continue;
      counts.set(memory.persona_key, (counts.get(memory.persona_key) ?? 0) + 1);
      if (!existingByPersona.has(memory.persona_key)) existingByPersona.set(memory.persona_key, new Set());
      existingByPersona.get(memory.persona_key)!.add(memory.content.trim().toLowerCase());
    }

    const shouldShowFullDemo = normalizedRealMemories.length === 0;
    const demoByPersona = new Map<string, typeof DEMO_MEMORIES>();
    for (const memory of DEMO_MEMORIES) {
      const targetKey = resolveDemoPersonaKey(memory.persona_key, knownPersonaKeys);
      if (!targetKey) continue;
      const list = demoByPersona.get(targetKey);
      if (list) list.push(memory);
      else demoByPersona.set(targetKey, [memory]);
    }

    const additions: MemoryRow[] = [];
    for (const persona of personasForMemory) {
      const candidates = demoByPersona.get(persona.persona_key) ?? [];
      const currentCount = counts.get(persona.persona_key) ?? 0;
      const maxToAdd = shouldShowFullDemo
        ? candidates.length
        : Math.max(0, DEMO_MIN_MEMORIES_PER_PERSONA - currentCount);
      if (maxToAdd <= 0) continue;

      const usedContent = existingByPersona.get(persona.persona_key) ?? new Set<string>();
      let addedForPersona = 0;
      for (const candidate of candidates) {
        if (!Object.hasOwn(TYPE_LABEL, candidate.memory_type)) continue;
        const normalizedContent = candidate.content.trim().toLowerCase();
        if (usedContent.has(normalizedContent)) continue;
        usedContent.add(normalizedContent);
        const index = additions.length;
        additions.push({
          id: `demo-preview-${persona.persona_key}-${index}`,
          company_id: effectiveCompany?.id ?? DEMO_COMPANY_ID,
          user_id: null,
          persona_key: persona.persona_key,
          memory_type: candidate.memory_type as MemoryRow["memory_type"],
          content: candidate.content,
          source: shouldShowFullDemo ? "demo_preview" : "demo_coverage",
          confidence: candidate.confidence,
          enabled: true,
          hits_count: 0,
          last_used_at: null,
          created_at: new Date(Date.UTC(2026, 0, 1) - index * 1_800_000).toISOString(),
          isDemoPreview: true,
        });
        addedForPersona++;
        if (addedForPersona >= maxToAdd) break;
      }
    }
    return additions;
  }, [effectiveCompany?.id, isDemoCompany, knownPersonaKeys, normalizedRealMemories, personasForMemory]);

  const memories = useMemo(
    () => showDemoExamples && isDemoCompany ? demoPreviewMemories :
      qualityFilter==="demo" ? normalizedSavedMemories.filter(isDemoMemory) : normalizedRealMemories,
    [demoPreviewMemories, normalizedRealMemories, normalizedSavedMemories,qualityFilter,showDemoExamples,isDemoCompany],
  );

  const [ora, aggiornaOra] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => aggiornaOra(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const confronti = useMemo(() => ricordiDaConfrontare(memories, ora), [memories, ora]);
  const preview = useMemo(() => {
    if (!simulate || !condivisione || !prompt || showDemoExamples || !knownPersonaKeys.has(previewPersona)) return null;
    return previewMemory(realMemories, effectiveCompany?.id ?? "", user?.id ?? "", previewPersona, prompt, ora);
  }, [simulate, condivisione, prompt, showDemoExamples, knownPersonaKeys, previewPersona, realMemories, effectiveCompany?.id, user?.id, ora]);
  const doppione = form.content.trim() && normalizedRealMemories.find(m =>
    m.enabled && (!m.expires_at || Date.parse(m.expires_at) > ora) && m.id !== form.id && m.persona_key === form.persona_key &&
    m.user_id === (form.personale ? user?.id : null) && chiaveRicordo(m.content) === chiaveRicordo(form.content));
  // PERF: memoizzato per non ricalcolare ad ogni render (e mantenere identita
  // referenziale stabile -> children non si re-renderizzano inutilmente).
  const filteredMemories = useMemo(() => {
    let next = memories;
    if (qualityFilter === "stale") next = next.filter(m=>!isDemoMemory(m) && isStale(m));
    if (qualityFilter === "compare") next = next.filter(m => confronti.has(m.id));
    if (qualityFilter === "private") next = next.filter(m => m.user_id && m.user_id === user?.id);
    if (qualityFilter === "company") next = next.filter(m => m.user_id === null);
    if (filterPersona !== "all") next = next.filter((memory) => memory.persona_key === filterPersona);
    if (filterType !== "all") next = next.filter((memory) => memory.memory_type === filterType);
    if (debouncedSearch) {
      const words = memoryTerms(debouncedSearch);
      const personaNameByKey = new Map(personasForMemory.map((persona) => [persona.persona_key, persona.display_name.toLowerCase()]));
      next = next.filter((memory) => (
        memory.content.toLowerCase().includes(debouncedSearch)
        || (words.length > 0 && words.every(w => memory.content.toLowerCase().includes(w)))
        || memory.persona_key.toLowerCase().includes(debouncedSearch)
        || (personaNameByKey.get(memory.persona_key) ?? "").includes(debouncedSearch)
        || (memory.source ?? "").toLowerCase().includes(debouncedSearch)
      ));
    }
    if (qualityFilter === "needs_attention") {
      next = next.filter((memory) => confronti.has(memory.id) || isLowConfidence(memory) || isNeverUsed(memory) || isStale(memory));
    } else if (qualityFilter === "never_used") {
      next = next.filter(isNeverUsed);
    } else if (qualityFilter === "low_confidence") {
      next = next.filter(isLowConfidence);
    } else if (qualityFilter === "demo") {
      next = next.filter(isDemoMemory);
    } else if (qualityFilter === "recent") {
      next = next.filter(m => isRecent(m, ora));
    }
    return next;
  }, [confronti, ora, user?.id, debouncedSearch, filterPersona, filterType, memories, personasForMemory, qualityFilter]);

  // ── Realtime subscription: aggiorna la lista quando memorie vengono
  // create/aggiornate/eliminate (sia da utente in un'altra tab che dal
  // feedback loop AI server-side). Senza questo la pagina mostrerebbe
  // dati stantii finché l'utente non ricarica.
  useEffect(() => {
    if (!effectiveCompany?.id) return;
    const ch = supabase
      .channel(`ai-persona-memory-rt-${effectiveCompany.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "ai_persona_memory",
          filter: `company_id=eq.${effectiveCompany.id}`,
        },
        () => {
          void qc.invalidateQueries({ queryKey: ["ai-persona-memory", effectiveCompany?.id] });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [effectiveCompany?.id, qc]);

  const recentCount = useMemo(() => memories.filter(m => isRecent(m, ora)).length, [memories, ora]);
  const stats = useMemo(() => {
    const personasWithMemories = new Set<string>();
    const demo = normalizedSavedMemories.length-normalizedRealMemories.length;
    let hits = 0;
    let daVerificare = 0;
    for (const m of normalizedRealMemories) {
      if (confronti.has(m.id) || isLowConfidence(m) || isNeverUsed(m) || isStale(m)) daVerificare++;
      if (m.enabled && (!m.expires_at || Date.parse(m.expires_at) > ora) && knownPersonaKeys.has(m.persona_key)) personasWithMemories.add(m.persona_key);
      hits += m.hits_count ?? 0;
    }
    return {
      total: normalizedRealMemories.length,
      demo,
      hits,
      daVerificare,
      personasWithMemories: personasWithMemories.size,
      personasWithoutMemories: personasForMemory.length - personasWithMemories.size,
    };
  }, [confronti, knownPersonaKeys, normalizedRealMemories, normalizedSavedMemories, personasForMemory, ora]);

  const personaHealth = useMemo(
    () => personasForMemory.map((persona) => {
      const personaMemories = memories.filter((memory) => memory.enabled && (!memory.expires_at || Date.parse(memory.expires_at) > ora) && memory.persona_key === persona.persona_key);
      const weakCount = personaMemories.filter((memory) => confronti.has(memory.id) || isLowConfidence(memory) || isNeverUsed(memory) || isStale(memory)).length;
      return {
        persona,
        count: personaMemories.length,
        weakCount,
        healthPct: personaMemories.length > 0
          ? Math.max(0, Math.round(100 - (weakCount / personaMemories.length) * 100))
          : 0,
      };
    }),
    [confronti, memories, personasForMemory, ora],
  );

  // Mutations
  const upsertMut = useMutation({
    mutationFn: async (data: FormData) => {
      if (!effectiveCompany?.id) throw new Error("no_company");
      if (data.id) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: toccati, error } = await (supabase as any)
          .from("ai_persona_memory")
          .update({
            persona_key: data.persona_key,
            memory_type: data.memory_type,
            content: data.content.trim(),
            source: data.source,
            confidence: data.confidence,
            ...(data.condivisa === undefined ? {} : {
              shared_with_assistants: data.condivisa && data.memory_type === "preference" && data.source === "user_explicit",
            }),
          })
          .eq("company_id", effectiveCompany.id)
          .eq("id", data.id)
          .select("id");
        if (error) throw error;
        // Le regole di accesso possono lasciare zero righe senza dare errore: va detto.
        if (righeToccate(toccati) === 0) throw new MessaggioPerUtente(tr("Non hai il permesso di modificare questo ricordo."));
      } else {
        if (!user?.id || (!data.personale && !condivisione)) throw new Error("Accesso non disponibile");
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error } = await (supabase as any).rpc("record_persona_memory", {
          p_company_id: effectiveCompany.id,
          p_user_id: data.personale ? user.id : null,
          p_persona_key: data.persona_key,
          p_memory_type: data.memory_type,
          p_content: data.content.trim(),
          p_source: data.source,
          p_confidence: data.confidence,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success(tr("Ricordo salvato"));
      setEditOpen(false);
      setForm(EMPTY_FORM);
      void qc.invalidateQueries({ queryKey: ["ai-persona-memory", effectiveCompany?.id] });
      void qc.invalidateQueries({ queryKey: ["brain-graph-memories", "azienda", effectiveCompany?.id] });
    },
    onError: (e) => toast.error(tr("Non sono riuscito a salvare il ricordo"), { description: motivoDelRifiuto(e, tr("Riprova tra poco.")) }),
  });

  const toggleMut = useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: toccati, error } = await (supabase as any)
        .from("ai_persona_memory")
        .update({ enabled })
        .eq("company_id", effectiveCompany?.id)
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (righeToccate(toccati) === 0) throw new MessaggioPerUtente(tr("Non hai il permesso di modificare questo ricordo."));
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["ai-persona-memory", effectiveCompany?.id] });
      void qc.invalidateQueries({ queryKey: ["brain-graph-memories", "azienda", effectiveCompany?.id] });
    },
    onError: (e) => toast.error(tr("Non sono riuscito ad aggiornare il ricordo"), { description: motivoDelRifiuto(e, tr("Riprova tra poco.")) }),
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: eliminati, error } = await (supabase as any)
        .from("ai_persona_memory")
        .delete()
        .eq("company_id", effectiveCompany?.id)
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (righeToccate(eliminati) === 0) throw new MessaggioPerUtente(tr("Non hai il permesso di eliminare questo ricordo."));
    },
    onSuccess: () => {
      toast.success(tr("Ricordo eliminato"));
      void qc.invalidateQueries({ queryKey: ["ai-persona-memory", effectiveCompany?.id] });
      void qc.invalidateQueries({ queryKey: ["brain-graph-memories", "azienda", effectiveCompany?.id] });
    },
    onError: (e) => toast.error(tr("Non sono riuscito a eliminare il ricordo"), { description: motivoDelRifiuto(e, tr("Riprova tra poco.")) }),
  });

  const openCreate = () => {
    setForm({ ...EMPTY_FORM, personale: true, persona_key: filterPersona !== "all" ? filterPersona : (personasForMemory[0]?.persona_key ?? "") });
    setEditOpen(true);
  };

  const openEdit = (m: MemoryRow) => {
    setForm({
      id: m.id,
      personale: !!m.user_id,
      condivisa: m.shared_with_assistants,
      persona_key: m.persona_key,
      memory_type: m.memory_type,
      content: m.content,
      source: m.source ?? "user_explicit",
      confidence: m.confidence ?? 1.0,
    });
    setEditOpen(true);
  };

  return (
    <div className={cn(embedded ? "space-y-4" : "p-4 md:p-6 max-w-screen-xl mx-auto space-y-4")}>
      {!embedded && (
        <div className="flex items-start gap-3">
          <div className="shrink-0 h-10 w-10 rounded-lg bg-orange-100 dark:bg-orange-900/30 flex items-center justify-center">
            <Brain className="h-5 w-5 text-orange-600 dark:text-orange-400" />
          </div>
          <div className="flex-1">
            <h1 className="text-2xl font-bold">{tr("Centro controllo memoria")}</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {tr("Verifica cosa ricordano le AI, quali personas sono coperte e quali memorie vanno corrette.")}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="outline" asChild className="gap-2">
              <a href="/azienda/assistente-ai">
                <Sparkles className="h-4 w-4" />
                {tr("Apri le 18 Personas")}
              </a>
            </Button>
            <Button onClick={openCreate} className="gap-2">
              <Plus className="h-4 w-4" />
              {tr("Aggiungi memoria")}
            </Button>
          </div>
        </div>
      )}

      {embedded && (
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">{tr("Memoria degli assistenti")}</h2>
            <p className="text-xs text-muted-foreground">
              {tr("Cerca, correggi o aggiungi ciò che gli assistenti ricordano della tua azienda.")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={openCreate} size="sm" className="gap-2">
              <Plus className="h-4 w-4" />
              {tr("Aggiungi memoria")}
            </Button>
          </div>
        </div>
      )}

      {proposta && (knownPersonaKeys.has("direttore_marketing") || knownPersonaKeys.has("marketing")) && !letta && !showDemoExamples && !memoriesError && !isLoading && (
        <div className="rounded-lg border bg-muted/30 p-3 text-sm">
          <strong>{tr("Proposta da Gestione Social")}</strong>
          <p>{proposta} · {tr("Verifica il testo prima di salvarlo per l’azienda.")}</p>
          <Button size="sm" onClick={() => {
            const persona_key = knownPersonaKeys.has("direttore_marketing") ? "direttore_marketing" : "marketing";
            setForm({...EMPTY_FORM, persona_key, memory_type:"preference", personale:false, content:proposta});
            setEditOpen(true);
            segnaLetta(true);
          }}>{tr("Rivedi proposta")}</Button>
          <Button size="sm" variant="ghost" onClick={() => segnaLetta(true)}>{tr("Ignora")}</Button>
        </div>
      )}
      {isDemoCompany && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2">
          <span className="text-xs text-muted-foreground">{showDemoExamples ? tr("Anteprima dimostrativa") : tr("Esempi di memoria disponibili nella demo")}</span>
          <Button type="button" size="sm" variant="outline" className="gap-1.5" aria-pressed={showDemoExamples}
            onClick={() => { setDemoExamplesCompany(showDemoExamples ? null : effectiveCompany?.id ?? null); setQualityFilter("all"); }}>
            <Sparkles className="size-3.5" />
            {showDemoExamples ? tr("Torna alle memorie salvate") : tr("Vedi esempi demo")}
          </Button>
        </div>
      )}

      {memoriesError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <span>{tr("Caricamento delle memorie non riuscito. Riprova per aggiornare elenco e contatori.")}</span>
          <Button size="sm" variant="outline" onClick={() => void retryMemories()}>{tr("Riprova")}</Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border bg-card p-3">
          <p className="text-xs text-muted-foreground">{tr("Memorie salvate")}</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{isLoading || memoriesError ? "—" : stats.total}</p>
          {stats.demo > 0 && <p className="text-xs text-muted-foreground">{tr("{n} demo", { n: stats.demo })}</p>}
        </div>
        <div className="rounded-xl border bg-card p-3">
          <p className="text-xs text-muted-foreground">{tr("Assistenti con memoria")}</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{isLoading || memoriesError ? "—" : stats.personasWithMemories + "/" + personasForMemory.length}</p>
        </div>
        <button type="button" disabled={isLoading || memoriesError || showDemoExamples}
          aria-pressed={qualityFilter === "recent"}
          className="rounded-xl border bg-card p-3 text-left hover:bg-muted/40 aria-pressed:border-sky-500"
          onClick={() => setQualityFilter(qualityFilter === "recent" ? "all" : "recent")}>
          <span className="text-xs text-muted-foreground">{tr("Recenti")} · 30 {tr("giorni")}</span>
          <span className="mt-1 block text-xl font-semibold tabular-nums">{isLoading || memoriesError || showDemoExamples ? "—" : recentCount}</span>
        </button>
        <button type="button" aria-pressed={qualityFilter === "needs_attention"}
          disabled={isLoading || !!memoriesError}
          onClick={() => setQualityFilter(qualityFilter === "needs_attention" ? "all" : "needs_attention")}
          className={cn("rounded-xl border p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            qualityFilter === "needs_attention" ? "border-amber-400 bg-amber-50 dark:bg-amber-950/30" : "bg-card hover:bg-muted/40")}>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldAlert className="size-3.5 text-amber-700 dark:text-amber-300" aria-hidden="true" /> {tr("Da verificare")}
          </span>
          <span className="mt-1 block text-xl font-semibold tabular-nums">{isLoading || memoriesError ? "—" : stats.daVerificare}</span>
        </button>
      </div>

      {condivisione && effectiveCompany?.id && user?.id && !showDemoExamples && !isLoading && !memoriesError &&
        <MemoryDesk key={JSON.stringify([effectiveCompany.id,user.id])} company={effectiveCompany.id} user={user.id}
          rows={realMemories} now={ora} assistants={personasForMemory} />}
      <details className="rounded-lg border bg-muted/20 p-3 text-sm">
        <summary className="cursor-pointer font-medium">{tr("Come imparano gli assistenti?")}</summary>
        <div className="mt-2 space-y-2 text-muted-foreground">
          <p>{tr("Richiami registrati")} · {stats.hits}</p>
          <p>{tr("Qui trovi le indicazioni per ciascun assistente. Silvio conserva separatamente le sintesi e i fatti estratti dalle conversazioni.")}</p>
          <p>{tr("Nelle chat degli amministratori vengono selezionati fino a cinque ricordi per assistente. Un richiamo indica che un ricordo è stato caricato o registrato di nuovo, senza garantire che abbia influito sulla risposta.")}</p>
          <a className="inline-block underline" href="?tab=sessioni">{tr("Apri una sessione e scegli cosa ricordare")}</a>
        </div>
      </details>
      {realMemories.length >= MEMORY_QUERY_LIMIT && <p>{tr("Sono visibili solo i 1.000 ricordi più recenti. I conteggi riguardano questa selezione.")}</p>}
      <details className="group rounded-xl border bg-card p-3">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
          {tr("Ricordi per assistente")}
          {!isLoading && !memoriesError && stats.personasWithoutMemories > 0 && (
            <span className="text-xs font-normal text-muted-foreground">{tr("{n} senza memorie", { n: stats.personasWithoutMemories })}</span>
          )}
        </summary>
        <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          {personaHealth.map(({ persona, count, healthPct, weakCount }) => (
            <button
              key={persona.persona_key}
              type="button"
              onClick={() => setFilterPersona(persona.persona_key)}
              className={cn(
                "rounded-lg border p-2 text-left transition-colors hover:bg-muted/50",
                filterPersona === persona.persona_key && "border-orange-300 bg-orange-50 text-orange-950",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs font-semibold">{persona.display_name}</p>
                <span className="text-xs font-bold tabular-nums">{count}</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  className={cn(
                    "h-full rounded-full",
                    count === 0 ? "bg-rose-400" : healthPct >= 80 ? "bg-emerald-500" : "bg-amber-500",
                  )}
                  style={{ width: `${healthPct}%` }}
                />
              </div>
              <p className="mt-1 text-[10px] text-muted-foreground">
                {count === 0 ? tr("da completare") : weakCount > 0 ? tr("{n} attenzioni", { n: weakCount }) : tr("salute alta")}
              </p>
            </button>
          ))}
        </div>
      </details>

      {condivisione && !showDemoExamples && !memoriesError && !isLoading && (
        <details className="rounded-xl border bg-card text-sm" onToggle={event => {
          setSimulate(event.currentTarget.open);
          if (!event.currentTarget.open) setQuestion("");
          else if (filterPersona !== "all") setPreviewPersona(filterPersona);
        }}>
          <summary className="cursor-pointer p-3 font-semibold">{tr("Simula il richiamo")}</summary>
          <div className="space-y-3 px-3 pb-3">
            <p className="text-xs text-muted-foreground">{tr("Solo dati caricati. Nessun invio o salvataggio.")}</p>
            <div className="grid gap-2 sm:grid-cols-[minmax(12rem,1fr)_2fr]">
              <select aria-label={tr("Assistente")} className="min-w-0 rounded-md border bg-background px-2 py-2" value={previewPersona} onChange={e => setPreviewPersona(e.target.value)}>
                <option value="">{tr("Seleziona un assistente")}</option>
                {personasForMemory.map(p => <option key={p.persona_key} value={p.persona_key}>{p.display_name}</option>)}
              </select>
              <Input disabled={!knownPersonaKeys.has(previewPersona)} maxLength={1000} value={question} onChange={e => setQuestion(e.target.value)}
                aria-label={tr("Domanda")} placeholder={tr("Domanda")} />
            </div>
            {preview && prompt === question.trim() && <div aria-live="polite">
              <p className="mb-2 text-xs text-muted-foreground">{tr("Idonei")} · {preview.eligible} · {tr("Esclusi")} · {preview.excluded} · {tr("Selezionati")} · {preview.selected.length}</p>
              <p className="mb-3 text-xs">{tr("Fino a 5 dei 20 più recenti. Anche senza parole in comune.")}</p>
              {preview.selected.map(m => <div key={m.id} className="flex items-center justify-between gap-3 border-t py-2">
                <div className="min-w-0 break-words"><p>{m.content}</p>
                  <span className="text-xs text-muted-foreground">{personasForMemory.find(p => p.persona_key === m.persona_key)?.display_name ?? m.persona_key} · {tr(sourceLabel({...m, source:m.source ?? null}))} · {m.user_id ? tr("Solo io") : tr("Azienda")} · {new Date(m.created_at).toLocaleDateString(intlCampo())}</span>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => openEdit({...m,source:m.source ?? null})}>{tr("Modifica")}</Button>
              </div>)}
            </div>}
          </div>
        </details>
      )}

      {/* Filters */}
      {/* Da computer su una riga (25/11/2026): comandi da 32px, la ricerca si
          stringe prima che i bottoni vadano a capo. */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2.5 xl:flex-nowrap">
        <Select value={filterPersona} onValueChange={setFilterPersona}>
          <SelectTrigger className="h-11 w-full sm:h-8 sm:w-48 shrink-0 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tr("Tutti gli assistenti")}</SelectItem>
            {personasForMemory.map((p) => (
              <SelectItem key={p.persona_key} value={p.persona_key}>{p.display_name}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={filterType} onValueChange={setFilterType}>
          <SelectTrigger className="h-11 w-full sm:h-8 sm:w-40 shrink-0 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{tr("Tutti i tipi")}</SelectItem>
            {Object.entries(TYPE_LABEL).map(([key, t]) => (
              <SelectItem key={key} value={key}>{tr(t.label)}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="relative flex-1 min-w-[160px] max-w-md">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder={tr("Cerca nel contenuto, per assistente o per fonte…")}
            aria-label={tr("Cerca tra i ricordi")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 pl-8 text-xs"
          />
        </div>

        <Button
          variant={showDisabled ? "default" : "outline"} aria-pressed={showDisabled}
          size="sm"
          onClick={() => setShowDisabled(!showDisabled)}
          className="h-8 shrink-0 gap-1.5 px-2.5 text-xs"
        >
          {showDisabled ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          {showDisabled ? tr("Nascondi disabilitate") : tr("Includi disabilitate")}
        </Button>

        <Badge variant="outline" className="ml-auto shrink-0 whitespace-nowrap text-xs">
          {filteredMemories.length === 1 ? tr("1 ricordo") : tr("{n} ricordi", { n: filteredMemories.length })}
        </Badge>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {[
          { value: "all", label: tr("Tutte"), icon: FilterX },
          { value: "private", label: tr("Personali"), icon: Activity },
          { value: "company", label: tr("Aziendali"), icon: Brain },
          { value: "stale", label: tr("Scadute o inattive da 90 giorni"), icon: AlertCircle },
          { value: "compare", label: tr("Da confrontare ({n})", { n: confronti.size }), icon: AlertCircle },
          { value: "needs_attention", label: tr("Da verificare"), icon: ShieldAlert },
          { value: "never_used", label: tr("Mai usate"), icon: Activity },
          { value: "low_confidence", label: tr("Poco sicure"), icon: AlertCircle },
          { value: "recent", label: tr("Recenti"), icon: Clock3 },
          { value: "demo", label: tr("Memorie demo"), icon: Sparkles },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <Button
              key={item.value}
              type="button"
              size="sm"
              variant={qualityFilter === item.value ? "default" : "outline"} aria-pressed={qualityFilter === item.value}
              className="h-8 gap-1.5"
              onClick={() => setQualityFilter(item.value as QualityFilter)}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </Button>
          );
        })}
      </div>

      {/* Memory list */}
      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
      ) : filteredMemories.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <Brain className="h-10 w-10 mx-auto mb-3 opacity-30" />
            <p className="text-sm font-medium">{tr("Nessuna memoria per questi filtri")}</p>
            <p className="text-xs mt-1">
              {tr("I ricordi si formano da soli mentre usi gli assistenti, oppure puoi aggiungerli tu.")}
            </p>
            <Button onClick={openCreate} className="mt-4 gap-2" size="sm">
              <Plus className="h-3.5 w-3.5" />
              {tr("Aggiungi prima memoria")}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {filteredMemories.map((m) => {
            const persona = personasForMemory.find((p) => p.persona_key === m.persona_key);
            const typeBadge = TYPE_LABEL[m.memory_type];
            const demoPreview = isDemoMemory(m);
            return (
              <div
                key={m.id}
                className={cn(
                  "rounded-lg border p-3 flex flex-col md:flex-row items-start gap-3 [overflow-wrap:anywhere] hover:bg-muted/30 transition-colors",
                  !m.enabled && "opacity-50",
                  demoPreview && "border-amber-200 bg-amber-50/30",
                )}
              >
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className={cn("text-[10px]", typeBadge.color)}>
                      {tr(typeBadge.label)}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      {persona?.display_name ?? m.persona_key}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px]",
                        demoPreview
                          ? "bg-amber-100 text-amber-700 border-amber-200"
                          : isManualMemory(m)
                            ? "bg-slate-100 text-slate-700 border-slate-200"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200",
                      )}
                    >
                      {tr(sourceLabel(m))}
                    </Badge>
                    <Badge variant="outline">{m.user_id ? tr("Personale") : tr("Aziendale")}</Badge>
                    {m.shared_with_assistants && <Badge variant="outline">{tr("Condivisa tra assistenti")}</Badge>}
                    {m.expires_at && Date.parse(m.expires_at) <= ora && <Badge variant="outline">{tr("Scaduta")}</Badge>}
                    {confronti.has(m.id) && <span className="text-xs text-amber-800">{tr("Verifica se esiste un duplicato o un valore diverso")}</span>}
                    {!m.enabled && (
                      <Badge variant="outline" className="text-[10px] gap-1 bg-slate-100 text-slate-600">
                        <EyeOff className="h-2.5 w-2.5" />
                        {tr("Disabilitata")}
                      </Badge>
                    )}
                    {isNeverUsed(m) && (
                      <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200">
                        {tr("Mai usata")}
                      </Badge>
                    )}
                    {isLowConfidence(m) && (
                      <Badge variant="outline" className="text-[10px] bg-rose-50 text-rose-700 border-rose-200">
                        {tr("Da verificare")}
                      </Badge>
                    )}
                    {isStale(m) && (
                      <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-200">
                        {m.expires_at && !(Date.parse(m.expires_at)>ora) ? tr("Scaduta") : tr("Da rivedere")}
                      </Badge>
                    )}
                    <span className="text-[10px] text-muted-foreground ml-auto">{tr("{n} usi · creata il {data}", { n: m.hits_count ?? 0, data: new Date(m.created_at).toLocaleDateString(intlCampo()) })}</span>
                  </div>
                  <p className="text-sm leading-snug">{m.content}</p>
                  {m.source && m.confidence != null && (
                    <p className="text-[10px] text-muted-foreground">
                      {tr("Fonte: {fonte} · Sicurezza: {percento}%", { fonte: tr(sourceLabel(m)), percento: (m.confidence * 100).toFixed(0) })}
                      {demoPreview ? ` ${tr("· anteprima non salvata")}` : ""}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0 max-md:w-full max-md:justify-end max-md:[&_button]:size-11 max-md:[&_a]:size-11">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    asChild
                    title={tr("Vedi nel Cervello")}
                  >
                    <a href={`/azienda/impostazioni/ai-memoria?tab=cervello&memory=${encodeURIComponent(m.id)}`}>
                      <Link2 className="h-3.5 w-3.5" />
                    </a>
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    onClick={() => toggleMut.mutate({ id: m.id, enabled: !m.enabled })}
                    disabled={demoPreview}
                    title={m.enabled ? tr("Disabilita") : tr("Riattiva")}
                  >
                    {m.enabled ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    onClick={() => openEdit(m)}
                    disabled={demoPreview}
                    title={tr("Modifica")}
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 text-rose-600 hover:text-rose-700"
                    onClick={() => {
                      if (confirm(tr("Eliminare definitivamente questa memoria? L'azione è irreversibile."))) {
                        deleteMut.mutate(m.id);
                      }
                    }}
                    disabled={demoPreview}
                    title={tr("Elimina")}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit/Create Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form.id ? tr("Modifica memoria") : tr("Aggiungi memoria")}</DialogTitle>
            <DialogDescription>
              {tr("L’assistente potrà richiamare questo ricordo quando è pertinente.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {!form.id && <fieldset className="flex flex-wrap gap-3 text-sm">
              <legend className="mb-1 font-medium">{tr("Chi può usare il ricordo?")}</legend>
              <label><input type="radio" name="ambito" checked={!!form.personale} onChange={() => setForm({...form, personale:true})} /> {tr("Solo io")}</label>
              {condivisione && <label><input type="radio" name="ambito" checked={!form.personale} onChange={() => setForm({...form, personale:false})} /> {tr("Azienda")}</label>}
            </fieldset>}
            {form.id && form.condivisa !== undefined && form.source === "user_explicit" && form.memory_type === "preference" &&
              <label className="block rounded-md border p-3 text-sm">
                <input type="checkbox" checked={!!form.condivisa} onChange={e => setForm({...form,condivisa:e.target.checked})} />
                {" "}{tr("Usa questa preferenza con tutti gli assistenti nelle chat")}
                <span className="block text-xs text-muted-foreground">{tr("Mantiene lo stesso ambito personale o aziendale. Evita dati riservati.")}</span>
              </label>}
            {doppione && <p role="alert">{tr("Questo ricordo esiste già per lo stesso assistente e ambito.")}</p>}
            <div>
              <Label className="text-xs" htmlFor="mem-assistente">{tr("Assistente")}</Label>
              <Select value={form.persona_key} onValueChange={(v) => setForm({ ...form, persona_key: v })}>
                <SelectTrigger id="mem-assistente">
                  <SelectValue placeholder={tr("Scegli l'assistente")} />
                </SelectTrigger>
                <SelectContent>
                  {personasForMemory.map((p) => (
                    <SelectItem key={p.persona_key} value={p.persona_key}>{p.display_name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs" htmlFor="mem-tipo">{tr("Tipo")}</Label>
              <Select value={form.memory_type} onValueChange={(v) => setForm({ ...form, memory_type: v as FormData["memory_type"] })}>
                <SelectTrigger id="mem-tipo">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(TYPE_LABEL).map(([key, t]) => (
                    <SelectItem key={key} value={key}>{tr(t.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs" htmlFor="mem-contenuto">{tr("Contenuto")}</Label>
              <Textarea
                id="mem-contenuto"
                value={form.content}
                onChange={(e) => setForm({ ...form, content: e.target.value })}
                placeholder={socialPreview ? tr("Es. Tono tecnico, testi brevi, senza emoji") : tr("es. Florin preferisce vedere il P&L mensile vs settimanale")}
                rows={3}
                className="text-sm"
              />
              <p className="text-[10px] text-muted-foreground mt-1">
                {tr("Scrivi una frase chiara e breve: l'assistente la leggerà prima di rispondere.")}
              </p>
              {socialPreview && (
                <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">
                  <strong>{tr("Gestione Social")}</strong> · {form.confidence < 0.8
                    ? tr("Per usare questa preferenza nei post serve una sicurezza di almeno 80%.")
                    : socialPreview.join(" · ") || tr("Nessuna indicazione riconosciuta. Prova con “Tono tecnico, testi brevi, senza emoji”.")}
                </p>
              )}
            </div>
            <div>
              <Label className="text-xs" htmlFor="mem-sicurezza">{tr("Sicurezza ({valore}%)", { valore: (form.confidence * 100).toFixed(0) })}</Label>
              <input
                id="mem-sicurezza"
                type="range"
                min="0.1"
                max="1.0"
                step="0.1"
                value={form.confidence}
                onChange={(e) => setForm({ ...form, confidence: Number(e.target.value) })}
                className="w-full"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>{tr("Annulla")}</Button>
            <Button
              onClick={() => upsertMut.mutate(form)}
              disabled={!!doppione || upsertMut.isPending || !form.persona_key || !form.content.trim()}
            >
              {upsertMut.isPending ? tr("Salvo…") : (form.id ? tr("Salva modifiche") : tr("Crea memoria"))}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Card className="border-amber-200 bg-amber-50/30 dark:bg-amber-950/10 dark:border-amber-900">
        <CardContent className="p-3 flex items-start gap-2">
          <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <p className="text-xs text-muted-foreground leading-relaxed">
            <strong>{tr("Privacy:")}</strong> {tr("i ricordi sono visibili solo nella tua azienda. Quelli scritti qui valgono per tutte le persone dell'azienda. Per i ricordi personali (le preferenze di una sola persona) usa la chat con l'assistente: li crea da solo quando nota un'abitudine stabile.")}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
