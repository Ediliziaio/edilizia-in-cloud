import { useCallback, useState } from "react";

/**
 * I parametri dell'indirizzo come saranno, da subito dopo la scrittura. React Router aggiorna l'indirizzo in transizione:
 * un campo legato a lui tornava per un attimo al valore di prima e le lettere battute in fretta si perdevano
 * («Conti» → «Coti»). Appena l'indirizzo cambia davvero, comanda di nuovo lui (tasto indietro compreso).
 */
export function useParametriSubito(daIndirizzo: URLSearchParams) {
  // `da` è l'oggetto letto al momento della scrittura: l'indirizzo che cambia ne porta uno nuovo, e l'attesa decade.
  const [inAttesa, setInAttesa] = useState<{ da: URLSearchParams; params: URLSearchParams } | null>(null);
  const letti = inAttesa?.da === daIndirizzo ? inAttesa.params : daIndirizzo;
  const segna = useCallback((params: URLSearchParams) => setInAttesa({ da: daIndirizzo, params }), [daIndirizzo]);
  return [letti, segna] as const;
}
