export const ordineUscite = [0,15,7,17,4,12,1,2,5,8,9,18,19,6,20,10,11,21,22,3,23,13,14,16];

export function leggiColonneUscite(chiave: string) {
  try {
    const {ordine, nascoste} = JSON.parse(localStorage.getItem(chiave) || "{}");
    if (Array.isArray(ordine) && Array.isArray(nascoste) && ordine.length === ordineUscite.length
      && ordineUscite.every(i => ordine.includes(i)) && !nascoste.includes(0)
      && nascoste.every(i => ordineUscite.includes(i))) {
      return {ordine: ordine as number[], nascoste: nascoste as number[]};
    }
  } catch { /* archivio del browser non disponibile */ }
  return {ordine: ordineUscite, nascoste: [13,14,16]};
}
