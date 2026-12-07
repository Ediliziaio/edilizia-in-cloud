/**
 * Quale parte della chat dare al modello (07/12/2026).
 *
 * Prova su Demo Azienda 2: dopo «Crea un'attività per Giulia» (rimasta in
 * sospeso) il titolare ha chiesto il piano di ORD-2026-015; il modello ha
 * risposto col piano E con un paragrafo su Giulia, poi a «ok procedi» ha
 * cercato di creare l'attività. La regola scritta nel prompt («rispondi solo
 * all'ultimo messaggio») non bastava: il modello vede la chat e la riprende.
 * Qui la chat si taglia prima di arrivare al modello:
 *  1. una richiesta nuova e completa («Preparami il piano di ORD-2026-015»,
 *     «Crea un'attività per…», «Quanto devo incassare?») non porta la chat;
 *  2. negli altri casi la chat parte dall'ultimo esito chiuso (✅ fatto,
 *     annullato, lascio stare): quello che c'era prima è già finito.
 * Le risposte brevi («Acquisti», «il 2», «sì») e i seguiti («e quella di via
 * Verdi?», «anche per lui») tengono la chat. Funzione pura.
 */

type Messaggio = { role: string; content: unknown };

const CODICE = /\b(?=[a-z0-9-]*\d)[a-z]{2,6}(?:-[a-z0-9]{1,6}){1,3}\b/i;
const AVVIO_RICHIESTA = /^(?:(?:ok|ciao|buongiorno|per favore|allora)[\s,.!]+)*(?:crea|creami|fammi|fai|assegna|registra|segna|apri|aggiungi|manda|mandami|invia|inviami|prepara|preparami|sposta|metti|programma|ricordami|dammi|mostrami|elenca|calcola|come (?:va|vanno|sono|siamo)|quanto|quanti|quante|quali|chi (?:mi|deve|lavora|c['’]?[eè])|cosa (?:scade|devo|c['’]?[eè])|a che punto)\b/i;
// Rimandi a qualcosa detto prima: la chat serve.
const RIMANDO = /^(?:e|ed|anche|invece|poi|allora e|ma)\b|\b(?:quell[aoie]|quest[aoie] qui|lo stesso|la stessa|stess[ao]|di prima|sopra|precedente|anche per|per lui|per lei|per loro|l['’]altr[ao]|ancora|di nuovo|rifallo|riprova)\b/i;

export function richiestaAutonoma(testo: string | null | undefined): boolean {
  const t = String(testo ?? "").trim();
  if (t.length < 15 || RIMANDO.test(t)) return false;
  return AVVIO_RICHIESTA.test(t) || (CODICE.test(t) && t.length >= 20);
}

// Esiti con cui il bot chiude una richiesta (testi fissi del gestionale).
const ESITO_CHIUSO = /^(?:✅|💶|❌|Ok, lascio stare\.?$|Conferma annullata\.?$|Rapportino annullato\.?$|Attività inviata\b|Questa richiesta (?:non è più in attesa|è già stata gestita))/u;

export function cronologiaUtile<T extends Messaggio>(cronologia: T[], testo: string | null | undefined): T[] {
  if (richiestaAutonoma(testo)) return [];
  for (let i = cronologia.length - 1; i >= 0; i--) {
    const m = cronologia[i];
    if (m.role === "assistant" && typeof m.content === "string" && ESITO_CHIUSO.test(m.content.trim())) {
      return cronologia.slice(i);
    }
  }
  return cronologia;
}
