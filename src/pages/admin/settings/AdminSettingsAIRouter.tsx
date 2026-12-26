/**
 * Modelli: quale modello usa ogni compito dell'AI e quali prendono il suo posto (`ai_router_config`), la chiave
 * OpenRouter e i numeri degli ultimi 30 giorni. Solo super admin (RLS su `ai_router_config`).
 */
import { InterruttoreConferma } from "@/components/admin/InterruttoreConferma";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { Eye, EyeOff, Pencil, Plus, RefreshCw, X } from "lucide-react";

interface RouterConfig {
  id: string;
  task_key: string;
  task_label: string;
  task_description: string | null;
  primary_model: string;
  fallback_models: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  default_params: any;
  category: string;
  estimated_cost_per_million: number | null;
  enabled: boolean;
}

const CATEGORY_LABEL: Record<string, string> = {
  extraction:     "Estrazione",
  generation:     "Generazione",
  analysis:       "Analisi",
  classification: "Classificazione",
};

// Modelli OpenRouter consigliati raggruppati per fascia
const RECOMMENDED_MODELS = [
  {
    group: "Economici (meno di 0,50 $ per milione di token)",
    models: [
      { id: "deepseek/deepseek-chat-v3.1",       label: "DeepSeek V3.1", cost: 0.27 },
      { id: "meta-llama/llama-3.3-70b-instruct", label: "Llama 3.3 70B", cost: 0.38 },
      { id: "google/gemini-flash-1.5-8b",        label: "Gemini Flash 1.5 8B", cost: 0.04 },
    ],
  },
  {
    group: "Bilanciati (da 0,50 a 2 $)",
    models: [
      { id: "openai/gpt-4o-mini",          label: "GPT-4o-mini",      cost: 0.60 },
      { id: "anthropic/claude-haiku-4.5",  label: "Claude Haiku 4.5", cost: 1.00 },
      { id: "google/gemini-flash-1.5",     label: "Gemini Flash 1.5", cost: 0.30 },
    ],
  },
  {
    group: "I migliori (oltre 2 $)",
    models: [
      { id: "anthropic/claude-sonnet-4.5", label: "Claude Sonnet 4.5", cost: 3.00 },
      { id: "openai/gpt-4o",               label: "GPT-4o",            cost: 5.00 },
      { id: "anthropic/claude-opus-4.7",   label: "Claude Opus 4.7",   cost: 15.00 },
    ],
  },
  // "openrouter/auto" e' stato tolto dall'elenco il 2026-09-03: sembrava una
  // rete di sicurezza, ma lascia scegliere il modello al provider — costo
  // imprevedibile e, in produzione, un 402 "crediti esauriti" proprio nel
  // momento del ripiego. Il router lo scarta comunque se ricompare in una
  // configurazione: meglio non offrirlo.
];

const CONSIGLIATI = new Set(RECOMMENDED_MODELS.flatMap((g) => g.models.map((m) => m.id)));

const dollari = (v: number) => `${v.toFixed(2).replace(".", ",")} $`;

export default function AdminSettingsAIRouter() {
  const queryClient = useQueryClient();
  const [showKey, setShowKey] = useState(false);
  const [cambiaChiave, setCambiaChiave] = useState(false);
  const [cerca, setCerca] = useState("");
  const [categoria, setCategoria] = useState("all");
  const [editTask, setEditTask] = useState<RouterConfig | null>(null);

  // ── API Key OpenRouter (gestita via platform_settings) ───────────────
  const { data: apiKeySettings } = useQuery({
    queryKey: ["openrouter-api-key-status"],
    queryFn: async () => {
      const { data } = await supabase
        .from("platform_settings")
        .select("key, value")
        .in("key", ["openrouter_api_key_set", "openrouter_enabled"]);
      const map = new Map((data ?? []).map((s) => [s.key, s.value]));
      return {
        keySet: map.get("openrouter_api_key_set") === "true",
        enabled: map.get("openrouter_enabled") === "true",
      };
    },
  });

  const [newApiKey, setNewApiKey] = useState("");

  const saveApiKey = useMutation({
    mutationFn: async (key: string) => {
      // La key reale va nei secrets Supabase (Edge function env). Qui salviamo
      // solo un flag "key_set=true" per la UI. L'admin deve poi configurare
      // il secret OPENROUTER_API_KEY tramite Supabase dashboard o CLI.
      if (!key.startsWith("sk-or-v1-") && key !== "") {
        throw new Error("Formato chiave non valido (deve iniziare con sk-or-v1-)");
      }
      // Test la chiave chiamando OpenRouter /api/v1/key
      if (key) {
        const res = await fetch("https://openrouter.ai/api/v1/key", {
          headers: { Authorization: `Bearer ${key}` },
        });
        if (!res.ok) {
          throw new Error(`Chiave non valida (HTTP ${res.status})`);
        }
        const info = await res.json();
        toast.success(`Chiave valida. Limite ${info.data?.limit ?? "?"} $, usati ${(info.data?.usage ?? 0).toFixed(4).replace(".", ",")} $`);
      }
      // Marca come "configurata" via platform_settings
      await supabase.from("platform_settings").upsert(
        [
          { key: "openrouter_api_key_set", value: key ? "true" : "false" },
          { key: "openrouter_enabled", value: "true" },
        ],
        { onConflict: "key" },
      );
    },
    onSuccess: () => {
      setNewApiKey("");
      setCambiaChiave(false);
      queryClient.invalidateQueries({ queryKey: ["openrouter-api-key-status"] });
      toast.success("Chiave salvata. Ora mettila anche tra i segreti di Supabase, col nome OPENROUTER_API_KEY.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // ── Config router (tabella task → modello) ────────────────────────────
  const { data: configs, isLoading } = useQuery({
    queryKey: ["ai-router-configs"],
    queryFn: async () => {
      const { data, error } = await supabase
         
        .from("ai_router_config")
        .select("*")
        .order("estimated_cost_per_million", { ascending: true });
      if (error) throw error;
      return data as RouterConfig[];
    },
  });

  // ── Stats usage ultimi 30gg ────────────────────────────────────────────
  const { data: stats } = useQuery({
    queryKey: ["ai-router-stats-30d"],
    queryFn: async () => {
      const from = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const { data, error } = await supabase
        .from("ai_router_usage_log")
        .select("task_key, total_tokens, cost_usd, used_primary, status")
        .gte("created_at", from);
      if (error) throw error;
      const rows = (data ?? []) as Array<{
        task_key: string; total_tokens: number; cost_usd: number;
        used_primary: boolean; status: string;
      }>;
      const total_calls = rows.length;
      const total_tokens = rows.reduce((s, r) => s + r.total_tokens, 0);
      const total_cost = rows.reduce((s, r) => s + Number(r.cost_usd ?? 0), 0);
      const success_rate = total_calls > 0
        ? rows.filter((r) => r.status === "success").length / total_calls
        : 0;
      const fallback_rate = total_calls > 0
        ? rows.filter((r) => !r.used_primary).length / total_calls
        : 0;
      return { total_calls, total_tokens, total_cost, success_rate, fallback_rate };
    },
  });

  const quanti = useMemo(() => {
    const n = new Map<string, number>();
    for (const c of configs ?? []) n.set(c.category, (n.get(c.category) ?? 0) + 1);
    return n;
  }, [configs]);
  const testo = cerca.trim().toLowerCase();
  const visti = (configs ?? []).filter((c) => (categoria === "all" || c.category === categoria)
    && (!testo || [c.task_label, c.task_key, c.primary_model, ...(c.fallback_models ?? [])].some((t) => t.toLowerCase().includes(testo))));
  const token = stats?.total_tokens ?? 0;
  const chiaveMancante = apiKeySettings && !apiKeySettings.keySet;

  return (
    <>
      <NumeriPagina titolo="Ultimi 30 giorni" numeri={[
        { nome: "Chiamate", valore: stats?.total_calls.toLocaleString("it-IT") ?? "—" },
        { nome: "Costo", valore: stats ? dollari(stats.total_cost) : "—" },
        { nome: "Token", valore: !token ? "—" : token > 1_000_000 ? `${(token / 1_000_000).toFixed(2).replace(".", ",")} milioni` : `${(token / 1000).toFixed(1).replace(".", ",")} mila` },
        { nome: "Dalla riserva", valore: stats ? `${(stats.fallback_rate * 100).toFixed(1).replace(".", ",")}%` : "—", tono: stats && stats.fallback_rate > 0.05 ? "attenzione" : "neutro", spiega: "Risposte date da un modello diverso dal principale" },
      ]} />

      <Riquadro
        titolo="Chiave OpenRouter"
        nota={!apiKeySettings ? undefined : apiKeySettings.keySet
          ? <><Stato tono="buono">Configurata</Stato>: le funzioni del server chiamano i modelli tramite OpenRouter.</>
          : <><Stato tono="attenzione">Non configurata</Stato>: le funzioni chiamano direttamente OpenAI e Anthropic, e costa di più.</>}
        azioni={!chiaveMancante && <Button variant="outline" size="sm" className="h-8 text-xs" aria-expanded={cambiaChiave} onClick={() => setCambiaChiave(!cambiaChiave)}>{cambiaChiave ? "Chiudi" : "Cambia chiave"}</Button>}
      >
        {(cambiaChiave || chiaveMancante) && <>
          <div className="space-y-1.5">
            <Label htmlFor="chiave-openrouter" className="text-xs">Nuova chiave</Label>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-0 max-w-xl flex-[1_1_16rem]">
                <Input
                  id="chiave-openrouter"
                  type={showKey ? "text" : "password"}
                  placeholder="sk-or-v1-..."
                  value={newApiKey}
                  onChange={(e) => setNewApiKey(e.target.value)}
                  className="h-9 pr-9"
                />
                <button
                  type="button"
                  aria-label={showKey ? "Nascondi la chiave" : "Mostra la chiave"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground"
                  onClick={() => setShowKey((v) => !v)}
                >
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <Button
                variant="outline"
                className="h-9"
                onClick={() => saveApiKey.mutate(newApiKey)}
                disabled={!newApiKey || saveApiKey.isPending}
              >
                {saveApiKey.isPending && <RefreshCw className="mr-1.5 h-4 w-4 animate-spin" />}
                Controlla e salva
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Si crea su <a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer" className="font-medium text-foreground underline underline-offset-2">openrouter.ai/keys</a>. Prima di salvarla la proviamo.
            </p>
          </div>
          <Avviso>
            Dopo averla salvata qui, la chiave va messa anche tra i segreti di Supabase col nome OPENROUTER_API_KEY (Project Settings, Edge Functions, Secrets): senza, le funzioni non la usano.
          </Avviso>
        </>}
      </Riquadro>

      <BarraElenco label="Filtra i compiti" classeFiltri={FILTRI_A_CAPO} destra={configs && <p className="flex h-8 items-center text-xs text-muted-foreground">{visti.length}{visti.length !== configs.length ? ` di ${configs.length}` : ""} compiti</p>}>
        <CampoRicerca rigaIntera etichetta="Cerca un compito o un modello" placeholder="Compito o modello…" valore={cerca} onCambia={setCerca} />
        <Select value={categoria} onValueChange={setCategoria}>
          <SelectTrigger aria-label="Categoria" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutte le categorie</SelectItem>
            {[...quanti].map(([c, n]) => <SelectItem key={c} value={c}>{CATEGORY_LABEL[c] ?? c} ({n})</SelectItem>)}
          </SelectContent>
        </Select>
      </BarraElenco>
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
          ) : visti.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">{configs?.length ? "Nessun compito con questi filtri." : "Nessun compito configurato."}</p>
          ) : (
            <ElencoTabella
              nome="Modello di ogni compito"
              righe={visti}
              chiave={(c) => c.id}
              colonne={[
                { titolo: "Compito", cella: (c) => c.task_label, classe: "max-w-72 truncate", suggerimento: (c) => c.task_description ?? c.task_label },
                { titolo: "Categoria", cella: (c) => CATEGORY_LABEL[c.category] ?? c.category },
                { titolo: "Modello", cella: (c) => c.primary_model },
                { titolo: "Riserve", cella: (c) => c.fallback_models?.length ? c.fallback_models.join(", ") : "—", classe: "max-w-72 truncate", suggerimento: (c) => c.fallback_models?.join(", ") },
                { titolo: "Per milione", numero: true, cella: (c) => c.estimated_cost_per_million != null ? dollari(Number(c.estimated_cost_per_million)) : "—" },
                { titolo: "Attivo", cella: (c) => <TaskEnabledSwitch config={c} />, telefono: "destra" },
                { titolo: "Codice", cella: (c) => c.task_key, classe: "text-xs text-muted-foreground", telefono: "no" },
              ]}
              comandi={(c) => (
                <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Modifica ${c.task_label}`} onClick={() => setEditTask(c)}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
              )}
            />
          )}
        </CardContent>
      </Card>

      {editTask && (
        <EditTaskDialog
          task={editTask}
          onClose={() => setEditTask(null)}
          onSaved={() => {
            queryClient.invalidateQueries({ queryKey: ["ai-router-configs"] });
            setEditTask(null);
          }}
        />
      )}
    </>
  );
}

function TaskEnabledSwitch({ config }: { config: RouterConfig }) {
  const queryClient = useQueryClient();
  const toggle = useMutation({
    mutationFn: async (enabled: boolean) => {
      const { error } = await supabase
         
        .from("ai_router_config")
        .update({ enabled })
        .eq("id", config.id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["ai-router-configs"] }),
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <InterruttoreConferma
      nome={`${config.task_label}: attivo`}
      acceso={config.enabled}
      onConferma={(v) => toggle.mutate(v)}
      disabled={toggle.isPending}
      testo={(acceso) => ({
        titolo: `${acceso ? "Riattivare" : "Disattivare"} «${config.task_label}»?`,
        chi: "tutte le aziende.",
        effetto: acceso ? `questo compito torna a usare ${config.primary_model}.` : "il compito non si ferma: passa al modello di riserva generico (gpt-4o-mini), con le sue impostazioni.",
        conferma: acceso ? "Riattiva" : "Disattiva",
      })}
    />
  );
}

function EditTaskDialog({
  task, onClose, onSaved,
}: { task: RouterConfig; onClose: () => void; onSaved: () => void }) {
  const [primary, setPrimary] = useState(task.primary_model);
  const [fallbacks, setFallbacks] = useState<string[]>(task.fallback_models ?? []);

  // Catalogo modelli validi (active + whitelisted) per validare la config al salvataggio.
  const { data: validModels } = useQuery({
    queryKey: ["admin", "ai-model-catalog-valid"],
    queryFn: async () => {
      const { data, error } = await supabase
         
        .from("ai_model_catalog")
        .select("model_id")
        .eq("status", "active")
        .eq("whitelisted", true);
      if (error) throw error;
      return ((data ?? []) as { model_id: string }[]).map((r) => r.model_id);
    },
    staleTime: 5 * 60 * 1000,
  });

  const save = useMutation({
    mutationFn: async () => {
      // Validazione: ogni modello dev'essere nel catalogo (active+whitelisted).
      // Fail-open se il catalogo non è caricato.
      if (validModels && validModels.length > 0) {
        const ok = new Set(validModels);
        const invalid = [...new Set([primary, ...fallbacks].filter((m) => m && !ok.has(m)))];
        if (invalid.length > 0) {
          throw new Error(
            `Modelli non validi (non attivi/whitelisted nel catalogo): ${invalid.join(", ")}. ` +
              `Scegli un modello dall'elenco: come ultimo ripiego va bene uno economico con vision, ` +
              `tipo GPT-4o mini o Gemini 2.5 Flash.`,
          );
        }
      }
      if ([primary, ...fallbacks].some((m) => m === "openrouter/auto")) {
        throw new Error(
          `"openrouter/auto" non è più selezionabile: lascia scegliere il modello al provider, ` +
            `quindi il costo è imprevedibile e in produzione ha già fatto fallire richieste con ` +
            `"crediti esauriti". Metti un modello vero come ultimo ripiego.`,
        );
      }
      const { error } = await supabase
         
        .from("ai_router_config")
        .update({
          primary_model: primary,
          fallback_models: fallbacks,
        })
        .eq("id", task.id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Modelli salvati"); onSaved(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const addFallback = () => setFallbacks([...fallbacks, "openai/gpt-4o-mini"]);
  const removeFallback = (i: number) => setFallbacks(fallbacks.filter((_, idx) => idx !== i));
  const updateFallback = (i: number, v: string) =>
    setFallbacks(fallbacks.map((m, idx) => (idx === i ? v : m)));

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{task.task_label}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Modello principale</Label>
            <ModelSelect nome="Modello principale" value={primary} onChange={setPrimary} />
            <p className="text-xs text-muted-foreground">Si prova per primo.</p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs">Riserve ({fallbacks.length})</Label>
              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={addFallback}>
                <Plus className="mr-1 h-3.5 w-3.5" />Aggiungi riserva
              </Button>
            </div>
            {fallbacks.map((m, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-4 text-xs text-muted-foreground">{i + 1}.</span>
                <ModelSelect nome={`Riserva ${i + 1}`} value={m} onChange={(v) => updateFallback(i, v)} />
                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={`Togli la riserva ${i + 1}`} onClick={() => removeFallback(i)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
            {fallbacks.length === 0 && (
              <p className="rounded-md border border-dashed p-2 text-center text-xs text-muted-foreground">
                Nessuna riserva: se il modello principale non risponde, il compito fallisce.
              </p>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annulla</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending && <RefreshCw className="mr-1.5 h-4 w-4 animate-spin" />}
            Salva
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ModelSelect({ nome, value, onChange }: { nome: string; value: string; onChange: (v: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={nome} className="min-w-0"><SelectValue /></SelectTrigger>
      <SelectContent>
        {/* Un modello impostato altrove può non essere tra i consigliati: senza questa voce la tendina resta vuota. */}
        {value && !CONSIGLIATI.has(value) && <SelectItem value={value}>{value}</SelectItem>}
        {RECOMMENDED_MODELS.map((g) => (
          <SelectGroup key={g.group}>
            <SelectLabel className="text-xs font-normal text-muted-foreground">{g.group}</SelectLabel>
            {g.models.map((m) => <SelectItem key={m.id} value={m.id}>{m.label}, {dollari(m.cost)}</SelectItem>)}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
