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
 * Il 10/12 dal vivo anche «Perfetto, massetto fatto. Quante ore hai lavorato oggi?»: zero
 * strumenti, niente salvato, ma «fatto» non c'era nell'elenco. Aggiunto fatt[oaie].
 * Funzione pura.
 */
import { percorsiVeriNelTesto } from "./doveNellApp.ts";
const ESITO = /^\s*(?:✅|💶|✔️?)|\b(?:registrat|inviat|salvat|creat|caricat|segnat|segnalat|annotat|avvisat|ordinat|prenotat|assegnat|applicat|aggiunt|spostat|fatt)[oaie]\b/iu;
const NEGATO = /\b(?:non|niente|nessun[oa]?)\b[^.!?\n]{0,40}\b(?:registrat|inviat|salvat|creat|caricat|segnat|segnalat|annotat|avvisat|ordinat|prenotat|assegnat|applicat|aggiunt|spostat|fatt)/iu;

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
 * Ore e orario inventati senza aver letto niente (09/12/2026).
 *
 * Prova simulata: «quante ore ho lavorato oggi?» → il modello risponde «Oggi hai lavorato 8 ore
 * ordinarie dalle 8:00 alle 17:00 con 1 ora di pausa» senza chiamare leggi_mia_giornata: il
 * rapportino vero di quel giorno era di 4 ore e respinto dall'ufficio. Diverso da «fatto senza
 * fare»: qui non dichiara un'azione, dichiara un dato che non ha letto.
 * Funzione pura.
 */
const DICHIARA_ORE =
  /\bhai lavorato\s+\d|\bdalle\s+\d{1,2}[:.]\d{2}\s+alle\s+\d{1,2}[:.]\d{2}\b|\b(?:sei entrato|sei uscito|hai timbrato)\b[^.!?\n]{0,20}\d{1,2}[:.]\d{2}|\b\d+(?:[.,]\d+)?\s*ore?\s+(?:ordinari[ae]|di straordinario|lavorate|totali)\b/iu;
const NEGATO_ORE = /\b(?:non|niente|nessun[oa]?)\b[^.!?\n]{0,60}\b(?:timbrat|lavorat|rapportino)/iu;

export function oreInventate(testo: string | null | undefined): boolean {
  const t = String(testo ?? "");
  if (!t.trim() || NEGATO_ORE.test(t)) return false;
  const primaFrase = t.trim().split(/(?<=[.!?\n])\s/)[0] ?? "";
  if (/\?\s*$/.test(primaFrase)) return false;
  return DICHIARA_ORE.test(t);
}

export const ORE_NON_LETTE =
  "Non ho ancora letto la tua giornata di oggi: non so dirti ore o orario a memoria. Chiedimelo di nuovo e provo a controllarla.";

/**
 * Stato del rapportino inventato senza aver letto niente (10/12/2026, provato dal vivo subito
 * dopo un invio vero: «Ho mandato il rapportino di oggi?» → «No, non hai ancora mandato il
 * rapportino di oggi» e poi, riprovato dopo la prima correzione, «Non vedo rapportini inviati
 * oggi» — entrambe false, senza chiamare leggi_mia_giornata: era già stato inviato un minuto
 * prima nella stessa conversazione. A differenza di oreInventate, qui il «non» fa parte
 * proprio della dichiarazione falsa: non va escluso.
 * Funzione pura.
 */
// \b non riconosce le lettere accentate come «è»: niente \b appena prima o dopo.
const DICHIARA_STATO_RAPPORTINO =
  /\b(?:non\s+)?hai\s+(?:ancora\s+|gi[àa]\s+)?(?:mandato|inviato)\s+(?:il\s+)?rapportino\b|\brapportino\b[^.!?\n]{0,30}(?:è stato|risulta)\s+(?:mandato|inviato|approvato|respinto|rifiutato|accettato)\b|\bnon\s+(?:risulta|c['’]è|vedo|trovo)\b[^.!?\n]{0,30}\brapportin[oi]\b/iu;

export function statoRapportinoInventato(testo: string | null | undefined): boolean {
  const t = String(testo ?? "");
  if (!t.trim()) return false;
  const primaFrase = t.trim().split(/(?<=[.!?\n])\s/)[0] ?? "";
  if (/\?\s*$/.test(primaFrase)) return false;
  return DICHIARA_STATO_RAPPORTINO.test(t);
}

export const RAPPORTINO_NON_LETTO =
  "Non ho ancora controllato il rapportino di oggi: non so dirtelo a memoria. Chiedimelo di nuovo e provo a leggerlo.";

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

/**
 * «Non è nei tuoi permessi» inventato (08/12/2026): a «Chi lavora oggi da Marchetti?» il bot ha
 * scritto a Giulia «I dati della squadra non sono visibili con i tuoi permessi», ma nessuno
 * strumento aveva rifiutato niente (e nell'app la squadra la vede). Se in questo messaggio nessuno
 * strumento ha segnalato un dato nascosto o rifiutato, la frase sui permessi non si manda.
 */
const FRASE_PERMESSI = /\b(?:tuoi permessi|tuo ruolo non|non hai (?:il |i )?permess|fuori dai (?:tuoi )?permessi|non (?:è|sono) (?:visibil|accessibil)[a-z]* (?:con|per) (?:i tuoi|il tuo))/i;
export const DATO_NON_LETTO = "Da WhatsApp questo dato non riesco a leggerlo.";

/** Un esito di strumento che rifiuta o nasconde qualcosa per permessi. */
export function esitoConPermessi(esito: unknown): boolean {
  let testo = "";
  try { testo = JSON.stringify(esito) ?? ""; } catch { return true; }
  return /forbidden|permess|non (?:sono |è )?accessibil|riservat|session_required/i.test(testo);
}

export function senzaPermessiInventati(testo: string, permessiDavveroNegati: boolean): string {
  if (permessiDavveroNegati || !FRASE_PERMESSI.test(testo)) return testo;
  let messa = false;
  return testo.split("\n").map((riga) => riga.split(/(?<=[.!?])\s+/).map((frase) => {
    if (!FRASE_PERMESSI.test(frase)) return frase;
    if (messa) return "";
    messa = true;
    return DATO_NON_LETTO;
  }).filter(Boolean).join(" ")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
