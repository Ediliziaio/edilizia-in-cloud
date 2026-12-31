import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useScriviAgenzia, useAttivitaAgenzia } from "@/hooks/agenzia/useLavoroAgenzia";
import { giornoIso, dataBreve } from "@/lib/periodoReport";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function Mensile({ azienda }: { azienda: string }) {
  const oggi = new Date();
  const [data, setData] = useState(giornoIso(new Date(oggi.getFullYear(), oggi.getMonth() + 1, 3)));
  const q = useAttivitaAgenzia();
  const { scrivi, inCorso } = useScriviAgenzia();
  const esiste = q.data?.find((a) => a.company_id === azienda && a.segnalazione === "report-mensile");
  async function programma() {
    const r = await scrivi("agenzia_attivita_salva", {
      p_id: null,
      p_azienda: azienda,
      p_titolo: "Verifica il report del mese scorso",
      p_note: "Controlla il periodo, salva il report e sottoponilo al titolare per la pubblicazione.",
      p_scadenza: data,
      p_ripete: "mese",
      p_assegnata: null,
      p_segnalazione: "report-mensile",
    });
    if (r.ok) toast.success("Promemoria mensile presente nelle attività");
  }
  return (
    <div className="mt-2 text-sm">
      {esiste ? (
        <Link className="underline" to={`/agenzia/attivita?cliente=${azienda}`}>
          Report mensile nelle attività {esiste.scadenza && "· " + dataBreve(esiste.scadenza)}
        </Link>
      ) : (
        <details>
          <summary className="cursor-pointer">Pianifica la revisione mensile</summary>
          <p className="my-2 text-xs">
            Crea un’attività ricorrente. Quando la chiudi, si programma la successiva. La pubblicazione richiede
            approvazione.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label>
              Prima scadenza
              <Input type="date" min={giornoIso(oggi)} value={data} onChange={(e) => setData(e.target.value)} />
            </label>
            <Button
              variant="outline"
              type="button"
              disabled={q.isPending || inCorso || data < giornoIso(oggi)}
              onClick={programma}
            >
              Crea promemoria
            </Button>
          </div>
        </details>
      )}
    </div>
  );
}
