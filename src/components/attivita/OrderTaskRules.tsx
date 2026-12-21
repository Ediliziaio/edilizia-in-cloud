import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const labels = {
  late2: "Dopo 2 giorni di ritardo · notifica interna all’assegnatario",
  late5:
    "Dopo 5 giorni di ritardo · notifica interna all’amministratore che attiva la regola",
  deposit: "Acconto incassato · verifica degli approvvigionamenti",
  material:
    "Primo materiale disponibile · verifica delle quantità e pianificazione posa",
  closed: "Commessa conclusa · controllo di verbale, fotografie e fatturazione",
};
type Event = keyof typeof labels;
export function OrderTaskRules({
  company,
  user,
}: {
  company: string;
  user: string;
}) {
  const qc = useQueryClient();
  const key = ["order-task-config", company, user];
  const run = async (change?: { event: Event; enabled: boolean }) => {
    const { error, data } = await supabase.rpc(
      "order_task_config" as never,
      {
        p_company: company,
        p_event: change?.event ?? null,
        p_enabled: change?.enabled ?? null,
      } as never,
    );
    if (error || !Array.isArray(data)) throw Error();
    return data as string[];
  };
  const rules = useQuery({ queryKey: key, queryFn: () => run(), retry: false });
  const write = useMutation({
    mutationFn: run,
    retry: false,
    onSuccess: (values) => qc.setQueryData(key, values),
  });
  return (
    <details className="space-y-2 rounded-lg border p-3">
      <summary className="cursor-pointer font-semibold">
        Automazioni aziendali · server
      </summary>
      <p className="text-xs text-muted-foreground">
        Le regole restano attive anche a pagina chiusa. Gli eventi di commessa
        creano una sola attività per tipo, assegnata a chi attiva la regola.
        Disattivare una regola conserva le attività già create.
      </p>
      {rules.isError ? (
        <button type="button" onClick={() => void rules.refetch()}>
          Regole non disponibili · Riprova
        </button>
      ) : !rules.data ? (
        <p>Caricamento…</p>
      ) : (
        (Object.keys(labels) as Event[]).map((event) => {
          const enabled = rules.data.includes(event);
          return (
            <label
              key={event}
              className="flex items-center gap-3 border-t py-2"
            >
              <input
                type="checkbox"
                checked={enabled}
                disabled={write.isPending || rules.isFetching}
                onChange={() => {
                  if (
                    window.confirm(
                      (enabled ? "Disattivare" : "Attivare") +
                        " per l’intera azienda?\n" +
                        labels[event],
                    )
                  )
                    write.mutate({ event, enabled: !enabled });
                }}
              />
              {labels[event]}
            </label>
          );
        })
      )}
      {write.isError && (
        <p role="alert">
          Regola non salvata. Verifica le autorizzazioni e la disponibilità
          della pianificazione.
        </p>
      )}
    </details>
  );
}
