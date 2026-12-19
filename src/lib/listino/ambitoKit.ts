/**
 * Dove si usa un kit (19/12/2026). Lo dice la colonna `bundle_prodotti.vertical`, che prima si riempiva da sola col
 * settore dell'azienda e nessuno leggeva: ora la sceglie chi crea il kit, e ogni preventivatore propone solo i kit
 * che lo riguardano più quelli «per tutti i preventivi».
 *
 * Un valore che non è fra questi (i kit nati prima, col settore dell'azienda: «serramentista», «generico», vuoto)
 * vale «Tutti i preventivi»: nessun kit sparisce dai preventivi per il cambio.
 */
export const AMBITI_KIT = [
  { chiave: "generico", etichetta: "Tutti i preventivi" },
  { chiave: "preventivo", etichetta: "Preventivo classico" },
  { chiave: "ristrutturazione", etichetta: "Ristrutturazioni" },
  { chiave: "bagni", etichetta: "Bagni" },
  { chiave: "tetti", etichetta: "Tetti e coperture" },
  { chiave: "pavimenti", etichetta: "Pavimenti" },
  { chiave: "termoidraulico", etichetta: "Termoidraulica" },
  { chiave: "climatizzazione", etichetta: "Climatizzazione" },
  { chiave: "elettrico", etichetta: "Impianti elettrici" },
  { chiave: "piscine", etichetta: "Piscine" },
  { chiave: "fotovoltaico", etichetta: "Fotovoltaico" },
] as const;

export type AmbitoKit = (typeof AMBITI_KIT)[number]["chiave"];

const CHIAVI = new Set<string>(AMBITI_KIT.map((a) => a.chiave));

/** L'ambito di un kit, dal valore salvato: sconosciuto o vuoto → «generico». */
export function ambitoKit(valore: string | null | undefined): AmbitoKit {
  return valore && CHIAVI.has(valore) ? (valore as AmbitoKit) : "generico";
}

/** Il kit si propone in questo preventivatore? Sì se è suo o se è per tutti i preventivi. */
export function kitValePer(valore: string | null | undefined, dove: AmbitoKit): boolean {
  const a = ambitoKit(valore);
  return a === "generico" || a === dove;
}

export function etichettaAmbitoKit(valore: string | null | undefined): string {
  const a = ambitoKit(valore);
  return AMBITI_KIT.find((x) => x.chiave === a)!.etichetta;
}
