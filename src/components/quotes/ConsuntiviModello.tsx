import { useQuery, useQueryClient } from "@tanstack/react-query";
import { letturaRiferimentiCosti } from "@/hooks/useRiferimentiCostiPreventivo";
import {
  metadatiStorico,
  confrontaStorico,
  stimaLavorazione,
} from "@/lib/preventivi/stimaCostiStorici";
import { soldi, type VoceAnalisi } from "@/lib/preventivi/analisiCosti";
import { misura, type Misure, type Riga } from "@/lib/preventivi/modelliLavoro";
import { Button } from "@/components/ui/button";

export default function ConsuntiviModello({
  company,
  preventivo,
  righe,
  misure,
  applica,
}: {
  company: string;
  preventivo?: string;
  righe: Riga[];
  misure: Misure;
  applica: (r: Riga[]) => void;
}) {
  const client = useQueryClient();
  const indici = righe.flatMap((r, i) =>
    r.inclusa &&
    r.modo !== "cliente" &&
    r.modo !== "posa" &&
    r.nome.trim() &&
    misura(misure, r) > 0 &&
    r.costo === undefined &&
    r.extra === 0 &&
    !r.fonte
      ? [i]
      : [],
  );
  const dati = useQuery({
    queryKey: [
      "confronto-consuntivi-modello",
      company,
      preventivo,
      indici.map((i) => [
        i,
        righe[i].nome,
        righe[i].um,
        righe[i].modo,
        misura(misure, righe[i]),
      ]),
    ],
    enabled: indici.length > 0 && indici.length <= 30,
    gcTime: 0,
    staleTime: 60000,
    retry: false,
    queryFn: async ({ signal }) => {
      const proposte = [];
      for (const i of indici) {
        if (signal.aborted) throw new DOMException("Annullato", "AbortError");
        const r = righe[i],
          q = misura(misure, r);
        if (r.modo === "cliente" || r.modo === "posa") continue;
        const voce: VoceAnalisi = {
          id: r.nome,
          descrizione: r.nome,
          quantita: q,
          unita: r.um,
          prezzo: null,
          vendita: null,
          costoUnitario: null,
          fase: "",
          inclusa: true,
        };
        const storico = await client.fetchQuery(
          letturaRiferimentiCosti(company, voce, preventivo),
        );
        const casi = confrontaStorico(voce, storico, {
          esecuzione: r.modo,
          al: new Date().toISOString(),
        });
        if (metadatiStorico(casi).attendibilita !== "Indicativa") continue;
        const stima = stimaLavorazione(casi, q, r.um);
        if (!stima || stima.costo <= 0) continue;
        const costo = soldi(Math.round(stima.costo / q));
        if (costo > 0)
          proposte.push({
            i,
            costo,
            ore: stima.ore,
            commesse: casi.map((c) => c.commessaId),
          });
      }
      return proposte;
    },
  });
  return (
    <div className="space-y-2 rounded-md border p-3 text-sm">
      <p>
        Confronto con almeno tre commesse distinte negli ultimi 12 mesi, a
        parità di lavorazione, unità ed esecuzione. Trasporto escluso. Sono
        escluse le righe personalizzate o con costi extra.
      </p>
      {!indici.length ? (
        "Nessuna voce standard da confrontare."
      ) : indici.length > 30 ? (
        "Seleziona al massimo 30 voci per confronto."
      ) : dati.isLoading ? (
        "Confronto in corso…"
      ) : dati.isError ? (
        <Button type="button" onClick={() => void dati.refetch()}>
          Riprova il confronto
        </Button>
      ) : dati.data?.length ? (
        <>
          {dati.data.map((v) => (
            <p key={v.i}>
              {righe[v.i].nome} · {v.commesse.length} commesse ·{" "}
              {v.costo.toFixed(2)} €/{righe[v.i].um} ·{" "}
              {v.ore?.toFixed(1) ?? "—"} ore stimate
            </p>
          ))}
          <Button
            type="button"
            onClick={() =>
              applica(
                righe.map((r, i) => {
                  const v = dati.data?.find((x) => x.i === i);
                  return v
                    ? {
                        ...r,
                        costo: v.costo,
                        fonte: "Storico aziendale",
                        origine: v.commesse.join(","),
                      }
                    : r;
                }),
              )
            }
          >
            Usa costi storici in anteprima
          </Button>
        </>
      ) : (
        "Campione insufficiente o costi troppo variabili. Nessuna modifica."
      )}
    </div>
  );
}
