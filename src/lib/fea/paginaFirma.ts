/** Regole della pagina in cui firma il cliente: colori del marchio, scadenza detta a parole, errori del link. */

/** Un colore del marchio vale solo se è un esadecimale pieno: finisce in uno stile in linea. */
export const coloreValido = (c?: string | null) => (c && /^#[0-9a-f]{6}$/i.test(c.trim()) ? c.trim() : null);

/** Bianco o quasi nero sopra il colore del marchio, a seconda di quanto è chiaro. */
export function inchiostroSu(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 160 ? "#0f172a" : "#ffffff";
}

/** Giorni di calendario da oggi alla data: 0 = oggi, 1 = domani. Contare le ore direbbe «domani» per stasera. */
export function giorniAllaScadenza(iso: string | null | undefined, adesso = new Date()): number | null {
  if (!iso) return null;
  const fine = new Date(iso);
  if (Number.isNaN(fine.getTime())) return null;
  const giorno = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((giorno(fine) - giorno(adesso)) / 86_400_000);
}

export function quantoManca(giorni: number | null): string | null {
  if (giorni === null || giorni < 0) return null;
  return giorni === 0 ? "scade oggi" : giorni === 1 ? "scade domani" : `mancano ${giorni} giorni`;
}

export interface EsitoLink { tipo: "scaduto" | "rifiutato" | "non_trovato" | "altro"; titolo: string; testo: string; riprova: boolean }

/** Dal messaggio del server a una frase per chi firma: cos'è successo e cosa fare adesso. */
export function esitoLink(messaggio: string): EsitoLink {
  if (/non trovato|non valido$/i.test(messaggio)) return {
    tipo: "non_trovato", titolo: "Link non trovato", riprova: false,
    testo: "Controlla di aver aperto il link completo, così come l'hai ricevuto. Se non funziona, chiedi all'azienda di mandartelo di nuovo.",
  };
  if (/rifiutat/i.test(messaggio)) return {
    tipo: "rifiutato", titolo: "Documento rifiutato", riprova: false,
    testo: "Hai già rifiutato questo documento, quindi non si può più firmare. Se hai cambiato idea, chiedi all'azienda di mandartene uno nuovo.",
  };
  if (/scadut|annullat/i.test(messaggio)) return {
    tipo: "scaduto", titolo: /annullat/i.test(messaggio) ? "Link non più attivo" : "Il link è scaduto", riprova: false,
    testo: "Non hai sbagliato niente: il tempo per firmare è finito o l'azienda ha ritirato il documento. Chiedi all'azienda di mandarti un link nuovo.",
  };
  return {
    tipo: "altro", titolo: "Non riesco ad aprire il documento", riprova: true,
    testo: messaggio && !/errore interno/i.test(messaggio) ? messaggio : "Controlla la connessione e riprova tra qualche istante.",
  };
}

/** Il codice sbagliato, con quanti tentativi restano e cosa fare quando sono finiti. */
export function messaggioCodice(messaggio: string, rimanenti?: number | null): string {
  if (!/non corretto/i.test(messaggio)) return messaggio;
  if (rimanenti === 0) return "Il codice non è corretto e i tentativi sono finiti. Richiedi un nuovo codice qui sotto.";
  const resto = typeof rimanenti === "number" ? (rimanenti === 1 ? " Hai ancora un tentativo." : ` Hai ancora ${rimanenti} tentativi.`) : "";
  return `Il codice non è corretto. Controlla l'ultimo che hai ricevuto.${resto}`;
}
