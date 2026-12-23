/**
 * Stati delle attività: sono un vocabolario dell'AZIENDA, non una preferenza
 * del browser.
 *
 * Fino al 2026-09-02 vivevano solo in localStorage: chi creava uno stato era
 * l'unico a vederlo, cambiando computer spariva e il backend non ne sapeva
 * nulla. Ora stanno in `company_task_statuses`. Gli stati rimasti su un vecchio
 * computer salgono una volta sola, e solo se l'azienda non ne ha già di suoi.
 *
 * `saveStatuses` / `resetStatuses` finiscono quando il database ha confermato e
 * falliscono con l'errore: chi li chiama tiene aperta la finestra e lo dice.
 */
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  TASK_STATUS_STORAGE_EVENT,
  type TaskStatusDefinition,
  loadStoredTaskStatuses,
  mergeTaskStatusDefinitions,
  normalizeTaskStatusDefinition,
  resetStoredTaskStatuses,
} from "@/lib/taskStatuses";

interface RigaStato {
  value: string;
  label: string;
  stage: string | null;
  tone: string | null;
  order_index: number | null;
  locked: boolean | null;
}

function daRiga(r: RigaStato, index: number): TaskStatusDefinition {
  return normalizeTaskStatusDefinition(
    {
      value: r.value,
      label: r.label,
      stage: (r.stage ?? undefined) as TaskStatusDefinition["stage"],
      tone: (r.tone ?? undefined) as TaskStatusDefinition["tone"],
      order: r.order_index ?? undefined,
      locked: r.locked ?? undefined,
    },
    index,
  );
}

export function useTaskStatuses(companyId?: string | null, observedStatuses: string[] = []) {
  const queryClient = useQueryClient();
  const chiave = useMemo(() => ["company-task-statuses", companyId ?? null], [companyId]);
  const migrazioneFatta = useRef(false);

  const { data: customStatuses = [], isSuccess } = useQuery<TaskStatusDefinition[]>({
    queryKey: chiave,
    enabled: !!companyId,
    // Il vocabolario cambia di rado: non ha senso richiederlo a ogni montaggio.
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_task_statuses")
        .select("value, label, stage, tone, order_index, locked")
        .eq("company_id", companyId!)
        .order("order_index", { ascending: true });
      if (error) throw error;
      return ((data ?? []) as RigaStato[]).map(daRiga);
    },
  });

  const scriviSulDb = useCallback(
    async (statuses: TaskStatusDefinition[]) => {
      if (!companyId) return;
      const righe = statuses
        .filter((s) => s.value && s.label)
        .map((s, index) => ({
          company_id: companyId,
          value: s.value,
          label: s.label,
          stage: s.stage,
          tone: s.tone,
          order_index: (index + 1) * 10,
          locked: !!s.locked,
        }));

      // Sostituzione completa: quello che l'utente vede nel dialogo è la lista
      // definitiva, comprese le righe tolte. Prima si scrive e poi si toglie:
      // se la scrittura fallisce non si è perso niente.
      if (righe.length > 0) {
        const { error } = await supabase
          .from("company_task_statuses")
          .upsert(righe, { onConflict: "company_id,value" });
        if (error) throw error;
      }
      const { error: errDelete } = await supabase
        .from("company_task_statuses")
        .delete()
        .eq("company_id", companyId)
        .not("value", "in", `(${righe.map((r) => r.value).join(",") || "''"})`);
      if (errDelete) throw errDelete;
    },
    [companyId],
  );

  const { mutateAsync: salva } = useMutation({
    mutationFn: scriviSulDb,
    // L'errore lo dice la finestra degli stati, che resta aperta.
    meta: { avvisoProprio: true },
    onSuccess: () => {
      // La copia sul computer è superata: rimessa in giro farebbe tornare gli stati di prima.
      resetStoredTaskStatuses(companyId);
      return queryClient.invalidateQueries({ queryKey: chiave });
    },
  });

  // Una tantum: gli stati rimasti nel localStorage salgono nel DB. Solo dopo aver
  // letto che l'azienda non ne ha: prima della risposta «nessuno» vuol dire «non lo so»,
  // e scriverli allora cancellerebbe quelli decisi dai colleghi.
  useEffect(() => {
    if (!companyId || !isSuccess || migrazioneFatta.current) return;
    const locali = loadStoredTaskStatuses(companyId);
    if (locali.length === 0) return;
    migrazioneFatta.current = true;
    if (customStatuses.length > 0) {
      resetStoredTaskStatuses(companyId);
      return;
    }
    void scriviSulDb(locali)
      .then(() => {
        resetStoredTaskStatuses(companyId);
        queryClient.invalidateQueries({ queryKey: chiave });
        toast.success("Stati attività condivisi con il team", {
          description: "Erano salvati solo su questo computer: ora li vedono tutti.",
        });
      })
      .catch(() => { /* niente permessi o rete: restano locali, nessun rumore */ });
  }, [companyId, isSuccess, customStatuses.length, scriviSulDb, queryClient, chiave]);

  // Un collega cambia il vocabolario da un'altra scheda: ricarichiamo.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const ricarica = () => queryClient.invalidateQueries({ queryKey: chiave });
    window.addEventListener(TASK_STATUS_STORAGE_EVENT, ricarica);
    return () => window.removeEventListener(TASK_STATUS_STORAGE_EVENT, ricarica);
  }, [queryClient, chiave]);

  const statuses = useMemo(
    () => mergeTaskStatusDefinitions({ customStatuses, observedStatuses }),
    [customStatuses, observedStatuses],
  );

  const resetStatuses = useCallback(() => salva([]), [salva]);

  return { statuses, customStatuses, saveStatuses: salva, resetStatuses };
}
