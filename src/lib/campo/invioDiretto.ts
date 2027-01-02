/**
 * Le voci della coda che la schermata sta già spedendo da sé: sono sul telefono per non perderle se l'app si
 * chiude a metà, ma finché la schermata aspetta la risposta non contano come «in coda».
 */
const inVolo = new Set<string>();

export const segnaInvioDiretto = (ids: readonly string[]) => ids.forEach(id => inVolo.add(id));
export const finisceInvioDiretto = (ids: readonly string[]) => ids.forEach(id => inVolo.delete(id));
export const inInvioDiretto = (id: string) => inVolo.has(id);
