/**
 * Prima nota paghe: ogni blocco o rifiuto del server diventa una frase comprensibile con il passo che
 * lo risolve. Il testo del server resta la fonte (anteprima, prova e conferma rispondono con le stesse
 * parole): qui si riconosce dall'inizio, così un dettaglio aggiunto in coda non rompe l'abbinamento.
 *
 * Le frasi sono chiavi del dizionario delle otto lingue: il componente le passa a `t()`.
 */
export type PassoPrimaNota = "PDF" | "Voci" | "Conti" | "Mastrini" | "Conferma";

export type BloccoSpiegato = {
  /** Frase italiana, chiave di traduzione. */
  messaggio: string;
  /** Valori per i segnaposto della frase, se ce ne sono. */
  valori?: Record<string, string>;
  /** Etichetta del pulsante che porta dove si risolve. */
  azione?: string;
  passo?: PassoPrimaNota;
  /** Il testo originale del server, per chi deve segnalarlo. */
  originale: string;
};

type Regola = {
  inizio: string;
  messaggio: string;
  azione?: string;
  passo?: PassoPrimaNota;
  /** Il resto del testo dopo `inizio` finisce nel segnaposto {voce}. */
  coda?: boolean;
};

export const REGOLE_BLOCCHI: Regola[] = [
  {
    inizio: "Netti dei cedolini diversi dal prospetto",
    messaggio:
      "Il netto del PDF non coincide con i cedolini del mese: mancano buste o un netto è diverso.",
    azione: "Controlla le voci e i netti",
    passo: "Voci",
  },
  {
    inizio: "Crediti F24 già movimentati in Avere su 13.12",
    messaggio:
      "La registrazione del pagamento F24 ha già messo i crediti in Avere su 13.12: registrandoli di nuovo si conterebbero due volte.",
    azione: "Apri la rettifica guidata dell’F24",
    passo: "Voci",
  },
  {
    inizio: "Debito collaboratori non spiegato da CXX",
    messaggio:
      "Il debito verso i collaboratori non torna con il CXX dell’F24, la quota INAIL e l’arrotondamento.",
    azione: "Controlla l’F24 scelto",
    passo: "Voci",
  },
  {
    inizio: "F24 assente o non riconciliato",
    messaggio:
      "Manca l’F24 del mese, oppure non quadra con il prospetto. Sceglilo al passo 1.",
    azione: "Scegli l’F24",
    passo: "PDF",
  },
  {
    inizio: "F24 diverso dal prospetto: ",
    messaggio:
      "Nell’F24 questi tributi del personale hanno un importo diverso dal prospetto: {voce}. Se ci sono più F24 scegli quello delle paghe, altrimenti chiedi al consulente.",
    azione: "Controlla l’F24 scelto",
    passo: "Voci",
    coda: true,
  },
  {
    inizio: "Segno del tributo non previsto: ",
    messaggio:
      "Il prospetto ha un tributo con il segno sbagliato, o un credito che non si riconosce: {voce}.",
    azione: "Ricarica il prospetto",
    passo: "PDF",
    coda: true,
  },
  {
    inizio: "Conto mancante o incompatibile per ",
    messaggio:
      "Manca il conto per «{voce}», oppure il conto scelto ha una natura diversa (costo, debito, credito).",
    azione: "Associa i conti",
    passo: "Conti",
    coda: true,
  },
  {
    inizio: "Controlla la classificazione B7",
    messaggio:
      "Il compenso dell’amministratore va su un conto con voce di bilancio B.7.",
    azione: "Associa i conti",
    passo: "Conti",
  },
  {
    inizio: "Completa le verifiche di competenza",
    messaggio:
      "Indica chi registra TFR e INAIL e la qualifica del compenso, coerenti con il PDF.",
    azione: "Vai alla conferma",
    passo: "Conferma",
  },
  {
    inizio: "Completa le verifiche e indica il riferimento",
    messaggio:
      "Completa i controlli e scrivi data e riferimento della verifica del consulente.",
    azione: "Vai alla conferma",
    passo: "Conferma",
  },
  {
    inizio: "Documenta le verifiche",
    messaggio:
      "Conferma di aver verificato con il consulente e scrivi il motivo delle differenze.",
    azione: "Vai alla conferma",
    passo: "Conferma",
  },
  {
    inizio: "Conferma la sostituzione",
    messaggio:
      "C’è già una scrittura del mese: autorizza lo storno prima di sostituirla.",
    azione: "Vai alla conferma",
    passo: "Conferma",
  },
  {
    inizio: "Il mese è cambiato",
    messaggio:
      "Il mese è stato modificato da un’altra scheda o da un’altra persona. Ricarica la pagina e ricontrolla prima di registrare.",
  },
  {
    inizio: "Periodo chiuso",
    messaggio:
      "Il periodo contabile del mese è chiuso: per registrare va riaperto in Contabilità.",
  },
  {
    inizio: "Documento già usato",
    messaggio: "Questo file è già registrato in un altro mese.",
    azione: "Carica il PDF giusto",
    passo: "PDF",
  },
  {
    inizio: "Prima nota già registrata nel periodo",
    messaggio:
      "La prima nota di questo periodo è già registrata con un’altra fonte. Controlla la decorrenza in Impostazioni.",
  },
  {
    inizio: "Registrazione protetta",
    messaggio:
      "La scrittura precedente è stata modificata dopo la registrazione: controllala prima di sostituirla.",
  },
  {
    inizio: "Controlla fonte, documento e mese",
    messaggio:
      "Il file non è di questo mese, oppure la fonte del mese non è «Prima nota del consulente».",
    azione: "Carica il PDF giusto",
    passo: "PDF",
  },
  {
    inizio: "Allega il PDF originale",
    messaggio: "Serve il file originale: caricalo di nuovo prima di registrare.",
    azione: "Carica il PDF",
    passo: "PDF",
  },
  {
    inizio: "Originale PDF non valido",
    messaggio:
      "Il file caricato non è quello letto all’inizio. Caricalo di nuovo.",
    azione: "Carica il file",
    passo: "PDF",
  },
  {
    inizio: "Dettaglio contributivo incoerente",
    messaggio:
      "I contributi del prospetto non tornano fra loro (DM10, collaboratori, Cassa Edile o ritenute). Se hai compilato il modello, controlla le righe segnalate.",
    azione: "Ricarica il prospetto",
    passo: "PDF",
  },
  {
    inizio: "Scrittura non quadrata",
    messaggio: "Le voci del prospetto non danno Dare uguale ad Avere.",
    azione: "Ricarica il prospetto",
    passo: "PDF",
  },
];

/** Spiega un blocco dell'anteprima o un errore della conferma; più blocchi uniti da « · » si separano. */
export function spiegaBlocchi(testo: string | null | undefined): BloccoSpiegato[] {
  if (!testo) return [];
  // La conferma unisce i blocchi dell'anteprima con « · »: ognuno ha la sua spiegazione.
  const parti = testo.includes(" · ") && REGOLE_BLOCCHI.some((r) => testo.startsWith(r.inizio))
    ? testo.split(" · ")
    : [testo];
  return parti.map((parte) => {
    const regola = REGOLE_BLOCCHI.find((r) => parte.startsWith(r.inizio));
    if (!regola) return { messaggio: parte, originale: parte };
    return {
      messaggio: regola.messaggio,
      valori: regola.coda ? { voce: parte.slice(regola.inizio.length).trim() } : undefined,
      azione: regola.azione,
      passo: regola.passo,
      originale: parte,
    };
  });
}
