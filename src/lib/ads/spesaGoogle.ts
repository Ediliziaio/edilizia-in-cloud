import type { SpesaGoogle } from "../../../supabase/functions/_shared/googleAdsSpesa";
import type { CampagnaDaContare, RigaSpesa } from "./numeriInserzioni";

export function integraContoGoogle(locali: readonly CampagnaDaContare[], dati: SpesaGoogle) {
  const indice = new Map(locali.filter(c => c.piattaforma === "google" && c.codice).map(c => [c.codice, c]));
  const google: CampagnaDaContare[] = dati.campagne.map(({ codice, nome }) =>
    indice.get(codice) ?? { id: "google:" + codice, codice, nome, piattaforma: "google", pubblicata: true, inCorso: false });
  // Il catalogo copre anche campagne esterne all'editor. Non includere campagne di un conto precedente.
  const campagne = [...locali.filter(c => c.piattaforma !== "google" || !c.codice), ...google];
  const copertura = { da: dati.da, a: dati.a };
  const righe: RigaSpesa[] = dati.campagne.map(({ codice, nome }) => ({
    piattaforma: "google", campagna: codice, nome, giorno: dati.da, cent: 0, micros: 0, copertura,
  }));
  for (const { codice, giorno, micros } of dati.giorni) {
    righe.push({ piattaforma: "google", campagna: codice, nome: null, giorno, cent: Math.round(micros / 10_000), micros });
  }
  return { campagne, righe };
}
