/**
 * Listini AI modificabili sul posto: costo dei render (`render_provider_pricing`), ricarico per compito
 * (`ai_pricing_markup`), agenti (`ai_agent_pricing`), con i prezzi ufficiali dei fornitori per confronto. Le
 * funzioni del server li rileggono a ogni chiamata; quanto già registrato non cambia.
 */
import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { formatError } from "@/lib/errors";

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

interface RenderPricingRow {
  id: string;
  provider_key: string;
  model: string;
  pricing_mode: "per_image" | "per_token" | "hybrid";
  price_input_image_eur: number;
  price_input_token_eur: number;
  price_output_image_eur: number;
  price_output_token_eur: number;
  fallback_cost_per_call_eur: number;
  effective_from: string;
  effective_to: string | null;
  notes: string | null;
}

interface MarkupRow {
  id: string;
  task_kind: string;
  display_label: string;
  markup_multiplier: number;
  min_charge_eur: number;
  description: string | null;
  enabled: boolean;
}

interface AgentPricingRow {
  id: string;
  provider: string;
  label: string | null;
  model_tier: "standard" | "advanced" | "voice";
  cost_real_per_unit: number;
  cost_billed_per_unit: number;
  markup_multiplier: number;
  unit_label: string;
  is_active: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// REFERENCE CATALOG — prezzi ufficiali noti per confronto
// ─────────────────────────────────────────────────────────────────────────────

type PricingRef = {
  label: string;
  url: string;
  notes: string;
  category: "image" | "chat" | "voice" | "transcription" | "embedding" | "vision";
  example_eur: number; // valore tipico "per unità di output"
};

const OFFICIAL_PRICING_REFERENCE: Record<string, PricingRef> = {
  // ── Image generation ──
  "openai/gpt-image-1": {
    label: "OpenAI gpt-image-1 (1024×1024 HQ)",
    url: "https://platform.openai.com/docs/pricing",
    notes: "$40/1M output tokens · ~1500–3000 token/HQ → ~$0.06–0.12/render",
    category: "image",
    example_eur: 0.085,
  },
  "openai/dall-e-2": {
    label: "OpenAI dall-e-2 (1024×1024)",
    url: "https://platform.openai.com/docs/pricing",
    notes: "$0.020/immagine fissa",
    category: "image",
    example_eur: 0.019,
  },
  "openai/dall-e-3": {
    label: "OpenAI dall-e-3 (1024×1024 HQ)",
    url: "https://platform.openai.com/docs/pricing",
    notes: "$0.080/immagine HQ",
    category: "image",
    example_eur: 0.075,
  },
  "gemini/gemini-2.5-flash-image": {
    label: "Gemini 2.5 Flash Image",
    url: "https://ai.google.dev/pricing",
    notes: "$0.039/output image (~1290 token)",
    category: "image",
    example_eur: 0.037,
  },

  // ── Chat completions ──
  "openai/gpt-4o": {
    label: "OpenAI gpt-4o",
    url: "https://platform.openai.com/docs/pricing",
    notes: "$2.50/1M input · $10/1M output",
    category: "chat",
    example_eur: 0.0075,
  },
  "openai/gpt-4o-mini": {
    label: "OpenAI gpt-4o-mini (low-cost)",
    url: "https://platform.openai.com/docs/pricing",
    notes: "$0.15/1M input · $0.60/1M output",
    category: "chat",
    example_eur: 0.0004,
  },
  "anthropic/claude-3-5-sonnet": {
    label: "Anthropic Claude 3.5 Sonnet",
    url: "https://www.anthropic.com/pricing",
    notes: "$3/1M input · $15/1M output",
    category: "chat",
    example_eur: 0.009,
  },
  "anthropic/claude-3-5-haiku": {
    label: "Anthropic Claude 3.5 Haiku",
    url: "https://www.anthropic.com/pricing",
    notes: "$0.80/1M input · $4/1M output",
    category: "chat",
    example_eur: 0.0024,
  },
  "gemini/gemini-2.0-flash": {
    label: "Gemini 2.0 Flash",
    url: "https://ai.google.dev/pricing",
    notes: "$0.10/1M input · $0.40/1M output",
    category: "chat",
    example_eur: 0.0003,
  },

  // ── Voice / TTS ──
  "elevenlabs/eleven_multilingual_v2": {
    label: "ElevenLabs Multilingual v2",
    url: "https://elevenlabs.io/pricing",
    notes: "$0.30/1K char (~$0.02/messaggio breve)",
    category: "voice",
    example_eur: 0.018,
  },
  "elevenlabs/eleven_turbo_v2_5": {
    label: "ElevenLabs Turbo v2.5",
    url: "https://elevenlabs.io/pricing",
    notes: "Latenza ridotta · $0.50/1K char realtime",
    category: "voice",
    example_eur: 0.030,
  },

  // ── Transcription ──
  "openai/whisper-1": {
    label: "OpenAI Whisper",
    url: "https://platform.openai.com/docs/pricing",
    notes: "$0.006/minuto audio",
    category: "transcription",
    example_eur: 0.0056,
  },

  // ── Embeddings ──
  "openai/text-embedding-3-small": {
    label: "OpenAI Embedding 3 small",
    url: "https://platform.openai.com/docs/pricing",
    notes: "$0.020/1M token (RAG, semantic search)",
    category: "embedding",
    example_eur: 0.000019,
  },
  "openai/text-embedding-3-large": {
    label: "OpenAI Embedding 3 large",
    url: "https://platform.openai.com/docs/pricing",
    notes: "$0.130/1M token (RAG premium)",
    category: "embedding",
    example_eur: 0.000122,
  },

  // ── Vision ──
  "openai/gpt-4o-vision": {
    label: "OpenAI gpt-4o (vision)",
    url: "https://platform.openai.com/docs/pricing",
    notes: "Tile 512×512: ~85 input token (OCR documenti)",
    category: "vision",
    example_eur: 0.0008,
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

function refKey(p: { provider_key: string; model: string }) {
  return `${p.provider_key}/${p.model}`;
}

function fmtEur(n: number, digits = 6) {
  return `${n.toFixed(digits).replace(".", ",")} €`;
}

const parseNum = (v: string) => {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

// Generic Supabase typed-helpers wrapper (le tabelle usano nomi che Supabase
// types non genera — usiamo unknown cast per evitare any)
type SupabaseAny = unknown;

// ─────────────────────────────────────────────────────────────────────────────
// TAB 1 — RENDER PRICING (render_provider_pricing)
// ─────────────────────────────────────────────────────────────────────────────

interface RenderDraft {
  price_output_image_eur: string;
  price_input_token_eur: string;
  price_output_token_eur: string;
  fallback_cost_per_call_eur: string;
}

function RenderPricingTab() {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<RenderDraft | null>(null);

  const pricingQuery = useQuery({
    queryKey: ["admin", "render-provider-pricing"],
    queryFn: async (): Promise<RenderPricingRow[]> => {
      const { data, error } = await (supabase as SupabaseAny as {
        from: (t: string) => {
          select: (c: string) => {
            is: (col: string, v: null) => {
              order: (col: string, opts: { ascending: boolean }) => Promise<{
                data: RenderPricingRow[] | null;
                error: { message: string } | null;
              }>;
            };
          };
        };
      })
        .from("render_provider_pricing")
        .select(
          "id, provider_key, model, pricing_mode, price_input_image_eur, price_input_token_eur, price_output_image_eur, price_output_token_eur, fallback_cost_per_call_eur, effective_from, effective_to, notes",
        )
        .is("effective_to", null)
        .order("provider_key", { ascending: true });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    staleTime: 60_000,
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Partial<RenderPricingRow> }) => {
      const { error } = await (supabase as SupabaseAny as {
        from: (t: string) => {
          update: (p: Partial<RenderPricingRow>) => {
            eq: (col: string, val: string) => Promise<{ error: { message: string } | null }>;
          };
        };
      })
        .from("render_provider_pricing")
        .update(payload)
        .eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "render-provider-pricing"] });
      toast.success("Listino dei render aggiornato", {
        description: "Vale dal prossimo render: quelli già salvati tengono il loro costo.",
      });
      setEditingId(null);
      setDraft(null);
    },
    onError: (e: Error) => toast.error(formatError(e)),
  });

  const startEdit = (row: RenderPricingRow) => {
    setEditingId(row.id);
    setDraft({
      price_output_image_eur: row.price_output_image_eur.toString(),
      price_input_token_eur: row.price_input_token_eur.toString(),
      price_output_token_eur: row.price_output_token_eur.toString(),
      fallback_cost_per_call_eur: row.fallback_cost_per_call_eur.toString(),
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraft(null);
  };

  const saveEdit = (id: string) => {
    if (!draft) return;
    updateMutation.mutate({
      id,
      payload: {
        price_output_image_eur: parseNum(draft.price_output_image_eur),
        price_input_token_eur: parseNum(draft.price_input_token_eur),
        price_output_token_eur: parseNum(draft.price_output_token_eur),
        fallback_cost_per_call_eur: parseNum(draft.fallback_cost_per_call_eur),
      },
    });
  };

  const rows = useMemo(() => {
    return (pricingQuery.data ?? []).map((row) => {
      const ref = OFFICIAL_PRICING_REFERENCE[refKey(row)];
      const configured = Number(row.price_output_image_eur || row.fallback_cost_per_call_eur);
      const reference = ref?.example_eur ?? null;
      const diffPct = reference != null && reference > 0
        ? ((configured - reference) / reference) * 100
        : null;
      return { ...row, ref, configured, reference, diffPct };
    });
  }, [pricingQuery.data]);

  const cifra = (row: RenderPricingRow, campo: keyof RenderDraft, digits = 6) => editingId === row.id && draft
    ? <CampoCifra nome={`${campo} ${row.model}`} valore={draft[campo]} passo="0.000001" onCambia={(v) => setDraft({ ...draft, [campo]: v })} />
    : fmtEur(Number(row[campo]), digits);

  return (
    <Listino query={pricingQuery} vuoto="Nessun listino per i render: si usa il costo fisso impostato nella configurazione del fornitore."
      nota="I render già salvati tengono il loro costo: i valori nuovi valgono dal prossimo.">
      <ElencoTabella
        nome="Listino dei render"
        righe={rows}
        chiave={(r) => r.id}
        colonne={[
          { titolo: "Modello", cella: (r) => `${r.provider_key}/${r.model}` },
          { titolo: "Si paga", cella: (r) => MODI_PREZZO[r.pricing_mode] ?? r.pricing_mode },
          { titolo: "Per immagine", numero: true, cella: (r) => cifra(r, "price_output_image_eur") },
          { titolo: "Token in ingresso", numero: true, cella: (r) => cifra(r, "price_input_token_eur", 10) },
          { titolo: "Token in uscita", numero: true, cella: (r) => cifra(r, "price_output_token_eur", 10) },
          { titolo: "Se manca il dato", numero: true, cella: (r) => cifra(r, "fallback_cost_per_call_eur") },
          { titolo: "Ufficiale", numero: true, cella: (r) => r.ref ? <a href={r.ref.url} target="_blank" rel="noopener noreferrer" title={`${r.ref.label}: ${r.ref.notes}`} className="underline underline-offset-2">{fmtEur(r.ref.example_eur, 4)}</a> : "—" },
          { titolo: "Differenza", numero: true, cella: (r) => r.diffPct == null ? "—" : <Stato tono={Math.abs(r.diffPct) > 30 ? "critico" : Math.abs(r.diffPct) > 10 ? "attenzione" : "neutro"} title="Rispetto al prezzo ufficiale">{r.diffPct > 0 ? "+" : ""}{r.diffPct.toFixed(0)}%</Stato> },
          { titolo: "Note", cella: (r) => r.notes ? <TestoLungo testo={r.notes} className="md:max-w-56 xl:max-w-64" /> : "—" },
        ]}
        comandi={(r) => <Comandi aperto={editingId === r.id} inCorso={updateMutation.isPending} onModifica={() => startEdit(r)} onAnnulla={cancelEdit} onSalva={() => saveEdit(r.id)} />}
      />
    </Listino>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// TAB 2 — MARKUP PER TASK (ai_pricing_markup)
// ─────────────────────────────────────────────────────────────────────────────

interface MarkupDraft {
  markup_multiplier: string;
  min_charge_eur: string;
}

function MarkupTab() {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<MarkupDraft | null>(null);

  const markupQuery = useQuery({
    queryKey: ["admin", "ai-pricing-markup"],
    queryFn: async (): Promise<MarkupRow[]> => {
      const { data, error } = await (supabase as SupabaseAny as {
        from: (t: string) => {
          select: (c: string) => {
            order: (col: string, opts: { ascending: boolean }) => Promise<{
              data: MarkupRow[] | null;
              error: { message: string } | null;
            }>;
          };
        };
      })
        .from("ai_pricing_markup")
        .select("id, task_kind, display_label, markup_multiplier, min_charge_eur, description, enabled")
        .order("markup_multiplier", { ascending: false });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    staleTime: 60_000,
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Partial<MarkupRow> }) => {
      const { error } = await (supabase as SupabaseAny as {
        from: (t: string) => {
          update: (p: Partial<MarkupRow>) => {
            eq: (col: string, val: string) => Promise<{ error: { message: string } | null }>;
          };
        };
      })
        .from("ai_pricing_markup")
        .update(payload)
        .eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "ai-pricing-markup"] });
      toast.success("Ricarico aggiornato", {
        description: "Vale dalla prossima chiamata.",
      });
      setEditingId(null);
      setDraft(null);
    },
    onError: (e: Error) => toast.error(formatError(e)),
  });

  const startEdit = (row: MarkupRow) => {
    setEditingId(row.id);
    setDraft({
      markup_multiplier: row.markup_multiplier.toString(),
      min_charge_eur: row.min_charge_eur.toString(),
    });
  };

  const annulla = () => { setEditingId(null); setDraft(null); };
  const salva = (row: MarkupRow) => {
    if (!draft) return;
    const m = parseNum(draft.markup_multiplier);
    if (m < 1 || m > 20) {
      toast.error("Markup deve essere tra 1.0 e 20.0");
      return;
    }
    updateMutation.mutate({ id: row.id, payload: { markup_multiplier: m, min_charge_eur: parseNum(draft.min_charge_eur) } });
  };

  return (
    <Listino query={markupQuery} vuoto="Nessun ricarico configurato." nota="Il ricarico moltiplica il costo vero del fornitore, compito per compito.">
      <ElencoTabella
        nome="Ricarico per compito"
        righe={markupQuery.data ?? []}
        chiave={(r) => r.id}
        colonne={[
          { titolo: "Compito", cella: (r) => r.display_label },
          { titolo: "Ricarico", numero: true, cella: (r) => editingId === r.id && draft
            ? <CampoCifra nome={`Ricarico ${r.display_label}`} valore={draft.markup_multiplier} passo="0.1" min="1" max="20" onCambia={(v) => setDraft({ ...draft, markup_multiplier: v })} />
            : `×${Number(r.markup_multiplier).toFixed(2).replace(".", ",")}` },
          { titolo: "Minimo", numero: true, cella: (r) => editingId === r.id && draft
            ? <CampoCifra nome={`Minimo ${r.display_label}`} valore={draft.min_charge_eur} passo="0.001" onCambia={(v) => setDraft({ ...draft, min_charge_eur: v })} />
            : fmtEur(Number(r.min_charge_eur), 4) },
          { titolo: "Stato", cella: (r) => <Attivo si={r.enabled} />, telefono: "destra" },
          { titolo: "Descrizione", cella: (r) => r.description ? <TestoLungo testo={r.description} /> : "—" },
          { titolo: "Codice", cella: (r) => r.task_kind, telefono: "no" },
        ]}
        comandi={(r) => <Comandi aperto={editingId === r.id} inCorso={updateMutation.isPending} onModifica={() => startEdit(r)} onAnnulla={annulla} onSalva={() => salva(r)} />}
      />
    </Listino>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// TAB 3 — AGENTI AI (ai_agent_pricing)
// ─────────────────────────────────────────────────────────────────────────────

interface AgentDraft {
  cost_real_per_unit: string;
  cost_billed_per_unit: string;
  markup_multiplier: string;
}

function AgentPricingTab() {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<AgentDraft | null>(null);

  const agentQuery = useQuery({
    queryKey: ["admin", "ai-agent-pricing"],
    queryFn: async (): Promise<AgentPricingRow[]> => {
      const { data, error } = await (supabase as SupabaseAny as {
        from: (t: string) => {
          select: (c: string) => {
            order: (col: string, opts: { ascending: boolean }) => Promise<{
              data: AgentPricingRow[] | null;
              error: { message: string } | null;
            }>;
          };
        };
      })
        .from("ai_agent_pricing")
        .select("id, provider, label, model_tier, cost_real_per_unit, cost_billed_per_unit, markup_multiplier, unit_label, is_active")
        .order("provider", { ascending: true });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    staleTime: 60_000,
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Partial<AgentPricingRow> }) => {
      const { error } = await (supabase as SupabaseAny as {
        from: (t: string) => {
          update: (p: Partial<AgentPricingRow>) => {
            eq: (col: string, val: string) => Promise<{ error: { message: string } | null }>;
          };
        };
      })
        .from("ai_agent_pricing")
        .update(payload)
        .eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "ai-agent-pricing"] });
      toast.success("Listino agente AI aggiornato");
      setEditingId(null);
      setDraft(null);
    },
    onError: (e: Error) => toast.error(formatError(e)),
  });

  const startEdit = (row: AgentPricingRow) => {
    setEditingId(row.id);
    setDraft({
      cost_real_per_unit: row.cost_real_per_unit.toString(),
      cost_billed_per_unit: row.cost_billed_per_unit.toString(),
      markup_multiplier: row.markup_multiplier.toString(),
    });
  };

  const annulla = () => { setEditingId(null); setDraft(null); };
  const cifra = (row: AgentPricingRow, campo: keyof AgentDraft, scritto: string) => editingId === row.id && draft
    ? <CampoCifra nome={`${campo} ${row.label ?? row.provider}`} valore={draft[campo]} passo={campo === "markup_multiplier" ? "0.1" : "0.0001"} min={campo === "markup_multiplier" ? "1" : "0"} onCambia={(v) => setDraft({ ...draft, [campo]: v })} />
    : scritto;

  return (
    <Listino query={agentQuery} vuoto="Nessun listino agente configurato." nota="Gli agenti che conversano (testo e voce): quanto costano a noi e quanto paga l'azienda.">
      <ElencoTabella
        nome="Listino degli agenti"
        righe={agentQuery.data ?? []}
        chiave={(r) => r.id}
        colonne={[
          { titolo: "Agente", cella: (r) => r.label ?? r.provider },
          { titolo: "Fornitore", cella: (r) => r.provider },
          { titolo: "Fascia", cella: (r) => FASCE_AGENTE[r.model_tier] ?? r.model_tier },
          { titolo: "Unità", cella: (r) => r.unit_label },
          { titolo: "Costo vero", numero: true, cella: (r) => cifra(r, "cost_real_per_unit", fmtEur(Number(r.cost_real_per_unit), 4)) },
          { titolo: "Addebitato", numero: true, cella: (r) => cifra(r, "cost_billed_per_unit", fmtEur(Number(r.cost_billed_per_unit), 4)) },
          { titolo: "Ricarico", numero: true, cella: (r) => cifra(r, "markup_multiplier", `×${Number(r.markup_multiplier).toFixed(2).replace(".", ",")}`) },
          { titolo: "Margine", numero: true, cella: (r) => {
            const addebitato = Number(r.cost_billed_per_unit), margine = addebitato - Number(r.cost_real_per_unit);
            return <Stato tono={margine > 0 ? "neutro" : "critico"}>{(addebitato > 0 ? (margine / addebitato) * 100 : 0).toFixed(0)}%</Stato>;
          } },
          { titolo: "Stato", cella: (r) => <Attivo si={r.is_active} />, telefono: "destra" },
        ]}
        comandi={(r) => (
          <Comandi aperto={editingId === r.id} inCorso={updateMutation.isPending} onModifica={() => startEdit(r)} onAnnulla={annulla}
            onSalva={() => draft && updateMutation.mutate({ id: r.id, payload: {
              cost_real_per_unit: parseNum(draft.cost_real_per_unit),
              cost_billed_per_unit: parseNum(draft.cost_billed_per_unit),
              markup_multiplier: parseNum(draft.markup_multiplier),
            } })} />
        )}
      />
    </Listino>
  );
}

// ─── Pezzi comuni ai tre listini ────────────────────────────────────────────

function Listino({ query, nota, vuoto, children }: { query: { isLoading: boolean; error: unknown; data?: unknown[]; refetch: () => unknown }; nota: string; vuoto: string; children: ReactNode }) {
  if (query.isLoading) return <div className="space-y-2 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>;
  if (query.error) return <Avviso critico className="m-3" azioni={<Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => query.refetch()}>Riprova</Button>}>Errore: {formatError(query.error)}</Avviso>;
  if (!query.data?.length) return <p className="px-4 py-6 text-sm text-muted-foreground">{vuoto}</p>;
  return <><p className="px-3 py-2 text-xs text-muted-foreground sm:px-4">{nota}</p>{children}</>;
}

function CampoCifra({ nome, valore, passo, min = "0", max, onCambia }: { nome: string; valore: string; passo: string; min?: string; max?: string; onCambia: (v: string) => void }) {
  return <Input type="number" aria-label={nome} step={passo} min={min} max={max} value={valore} onChange={(e) => onCambia(e.target.value)} className="ml-auto h-7 w-28 text-right text-xs tabular-nums" />;
}

function Comandi({ aperto, inCorso, onModifica, onAnnulla, onSalva }: { aperto: boolean; inCorso: boolean; onModifica: () => void; onAnnulla: () => void; onSalva: () => void }) {
  if (!aperto) return <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onModifica}>Modifica</Button>;
  return (
    <>
      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onAnnulla} disabled={inCorso}>Annulla</Button>
      <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={onSalva} disabled={inCorso}>{inCorso ? "Salvo…" : "Salva"}</Button>
    </>
  );
}

function Attivo({ si }: { si: boolean }) {
  return <Stato tono={si ? "buono" : "spento"}>{si ? "Attivo" : "Spento"}</Stato>;
}

const CATEGORIE: Record<PricingRef["category"], string> = {
  image: "Immagini", chat: "Testo", voice: "Voce", transcription: "Trascrizione", embedding: "Ricerca nei documenti", vision: "Lettura documenti",
};
const MODI_PREZZO: Record<RenderPricingRow["pricing_mode"], string> = { per_image: "A immagine", per_token: "A token", hybrid: "Misto" };
const FASCE_AGENTE: Record<AgentPricingRow["model_tier"], string> = { standard: "Base", advanced: "Avanzata", voice: "Voce" };

function PrezziUfficiali() {
  return (
    <>
      <p className="px-3 py-2 text-xs text-muted-foreground sm:px-4">Prezzi in euro, con il dollaro a circa 1,07. Da aggiornare a mano se cambiano i listini.</p>
      <ElencoTabella
        nome="Prezzi ufficiali dei fornitori"
        righe={Object.entries(OFFICIAL_PRICING_REFERENCE)}
        chiave={([codice]) => codice}
        colonne={[
          { titolo: "Modello", cella: ([, r]) => r.label },
          { titolo: "Tipo", cella: ([, r]) => CATEGORIE[r.category] },
          { titolo: "Esempio", numero: true, cella: ([, r]) => fmtEur(r.example_eur) },
          { titolo: "Come si paga", cella: ([, r]) => r.notes, telefono: "intera" },
          { titolo: "Codice", cella: ([codice]) => codice, telefono: "no" },
        ]}
        comandi={([, r]) => <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-xs font-medium underline-offset-2 hover:underline">Listino ufficiale</a>}
      />
    </>
  );
}

const LISTINI = {
  render: { nome: "Render", contenuto: RenderPricingTab },
  markup: { nome: "Ricarico per compito", contenuto: MarkupTab },
  agent: { nome: "Agenti", contenuto: AgentPricingTab },
  ufficiali: { nome: "Prezzi ufficiali", contenuto: PrezziUfficiali },
};

export function AIPricingValidator() {
  // Chiuso finché non serve: i listini si leggono solo aprendoli.
  const [scelto, setScelto] = useState<keyof typeof LISTINI | null>(null);
  const Contenuto = scelto && LISTINI[scelto].contenuto;
  return (
    <Riquadro titolo="Listini AI" pieno nota="Costi dei fornitori, ricarichi e agenti: si modificano sul posto."
      azioni={
        <div className="flex max-w-full gap-1.5 overflow-x-auto [scrollbar-width:none]">
          <VisteElenco<string> label="Listino" valore={scelto ?? ""} onCambia={(id) => setScelto(id === scelto ? null : id as keyof typeof LISTINI)}
            viste={Object.entries(LISTINI).map(([id, { nome }]) => ({ id, nome }))} />
        </div>
      }>
      {Contenuto && <Contenuto />}
    </Riquadro>
  );
}
