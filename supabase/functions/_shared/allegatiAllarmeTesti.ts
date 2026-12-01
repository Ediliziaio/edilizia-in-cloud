/**
 * I testi dell'allarme «un documento è partito senza allegato» (30/11/2026).
 *
 * Modulo puro, come gli altri testi degli allarmi: nessun import, così lo provano i
 * test e lo usa la edge senza differenze. Il motivo sta nell'oggetto, perché è lì che
 * il titolare decide se aprire l'email: «documento senza allegato» si capisce dal
 * telefono, «avviso di sistema» no.
 */

export interface RigaAllegatiMancanti {
  /** Il tipo di email, come lo registra `email_delivery_log.template_type`. */
  template: string;
  /** Come si chiama per chi legge: «Documento fiscale creato in Edilizia in Cloud». */
  descrizione: string;
  invii: number;
  ultimo: string | null;
  /** L'oggetto di uno degli invii, per riconoscerlo: «Fattura N° 1/242». */
  esempio: string | null;
}

export interface EsitoControlloAllegati {
  azione: "niente" | "avvisa" | "aspetta" | "risolto";
  invii?: number;
  allarme?: string | null;
  avviso_numero?: number;
  aperto_il?: string | null;
  dettagli?: RigaAllegatiMancanti[];
}

export interface AvvisoAllegati {
  oggetto: string;
  sommario: string;
  dettagli: Array<[string, string]>;
}

export function motivoErrore(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const quando = (iso: string | null | undefined): string => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
};

const invii = (n: number): string => (n === 1 ? "1 invio" : `${n} invii`);

/**
 * L'avviso. Dice quanti documenti sono usciti senza allegato, di che tipo, e quando è
 * uscito l'ultimo: con quei tre dati si capisce subito se è un caso isolato o se una
 * funzione ha smesso di allegare.
 */
export function componiAvvisoAllegati(
  righe: RigaAllegatiMancanti[],
  opzioni: { avvisoNumero?: number } = {},
): AvvisoAllegati {
  const totale = righe.reduce((n, r) => n + (Number(r.invii) || 0), 0);
  const ripetuto = (opzioni.avvisoNumero ?? 1) > 1;
  const oggetto = `${ripetuto ? "ANCORA — " : "URGENTE — "}${
    totale === 1 ? "un documento è partito" : `${totale} documenti sono partiti`
  } al cliente senza allegato`;

  const sommario = totale === 1
    ? "Un documento è stato spedito a un cliente senza il file in allegato: chi l'ha ricevuto ha solo il testo dell'email."
    : `${totale} documenti sono stati spediti ai clienti senza il file in allegato: chi li ha ricevuti ha solo il testo dell'email.`;

  const dettagli: Array<[string, string]> = righe.map((r) => [
    r.descrizione || r.template,
    `${invii(Number(r.invii) || 0)}${r.esempio ? ` · ultimo: «${r.esempio}»` : ""} · ${quando(r.ultimo)}`,
  ]);
  dettagli.push([
    "Cosa guardare",
    "La funzione che manda quel documento deve passare `attachments` a sendEmailUnified. "
    + "Se invece quel tipo di email non deve allegare niente, va scritto in ops_email_allegato_atteso col motivo.",
  ]);
  return { oggetto, sommario, dettagli };
}

/** Quando per una finestra intera non escono più invii scoperti: si dice che è risolto. */
export function componiRipristinoAllegati(esito: EsitoControlloAllegati): AvvisoAllegati {
  return {
    oggetto: "Risolto — i documenti tornano a partire con l'allegato",
    sommario: "Nell'ultima finestra di controllo nessun documento è uscito senza allegato.",
    dettagli: [
      ["Allarme aperto il", quando(esito.aperto_il)],
      ["Ultimo conteggio", invii(Number((esito.dettagli ?? []).reduce((n, r) => n + (Number(r.invii) || 0), 0)))],
    ],
  };
}
