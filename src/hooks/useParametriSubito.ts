import { useCallback, useEffect, useState } from "react";

/**
 * I parametri dell'indirizzo come saranno, da subito dopo la scrittura. React Router aggiorna l'indirizzo in transizione:
 * un campo legato a lui tornava per un attimo al valore di prima e le lettere battute in fretta si perdevano
 * («Conti» → «Coti»). Appena l'indirizzo cambia davvero, comanda di nuovo lui (tasto indietro compreso).
 */
export function useParametriSubito(daIndirizzo: URLSearchParams) {
  const [inAttesa, setInAttesa] = useState<{ base: string; params: URLSearchParams } | null>(null);
  useEffect(() => setInAttesa(null), [daIndirizzo]);
  const base = daIndirizzo.toString();
  const letti = inAttesa?.base === base ? inAttesa.params : daIndirizzo;
  const segna = useCallback((params: URLSearchParams) => setInAttesa({ base, params }), [base]);
  return [letti, segna] as const;
}
