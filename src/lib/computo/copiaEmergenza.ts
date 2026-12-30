/**
 * La copia di emergenza del computo: il lavoro non ancora confermato dal gestionale, su questo computer.
 *
 * Il 14/12/2026 un preventivo è tornato da dieci lavorazioni a cinque: la copia locale e quella del gestionale
 * passano dalla stessa validazione, quindi un solo campo non valido le ferma insieme e il lavoro resta solo
 * dentro la pagina. Questa si scrive com'è, senza validarla, e sopravvive a un ricaricamento.
 *
 * Ogni apertura dell'editor scrive la SUA copia: una modifica nuova non copre mai il lavoro interrotto
 * che deve ancora essere ripreso o scartato.
 */
export type CopiaEmergenza = { id: string; alle: string; bozza: string; /** La revisione del gestionale da cui partiva. */ revisione: number | null };

export const chiaveEmergenzaComputo = (storageKey: string) => `${storageKey}:nonsalvato`;

export function leggiCopieEmergenza(storageKey: string): CopiaEmergenza[] {
  try {
    const lette: unknown = JSON.parse(localStorage.getItem(chiaveEmergenzaComputo(storageKey)) ?? "[]");
    return Array.isArray(lette) ? lette.filter((c): c is CopiaEmergenza => !!c && typeof c.id === "string" && typeof c.bozza === "string"
      && typeof c.alle === "string" && !Number.isNaN(Date.parse(c.alle))) : [];
  } catch { return []; }
}

function scrivi(storageKey: string, copie: CopiaEmergenza[]) {
  if (copie.length) localStorage.setItem(chiaveEmergenzaComputo(storageKey), JSON.stringify(copie));
  else localStorage.removeItem(chiaveEmergenzaComputo(storageKey));
}

/** Spazio esaurito o memoria bloccata: restano l'avviso rosso e «Scarica una copia». */
export function salvaCopiaEmergenza(storageKey: string, copia: CopiaEmergenza) {
  try { scrivi(storageKey, [...leggiCopieEmergenza(storageKey).filter(c => c.id !== copia.id), copia]); } catch { /* vedi sopra */ }
}

export function togliCopiaEmergenza(storageKey: string, id: string) {
  try {
    const copie = leggiCopieEmergenza(storageKey);
    if (copie.some(c => c.id === id)) scrivi(storageKey, copie.filter(c => c.id !== id));
  } catch { /* niente da ripulire */ }
}
