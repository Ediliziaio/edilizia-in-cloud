// MP05-FIX — SuperAdmin: scelta modello primary + fallback chain per task_kind.
// Scrive in ai_model_config con company_id=NULL (global only).

import { useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, RefreshCcw, Lock } from "lucide-react";
import { toast } from "sonner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { useAiModelCatalog, useSyncOpenRouterCatalog, TASK_META, type TaskKind } from "@/hooks/ai-provider";

const TASKS: TaskKind[] = [
  "bot_operativo_titolare",
  "bot_operativo_operaio",
  "assistenza_clienti",
  "lead_qualificazione",
  "vision_ddt",
  "vision_cantiere",
  "parse_rapportino",
  "computo_metrico",
  "bank_categorize",
  "chat_routine",
  // Task del rendering AI (migration 20270514180000): esistono e sono usati
  // a runtime, ma prima erano invisibili e non modificabili da questa tab.
  "render_image_edit",
  "render_scene_analysis",
  "render_image_qa",
  "default",
];

interface ConfigRow {
  id: string;
  task_kind: string;
  primary_model: string;
  fallback_chain: string[] | null;
  max_cost_usd_per_call: number;
  temperature: number;
  max_tokens: number;
  enabled: boolean;
}

export function AdminModelConfigTab() {
  const qc = useQueryClient();
  const { data: catalog, isLoading: loadingCatalog } = useAiModelCatalog();
  const sync = useSyncOpenRouterCatalog();

  const { data: configs, isLoading: loadingConfig } = useQuery({
    queryKey: ["admin", "ai-model-config"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_model_config")
        .select("*")
        .is("company_id", null)
        .order("task_kind");
      if (error) throw error;
      return (data ?? []) as unknown as ConfigRow[];
    },
  });

  const updateMut = useMutation({
    mutationFn: async (payload: { task_kind: TaskKind } & Partial<ConfigRow>) => {
      const { task_kind, ...rest } = payload;
      const { error } = await supabase
        .from("ai_model_config")
        .upsert(
          {
            company_id: null,
            task_kind,
            primary_model: rest.primary_model ?? "openai/gpt-4o-mini",
            ...rest,
          } as never,
          { onConflict: "task_kind" },
        );
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "ai-model-config"] });
      toast.success("Configurazione piattaforma aggiornata");
    },
    onError: (e: Error) => toast.error(`Errore: ${e.message}`),
  });

  const whitelisted = useMemo(
    () => (catalog ?? []).filter((m) => m.whitelisted && m.status === "active"),
    [catalog],
  );

  const configByTask = useMemo(() => {
    const map = new Map<string, ConfigRow>();
    for (const c of configs ?? []) map.set(c.task_kind, c);
    return map;
  }, [configs]);

  if (loadingCatalog || loadingConfig) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <>
      <BarraElenco label="Modelli per compito" destra={
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => sync.mutate()} disabled={sync.isPending}>
          {sync.isPending ? <Loader2 className="animate-spin" /> : <RefreshCcw />}Sync catalogo
        </Button>
      }>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="h-3.5 w-3.5 shrink-0" />Solo SuperAdmin AEDIX: le aziende non vedono né scelgono il modello. La scelta cambia qualità e costo reale di ogni compito.</p>
      </BarraElenco>

      {whitelisted.length === 0 && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          Nessun modello whitelisted nel catalogo. Esegui "Sync catalogo" (richiede OPENROUTER_API_KEY settato).
        </p>
      )}

      <Card className="overflow-hidden"><CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow className="whitespace-nowrap">
              <TableHead>Compito</TableHead>
              <TableHead>Codice</TableHead>
              <TableHead>Modello primario</TableHead>
              <TableHead className="text-right">Costo max per chiamata ($)</TableHead>
              <TableHead>Attivo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {TASKS.map((task) => {
              const config = configByTask.get(task);
              const meta = TASK_META[task];
              return (
                <TableRow key={task} className="whitespace-nowrap">
                  <TableCell>
                    <div className="font-medium">{meta.label}</div>
                    <div className="max-w-80 truncate text-xs text-muted-foreground" title={meta.desc}>{meta.desc}</div>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{task}</TableCell>
                  <TableCell>
                    <Select
                      value={config?.primary_model ?? ""}
                      onValueChange={(v) => updateMut.mutate({ task_kind: task, primary_model: v })}
                      disabled={whitelisted.length === 0}
                    >
                      <SelectTrigger className="h-8 w-80 max-w-full text-xs" aria-label={`Modello per ${meta.label}`}><SelectValue placeholder="Scegli modello..." /></SelectTrigger>
                      <SelectContent>
                        {whitelisted.map((m) => (
                          <SelectItem key={m.model_id} value={m.model_id}>
                            {m.display_name ?? m.model_id}
                            <span className="ml-2 text-xs text-muted-foreground">
                              ${Number(m.pricing_input_usd_1m ?? 0).toFixed(2)}/1M in · ${Number(m.pricing_output_usd_1m ?? 0).toFixed(2)}/1M out
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      aria-label={`Costo massimo per chiamata, ${meta.label}`}
                      className="ml-auto h-8 w-24 text-right tabular-nums"
                      defaultValue={Number(config?.max_cost_usd_per_call ?? 0.2)}
                      onBlur={(e) => {
                        const v = Number(e.target.value);
                        if (v !== Number(config?.max_cost_usd_per_call ?? 0.2)) {
                          updateMut.mutate({
                            task_kind: task,
                            primary_model: config?.primary_model,
                            max_cost_usd_per_call: v,
                          });
                        }
                      }}
                    />
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={config?.enabled ?? true}
                      onCheckedChange={(enabled) => updateMut.mutate({ task_kind: task, primary_model: config?.primary_model, enabled })}
                      aria-label={`Abilita ${meta.label}`}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent></Card>
    </>
  );
}
