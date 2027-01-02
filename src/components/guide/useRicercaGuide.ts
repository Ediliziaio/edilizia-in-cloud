import { useAuth } from "@/contexts/AuthContext";
import { useEffect, useMemo } from "react";
import { creaRicerca, scaldaRicerca, type Archivio, type VoceArchivio } from "@/lib/guide/archivio";
import { LIMITE, normalizza, type EsitoRicerca } from "@/lib/guide/ricerca";
import { usePassaggi } from "./Risultati";
import { useSceltaGuida } from "./useSceltaGuida";
import { useDomandaRegistrata } from "./domandeRegistrate";
import { useMetricheGuide } from "./statisticheGuide";

const frase = (s: string) => normalizza(s).replace(/^come /, "");

/** Stesso perimetro nel pannello e nella pagina. Un alias esclusivo di una
 * pagina negata non deve aprire una guida diversa per somiglianza. */
export function useRicercaGuide(archivio: Archivio | null | undefined, guide: VoceArchivio[], domanda: string) {
  const { user, effectiveCompany, role, viewAsRole, viewAsUserId } = useAuth();
  const ambito = JSON.stringify([user?.id, effectiveCompany?.id, role, viewAsRole, viewAsUserId]);
  const cerca = domanda.length >= 3 && !!archivio;
  useEffect(() => archivio && guide.length ? scaldaRicerca(guide) : undefined, [archivio, guide]);
  const motore = useMemo(() => {
    if (!cerca || !archivio) return;
    const ammesse = new Set(guide);
    const negate = new Set<string>();
    for (const g of archivio.guide) {
      if (!ammesse.has(g)) for (const testo of [g.titolo, g.titoloBreve, ...g.domande ?? []]) if (testo) negate.add(frase(testo));
    }
    for (const g of guide) for (const testo of [g.titolo, g.titoloBreve, ...g.domande ?? []]) if (testo) negate.delete(frase(testo));
    return { negate, indice: creaRicerca(guide) };
  }, [cerca, archivio, guide]);
  const subito = useMemo<EsitoRicerca | undefined>(() => {
    if (!motore) return;
    if (motore.negate.has(frase(domanda))) return { tipo: "nessuna", vicine: [], chiedi: LIMITE };
    return motore.indice.cerca(domanda);
  }, [motore, domanda]);
  const esito = useSceltaGuida(subito, motore?.indice, domanda, archivio?.guide, ambito);
  const passaggi = usePassaggi(archivio, guide, esito?.tipo === "nessuna" && esito.chiedi ? "" : domanda);
  // Chi ha spento i conteggi nel pannello non lascia nemmeno la domanda.
  const segnaAperta = useDomandaRegistrata(esito, domanda, useMetricheGuide()?.leggi().attivo !== false);
  return { esito, segnaAperta, ...passaggi };
}
