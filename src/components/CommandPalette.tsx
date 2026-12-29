import { useState, useEffect, useMemo, useRef } from "react";
import { apriNuovaScheda } from "@/lib/nuovaScheda";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  CommandDialog, CommandInput, CommandList, CommandEmpty,
  CommandGroup, CommandItem, CommandSeparator,
} from "@/components/ui/command";
import {
  Package, User, UserCircle, MessageSquare, Loader2, Settings, Sparkles, Bot, BookOpen, Search,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { useGlobalSearch, type SearchResult } from "@/hooks/useGlobalSearch";
import { useAuth } from "@/contexts/AuthContext";
import { useSezioniSpente } from "@/hooks/useSezioni";
import { useGarePilot } from "@/modules/gare-appalti/useGarePilot";
import { macroAreas } from "@/lib/sidebarConfig";
import { isDemoCompanyId } from "@/lib/constants/demoCompany";
import { useVociImpostazioni } from "@/hooks/useVociImpostazioni";
import { cercaImpostazioni } from "@/lib/impostazioni/indiceImpostazioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { usePermissions } from "@/hooks/usePermissions";
import { actionDestinationAccess, actionDestinationUrl, actionDestinationTitle } from "@/lib/authorization/navigationAccess";

// 🆕 GAP 1 (Discoverability): personas AI nel command palette
interface AIPersonaLite {
  persona_key: string;
  display_name: string;
  short_label: string;
  example_questions: string[];
  category: string;
}

// 🆕 GAP 8 (Search semantica globale): risultati semantici dalla KB
interface SemanticSearchResult {
  chunk_id: string;
  doc_id: string;
  title: string;
  category_path: string;
  content_preview: string;
  similarity: number;
  language?: string;
}

// 🆕 GAP 8b (cross-entity): risultati clienti/cantieri/fatture
interface EntitySearchResult {
  id: string;
  entity_type: "customer" | "order" | "invoice" | "opportunity" | "subcontractor" | "supplier";
  entity_id: string;
  content: string;
  metadata: Record<string, unknown>;
  similarity: number;
}

interface SemanticResponse {
  results?: SemanticSearchResult[];
  entity_results?: EntitySearchResult[];
  total_search_ms?: number;
  error?: string;
  info?: string;
}

const ENTITY_LABEL: Record<string, { label: string; route: (id: string) => string }> = {
  customer:      { label: "Cliente",       route: (id) => `/azienda/clienti/${id}` },
  order:         { label: "Commessa",      route: (id) => `/azienda/ordini/${id}` },
  invoice:       { label: "Fattura",       route: (id) => `/azienda/documenti/importata/${id}` },
  opportunity:   { label: "Opportunità",   route: (id) => `/azienda/marketing/opportunita/${id}` },
  subcontractor: { label: "Subappaltatore", route: (id) => `/azienda/subappaltatori/${id}` },
  supplier:      { label: "Fornitore",     route: (_id) => `/azienda/impostazioni/fornitori` },
};

// Le impostazioni si cercano con lo stesso indice e lo stesso motore del ⌘K delle impostazioni
// (lib/impostazioni/indiceImpostazioni.ts): stesse parole, stessi permessi, stesso piano. Qui, in mezzo a clienti
// e commesse, ne bastano le prime.
const MAX_IMPOSTAZIONI = 8;

const RESULT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Package, User, UserCircle, MessageSquare,
};

const TYPE_LABELS: Record<string, string> = {
  order: "Commesse",
  customer: "Clienti",
  contact: "Contatti Marketing",
  ticket: "Ticket",
  quote: "Preventivi",
};

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// Flatten macro-areas into grouped nav items
const navGroups = macroAreas.map(area => ({
  title: area.title,
  icon: area.icon,
  items: area.items.map(item => ({
    title: item.title,
    url: item.url,
    icon: item.icon,
    demoCompanyOnly: item.demoCompanyOnly,
    garePilotOnly: item.garePilotOnly,
  })),
}));

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const t = useT();
  const permissions = usePermissions();
  const [query, setQuery] = useState("");
  const [includiCestino, setIncludiCestino] = useState(false);
  const navigate = useNavigate();
  const { effectiveCompany } = useAuth();
  const isDemoBaseline = isDemoCompanyId(effectiveCompany?.id);
  // Le impostazioni fuori dal piano o senza permesso non si cercano (21/09/2026).
  const { voci: vociImpostazioni } = useVociImpostazioni(open);

  const { data: results = [], isFetching } = useGlobalSearch(query, effectiveCompany?.id, includiCestino);

  // 🆕 GAP 1: carica personas + esempi (cached, refetch ogni 5 min)
  const { data: personas = [] } = useQuery({
    queryKey: ["command-palette-personas"],
    queryFn: async (): Promise<AIPersonaLite[]> => {
      const { data, error } = await supabase
        .from("ai_personas" as never)
        .select("persona_key, display_name, short_label, example_questions, category")
        .eq("enabled", true)
        .order("category");
      if (error) return [];
      return (data ?? []) as unknown as AIPersonaLite[];
    },
    staleTime: 5 * 60 * 1000,
    enabled: open, // carica solo quando palette aperto (evita fetch su ogni mount)
  });

  // 🆕 GAP 8 + 8b: search semantica nella KB + entità (cross-entity)
  const { data: semanticBundle, isFetching: isSemanticFetching } = useQuery({
    queryKey: ["command-palette-semantic", query, effectiveCompany?.id],
    enabled: open && query.length >= 3,
    staleTime: 60_000,
    queryFn: async (): Promise<{ kb: SemanticSearchResult[]; entities: EntitySearchResult[] }> => {
      const { data, error } = await supabase.functions.invoke<SemanticResponse>(
        "semantic-search-global",
        {
          body: {
            query,
            top_k: 5,
            min_similarity: 0.25,
            company_id: effectiveCompany?.id,
            search_in: ["kb_documents", "entities"],
          },
        },
      );
      if (error || !data) return { kb: [], entities: [] };
      const entities = data.entity_results ?? [];
      const idsOrdini = entities.filter((r) => r.entity_type === "order").map((r) => r.entity_id);
      if (idsOrdini.length === 0 || !effectiveCompany?.id) {
        return { kb: data.results ?? [], entities: entities.filter((r) => r.entity_type !== "order") };
      }
      const { data: attivi } = await supabase.from("orders").select("id")
        .eq("company_id", effectiveCompany.id).in("id", idsOrdini).is("deleted_at", null);
      const visibili = new Set((attivi ?? []).map((r) => r.id));
      return {
        kb: data.results ?? [],
        entities: entities.filter((r) => r.entity_type !== "order" || visibili.has(r.entity_id)),
      };
    },
    retry: 0, // search è "best effort" — no retry se fallisce
  });
  const semanticData = semanticBundle?.kb ?? [];
  const entityData = semanticBundle?.entities ?? [];

  useEffect(() => {
    if (open) return;
    const timeout = window.setTimeout(() => {
      setQuery("");
      setIncludiCestino(false);
    }, 200);
    return () => window.clearTimeout(timeout);
  }, [open]);

  // Cmd/Ctrl con il clic o con Invio: il risultato si apre in un'altra scheda del browser e la ricerca resta qui.
  const nuovaScheda = useRef(false);
  const segnaTasti = (e: { metaKey: boolean; ctrlKey: boolean }) => { nuovaScheda.current = e.metaKey || e.ctrlKey; };
  const handleSelect = (url: string) => {
    if (nuovaScheda.current) { nuovaScheda.current = false; apriNuovaScheda(url); return; }
    navigate(url);
    onOpenChange(false);
  };

  /** Apre AssistenteAIPage con persona pre-selezionata + question pre-compilata. */
  const askPersona = (personaKey: string, prefillMessage?: string) => {
    const url = prefillMessage
      ? `/azienda/assistente-ai?persona=${personaKey}&q=${encodeURIComponent(prefillMessage)}`
      : `/azienda/assistente-ai?persona=${personaKey}`;
    handleSelect(url);
  };

  // Filtra personas + esempi in base al query
  const filteredPersonaItems = useMemo(() => {
    if (!personas.length) return [];
    const q = query.toLowerCase().trim();
    type Item = { kind: "persona" | "example"; persona: AIPersonaLite; question?: string };
    const items: Item[] = [];
    for (const p of personas) {
      const personaMatch =
        !q ||
        p.display_name.toLowerCase().includes(q) ||
        p.short_label.toLowerCase().includes(q) ||
        p.persona_key.toLowerCase().includes(q);
      if (personaMatch) items.push({ kind: "persona", persona: p });
      // Esempi cliccabili: matchano sia con q sia mostrati di default (top 2 per persona) se no query
      const examplesToShow = q
        ? (p.example_questions ?? []).filter((ex) => ex.toLowerCase().includes(q))
        : (personaMatch ? [] : []);
      for (const ex of examplesToShow) {
        items.push({ kind: "example", persona: p, question: ex });
      }
    }
    // Limita a 30 per evitare listone (search più precisa)
    return items.slice(0, 30);
  }, [personas, query]);

  const groupedResults = results.reduce((acc, r) => {
    const group = TYPE_LABELS[r.type] ?? "Risultati";
    (acc[group] = acc[group] ?? []).push(r);
    return acc;
  }, {} as Record<string, SearchResult[]>);

  const showGarePilot = !!useGarePilot().role;
  const { urlSpento } = useSezioniSpente();
  const filteredNavGroups = useMemo(() => {
    const visibleGroups = navGroups
      .map(group => ({
        ...group,
        items: group.items.filter(item => (!item.demoCompanyOnly || isDemoBaseline) && (!item.garePilotOnly || showGarePilot) && !urlSpento(item.url) && actionDestinationAccess(item.url, permissions) !== false)
          .map(item => ({ ...item, url: actionDestinationUrl(item.url, permissions), title: actionDestinationTitle(item.url, item.title, permissions) })),
      }))
      .filter(group => group.items.length > 0);
    if (query.length < 2) return visibleGroups;
    const q = query.toLowerCase();
    return visibleGroups
      .map(group => ({
        ...group,
        items: group.items.filter(item =>
          item.title.toLowerCase().includes(q) || t(item.title).toLowerCase().includes(q)
        ),
      }))
      .filter(group => group.items.length > 0);
  }, [query, isDemoBaseline, showGarePilot, urlSpento, t, permissions]);

  const filteredSettingsItems = useMemo(() => {
    if (query.length < 2) return [];
    return cercaImpostazioni(vociImpostazioni, query).slice(0, MAX_IMPOSTAZIONI);
  }, [query, vociImpostazioni]);

  return (
    // shouldFilter={false}: questa palette filtra già tutto da sé — le voci di
    // navigazione e impostazioni per testo, i risultati d'azienda con una query
    // al server. Il filtro interno di cmdk arrivava dopo e nascondeva i
    // risultati veri: cercando il cognome di un cliente il gruppo "Clienti"
    // compariva con zero voci dentro, e sembrava che la ricerca non trovasse
    // niente mentre il cliente era stato trovato eccome.
    <CommandDialog open={open} onOpenChange={onOpenChange} shouldFilter={false}>
      <CommandInput
        onKeyDown={segnaTasti}
        placeholder={t("Cerca ordini, clienti, AI, impostazioni...")}
        value={query}
        onValueChange={setQuery}
      />
      <label className="flex items-center gap-2 border-b px-4 py-2 text-xs text-muted-foreground">
        <Checkbox checked={includiCestino} onCheckedChange={(v) => setIncludiCestino(v === true)} />
        {t("Includi il cestino di commesse e preventivi")}
      </label>
      <CommandList onClickCapture={segnaTasti}>
        {isFetching && (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        )}

        {query.length >= 2 && !isFetching && results.length === 0 && filteredNavGroups.length === 0 && filteredSettingsItems.length === 0 && filteredPersonaItems.length === 0 && entityData.length === 0 && (semanticData ?? []).length === 0 && (
          <CommandEmpty>{t("Nessun risultato per \"{query}\"", { query: String(query ?? "") })}</CommandEmpty>
        )}

        {/* 🆕 GAP 1: AI Personas + esempi cliccabili. Quando query vuoto mostra
            le personas in alto come "shortcut alle 18 AI persone". Quando
            query c'è, filtra anche le example_questions (così "fattura"
            mostra esempi tipo "Genera la LIPE trimestrale" da commercialista). */}
        {filteredPersonaItems.length > 0 && (
          <>
            <CommandGroup heading={t("AI · Personas e domande")}>
              {filteredPersonaItems.map((it, idx) => {
                if (it.kind === "persona") {
                  return (
                    <CommandItem
                      key={`p-${it.persona.persona_key}-${idx}`}
                      onSelect={() => askPersona(it.persona.persona_key)}
                      className="flex items-center gap-3"
                    >
                      <Bot className="h-4 w-4 text-violet-600" />
                      <div className="flex flex-col min-w-0">
                        <span className="text-sm font-medium truncate">{t("Chiedi a {display_name}", { display_name: String(it.persona.display_name ?? "") })}</span>
                        <span className="text-xs text-muted-foreground truncate">
                          {it.persona.short_label}
                        </span>
                      </div>
                    </CommandItem>
                  );
                }
                return (
                  <CommandItem
                    key={`e-${it.persona.persona_key}-${idx}`}
                    onSelect={() => askPersona(it.persona.persona_key, it.question!)}
                    className="flex items-center gap-3 pl-7"
                  >
                    <Sparkles className="h-3 w-3 text-violet-500 flex-shrink-0" />
                    <div className="flex flex-col min-w-0">
                      <span className="text-xs truncate">{it.question}</span>
                      <span className="text-[10px] text-muted-foreground truncate">
                        → {it.persona.display_name}
                      </span>
                    </div>
                  </CommandItem>
                );
              })}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        {Object.entries(groupedResults).map(([group, items]) => (
          <CommandGroup key={group} heading={t(group)}>
            {items.map((result) => {
              const Icon = RESULT_ICONS[result.icon] ?? Package;
              return (
                <CommandItem
                  key={`${result.type}-${result.id}`}
                  onSelect={() => handleSelect(result.url)}
                  className="flex items-center gap-3 py-2"
                >
                  <Icon className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                  <div className="flex flex-col min-w-0">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <span className="truncate">{result.title}</span>
                      {result.cestinato && <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{t("Nel cestino")}</span>}
                    </span>
                    {result.subtitle && (
                      <span className="text-xs text-muted-foreground truncate">
                        {result.subtitle}
                      </span>
                    )}
                  </div>
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}

        {results.length > 0 && query.length >= 2 && <CommandSeparator />}

        {/* 🆕 GAP 8: Risultati semantic search dalla KB (companies, normative, doc) */}
        {query.length >= 3 && (semanticData ?? []).length > 0 && (
          <>
            <CommandGroup heading={t("AI Search · Knowledge base")}>
              {(semanticData ?? []).map((r) => (
                <CommandItem
                  key={`sem-${r.chunk_id}`}
                  onSelect={() => handleSelect(`/azienda/assistente-ai?persona=brain&q=${encodeURIComponent(query)}`)}
                  className="flex items-start gap-3 py-2"
                >
                  <BookOpen className="h-4 w-4 text-violet-600 flex-shrink-0 mt-0.5" />
                  <div className="flex flex-col min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium truncate">{r.title}</span>
                      <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">
                        {(r.similarity * 100).toFixed(0)}%
                      </span>
                    </div>
                    <span className="text-[11px] text-muted-foreground line-clamp-2 leading-snug">
                      {r.content_preview}
                    </span>
                    <span className="text-[10px] text-muted-foreground/70 mt-0.5">
                      {r.category_path}
                    </span>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        {/* 🆕 GAP 8b: Risultati semantic search su ENTITÀ (clienti/cantieri/fatture) */}
        {query.length >= 3 && entityData.length > 0 && (
          <>
            <CommandGroup heading={t("AI Search · Clienti, cantieri, fatture")}>
              {entityData.map((r) => {
                const cfg = ENTITY_LABEL[r.entity_type];
                if (!cfg) return null;
                return (
                  <CommandItem
                    key={`ent-${r.id}`}
                    onSelect={() => handleSelect(cfg.route(r.entity_id))}
                    className="flex items-start gap-3 py-2"
                  >
                    <Sparkles className="h-4 w-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                    <div className="flex flex-col min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
                          {t(cfg.label)}
                        </span>
                        <span className="text-[10px] text-muted-foreground tabular-nums">
                          {(r.similarity * 100).toFixed(0)}%
                        </span>
                      </div>
                      <span className="text-xs line-clamp-2 leading-snug">
                        {r.content}
                      </span>
                    </div>
                  </CommandItem>
                );
              })}
            </CommandGroup>
            <CommandSeparator />
          </>
        )}

        {/* Loading semantic search */}
        {query.length >= 3 && isSemanticFetching && (semanticData ?? []).length === 0 && entityData.length === 0 && (
          <div className="px-2 py-1.5 text-[11px] text-muted-foreground flex items-center gap-2">
            <Search className="h-3 w-3 animate-pulse text-violet-500" />
            {t("Cerco semanticamente nella KB e nelle entità…")}
          </div>
        )}

        {/* Voci Impostazioni */}
        {filteredSettingsItems.length > 0 && (
          <>
            <CommandGroup heading={t("Impostazioni")}>
              {filteredSettingsItems.map((item) => (
                <CommandItem
                  key={item.url}
                  value={item.url}
                  onSelect={() => handleSelect(item.url)}
                  className="flex items-center gap-3"
                >
                  <Settings className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{t(item.title)}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{t(item.group)}</span>
                </CommandItem>
              ))}
            </CommandGroup>
            {filteredNavGroups.length > 0 && <CommandSeparator />}
          </>
        )}

        {filteredNavGroups.map((group) => {
          return (
            <CommandGroup key={group.title} heading={t(group.title)}>
              {group.items.map((item) => {
                const ItemIcon = item.icon;
                return (
                  <CommandItem
                    key={item.url}
                    onSelect={() => handleSelect(item.url)}
                    className="flex items-center gap-3"
                  >
                    <ItemIcon className="h-4 w-4 text-muted-foreground" />
                    <span>{t(item.title)}</span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          );
        })}
      </CommandList>

      <div className="border-t px-3 py-2 flex items-center justify-between text-xs text-muted-foreground">
        <span>{t("↑↓ naviga · ↵ apri · esc chiudi")}</span>
        <kbd className="pointer-events-none inline-flex h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium opacity-60">
          ⌘K
        </kbd>
      </div>
    </CommandDialog>
  );
}

export default CommandPalette;
