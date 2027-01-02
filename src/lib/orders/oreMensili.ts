// Eccezioni espresse in milionesimi di ora, come le quote di fase.
// Il calendario resta l'unica fonte dei giorni ammissibili.
export type Eccezioni = Record<string, Record<string, number>>;
export function oreData(base: number, eccezioni: Eccezioni | undefined, id: string, data: string) {
  const valore = eccezioni?.[id]?.[data];
  return valore != null && Number.isInteger(valore) && valore >= 0 && valore <= 24e6 ? valore : base;
}
export function giorniPersona(giorni: string[], base: number, eccezioni: Eccezioni | undefined, id: string) {
  return giorni.reduce((s, g) => s + oreData(base, eccezioni, id, g), 0);
}
export function distribuisciOre(giorni: string[], base: number, totale: number) {
  if (!Number.isSafeInteger(totale) || totale < 0 || !base || totale > giorni.length * base) return null;
  return Object.fromEntries(giorni.map((g, i) => [g, Math.max(0, Math.min(base, totale - i * base))]));
}
export function eccezioniAttive(giorni: string[], persone: string[], base: number, valori: Eccezioni) {
  const result: Eccezioni = {};
  for (const id of persone) {
    if (!valori[id]) continue;
    const date = giorni.filter(g => oreData(base, valori, id, g) !== base);
    if (date.length) result[id] = Object.fromEntries(date.map(g => [g, valori[id][g]]));
  }
  return Object.keys(result).length ? result : undefined;
}
