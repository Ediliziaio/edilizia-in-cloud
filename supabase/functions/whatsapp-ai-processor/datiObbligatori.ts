/**
 * Quando il bot DEVE leggere i dati prima di rispondere (07/12/2026).
 *
 * Prova su Demo Azienda 2: «Preparami un piano per finire ORD-2026-001» →
 * «il piano è già stato applicato», due volte, senza chiamare nessuno
 * strumento: il modello si fidava della chat (dove lui stesso aveva scritto
 * «fatto») più della regola scritta nel prompt. Per questi messaggi il primo
 * giro chiede al modello almeno uno strumento (tool_choice «required»).
 * Funzione pura.
 */
// Un codice commessa: lettere, poi da uno a tre pezzi separati da «-», con almeno una cifra
// (ORD-2026-001, DEMO-2025-014, ORD-DEM-SR05, SIM-PR-01, LAV-2026-001).
const CODICE = /\b(?=[a-z0-9-]*\d)[a-z]{2,6}(?:-[a-z0-9]{1,6}){1,3}\b/i;
const COMMESSA = new RegExp(`\\b(?:cantier[ei]|commess[ae]|lavori|fas[ei]|sottofas[ei]|cronoprogramma|piano)\\b|${CODICE.source}`, "i");
const DOMANDA_SUI_DATI = /\b(?:piano|pianific\w*|finir\w*|stato|a che punto|come (?:va|vanno|siamo)|ritard\w*|fas[ei]|chi (?:c['’]?[eè]|lavora|ci lavora)|quando|scadenz\w*|margin\w*|avanzament\w*|date?|assegnat\w*)\b/i;
// «salva», «salvalo», «conferma» (07/12/2026): «Sì, mettile a 1 e salva» dopo l'anteprima del computo è
// stato risposto a parole, con una voce in più inventata, invece di rifare l'anteprima e salvare.
const AZIONE = /\b(?:procedi|procediamo|applica(?:lo|la|li)?|esegui|confermo il piano|vai pure|salva(?:lo|la|li|mi)?|conferma(?:lo|la)?)\b/i;
// Richiesta di fare qualcosa (07/12/2026): «Crea un'attività per Giulia» ripetuto
// dopo un primo tentativo è stato risposto a memoria dalla chat, senza strumenti,
// con uffici inventati. Chi chiede un'azione deve passare da uno strumento.
const RICHIESTA_AZIONE = /^(?:(?:ok|ciao|per favore|allora)[\s,.!]+)*(?:crea|creami|fammi|assegna|registra|segna|apri|aggiungi|manda|mandami|invia|inviami|prepara|preparami|sposta|metti|programma|ricordami)\b/i;

export function serveLeggereIDati(testo: string | null | undefined): boolean {
  const t = String(testo ?? "").trim();
  if (!t) return false;
  // «ok procedi», «applicalo»: c'è da fare qualcosa, quindi serve uno strumento.
  if (AZIONE.test(t) || RICHIESTA_AZIONE.test(t)) return true;
  return COMMESSA.test(t) && DOMANDA_SUI_DATI.test(t);
}
