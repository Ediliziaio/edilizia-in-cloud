/** Un pezzo di testo di una pagina, come lo restituisce pdf.js. `aCapo`: dopo c'è una riga nuova. */
export interface PezzoTesto { testo: string; aCapo?: boolean }
/** Da dove a dove: indice del pezzo e posizione dentro il pezzo (`fino` è esclusa). */
export interface Trovato { da: { pezzo: number; pos: number }; fino: { pezzo: number; pos: number } }

/** Senza maiuscole né accenti, un carattere per carattere: le posizioni restano quelle dell'originale. */
const piatto = (testo: string) => Array.from({ length: testo.length }, (_, i) => {
  const c = testo[i];
  if (/\s/.test(c)) return " ";
  return (c.normalize("NFD")[0] ?? c).toLowerCase()[0] ?? c;
}).join("");

/** Cerca una frase nel testo di una pagina, anche quando il PDF la spezza in più pezzi o la manda a capo. */
export function cercaNelTesto(pezzi: PezzoTesto[], frase: string): Trovato[] {
  const cercata = piatto(frase.trim()).replace(/ +/g, " ");
  if (!cercata) return [];
  let tutto = "";
  const dove: { pezzo: number; pos: number }[] = [];
  const aggiungi = (c: string, pezzo: number, pos: number) => {
    // Gli spazi di fila contano come uno: nei PDF fanno da colonna.
    if (c === " " && tutto.endsWith(" ")) return;
    tutto += c;
    dove.push({ pezzo, pos });
  };
  pezzi.forEach(({ testo, aCapo }, pezzo) => {
    const p = piatto(testo);
    for (let i = 0; i < p.length; i++) aggiungi(p[i], pezzo, i);
    if (aCapo) aggiungi(" ", pezzo, testo.length);
  });
  const trovati: Trovato[] = [];
  for (let i = tutto.indexOf(cercata); i >= 0; i = tutto.indexOf(cercata, i + cercata.length)) {
    const ultimo = dove[i + cercata.length - 1];
    trovati.push({ da: dove[i], fino: { pezzo: ultimo.pezzo, pos: Math.min(ultimo.pos + 1, pezzi[ultimo.pezzo].testo.length) } });
  }
  return trovati;
}
