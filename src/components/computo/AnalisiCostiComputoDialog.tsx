import type { ComponentProps } from "react";
import AnalisiCostiDialog from "@/components/quotes/AnalisiCostiDialog";
import { risorseDaTariffaAnalisi, useAnalisiCostiPreventivo } from "@/hooks/useAnalisiCostiPreventivo";
import { leggiBozzaComputo } from "@/lib/computo/editorNativo";
import { economiaAnalisiComputo } from "@/lib/preventivi/analisiCostiEditor";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Props = Omit<ComponentProps<typeof AnalisiCostiDialog>,
  "analisi" | "attesa" | "errore" | "revisioni" | "erroreRevisioni" | "onSave" | "onListino" | "ambitoConsuntivo"
> & { companyId: string; draftId: string; modifica: boolean };

export default function AnalisiCostiComputoDialog({ companyId, draftId, modifica, ...props }: Props) {
  const t = useT();
  const analisi = useAnalisiCostiPreventivo({ companyId, tipo: "computo", id: draftId }, true);
  const revisioni = analisi.revisioni.flatMap(revisione => {
    if (!revisione.fotografia) return [];
    try {
      const bozza = leggiBozzaComputo(JSON.stringify(revisione.fotografia));
      return [{ ...revisione, ...economiaAnalisiComputo(bozza) }];
    } catch {
      return [];
    }
  });

  return <AnalisiCostiDialog {...props} analisi={analisi.analisi} attesa={analisi.attesa} errore={analisi.errore}
    decimaliPrezzo={2} ambitoConsuntivo={{ companyId, documentoId: draftId, tipo: "computo" }}
    revisioni={revisioni} erroreRevisioni={analisi.erroreRevisioni} onSave={modifica ? analisi.salva : undefined} onRicarica={analisi.ricarica} onCompleta={analisi.completa}
    onListino={voce => voce.codice?.trim()
      ? risorseDaTariffaAnalisi(companyId, { codice: voce.codice.trim(), unita: voce.unita })
      : Promise.reject(new Error(t("Inserisci il codice della tariffa nella lavorazione.")))} />;
}
