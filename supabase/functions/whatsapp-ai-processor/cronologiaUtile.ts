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

// Messaggi che aprono da sé un argomento (07/12/2026: «Rapportino di oggi in via
// Manzoni: …» portava con sé la domanda sugli incassi di prima).
const ARGOMENTO = /^(?:(?:ok|ciao|buongiorno|allora)[\s,.!]+)*(?:rapportino|preventivo|computo|spesa|scontrino|bolla|ddt|attivit[aà]|segnalazione|guasto|ordine|fattura|oggi (?:in|a|al|nel|sul|da)|ieri (?:in|a|al|nel|sul|da))\b/i;

export function richiestaAutonoma(testo: string | null | undefined, botHaChiesto = false): boolean {
  const t = String(testo ?? "").trim();
  if (t.length < 15 || RIMANDO.test(t)) return false;
  // Il bot ha appena fatto una domanda («Quale cantiere?»): la risposta può essere lunga
  // o avere un codice, e la chat serve. Solo una richiesta esplicita apre un argomento.
  if (botHaChiesto) return AVVIO_RICHIESTA.test(t) || ARGOMENTO.test(t);
  // Un messaggio lungo, senza rimandi a quanto detto prima, sta in piedi da solo.
  return AVVIO_RICHIESTA.test(t) || ARGOMENTO.test(t) || (CODICE.test(t) && t.length >= 20) || t.length >= 60;
}

function ultimaDomandaDelBot(cronologia: Messaggio[]): boolean {
  const ultimo = cronologia[cronologia.length - 1];
  if (!ultimo || ultimo.role !== "assistant" || typeof ultimo.content !== "string") return false;
  const coda = ultimo.content.trim().slice(-400);
  // Una domanda non sempre finisce col «?» (07/12/2026: «…lo salto o aggiungo uno standard? Confermami
  // e salvo il computo come bozza.»): conta anche un «?» nella parte finale o una richiesta esplicita.
  return /\?|Rispondi con il numero|Rispondi \*S[ÌI]\*/iu.test(coda) ||
    /\b(?:confermami|conferma|dimmi|scrivimi|scrivi|indicami|indica|fammi sapere|mandami)\b[^.!\n]*[.!]?\s*$/i.test(coda);
}

// Esiti con cui il bot chiude una richiesta (testi fissi del gestionale).
const ESITO_CHIUSO = /^(?:✅|💶|❌|Ok, lascio stare\.?$|Conferma annullata\.?$|Rapportino annullato\.?$|Attività inviata\b|Questa richiesta (?:non è più in attesa|è già stata gestita)|Bozza [A-Z0-9-]+ salvata|Bolla n\. .+ collegata|Ticket aperto)/u;

function eEsito(m: Messaggio | undefined): boolean {
  return !!m && m.role === "assistant" && typeof m.content === "string" && ESITO_CHIUSO.test(m.content.trim());
}

/** Il testo è una delle opzioni dell'ultima domanda del bot (pulsante premuto o riscritto). */
function sceltaTraLeOpzioni(cronologia: Messaggio[], testo: string | null | undefined): boolean {
  const ultimo = cronologia[cronologia.length - 1];
  const t = String(testo ?? "").trim().toLowerCase();
  if (!ultimo || ultimo.role !== "assistant" || typeof ultimo.content !== "string" || t.length < 2) return false;
  return ultimo.content.split("\n").some((riga) => riga.replace(/^\s*(?:\*?\d+\.\*?|[-•])\s*/, "").trim().toLowerCase() === t);
}

export function cronologiaUtile<T extends Messaggio>(cronologia: T[], testo: string | null | undefined): T[] {
  // «Registra solo Davide» premuto fra le opzioni del bot (07/12/2026) sembrava una richiesta nuova
  // e la chat del rapportino spariva: una scelta tra le opzioni appena date tiene la chat.
  if (sceltaTraLeOpzioni(cronologia, testo)) {
    for (let i = cronologia.length - 1; i >= 0; i--) {
      if (eEsito(cronologia[i])) return cronologia.slice(i);
    }
    return cronologia;
  }
  // Richiesta nuova: niente chat, tranne l'ultimo esito appena dato («Bozza OFF-2026-022
  // salvata» → «Mandami il PDF del preventivo» sa di quale si parla).
  if (richiestaAutonoma(testo, ultimaDomandaDelBot(cronologia))) {
    const ultimo = cronologia[cronologia.length - 1];
    return eEsito(ultimo) ? [ultimo] : [];
  }
  for (let i = cronologia.length - 1; i >= 0; i--) {
    if (eEsito(cronologia[i])) return cronologia.slice(i);
  }
  return cronologia;
}
