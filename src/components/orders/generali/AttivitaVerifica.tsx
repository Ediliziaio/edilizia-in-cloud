import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { queryKeys } from "@/lib/queryKeys";
import { aggiungiGiorni } from "@/lib/orders/generali/documenti";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { TaskDialog } from "@/components/tasks/TaskDialog";
import { LinkedTasks } from "@/components/tasks/LinkedTasks";

export default function AttivitaVerifica({ generale, anomalie, oggi, automatiche }: {
  generale: RiepilogoGenerale["generale"]; anomalie: string[]; oggi: string; automatiche?: Map<string,string>;
}) {
  const { user } = useAuth();
  const { solaLettura, canEditOrders } = usePermissions();
  const client = useQueryClient();
  const [scelta, scegli] = useState("");
  const [titolo, apri] = useState("");
  const [automatica, imposta]=useState(true);
  if (!user || solaLettura || !canEditOrders) return null;
  return <section aria-label="Attività di verifica" className="space-y-3 rounded-lg border p-3">
    {anomalie.length > 0 && <div className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 flex-1 basis-60 font-medium">Anomalia da assegnare
        <select className="mt-1 block min-h-11 w-full rounded-md border bg-background px-2 font-normal"
          value={scelta} onChange={event => scegli(event.target.value)}>
          <option value="">Scegli una verifica…</option>
          {[...new Set(anomalie)].map(a => <option key={a} value={a}>{a}</option>)}
        </select>
      </label>
      {automatiche?.has(scelta) && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={automatica} onChange={e=>imposta(e.target.checked)}/>Chiudi automaticamente alla risoluzione del controllo in panoramica</label>}
      <button type="button" className="min-h-11 rounded-md bg-primary px-4 text-primary-foreground disabled:opacity-50"
        disabled={!scelta || !anomalie.includes(scelta)} onClick={() => apri(scelta)}>Assegna e fissa scadenza</button>
    </div>}
    <LinkedTasks orderId={generale.id} category="generale" compatta title="Attività della commessa" />
    {titolo && <TaskDialog workspace open defaultOrderId={generale.id} defaultAssignedTo={user.id}
      defaultCategory="generale" contesto={[generale.codice, generale.nome].filter(Boolean).join(" · ")}
      anomaliaCommessa={{ titolo, codice:automatica ? automatiche?.get(titolo) : undefined, scadenza: aggiungiGiorni(oggi, 3) }}
      onOpenChange={open => { if (!open) apri(""); }}
      onSaved={() => {
        scegli("");
        apri("");
        void client.invalidateQueries({ queryKey: ["sviluppo-verifiche"] });
        void client.invalidateQueries({ queryKey: queryKeys.tasks.all });
        void client.invalidateQueries({ queryKey: ["order-next-task", generale.id] });
      }} />}
  </section>;
}
