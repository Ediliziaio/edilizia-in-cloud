import { aggiungiGiorni, giorniTra, type FaseCrono } from "./cronoprogramma";

// Proiezione lineare sul tempo lavorativo trascorso. Non modifica il piano.
export function previsioneFase(
  fase: Pick<FaseCrono, "stato" | "avanzamento" | "realeInizio" | "previstoFine" | "dateIncoerenti">,
  oggi: string,
  lavorativo: (iso: string) => boolean,
) {
  const { realeInizio, avanzamento } = fase;
  if (fase.stato !== "in_corso" || fase.dateIncoerenti || !realeInizio ||
    !(avanzamento >= 5 && avanzamento < 100) || realeInizio > oggi) return null;
  const durata = giorniTra(realeInizio, oggi);
  if (!Number.isFinite(durata) || durata > 3650) return null;
  let trascorsi = 0;
  for (let i=0; i<=durata; i++) if (lavorativo(aggiungiGiorni(realeInizio,i))) trascorsi++;
  if (trascorsi < 2) return null;
  const restanti = Math.ceil(trascorsi * (100 - avanzamento) / avanzamento);
  let fine = oggi;
  let mancanti = restanti;
  for (let i=0; mancanti > 0 && i<730; i++) {
    fine = aggiungiGiorni(fine,1);
    if (lavorativo(fine)) mancanti--;
  }
  if (mancanti) return null;
  return { fine, restanti, trascorsi, scarto: fase.previstoFine ? giorniTra(fase.previstoFine, fine) : null };
}
