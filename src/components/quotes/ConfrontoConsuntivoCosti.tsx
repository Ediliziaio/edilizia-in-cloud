import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { leggiConsuntivoCostiCollegato, type AmbitoConfrontoCosti } from "@/lib/preventivi/consuntivoCostiCollegato";
import { confrontoConsuntivoPreventivo } from "@/lib/preventivi/provenienzaCosti";

const euro = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(n);

/** Lettura differita: nessuna richiesta fino all'apertura e solo con permesso costi. */
export function ConfrontoConsuntivoCosti({ ambito, previsto, puoVedereCosti }: {
  ambito: AmbitoConfrontoCosti; previsto: number | null; puoVedereCosti: boolean;
}) {
  const [aperto, setAperto] = useState(false);
  const query = useQuery({
    queryKey: ["preventivo-confronto-consuntivo", ambito.companyId, ambito.tipo, ambito.documentoId],
    enabled: aperto && puoVedereCosti && !!ambito.companyId && !!ambito.documentoId,
    staleTime: 60_000, retry: false,
    queryFn: ({ signal }) => leggiConsuntivoCostiCollegato(ambito, signal),
  });
  if (!puoVedereCosti) return null;
  const confronto = confrontoConsuntivoPreventivo(previsto, query.data ?? null, {
    companyId: ambito.companyId, commessaId: query.data?.commessaId ?? null,
  });
  return <details className="text-xs text-slate-600" open={aperto} onToggle={e => setAperto(e.currentTarget.open)}>
    <summary className="cursor-pointer py-2">Confronta con i costi della commessa</summary>
    <div className="space-y-1 pb-2">
      {query.isPending ? <p role="status">Carico i costi registrati…</p> : query.isError ? <p role="alert">Consuntivo non disponibile. Riapri per riprovare.</p>
        : !query.data ? <p>Il confronto sarà disponibile quando il preventivo avrà una commessa collegata.</p>
          : <><p>Commessa {query.data.numero} · Costi registrati {query.data.costo === null ? "da rilevare" : euro(query.data.costo)}</p>
            {confronto ? <p>Previsto {euro(confronto.previsto)} · Differenza {euro(confronto.differenza)}</p>
              : <p>Completa i costi previsti per calcolare la differenza.</p>}
            <p>Confronto provvisorio: verifica costi ancora da registrare, lavori extra e perimetro dei lavori prima di valutarlo a fine commessa.</p></>}
    </div>
  </details>;
}
