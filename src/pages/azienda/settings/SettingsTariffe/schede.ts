/**
 * Le schede di «Manodopera e servizi»: la manodopera e la manutenzione.
 *
 * La manutenzione è una griglia sola (impianti nelle righe, interventi nelle colonne, il prezzo nell'incrocio). Fino al
 * 19/12/2026 erano tre schede, «Impianti», «Interventi», «Prezzi di manutenzione», e non si capiva che fossero la stessa
 * cosa. La pagina e l'indirizzo sono gli stessi di sempre: `…/tariffe`, con `?tab=` per la scheda.
 */

export type SchedaListino = "manodopera" | "manutenzione";
/** Le tre parti della manutenzione: restano come formati di file per Importa / Esporta CSV. */
export type SchedaManutenzione = "impianti" | "interventi" | "prezzi";

/**
 * `?tab=` → scheda aperta.
 * - niente, o `manodopera`: la manodopera;
 * - `manutenzione`, e gli indirizzi delle tre schede di prima (`impianti`, `interventi`, `prezzi`): la manutenzione;
 * Un valore che non conosciamo apre la manodopera, come prima.
 */
export function schedaDaParametro(tab: string | null | undefined): SchedaListino {
  switch (tab) {
    case "manutenzione":
    case "impianti":
    case "interventi":
    case "prezzi":
      return "manutenzione";
    default:
      return "manodopera";
  }
}

/** Il valore di `?tab=` per una scheda: nessuno per la manodopera, che è la pagina di partenza. */
export function parametroDaScheda(scheda: SchedaListino): string | null {
  return scheda === "manodopera" ? null : scheda;
}
