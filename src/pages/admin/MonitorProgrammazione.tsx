import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { operativa } from "@/hooks/useModalitaProgrammazione";
import { toast } from "sonner";
interface Stato {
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
      className="rounded-xl border bg-card px-3 py-2 text-sm"
      onToggle={(e) => apri(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-semibold">
        Programmazione operativa
      </summary>
      {q.isError ? (
        <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => void q.refetch()}>Riprova</Button>
      ) : v ? (
        <form
          key={v.versione}
          className="mt-2 grid gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            salva(true);
            try {
              await operativa("programmazione_monitor", {
                p_company_id: company,
                p_opzioni: {
                  versione: v.versione,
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
            Richieste AI giornaliere (0 disattiva){" "}
            <input
              className="h-8 w-24 rounded-lg border bg-background px-2"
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
            size="sm"
            variant="outline"
            disabled={pending || q.isFetching}
            className={`${BOTTONE_SECONDARIO} justify-self-start`}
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
