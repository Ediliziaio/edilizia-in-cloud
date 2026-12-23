import type {
  Planimetria,
  Proposta,
  PrezzoVocePlanimetria,
} from "../../../shared/planimetrie/modello";
import { oggiIso } from "./dataPrezzi";
import type { RigaStudio } from "./studioImmobiliare";

export const mqConSfrido = (mq: number, sfrido: number) =>
  Math.round(mq * (100 + sfrido) + 1e-8) / 100;

/** Le lavorazioni di uno spostamento mantengono le chiavi dei prezzi già approvati. */
export function posaSpostamento(p: Proposta, localeId: string, rigaId: string) {
  return p.spostamentiBagno?.some(s =>
    (s.origineId === localeId && rigaId === `bagno-${s.id}-ripristino`) ||
    (s.destinazioneId === localeId && rigaId === `bagno-${s.id}-pavimento`)) ||
    p.spostamentiCucina?.some(s => s.destinazioneId === localeId && rigaId === `cucina-${s.id}-posa-pavimento`);
}

export function configuraPavimento(
  doc: Planimetria,
  variante: string,
  r: RigaStudio,
  scelta: { sfrido: number; materiale: number | null; posa: number | null },
) {
  const localeId = r.riferimento?.id;
  const livello = doc.livelli.find((l) => l.id === r.livelloId);
  const p = livello?.proposte.find((p) => p.id === variante);
  if (
    !p ||
    !livello ||
    !localeId ||
    !p.locali.some((l) => l.id === localeId) ||
    r.pavimento?.tipo !== "posa" ||
    r.unita !== "m²" ||
    (r.id !== localeId + "-pavimento" && !posaSpostamento(p, localeId, r.id))
  )
    throw new Error("Riapri la lavorazione nella variante corrente.");
  if (
    !Number.isFinite(scelta.sfrido) ||
    scelta.sfrido < 0 ||
    scelta.sfrido > 100
  )
    throw new Error("Lo sfrido deve essere compreso fra 0 e 100%.");
  const prezzi = { ...p.prezziLavorazioni };
  function imposta(id: string, importo: number | null) {
    if (importo === null) {
      delete prezzi[id];
      return;
    }
    if (!Number.isFinite(importo) || importo < 0 || importo > 999999999.99)
      throw new Error("Prezzo non valido.");
    if (
      !r.pavimento?.cambiato &&
      prezzi[id]?.importo === importo &&
      prezzi[id].unita === "m²"
    )
      return;
    const prezzo: PrezzoVocePlanimetria = {
      unita: "m²",
      importo,
      fonte: "Manuale · pavimenti",
      tariffa: "",
      data: oggiIso(),
    };
    prezzi[id] = prezzo;
  }
  imposta(r.id, scelta.posa);
  imposta(localeId + "-fornitura-pavimento", scelta.materiale);
  const aggiornata = {
    ...p,
    prezziLavorazioni: prezzi,
    forniturePavimenti: {
      ...p.forniturePavimenti,
      [localeId]: { materiale: r.pavimento.materiale, sfrido: scelta.sfrido },
    },
  };
  return {
    ...doc,
    livelli: doc.livelli.map((l) =>
      l !== livello
        ? l
        : {
            ...l,
            proposte: l.proposte.map((pr) => (pr === p ? aggiornata : pr)),
          },
    ),
  };
}
