/**
 * Nei prezzari le varianti di una lavorazione hanno la stessa premessa, lunga, e in fondo la
 * parte che le distingue («… — Spessore lastra 22 cm»). Tagliata a poche righe, ogni variante
 * sembra uguale alle altre: qui si separa la coda, da mostrare per prima.
 */
export function descrizioneVoce(testo: string): { variante: string | null; premessa: string } {
  const pulito = testo.replace(/_x000D_/g, " ").replace(/\s+/g, " ").trim();
  const taglio = Math.max(pulito.lastIndexOf(" — "), pulito.lastIndexOf(" · "));
  if (taglio < 0) return { variante: null, premessa: pulito };
  const variante = pulito.slice(taglio + 3).trim();
  const premessa = pulito.slice(0, taglio).trim();
  // Inizio breve e coda lunga: è «categoria — descrizione vera», non una variante.
  const categoria = premessa.length < 100 && variante.length > 200;
  return variante.length < 2 || categoria ? { variante: null, premessa: pulito } : { variante, premessa };
}
