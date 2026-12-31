import { messaggioErrore } from "@/lib/messaggioErrore";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { queryKeys } from "@/lib/queryKeys";
import type { RestoredAutomationGraph } from "@/types/automationBuilder";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  flowId: string;
  onRestored?: (snapshot: RestoredAutomationGraph) => void;
  isSaving?: boolean;
}

export function WorkflowVersionsPanel({ flowId, onRestored, isSaving }: Props) {
  const t = useT();
  const [ripristinoPrima, ripristinoDopo = ""] = t("Stai per ripristinare la versione {versione}. Le modifiche non salvate andranno perse. Vuoi continuare?").split("{versione}");
  const qc = useQueryClient();
  const [restoreTarget, setRestoreTarget] = useState<any | null>(null);

  const { data: versioni = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["flow-versions", flowId],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("automation_flow_versions")
        .select("*")
        .eq("flow_id", flowId)
        .order("version", { ascending: false })
        .limit(10);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!flowId,
  });

  const restoreMutation = useMutation({
    mutationFn: async (version: any) => {
      const nodes = version.nodes_snapshot ?? [];
      const connections = version.connections_snapshot ?? [];

      const { data: flow, error: flowError } = await supabase.from("automation_flows")
        .select("*").eq("id", flowId).single();
      if (flowError) throw flowError;
      if (flow.status === "published" || ("draft_graph" in flow && flow.draft_graph)) throw new Error("Per ripristinare una versione, pubblica la bozza e spegni prima il flusso.");
      if (isSaving) throw new Error("Attendi la fine del salvataggio prima di ripristinare.");
      const { data: saved, error } = await (supabase as any).rpc("save_automation_graph", {
        p_flow_id: flowId, p_company_id: flow.company_id, p_expected_updated_at: flow.updated_at,
        p_nodes: nodes, p_connections: connections,
      });
      if (error) throw error;
      return {
        ...saved,
        nodes: nodes.map((n: any) => ({ ...n, flow_id: flowId, company_id: flow.company_id, created_at: n.created_at ?? saved.updated_at, updated_at: saved.updated_at })),
        connections: connections.map((c: any) => ({ ...c, flow_id: flowId, company_id: flow.company_id, created_at: c.created_at ?? saved.updated_at })),
      } as RestoredAutomationGraph;
    },
    onSuccess: (snapshot) => {
      onRestored?.(snapshot);
      qc.invalidateQueries({ queryKey: queryKeys.automations.nodes(flowId) });
      qc.invalidateQueries({ queryKey: queryKeys.automations.connections(flowId) });
      qc.invalidateQueries({ queryKey: queryKeys.automations.flow(flowId) });
      qc.invalidateQueries({ queryKey: ["flow-versions", flowId] });
      qc.invalidateQueries({ queryKey: ["automation-flows"] });
      toast.success(t("Versione ripristinata con successo"));
      setRestoreTarget(null);
    },
    onError: (error: any) => {
      toast.error(t("Versione non ripristinata"), { description: messaggioErrore(error) });
      setRestoreTarget(null);
    },
  });

  return (
    <>
      <div className="flex-1 overflow-y-auto">
        <p className="px-4 pb-1 pt-3 text-xs text-muted-foreground">{t("Ogni salvataggio tiene una copia: qui ci sono le ultime 10.")}</p>
        {isError && <div role="alert" className="flex items-center justify-between gap-2 px-4 py-2 text-xs text-destructive">{t("Le versioni non sono state lette.")}<Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => refetch()}>{t("Riprova")}</Button></div>}
        <ul className="divide-y">
          {versioni.map((v: any, i: number) => (
            <li key={v.id} className="flex items-center gap-2 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{t("Versione {n}", { n: v.version })}{i === 0 && <span className="font-normal text-muted-foreground"> · {t("quella di adesso")}</span>}</p>
                <p className="text-xs text-muted-foreground">{formatDistanceToNow(new Date(v.created_at), { addSuffix: true, locale: dateFnsCampo() })}{v.created_by_name ? ` · ${v.created_by_name}` : ""}</p>
              </div>
              {i > 0 && <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setRestoreTarget(v)} disabled={restoreMutation.isPending || isSaving}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />{t("Ripristina")}</Button>}
            </li>
          ))}
        </ul>
        {!isLoading && !isError && versioni.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground">{t("Nessuna versione salvata")}</p>}
      </div>

      {/* Restore version confirmation */}
      <AlertDialog open={!!restoreTarget} onOpenChange={(open) => !open && setRestoreTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Ripristina versione")}</AlertDialogTitle>
            <AlertDialogDescription>
              {ripristinoPrima}<strong>v{restoreTarget?.version}</strong>{ripristinoDopo}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={restoreMutation.isPending}>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => restoreTarget && restoreMutation.mutate(restoreTarget)}
              disabled={restoreMutation.isPending}
            >
              {restoreMutation.isPending ? t("Ripristino...") : t("Ripristina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
