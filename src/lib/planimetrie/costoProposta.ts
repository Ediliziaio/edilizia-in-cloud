import { FONTE_INDICATIVA } from "./prezziProposti";
import { importiLavorazioni, studioVariante, vociNelTotale, type RigaStudio } from "./studioImmobiliare";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";

/** Senza una misura certa o senza un prezzo nella sua unità, la voce resta fuori dal totale. */
const daCompletare = (r: Pick<RigaStudio, "quantita" | "prezzo" | "unita">) => r.quantita === null || r.prezzo?.unita !== r.unita;

/** I due importi a confronto; null se la proposta non è una variante o non ha lavorazioni. */
export function costoDellaProposta(prima: Planimetria, dopo: Planimetria, ambito: string, quota: <T extends ReturnType<typeof studioVariante>["righe"]>(r: T) => T) {
  const variante = ambito.startsWith("progetto:") ? ambito.slice("progetto:".length) : null;
  if (!variante) return null;
  const esiste = (d: Planimetria) => d.livelli.some((l) => l.proposte.some((p) => p.id === variante));
  if (!esiste(dopo)) return null;
  const nuove = quota(studioVariante(dopo, variante).righe);
  if (!nuove.length) return null;
  const vecchie = esiste(prima) ? quota(studioVariante(prima, variante).righe) : [];
  const contate = vociNelTotale(nuove);
  const a = importiLavorazioni(vociNelTotale(vecchie)), b = importiLavorazioni(contate);
  return { lavorazioni: contate.length, prima: a.importo ?? 0, dopo: b.importo, daQuotare: b.daQuotare, daMisurare: b.daMisurare,
    // Una voce senza misura e senza prezzo è una cosa sola da completare, non due.
    daCompletare: contate.filter(daCompletare).length,
    indicative: contate.filter((r) => r.prezzo?.fonte === FONTE_INDICATIVA).length };
}

/** Da cosa è fatto il totale: le fasi nell'ordine dei lavori, cosa manca e cosa ne resta fuori. La somma delle fasi è il totale. */
export function dettaglioCosto(righe: RigaStudio[]) {
  const contate = vociNelTotale(righe);
  const perFase = new Map<string, RigaStudio[]>();
  for (const r of contate) perFase.set(r.fase, [...(perFase.get(r.fase) ?? []), r]);
  return {
    totale: importiLavorazioni(contate).importo,
    lavorazioni: contate.length,
    fasi: [...perFase].map(([nome, voci]) => ({ nome, lavorazioni: voci.length, importo: importiLavorazioni(voci).importo, daCompletare: voci.filter(daCompletare).length })),
    mancanti: contate.filter(daCompletare),
    indicative: contate.filter((r) => r.prezzo?.fonte === FONTE_INDICATIVA).length,
    aParte: importiLavorazioni(righe.filter((r) => r.aParte)).importo,
  };
}

