/**
 * Assistente AI → scheda «Memoria»: i ricordi degli assistenti, di tutta l'azienda o solo di chi li ha scritti.
 *
 * I ricordi nascono qui, a mano, o salvando una frase da una conversazione: nessun automatismo ne scrive (22/12/2026: la
 * pagina diceva il contrario). Gli assistenti li leggono solo nelle chat degli amministratori, fino a cinque per risposta
 * fra i venti più recenti, e mai sotto il 50% di sicurezza: lo decide `silvio_recall_persona_memory` nel database.
 *
 * Un errore dice il motivo; modificare, disattivare o eliminare un ricordo che le regole di accesso non lasciano toccare
 * lo dice, invece di rispondere «eliminato» e non fare niente.
 */
import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MemoryDesk } from "@/components/ai/MemoryDesk";
import { memoryTerms, previewMemory } from "@/components/ai/memoryPreview";
import { ricordiDaConfrontare, chiaveRicordo } from "../../../supabase/functions/_shared/memorySelection";
import { stileAzienda } from "../../../supabase/functions/_shared/socialEditorial";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { SICUREZZA_MINIMA, TIPI_RICORDO, nomeTipoRicordo, type TipoRicordo } from "@/lib/ai/tipiRicordo";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { MessaggioPerUtente, motivoDelRifiuto, righeToccate } from "@/lib/impostazioni/erroriPerUtente";
import { Edit2, Eye, EyeOff, MoreHorizontal, Network, Plus, Search, Trash2 } from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface MemoryRow {
  expires_at?: string | null;
  shared_with_assistants?: boolean;
  id: string;
  company_id: string;
  user_id: string | null;
  persona_key: string;
  memory_type: TipoRicordo;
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

/** Cosa mostra l'elenco: una scelta sola, al posto di dieci bottoni e di un interruttore per i disattivati. */
type Vista = "attivi" | "miei" | "azienda" | "verificare" | "disattivati" | "demo";
const RIGHE_PER_VOLTA = 50;

function isManualMemory(memory: MemoryRow) {
  return !memory.source || memory.source === "user_explicit" || memory.source === "manual";
}

function isDemoMemory(memory: MemoryRow) {
  return memory.isDemoPreview || memory.source?.startsWith("demo_");
}

function isLowConfidence(memory: MemoryRow) {
  return (memory.confidence ?? 1) < LOW_CONFIDENCE_THRESHOLD;
}

function isStale(memory: MemoryRow) {
  const staleBefore = Date.now() - STALE_DAYS * 24 * 60 * 60 * 1000;
  if(memory.expires_at && !(Date.parse(memory.expires_at)>Date.now())) return true;
  return new Date(memory.last_used_at ?? memory.created_at).getTime() < staleBefore;
}

/**
 * Perché un ricordo va riguardato: una ragione sola, la più importante. Un ricordo appena scritto e non ancora usato non
 * è un problema, e prima finiva subito tra quelli «da verificare».
 */
function motivoVerifica(memory: MemoryRow, daConfrontare: boolean, ora: number): string | null {
  if (memory.expires_at && !(Date.parse(memory.expires_at) > ora)) return "Scaduto";
  if ((memory.confidence ?? 1) < SICUREZZA_MINIMA) return "Troppo incerto: gli assistenti non lo usano";
  if (daConfrontare) return "Forse c'è un doppione o un ricordo che dice il contrario";
  if (isLowConfidence(memory)) return "Poco sicuro";
  if (isStale(memory)) return "Non usato da 90 giorni";
  return null;
}

export default function AIMemoryPage() {
  const tr = useT();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { effectiveCompany, user, role } = useAuth();
  const condivisione = role === "super_admin" || role === "company_admin";
  const [filterPersona, setFilterPersona] = useState<string>(() => new URLSearchParams(window.location.search).get("persona") || "all");
  const [previewPersona, setPreviewPersona] = useState("");
  const [question, setQuestion] = useState("");
  const [simulate, setSimulate] = useState(false);
  const prompt = useDebounce(question.trim(), 180);
  const [filterType, setFilterType] = useState<string>("all");
  const [vista, setVista] = useState<Vista>("attivi");
  const showDisabled = vista === "disattivati";
  const [quante, setQuante] = useState(RIGHE_PER_VOLTA);
  const [search, setSearch] = useState("");
  // PERF: debounce search per evitare filter() ad ogni keystroke su liste grandi
  const debouncedSearch = useDebounce(search.trim().toLowerCase(), 200);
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

  const isDemoCompany = isDemoCompanyId(effectiveCompany?.id);
  // Personas list
  const { data: personas = [], isSuccess: catalogoLetto, isError: catalogoNonLetto, refetch: rileggiCatalogo } = useQuery({
    queryKey: ["memory-personas",effectiveCompany?.id,user?.id],
    queryFn: async (): Promise<PersonaLite[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("ai_personas_public")
        .select("persona_key, display_name, category")
        .eq("enabled", true)
        .order("category");
      if (error) throw error;
      return ((data ?? []) as PersonaLite[]).filter((persona) => persona.persona_key === "silvio" || !isOrchestratorPersonaKey(persona.persona_key));
    },
    staleTime: 5 * 60 * 1000,
  });

  const personasForMemory = useMemo<PersonaLite[]>(
    // Gli assistenti d'esempio solo nell'azienda demo: altrove facevano sparire Silvio mentre l'elenco si caricava.
    () => personas.length > 0 || !isDemoCompany
      ? personas
      : DEMO_AI_PERSONAS.filter((persona) => !isOrchestratorPersonaKey(persona.persona_key)),
    [personas, isDemoCompany],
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
        if (!Object.hasOwn(TIPI_RICORDO, candidate.memory_type)) continue;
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
      vista==="demo" ? normalizedSavedMemories.filter(isDemoMemory) : normalizedRealMemories,
    [demoPreviewMemories, normalizedRealMemories, normalizedSavedMemories,vista,showDemoExamples,isDemoCompany],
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
  /** I ricordi della vista scelta, prima dei filtri: su questi si contano gli assistenti. */
  const dellaVista = useMemo(() => {
    let next = memories;
    if (vista === "miei") next = next.filter(m => m.user_id && m.user_id === user?.id);
    if (vista === "azienda") next = next.filter(m => m.user_id === null);
    if (vista === "disattivati") next = next.filter(m => !m.enabled);
    if (vista === "verificare") next = next.filter(m => motivoVerifica(m, confronti.has(m.id), ora) !== null);
    return next;
  }, [confronti, ora, user?.id, memories, vista]);
  const filteredMemories = useMemo(() => {
    let next = dellaVista;
    if (filterPersona !== "all") next = next.filter((memory) => memory.persona_key === filterPersona);
    if (filterType !== "all") next = next.filter((memory) => memory.memory_type === filterType);
    if (debouncedSearch) {
      const words = memoryTerms(debouncedSearch);
      const personaNameByKey = new Map(personasForMemory.map((persona) => [persona.persona_key, persona.display_name.toLowerCase()]));
      next = next.filter((memory) => (
        memory.content.toLowerCase().includes(debouncedSearch)
        || (words.length > 0 && words.every(w => memory.content.toLowerCase().includes(w)))
        || (personaNameByKey.get(memory.persona_key) ?? "").includes(debouncedSearch)
      ));
    }
    return next;
  }, [dellaVista, debouncedSearch, filterPersona, filterType, personasForMemory]);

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

  const stats = useMemo(() => {
    const perAssistente = new Map<string, number>();
    let daVerificare = 0;
    for (const m of memories) if (m.enabled && motivoVerifica(m, confronti.has(m.id), ora) !== null) daVerificare++;
    for (const m of dellaVista) {
      perAssistente.set(m.persona_key, (perAssistente.get(m.persona_key) ?? 0) + 1);
    }
    return {
      total: normalizedRealMemories.length,
      demo: normalizedSavedMemories.length - normalizedRealMemories.length,
      daVerificare,
      perAssistente,
    };
  }, [confronti, dellaVista, memories, normalizedRealMemories, normalizedSavedMemories, ora]);

  const nomeAssistente = (chiave: string) => personasForMemory.find((p) => p.persona_key === chiave)?.display_name ?? (catalogoLetto ? tr("Assistente non più attivo") : tr("Assistente"));
  const filtriAccesi = filterPersona !== "all" || filterType !== "all" || vista !== "attivi" || !!debouncedSearch;
  const viste: { valore: Vista; testo: string }[] = [
    { valore: "attivi", testo: tr("Tutti i ricordi attivi") },
    { valore: "miei", testo: tr("Solo i miei") },
    { valore: "azienda", testo: tr("Di tutta l'azienda") },
    { valore: "verificare", testo: stats.daVerificare > 0 ? tr("Da verificare ({n})", { n: stats.daVerificare }) : tr("Da verificare") },
    { valore: "disattivati", testo: tr("Disattivati") },
    ...(stats.demo > 0 ? [{ valore: "demo" as const, testo: tr("Memorie demo") }] : []),
  ];
  const origine = (m: MemoryRow) => isDemoMemory(m) ? tr("esempio")
    : m.source?.startsWith("session:") || m.source === "chat" ? tr("da una conversazione")
    : isManualMemory(m) ? tr("scritto a mano") : tr("dall'assistente");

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

  const chiediElimina = async (m: MemoryRow) => {
    const ok = await confirm({
      title: tr("Eliminare questo ricordo?"),
      description: tr("Sparisce anche la sua cronologia e non si può recuperare. Se vuoi solo metterlo da parte, disattivalo."),
      confirmLabel: tr("Elimina"),
      variant: "destructive",
    });
    if (ok) deleteMut.mutate(m.id);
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
    <div className="space-y-4">
      {proposta && (knownPersonaKeys.has("direttore_marketing") || knownPersonaKeys.has("marketing")) && !letta && !showDemoExamples && !memoriesError && !isLoading && (
        <div className="rounded-lg border bg-muted/30 p-3 text-sm">
          <strong>{tr("Proposta da Gestione Social")}</strong>
          <p>{proposta} · {tr("Verifica il testo prima di salvarlo per l’azienda.")}</p>
          <Button size="sm" className="max-md:h-11" onClick={() => {
            const persona_key = knownPersonaKeys.has("direttore_marketing") ? "direttore_marketing" : "marketing";
            setForm({...EMPTY_FORM, persona_key, memory_type:"preference", personale:false, content:proposta});
            setEditOpen(true);
            segnaLetta(true);
          }}>{tr("Rivedi proposta")}</Button>
          <Button size="sm" variant="ghost" className="max-md:h-11" onClick={() => segnaLetta(true)}>{tr("Ignora")}</Button>
        </div>
      )}
      <SezioneImpostazione
        id="ricordi"
        titolo={tr("Memoria degli assistenti")}
        descrizione={condivisione ? tr("Quello che gli assistenti devono tenere a mente quando ti rispondono.")
          : tr("Per ora gli assistenti usano i ricordi solo quando rispondono agli amministratori.")}
        azione={<>
          {isDemoCompany && (
            <Button type="button" size="sm" variant="ghost" className="h-8 max-md:h-11" aria-pressed={showDemoExamples}
              onClick={() => { setDemoExamplesCompany(showDemoExamples ? null : effectiveCompany?.id ?? null); setVista("attivi"); }}>
              {showDemoExamples ? tr("Torna alle memorie salvate") : tr("Vedi esempi demo")}
            </Button>
          )}
          <NuovoInTestata dati={{ etichetta: tr("Aggiungi ricordo"), onClick: openCreate }}>
            <Button onClick={openCreate} size="sm" className="h-8 gap-1.5 max-md:h-11">
              <Plus className="h-4 w-4" />
              {tr("Aggiungi ricordo")}
            </Button>
          </NuovoInTestata>
        </>}
      >
        <div className="grid grid-cols-2 gap-2 px-4 py-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,2fr)]">
          <Select value={filterPersona} onValueChange={setFilterPersona}>
            <SelectTrigger className="h-9 text-sm max-md:h-11" aria-label={tr("Assistente")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("Tutti gli assistenti")}</SelectItem>
              {personasForMemory.map((p) => (
                <SelectItem key={p.persona_key} value={p.persona_key}>
                  {p.display_name}{stats.perAssistente.has(p.persona_key) ? ` (${stats.perAssistente.get(p.persona_key)})` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filterType} onValueChange={setFilterType}>
            <SelectTrigger className="h-9 text-sm max-md:h-11" aria-label={tr("Tipo")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr("Tutti i tipi")}</SelectItem>
              {Object.entries(TIPI_RICORDO).map(([key, nome]) => (
                <SelectItem key={key} value={key}>{tr(nome)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={vista} onValueChange={(v) => { setVista(v as Vista); setQuante(RIGHE_PER_VOLTA); }}>
            <SelectTrigger className="h-9 text-sm max-md:h-11 max-lg:col-span-2" aria-label={tr("Quali ricordi")}><SelectValue /></SelectTrigger>
            <SelectContent>
              {viste.map((v) => <SelectItem key={v.valore} value={v.valore}>{v.testo}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className="relative max-lg:col-span-2">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              placeholder={tr("Cerca tra i ricordi")}
              aria-label={tr("Cerca tra i ricordi")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 pl-8 text-sm max-md:h-11"
            />
          </div>
        </div>

        {catalogoNonLetto && personas.length === 0 && !memoriesError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <span>{tr("Non riesco a leggere i nomi degli assistenti.")}</span>
            <Button size="sm" variant="outline" className="max-md:h-11" onClick={() => void rileggiCatalogo()}>{tr("Riprova")}</Button>
          </div>
        )}
        {memoriesError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <span>{tr("Non riesco a leggere i ricordi in questo momento.")}</span>
            <Button size="sm" variant="outline" className="max-md:h-11" onClick={() => void retryMemories()}>{tr("Riprova")}</Button>
          </div>
        )}

        {isLoading ? (
          <div className="space-y-2 px-4 py-3">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : filteredMemories.length === 0 ? (!memoriesError && (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">
            {filtriAccesi ? tr("Nessun ricordo con questi filtri.") : tr("Ancora nessun ricordo. Aggiungine uno, oppure salva una frase da una conversazione precedente.")}
          </p>
        )) : (
          filteredMemories.slice(0, quante).map((m) => {
            const demo = isDemoMemory(m);
            const motivo = m.enabled && !demo ? motivoVerifica(m, confronti.has(m.id), ora) : null;
            const modificabile = !demo && (m.user_id === user?.id || condivisione);
            return (
              <div key={m.id} data-ricordo={m.id} className="flex items-start gap-2 px-4 py-2.5">
                <div className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", !m.enabled && "opacity-60")}>
                  <p className="text-sm leading-snug">{m.content}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {[
                      nomeAssistente(m.persona_key), tr(nomeTipoRicordo(m.memory_type)),
                      m.user_id ? tr("Solo io") : tr("Tutta l'azienda"),
                      ...(m.shared_with_assistants ? [tr("Usato da tutti gli assistenti")] : []),
                      origine(m), new Date(m.created_at).toLocaleDateString(intlCampo()),
                    ].join(" · ")}
                  </p>
                  {!m.enabled && <p className="mt-0.5 text-xs font-medium text-muted-foreground">{tr("Disattivato")}</p>}
                  {motivo && <p className="mt-0.5 text-xs font-medium text-amber-800 dark:text-amber-300">{tr(motivo)}</p>}
                </div>
                {modificabile && (
                  <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0 max-md:size-11" onClick={() => openEdit(m)}
                    title={tr("Modifica")} aria-label={tr("Modifica")}>
                    <Edit2 className="h-4 w-4" />
                  </Button>
                )}
                {!demo && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0 max-md:size-11" title={tr("Altre azioni")} aria-label={tr("Altre azioni")}>
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {/* La mappa mostra solo i ricordi attivi e non scaduti. */}
                      {m.enabled && motivo !== "Scaduto" && <DropdownMenuItem asChild className="gap-2 max-md:min-h-11">
                        <Link to={`/azienda/impostazioni/ai-memoria?tab=cervello&memory=${encodeURIComponent(m.id)}`}>
                          <Network className="h-4 w-4" /> {tr("Vedi nella mappa")}
                        </Link>
                      </DropdownMenuItem>}
                      {modificabile && <>
                        <DropdownMenuItem className="gap-2 max-md:min-h-11" onSelect={() => toggleMut.mutate({ id: m.id, enabled: !m.enabled })}>
                          {m.enabled ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          {m.enabled ? tr("Disattiva") : tr("Riattiva")}
                        </DropdownMenuItem>
                        <DropdownMenuItem className="gap-2 text-destructive focus:text-destructive max-md:min-h-11" onSelect={() => void chiediElimina(m)}>
                          <Trash2 className="h-4 w-4" /> {tr("Elimina")}
                        </DropdownMenuItem>
                      </>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            );
          })
        )}
        {!isLoading && filteredMemories.length > quante && (
          <div className="px-4 py-2 text-center">
            <Button variant="ghost" size="sm" className="max-md:h-11" onClick={() => setQuante(quante + RIGHE_PER_VOLTA)}>
              {tr("Mostra altri ({n})", { n: filteredMemories.length - quante })}
            </Button>
          </div>
        )}
        {realMemories.length >= MEMORY_QUERY_LIMIT && (
          <p className="px-4 py-2 text-xs text-muted-foreground">{tr("Sono visibili solo i 1.000 ricordi più recenti. I conteggi riguardano questa selezione.")}</p>
        )}
      </SezioneImpostazione>

      {condivisione && effectiveCompany?.id && user?.id && !showDemoExamples && !isLoading && !memoriesError && stats.total > 0 && (
        <details className="rounded-lg border bg-card text-sm" onToggle={event => {
          if (event.target !== event.currentTarget) return;
          setSimulate(event.currentTarget.open);
          if (!event.currentTarget.open) setQuestion("");
          else if (filterPersona !== "all") setPreviewPersona(filterPersona);
        }}>
          <summary className="flex cursor-pointer items-center px-4 py-3 font-semibold max-md:min-h-11">{tr("Prove e cronologia")}</summary>
          <div className="divide-y border-t">
            <div className="space-y-3 px-4 py-3">
              <p className="text-xs text-muted-foreground">{tr("Scrivi una domanda e guarda quali ricordi userebbe l'assistente. Non viene inviato niente.")}</p>
              <div className="grid gap-2 sm:grid-cols-[minmax(12rem,1fr)_2fr]">
                <select aria-label={tr("Assistente della prova")} className="h-9 min-w-0 rounded-md border bg-background px-2 max-md:h-11" value={previewPersona} onChange={e => setPreviewPersona(e.target.value)}>
                  <option value="">{tr("Seleziona un assistente")}</option>
                  {personasForMemory.map(p => <option key={p.persona_key} value={p.persona_key}>{p.display_name}</option>)}
                </select>
                <Input disabled={!knownPersonaKeys.has(previewPersona)} maxLength={1000} value={question} onChange={e => setQuestion(e.target.value)}
                  className="h-9 max-md:h-11" aria-label={tr("Domanda")} placeholder={tr("Domanda")} />
              </div>
              {preview && prompt === question.trim() && <div aria-live="polite">
                <p className="text-xs text-muted-foreground">
                  {preview.selected.length === 0 ? tr("Nessun ricordo da usare per questo assistente.")
                    : tr("Ne userebbe {n} su {totale}", { n: preview.selected.length, totale: preview.eligible })}
                </p>
                {preview.selected.map(m => <div key={m.id} className="flex items-center justify-between gap-3 border-t py-2">
                  <div className="min-w-0 break-words"><p>{m.content}</p>
                    <span className="text-xs text-muted-foreground">{nomeAssistente(m.persona_key)} · {m.user_id ? tr("Solo io") : tr("Tutta l'azienda")} · {new Date(m.created_at).toLocaleDateString(intlCampo())}</span>
                  </div>
                  <Button type="button" variant="outline" size="sm" className="max-md:h-11" onClick={() => openEdit({...m,source:m.source ?? null})}>{tr("Modifica")}</Button>
                </div>)}
              </div>}
            </div>
            <MemoryDesk key={JSON.stringify([effectiveCompany.id,user.id])} company={effectiveCompany.id} user={user.id}
              rows={realMemories} now={ora} assistants={personasForMemory} />
          </div>
        </details>
      )}

      {/* Edit/Create Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form.id ? tr("Modifica ricordo") : tr("Aggiungi ricordo")}</DialogTitle>
            <DialogDescription>
              {tr("L’assistente potrà richiamare questo ricordo quando è pertinente.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {!form.id && <fieldset className="flex flex-wrap gap-3 text-sm">
              <legend className="mb-1 font-medium">{tr("Chi può usare il ricordo?")}</legend>
              <label className="flex items-center gap-1.5 max-md:min-h-11"><input type="radio" name="ambito" checked={!!form.personale} onChange={() => setForm({...form, personale:true})} /> {tr("Solo io")}</label>
              {condivisione && <label className="flex items-center gap-1.5 max-md:min-h-11"><input type="radio" name="ambito" checked={!form.personale} onChange={() => setForm({...form, personale:false})} /> {tr("Azienda")}</label>}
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
                  {Object.entries(TIPI_RICORDO).map(([key, nome]) => (
                    <SelectItem key={key} value={key}>{tr(nome)}</SelectItem>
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
                placeholder={socialPreview ? tr("Es. Tono tecnico, testi brevi, senza emoji") : tr("Es. Il cliente Rossi vuole essere chiamato solo di mattina")}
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
                className="w-full max-md:h-11"
              />
              {form.confidence < SICUREZZA_MINIMA && (
                <p className="text-xs text-amber-800" role="status">{tr("Sotto il 50% gli assistenti non usano questo ricordo.")}</p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>{tr("Annulla")}</Button>
            <Button
              onClick={() => upsertMut.mutate(form)}
              disabled={!!doppione || upsertMut.isPending || !form.persona_key || !form.content.trim()}
            >
              {upsertMut.isPending ? tr("Salvo…") : (form.id ? tr("Salva modifiche") : tr("Salva ricordo"))}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <p className="text-xs text-muted-foreground">
        {tr("I ricordi restano nella tua azienda; quelli personali li vedi solo tu. Gli assistenti li leggono quando rispondono agli amministratori, al massimo cinque per volta.")}
      </p>
    </div>
  );
}
