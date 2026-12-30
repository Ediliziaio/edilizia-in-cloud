/**
 * Avviso nella pagina del preventivo: il computo (o la pianta da cui prende le misure) è
 * cambiato dopo che il preventivo è stato fatto. In bozza si aggiornano le quantità; se è già
 * stato mandato o firmato si fa una revisione aggiornata, e il documento del cliente resta com'era.
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { duplicaPreventivo } from "@/lib/quotes/duplicaPreventivo";
import { aggiornaQuantita, usePreventivoEComputo } from "@/lib/quotes/preventivoEComputo";
import { queryKeys } from "@/lib/queryKeys";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const euro = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", signDisplay: "exceptZero" }).format(n);

export function PreventivoDaAggiornare({ quoteId, companyId, bozza }: { quoteId: string; companyId: string; bozza: boolean }) {
  const tr = useT();
  const { data, isError, refetch } = usePreventivoEComputo(quoteId, companyId);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [lavoro, setLavoro] = useState(false);
  const vecchie = data?.vecchie ?? [];
  if (isError) return <div role="alert" className="text-sm">
    {tr("Verifica delle quantità non disponibile.")} <Button variant="link" onClick={() => void refetch()}>{tr("Riprova")}</Button>
  </div>;
  if (!vecchie.length) return null;
  const totale = vecchie.reduce((t, r) => t + r.differenzaImporto, 0);

  const aggiorna = async () => {
    setLavoro(true);
    try {
      if (bozza) {
        await aggiornaQuantita(quoteId, companyId, vecchie);
        toast.success(tr("Quantità aggiornate dal computo"));
      } else {
        // la revisione copia le righe con la loro voce del computo: si aggiornano quelle
        const { id: nuovo } = await duplicaPreventivo(quoteId, companyId, { comeRevisione: true });
        try {
          await aggiornaQuantita(nuovo, companyId, vecchie);
        } catch {
          navigate(`/azienda/marketing/preventivi/${nuovo}`);
          throw new Error(tr("Revisione creata. Aggiornamento non confermato, verifica le quantità nella nuova bozza."));
        }
        toast.success(tr("Revisione aggiornata creata"), { description: tr("Il preventivo già mandato resta com'era; la revisione parte in bozza.") });
        navigate(`/azienda/marketing/preventivi/${nuovo}`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Aggiornamento non riuscito."));
    } finally {
      setLavoro(false);
      await Promise.allSettled([
        qc.invalidateQueries({ queryKey: ["preventivo-e-computo", quoteId, companyId] }),
        qc.invalidateQueries({ queryKey: ["hub-documento", companyId, "classico", quoteId] }),
        qc.invalidateQueries({ predicate: q => String(q.queryKey[0]).startsWith("unified-prev") }),
        qc.invalidateQueries({ queryKey: queryKeys.quotes.detail(quoteId) }),
        qc.invalidateQueries({ queryKey: queryKeys.quotes.items(quoteId) }),
      ]);
    }
  };

  return (
    <div role="status" className="flex flex-col gap-3 rounded-lg border border-orange-200 dark:border-orange-500/40 bg-orange-50 dark:bg-orange-500/10 p-3 text-sm text-orange-950 dark:text-orange-200 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <p>
          <strong>{tr("Il computo è cambiato dopo questo preventivo")}</strong>: {vecchie.length === 1 ? tr("una riga ha") : tr("{n} righe hanno", { n: vecchie.length })} {tr("una quantità diversa")}
          {totale !== 0 && <>{" "}{tr("({totale} sulle righe, IVA esclusa)", { totale: euro(totale) })}</>}.
        </p>
        <ul className="text-xs text-orange-900 dark:text-orange-200">
          {vecchie.slice(0, 4).map((r) => (
            <li key={r.riga.id}>{r.riga.name || tr("Voce")}: {Number(r.riga.quantity).toLocaleString(intlCampo())} → {r.nuova.toLocaleString(intlCampo())}</li>
          ))}
          {vecchie.length > 4 && <li>{tr("…e altre {n}", { n: vecchie.length - 4 })}</li>}
        </ul>
      </div>
      <Button variant="outline" className="shrink-0 bg-white" disabled={lavoro} onClick={() => void aggiorna()}>
        <RefreshCw className="mr-1.5 h-4 w-4" />
        {bozza ? tr("Aggiorna le quantità") : tr("Crea una revisione aggiornata")}
      </Button>
    </div>
  );
}
