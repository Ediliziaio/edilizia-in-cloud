/** Prima quello che si guarda sempre: quando, cosa, a chi, su che conto, quanto. Poi protocolli e controlli. */
export const ordineUscite = [4,0,1,2,3,17,9,6,5,8,12,7,10,18,19,11,22,20,15,21,23,13,14,16];
/** Le colonne che entrano tutte nella finestra senza scorrere di lato; le altre si accendono da «Colonne». */
export const colonneEssenziali = [4,0,1,2,3,17,9,6];

export function leggiColonneUscite(chiave: string) {
  try {
    const {ordine, nascoste} = JSON.parse(localStorage.getItem(chiave) || "{}");
    if (Array.isArray(ordine) && Array.isArray(nascoste) && ordine.length === ordineUscite.length
      && ordineUscite.every(i => ordine.includes(i)) && !nascoste.includes(0)
      && nascoste.every(i => ordineUscite.includes(i))) {
      return {ordine: ordine as number[], nascoste: nascoste as number[]};
    }
  } catch { /* archivio del browser non disponibile */ }
  return {ordine: ordineUscite, nascoste: ordineUscite.filter(i => !colonneEssenziali.includes(i))};
}
