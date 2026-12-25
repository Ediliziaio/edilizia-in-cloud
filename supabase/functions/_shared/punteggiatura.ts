/**
 * Il punto in fondo a una frase che finisce con un dato scritto da qualcuno (10/11/2026).
 *
 * Nel contratto di subappalto di Impresa Vulcano usciva «Titolare per l'Affidataria: Impresa Vulcano s.r.l..»: la
 * ragione sociale finisce già col punto, e il testo ne aggiungeva un altro. Qui la regola in un posto solo: il punto
 * si aggiunge solo se il testo non finisce già con un segno che chiude la frase.
 *
 * Modulo puro: lo importano frontend, edge e bundle.
 */

/** Il testo con un punto in fondo, se non finisce già con «.», «!», «?» o «…». Vuoto resta vuoto. */
export function conPunto(testo: string | null | undefined): string {
  const t = String(testo ?? "").replace(/\s+$/, "");
  if (!t) return "";
  return /[.!?…]$/.test(t) ? t : `${t}.`;
}

/**
 * Un valore messo davanti a un testo che comincia col punto: se il valore finisce già col punto, uno solo.
 * Per le sostituzioni dei segnaposto («{{azienda.ragione_sociale}}.» con «… s.r.l.»).
 */
export function senzaPuntoDoppio(valore: string, seguito: string): string {
  return seguito.startsWith(".") && /\.$/.test(valore) && !/\.\.$/.test(valore) ? valore.slice(0, -1) : valore;
}

/**
 * Marcatore interno per un segnaposto senza valore. Non compare mai nel testo finale: lo toglie
 * `senzaFrammentoVuoto`, che con esso porta via anche il pezzo di frase rimasto appeso.
 */
export const SEGNAPOSTO_VUOTO = "\u0000";

/**
 * Il testo senza i frammenti appesi a un segnaposto che non ha valore (30/11/2026).
 *
 * L'Art. 1 delle condizioni contrattuali diceva, per il cliente senza indirizzo: «…per Lorenzo Bassi
 * (di seguito «il Committente»), presso .» — un buco nel documento che il cliente firma, e il
 * preventivo firmato è il contratto. Qui la preposizione rimasta sola se ne va con il segnaposto, e
 * la frase si chiude dove ha senso: 117 preventivi su 1.105 non hanno né cantiere né indirizzo.
 */
export function senzaFrammentoVuoto(testo: string): string {
  if (!testo.includes(SEGNAPOSTO_VUOTO)) return testo;
  return testo
    // «, presso ␀.» → «.» · «in ␀,» → «,»
    .replace(/(?:[ \t]*[,;])?[ \t]+(?:presso|in|a|ad|da|di|per|con|entro)[ \t]+\u0000/gi, "")
    // Un segnaposto vuoto fra due spazi lascia un solo spazio, e non si incolla alla punteggiatura.
    .replace(/[ \t]+\u0000(?=[ \t])/g, "")
    .replace(/\u0000[ \t]*(?=[.,;:)»])/g, "")
    .replace(/\u0000/g, "");
}
