/**
 * Al massimo tre conteggi insieme: contare 21 elenchi in un colpo solo, ognuno
 * coi permessi riga per riga, sarebbe un carico inutile per il database.
 */
const INSIEME = 3;
let attivi = 0;
const attesa: Array<() => void> = [];

export async function inFila<T>(lavoro: () => Promise<T>): Promise<T> {
  if (attivi >= INSIEME) await new Promise<void>((via) => attesa.push(via));
  else attivi += 1;
  try {
    return await lavoro();
  } finally {
    // Il posto passa al prossimo in attesa; si libera solo se non c'è nessuno.
    const prossimo = attesa.shift();
    if (prossimo) prossimo();
    else attivi -= 1;
  }
}
