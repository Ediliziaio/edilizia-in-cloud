import { useWhatsAppAccess } from "@/hooks/useWhatsAppAccess";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { companyWaInvoke } from "@/hooks/useCompanyWhatsappLocale";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type Job = {
  id: string;
  status: string;
  purpose: string;
  attempts: number;
  max_attempts: number;
  created_at: string;
  available_at: string;
  error: string | null;
};
const labels: Record<string, string> = {
  queued: "In coda",
  paused: "In pausa",
  processing: "Invio in corso",
  sent: "Inviato",
  failed: "Non inviato",
  unknown: "Esito da verificare",
  cancelled: "Annullato",
};
export function CompanyWhatsappLocaleQueue(
  { companyId, canCancel }: { companyId: string; canCancel: boolean },
) {
  const access = useWhatsAppAccess();
  const [filter,setFilter]=useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["company-openwa-queue", companyId, access.key],
    enabled: access.queueRead,
    queryFn: () => companyWaInvoke<{ jobs: Job[] }>("list_queue", companyId),
    refetchInterval: 10000,
    refetchIntervalInBackground: false,
    retry: false,
  });
  const jobs=(q.data?.jobs??[]).filter(job=>!filter || job.status===filter);
  const cancel = async (id: string) => {
    if (
      busy || !canCancel || !access.queue || !window.confirm("Annullare questo invio in coda?")
    ) return;
    setBusy(id);
    try {
      const result = await companyWaInvoke<{ ok: boolean }>(
        "cancel_queue",
        companyId,
        { job_id: id },
      );
      if (!result.ok) {
        throw new Error("L’invio non è più disponibile. Aggiorna l’elenco.");
      }
      await q.refetch();
      toast.success("Invio annullato");
    } catch (e) {
      toast.error((e as Error).message);
      await q.refetch();
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-4 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Invii da chat e automazioni</h2>
          <p className="text-sm text-muted-foreground">
            Ultimi 50 invii programmati con il numero WhatsApp QR Code
            dell’azienda.
          </p>
        </div>
        <Button
          variant="outline"
          disabled={q.isFetching}
          onClick={() => void q.refetch()}
        >
          Aggiorna elenco
        </Button>
      </div>
      {q.isPending
        ? <p role="status">Caricamento invii…</p>
        : q.isError
        ? <p role="alert">Impossibile leggere gli invii in coda. Riprova.</p>
        : !access.queueRead || !q.data?.jobs.length
        ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Nessun invio programmato con WhatsApp QR Code.
          </p>
        )
        : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Filtra per stato" className="rounded-lg border bg-background px-3 py-2 text-sm" value={filter} onChange={e=>setFilter(e.target.value)}>
                <option value="">Tutti gli stati</option>
                {Object.entries(labels).map(([k,label])=><option key={k} value={k}>{label} ({q.data.jobs.filter(j=>j.status===k).length})</option>)}
              </select>
              <span role="status" className="text-xs text-muted-foreground">{jobs.length} di {q.data.jobs.length}</span>
            </div>
            {!jobs.length && <p className="text-sm">Nessun invio con questo stato.</p>}
            <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="p-2">Invio</th>
                  <th className="p-2">Creato</th>
                  <th className="p-2">Programmato per</th>
                  <th className="p-2">Tipo</th>
                  <th className="p-2">Stato</th>
                  <th className="p-2">Tentativi</th>
                  <th className="p-2">Azioni</th>
                </tr>
              </thead>
              <tbody>
                {(access.queueRead ? jobs : []).map((job) => (
                  <tr key={job.id} className="border-b">
                    <td className="p-2 font-mono text-xs" title={job.id}>
                      {job.id}
                    </td>
                    <td className="p-2 whitespace-nowrap">
                      {new Date(job.created_at).toLocaleString("it-IT")}
                    </td>
                    <td className="p-2 whitespace-nowrap">
                      {new Date(job.available_at).toLocaleString("it-IT")}
                    </td>
                    <td className="p-2">
                      {job.purpose === "marketing"
                        ? "Marketing"
                        : "Comunicazione operativa"}
                    </td>
                    <td className="p-2">
                      <Badge variant="outline" className={job.status==="failed"?"text-destructive":job.status==="sent"?"bg-emerald-50 text-emerald-800":"bg-muted"}>
                        {labels[job.status] ?? "Da verificare"}
                      </Badge>
                      {job.error && (
                        <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                          {job.error}
                        </p>
                      )}
                    </td>
                    <td className="p-2">{job.attempts}/{job.max_attempts}</td>
                    <td className="p-2">
                      {canCancel && access.queue && ["queued", "paused"].includes(job.status) &&
                        (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!!busy}
                            onClick={() => void cancel(job.id)}
                          >
                            {busy === job.id
                              ? "Annullamento…"
                              : "Annulla invio"}
                          </Button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        )}
    </div>
  );
}
