/**
 * Chi è il titolare del software, del sito e del servizio. Fonte unica.
 *
 * Al 08/12/2026 non esiste nessuna società: il titolare è una persona fisica,
 * con partita IVA in regime forfettario. Ogni pagina legale, piè di pagina,
 * PDF generato e dato strutturato legge da qui — quando la società sarà
 * costituita si cambia questo file e basta, non quarantuno.
 *
 * I file che non possono importare da qui (index.html, public/llms.txt,
 * functions/_middleware.js, scripts/privacy-pdf.py, i .mjs delle funzioni
 * server) ripetono gli stessi valori a mano: cambiando questo file vanno
 * aggiornati anche quelli.
 *
 * Nome: nei testi che fanno fede (licenza, privacy, DPA, Termini, fatture) si
 * usa il nome legale completo, quello con cui emette fattura. Nei testi
 * divulgativi (piè di pagina, pagina autore, blog) la forma breve. È la stessa
 * persona: la prima è come sta sui documenti, la seconda è come si firma.
 */

export const TITOLARE = {
  /** Nome legale completo: documenti, fatture, atti. */
  nomeLegale: "Andriciuc Florin Ovidiu",
  /** Forma breve, per i testi divulgativi. */
  nomeBreve: "Florin Andriciuc",

  partitaIva: "02010390439",
  codiceFiscale: "NDRFRN97D10Z129M",

  /** Residenza fiscale, quella che compare sulle fatture emesse. */
  sedeFiscale: {
    via: "Via Nicola Franceschini 12",
    cap: "62025",
    comune: "Pioraco",
    provincia: "MC",
  },
  /** Sede operativa. */
  sedeOperativa: {
    via: "Via 1° Maggio 7F",
    cap: "[DA COMPILARE: CAP di San Donato Milanese]",
    comune: "San Donato Milanese",
    provincia: "MI",
  },
  /**
   * L'indirizzo che compare in pubblico (titolare del trattamento, piè di
   * pagina, dati strutturati). Va scelto: la residenza fiscale è un domicilio
   * privato, e pubblicarla su un sito indicizzato è una decisione, non un
   * dettaglio.
   */
  indirizzoPubblico: "[DA COMPILARE: quale fra sede fiscale e sede operativa]",

  pec: "[DA COMPILARE: PEC]",
  email: "[DA COMPILARE: email di contatto pubblica]",
  telefono: "[DA COMPILARE: telefono pubblico]",
  codiceDestinatarioSdi: "[DA COMPILARE: codice destinatario SDI]",

  /** Nome commerciale del servizio. */
  nomeCommerciale: "Edilizia in Cloud",

  annoCopyright: 2026,
} as const;

/** Riga di copyright già composta, per piè di pagina e PDF. */
export const RIGA_COPYRIGHT =
  `© ${TITOLARE.annoCopyright} ${TITOLARE.nomeLegale} — Tutti i diritti riservati. P.IVA ${TITOLARE.partitaIva}`;

/** Indirizzo pubblico su una riga, per i testi che lo vogliono disteso. */
export const INDIRIZZO_PUBBLICO_ESTESO = TITOLARE.indirizzoPubblico;
