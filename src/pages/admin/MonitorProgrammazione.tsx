import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { operativa } from "@/hooks/useModalitaProgrammazione";
import { toast } from "sonner";
interface Stato {
  disponibile: boolean;
  limite: number;
  richieste: number;
  versione: number;
  modalita: string;
  giorni: number;
  note: number;
  cantieri: number;
}
export function MonitorProgrammazione({ company }: { company: string }) {
  const [open, apri] = useState(false);
  const [pending, salva] = useState(false);
  const q = useQuery({
    queryKey: ["monitor-programmazione", company],
    enabled: open,
    retry: false,
    gcTime: 0,
    queryFn: () =>
      operativa<Stato>("programmazione_monitor", { p_company_id: company }),
  });
  const v = q.data;
  return (
    <details
      className="rounded-lg border p-4 text-sm"
      onToggle={(e) => apri(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-medium">
        Programmazione operativa
      </summary>
      {q.isError ? (
        <Button onClick={() => void q.refetch()}>Riprova</Button>
      ) : v ? (
        <form
          key={v.versione}
          className="mt-3 grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            salva(true);
            try {
              await operativa("programmazione_monitor", {
                p_company_id: company,
                p_opzioni: {
                  versione: v.versione,
                  disponibile: form.has("disponibile"),
                  limite: Number(form.get("limite")),
                },
              });
              toast.success("Configurazione aggiornata");
              await q.refetch();
            } catch {
              toast.error("Verifica i permessi e ricarica prima di riprovare");
            } finally {
              salva(false);
            }
          }}
        >
          <p>
            {v.modalita} · Ultimi 30 giorni per data di lavoro · {v.giorni}{" "}
            giornate salvate, {v.cantieri} cantieri, {v.note} note personali
          </p>
          <label>
            <input
              name="disponibile"
              type="checkbox"
              defaultChecked={v.disponibile}
            />{" "}
            Consenti la personalizzazione aziendale
          </label>
          <label>
            Richieste AI giornaliere (0 disattiva){" "}
            <input
              className="w-24 rounded border p-2"
              required
              name="limite"
              type="number"
              min={0}
              max={1000}
              defaultValue={v.limite}
            />{" "}
            · {v.richieste} richieste autorizzate oggi
          </label>
          <Button
            disabled={pending || q.isFetching}
            className="justify-self-start"
          >
            Salva limiti
          </Button>
        </form>
      ) : (
        <p>Caricamento…</p>
      )}
    </details>
  );
}
