// src/hooks/useFinestraPigra.ts
import { useCallback, useState } from "react";

/**
 * Una finestra chiusa non deve leggere niente dal server (24/12/2026). Si monta la prima volta che serve e poi resta
 * montata, così chiusura e riapertura restano quelle di sempre.
 *
 * `serve`: la finestra è aperta, o sta per aprirsi. `prepara` la monta ancora chiusa: va messo sul pulsante che la apre
 * (`onPointerEnter` e `onFocus`), così le letture partono quando il puntatore ci arriva sopra e al clic i dati ci sono.
 */
export function useFinestraPigra(serve: boolean) {
  const [montata, setMontata] = useState(serve);
  if (serve && !montata) setMontata(true);
  const prepara = useCallback(() => setMontata(true), []);
  return { montata: montata || serve, prepara };
}
