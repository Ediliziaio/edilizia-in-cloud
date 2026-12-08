/**
 * «Fatto» senza aver fatto niente (07/12/2026).
 *
 * Prova simulata: vocale in rumeno dell'operaio («7 ore in via Manzoni…») →
 * DeepSeek risponde in 12 token «✅ Rapportino registrato per Via Manzoni.»
 * senza chiamare nessuno strumento: nel gestionale non c'era niente, e
 * l'operaio crede di aver mandato il rapportino. Se la risposta dichiara un
 * esito ma in questo turno nessuno strumento è riuscito, non si manda.
 * Il 07/12 sera anche «Perfetto, segnalato il problema del flessibile» senza strumenti: aggiunti
 * segnalato, annotato, avvisato, ordinato, prenotato.
 * Funzione pura.
 */
import { percorsiVeriNelTesto } from "./doveNellApp.ts";
const ESITO = /^\s*(?:✅|💶|✔️?)|\b(?:registrat|inviat|salvat|creat|caricat|segnat|segnalat|annotat|avvisat|ordinat|prenotat|assegnat|applicat|aggiunt|spostat)[oaie]\b/iu;
const NEGATO = /\b(?:non|niente|nessun[oa]?)\b[^.!?\n]{0,40}\b(?:registrat|inviat|salvat|creat|caricat|segnat|segnalat|annotat|avvisat|ordinat|prenotat|assegnat|applicat|aggiunt|spostat)/iu;

export function dichiaraFatto(testo: string | null | undefined): boolean {
  const t = String(testo ?? "");
  if (!t.trim() || NEGATO.test(t)) return false;
  // Una domanda («Lo registro?») non è un esito.
  const primaFrase = t.trim().split(/(?<=[.!?\n])\s/)[0] ?? "";
  if (/\?\s*$/.test(primaFrase) && !/^\s*(?:✅|💶)/u.test(t)) return false;
  return ESITO.test(t);
}

export const ESITO_NON_ESEGUITO =
  "Non ho registrato niente. Riscrivimi cosa devo segnare (per esempio «7 ore in via Manzoni») e te lo preparo da confermare.";

/**
 * Il riepilogo da confermare scritto a mano dal modello (07/12/2026, correzione «3 secchi, non
 * setti»): a video sembrava aggiornato, ma la conferma congelata nel sistema restava la vecchia o
 * non c'era più. Un riepilogo con «Rispondi SÌ» esiste solo se l'ha costruito chiedi_conferma.
 */
const CONFERMA_FINTA = /Rispondi\s+\*?S[IÌ]\*?\s+per|Confermi l[’']invio\s*\?|^\s*Inviare il rapportino all[’']ufficio\s*$/imu;

export function confermaScrittaAMano(testo: string | null | undefined): boolean {
  return CONFERMA_FINTA.test(String(testo ?? ""));
}

export const CONFERMA_NON_PREPARATA =
  "Non ho aggiornato il riepilogo. Riscrivimi tutto il rapportino con la correzione (per esempio «ieri 6 ore, stuccatura, 3 secchi di pittura») e te lo preparo da confermare.";

/**
 * Percorsi di menu inventati (08/12/2026): «verifica in *Economia → Incassi*». Il modello non sa com'è
 * fatta l'app e la regola nel prompt non basta: un percorso con le frecce diventa «nell'app».
 */
// Ogni voce comincia con la maiuscola (Economia → Incassi): «posa → stuccatura» è un passaggio, non un menu.
const PERCORSO_MENU = /(?:\b(?:in|dalla|nella|alla|sulla|da|su)\s+(?:sezione\s+|pagina\s+|voce\s+|menu\s+)?)?\*?[«"]?[A-ZÀ-Ý][\wÀ-ÿ'’]*(?:\s+[\wÀ-ÿ'’]+){0,2}?(?:\s*(?:→|->|›|>)\s*[A-ZÀ-Ý][\wÀ-ÿ'’]*(?:\s+[\wÀ-ÿ'’]+){0,2}?){1,3}[»"]?\*?(?=[\s.,;:!?)]|$)/gu;

// In grassetto il percorso va da un asterisco all'altro, nomi lunghi compresi («*Commesse → Cartongesso Marchetti*»).
const PERCORSO_IN_GRASSETTO = /(?:\b(?:in|dalla|nella|alla|sulla|da|su)\s+(?:sezione\s+|pagina\s+|voce\s+|menu\s+)?)?\*[A-ZÀ-Ý][^*\n:\d€%]{0,60}(?:→|->|›|\s>\s)\s*[A-ZÀ-Ý][^*\n:\d€%]{0,80}\*/gu;

export function senzaPercorsiMenu(testo: string): string {
  if (!/→|->|›|\s>\s/.test(testo)) return testo;
  // I percorsi veri del menu (doveNellApp.ts) restano: si mettono da parte e si rimettono alla fine.
  const veri = percorsiVeriNelTesto(testo);
  let t = testo;
  veri.forEach((p, i) => { t = t.split(p).join(`\u0000${i}\u0000`); });
  return pulisciPercorsiInventati(t).replace(/\u0000(\d+)\u0000/g, (_m, i: string) => veri[Number(i)]);
}

function pulisciPercorsiInventati(testo: string): string {
  if (!/→|->|›|\s>\s/.test(testo)) return testo;
  return testo.replace(PERCORSO_IN_GRASSETTO, "nell'app").replace(PERCORSO_MENU, "nell'app").replace(/nell'app nell'app/g, "nell'app")
    // «Nell'app vai in *Commesse → …*» diventava «Nell'app vai nell'app» (08/12/2026, prova dal vivo).
    .replace(/\b(?:nell'app,?\s+)?(?:vai|entra|apri|clicca|cerca|naviga)\s+nell'app/giu, (m) => (/^[A-ZÀ-Ý]/.test(m) ? "Apri l'app" : "apri l'app"));
}
