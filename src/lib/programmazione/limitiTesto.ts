/** Quanto testo tiene il database per un intervento: `programmazione_salva` taglia il resto senza dirlo (24/12/2026). */
export const MAX_NOTA = 1000;
export const MAX_TITOLO = 300;

/** I caratteri come li conta il database: senza gli spazi ai due capi, e un'emoji vale uno. */
export const lunghezzaSalvata = (testo: string) => [...testo.replace(/^ +/, "").replace(/ +$/, "")].length;
