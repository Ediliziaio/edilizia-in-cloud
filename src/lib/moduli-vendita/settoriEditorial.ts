import { fotoSettore, type specialita, type Settore } from "./settori";
import type { TetEditorialContent, TetEditorialPair } from "./fullTettiFactory";
import type { RstComputoVoce } from "@/types/ristrutturazione";

const common = (id: string) => "/pdf-stock/comune/" + id + ".jpg";

// Indicazioni di settore. I dati della singola lavorazione arrivano dal catalogo.
const indicazioni = {
  costruzioni: [
    "Coordiniamo le fasi di cantiere con gli elaborati di progetto e le consegne dei materiali.",
    "Planimetria e verbali di avanzamento",
  ],
  scavi: [
    "Definiamo le quote di partenza e di arrivo e concordiamo la destinazione del materiale scavato.",
    "Sezioni di scavo e registro dei volumi",
  ],
  industria: [
    "Pianifichiamo le lavorazioni in funzione dei transiti dei mezzi e delle attività produttive.",
    "Layout delle aree e programma delle fermate",
  ],
  metallo: [
    "Confrontiamo i disegni di officina con gli ingombri reali prima di avviare taglio e assemblaggio.",
    "Disegni esecutivi e schede delle finiture",
  ],
  legno: [
    "Rileviamo gli appoggi e definiamo le connessioni e la protezione del legno in funzione dell’esposizione.",
    "Distinta dei componenti e dettagli dei nodi",
  ],
  strade: [
    "Organizziamo il lavoro per tratti, in base alle condizioni del fondo e alle esigenze di viabilità.",
    "Planimetria dei tratti e misure delle superfici",
  ],
  risanamento: [
    "Partiamo dai segni di degrado per individuare le zone da trattare e i raccordi da ripristinare.",
    "Mappa delle zone interessate e schede dei prodotti",
  ],
  condomini: [
    "Concordiamo con l’amministratore come mantenere accessibili le parti comuni durante il lavoro.",
    "Avvisi ai residenti e verbale di riconsegna",
  ],
  strutture: [
    "Verifichiamo con il progettista i punti di intervento e la sequenza prevista dagli elaborati strutturali.",
    "Tavole dei particolari e registri dei controlli",
  ],
  ponteggi: [
    "Rileviamo ingombri, accessi e interferenze lungo il fronte di lavoro prima di programmare il montaggio.",
    "Disegno del ponteggio e registro delle verifiche",
  ],
  antincendio: [
    "Identifichiamo le zone e i presidi interessati e programmiamo le prove con il responsabile della struttura.",
    "Elenco dei presidi e rapporti di prova",
  ],
  ascensori: [
    "Concordiamo le finestre di fermo e le verifiche di funzionamento necessarie per il rientro in servizio.",
    "Scheda impianto e rapporto di intervento",
  ],
  falegnameria: [
    "Rileviamo misure e fuori squadra e concordiamo essenze, ferramenta e campione di finitura.",
    "Disegno quotato e distinta della ferramenta",
  ],
  pulizie: [
    "Distinguiamo le superfici per materiale e grado di sporco per scegliere trattamenti e frequenze.",
    "Piano delle aree e schede dei trattamenti",
  ],
  studi: [
    "Organizziamo i dati disponibili per definire il livello di dettaglio e i formati di consegna degli elaborati.",
    "Indice elaborati e registro delle revisioni",
  ],
  trasporti: [
    "Verifichiamo il percorso dal ritiro allo scarico e scegliamo il mezzo in base al peso e all’ingombro della merce.",
    "Distinta dei colli e prova di consegna",
  ],
  subappalti: [
    "Concordiamo con la direzione di cantiere chi fornisce i materiali, chi misura le opere e chi approva le quantità.",
    "Libretto delle misure e prospetto dei SAL passivi",
  ],
  florovivaismo: [
    "Scegliamo specie e densità in base alla luce, al terreno e alla disponibilità d’acqua. Concordiamo colori e periodi di fioritura.",
    "Elenco delle varietà e indicazioni per le prime cure",
  ],
  "verde-ciclico": [
    "Adattiamo il calendario dei passaggi alla stagione e alla crescita delle piante nelle diverse zone.",
    "Calendario degli interventi e registro dei passaggi",
  ],
  noli: [
    "Definiamo la durata di utilizzo e concordiamo consegna, accessori e condizioni di restituzione del mezzo.",
    "Verbali di consegna e rientro con lettura del contaore",
  ],
  igiene: [
    "Valutiamo i punti critici e concordiamo tempi di trattamento e modalità di riapertura delle aree.",
    "Mappa delle postazioni e rapporto di trattamento",
  ],
  spurghi: [
    "Individuiamo i punti di ispezione e la distanza dal mezzo per organizzare l’accesso alla rete.",
    "Rapporto di servizio e rilievi della rete",
  ],
  recupero: [
    "Separiamo i materiali per tipologia e definiamo i punti di raccolta e la destinazione dei carichi.",
    "Riepilogo delle pesate e documenti di trasporto",
  ],
  bonifiche: [
    "Delimitiamo le aree interessate sulla base degli accertamenti disponibili e definiamo i controlli previsti.",
    "Planimetria e rapporti di campionamento",
  ],
  terra: [
    "Confrontiamo i livelli iniziali con quelli di progetto per pianificare gli spostamenti di materiale.",
    "Rilievi delle quote e bilancio dei volumi",
  ],
  stabili: [
    "Concordiamo con il gestore le priorità e le finestre di accesso per limitare i disagi agli occupanti.",
    "Registro delle richieste e rapporti di servizio",
  ],
  "impianti-fabbrica": [
    "Definiamo con la produzione le utenze coinvolte e le finestre disponibili per fermate e prove.",
    "Schemi aggiornati e risultati delle prove",
  ],
  urgenze: [
    "Distinguiamo la prima messa in sicurezza dagli interventi di ripristino da concordare dopo il sopralluogo.",
    "Rapporto di uscita e descrizione delle attività residue",
  ],
  rurale: [
    "Organizziamo gli accessi dei mezzi in funzione delle colture e delle attività dell’azienda agricola.",
    "Mappa degli appezzamenti e registro dei passaggi",
  ],
  memoriali: [
    "Concordiamo materiali, finiture e dettagli con la famiglia prima di procedere con la lavorazione.",
    "Bozza per approvazione e schede dei materiali",
  ],
  segnaletica: [
    "Verifichiamo sul posto posizione, visibilità e ingombri dei segnali prima della posa.",
    "Planimetria dei segnali e riepilogo delle quantità",
  ],
  urbano: [
    "Definiamo la posizione degli elementi in funzione dei percorsi pedonali e degli spazi di transito.",
    "Schema di posa e schede degli elementi",
  ],
  officina: [
    "Controlliamo le condizioni dei componenti e concordiamo gli eventuali ricambi prima del rimontaggio.",
    "Distinta dei ricambi e risultati delle prove",
  ],
  "interni-legno": [
    "Verifichiamo misure, aperture e raccordi con gli impianti prima di approvare il disegno su misura.",
    "Disegni degli interni e campioni di finitura",
  ],
  tecnici: [
    "Concordiamo il metodo di rilievo e il grado di precisione richiesto in base all’uso dei dati.",
    "Relazione tecnica ed elenco dei file di consegna",
  ],
} satisfies Record<Settore["id"], [string, string]>;
type Model = (typeof specialita)[number];
type Row = [string, string, RstComputoVoce["unita_misura"], number, number];

/** Illustrative quantities are confined to the preview. */
export function esempioSettore(s: Model): Row[] {
  const scale = s.price * s.quantity;
  return [
    ["Avvio", s.area.start, "corpo", 1, Math.max(30, Math.round(scale * 0.03))],
    ["Intervento", s.title + " · " + s.focus, s.unit, s.quantity, s.price],
    [
      "Verifiche",
      s.area.end,
      "corpo",
      1,
      Math.max(25, Math.round(scale * 0.012)),
    ],
    [
      "Consegna",
      "Riepilogo delle attività e delle quantità effettive",
      "corpo",
      1,
      35,
    ],
  ];
}

export function contenutoSettore(s: Model): TetEditorialContent {
  const a = s.area;
  const [approccio, allegati] = indicazioni[a.id];
  const fase = (nome: string) =>
    "/pdf-stock/fasi/" + a.id + "-" + nome + ".jpg";
  const metodo =
    s.cover === fotoSettore(a.id)
      ? common("tavola-controlli")
      : fotoSettore(a.id);
  const protection = fase("luogo"),
    scope = fase("strumenti"),
    control = fase("verifica"),
    record = fase("diario");
  const documents = common("consegna-documenti"),
    closing = common("giro-consegna");
  const detail = s.focus + ".";
  const checks: TetEditorialPair[] = [
    ["Prima di iniziare", a.survey + "."],
    ["Punto di controllo", detail],
    ["Alla consegna", a.end + "."],
  ];
  const limit = a.extra + ".";
  const schedule: TetEditorialPair[] = [
    ["Avvio", a.start + "."],
    ["Conferma delle scelte", detail],
    ["Esecuzione", s.title + " secondo le voci approvate."],
    ["Chiusura", a.end + "."],
  ];
  const unit = {
    mq: "metri quadrati",
    mc: "metri cubi",
    ml: "metri lineari",
    cad: "unità",
    kg: "chilogrammi",
    corpo: "importo a corpo",
    h: "ore",
  }[s.unit];
  return {
    title: s.title,
    eyebrow: a.title,
    subtitle: a.summary,
    cover: s.cover,
    closingPhoto: closing,
    images: [
      metodo,
      protection,
      control,
      documents,
      record,
      scope,
      closing,
    ].map((url, i) => ({
      url,
      name: [
        "Metodo",
        "Organizzazione",
        "Controlli",
        "Documenti",
        "Fasi",
        "Ambito",
        "Consegna",
      ][i],
    })),
    needs: [
      ["Dati di partenza", a.survey + "."],
      ["Scelte da confermare", detail],
    ],
    solution: [
      ["Intervento", s.title + " nelle quantità riportate nel piano."],
      ["Riscontro finale", a.end + "."],
    ],
    usp: checks,
    schedule,
    journey: [
      [
        "Raccolta dei dati",
        "Individuiamo insieme priorità, referenti e vincoli di calendario.",
      ],
      ["Proposta", s.title + ". " + detail],
      [
        "Programmazione",
        "Confermiamo la sequenza e le date dopo avere verificato le disponibilità.",
      ],
      [
        "Consegna",
        "Riesaminiamo il risultato con il referente e annotiamo eventuali punti aperti.",
      ],
    ],
    guarantees: [
      ["Ambito", "Conserva la proposta approvata con le varianti concordate."],
      [
        "Documenti",
        "Le condizioni specifiche sono riportate negli allegati applicabili.",
      ],
      [
        "Assistenza",
        "Per una segnalazione indica il riferimento della proposta e la voce interessata.",
      ],
    ],
    faq: [
      ["Quali dati servono per partire?", a.survey + "."],
      [
        "Quale scelta incide sul preventivo?",
        detail + " Una modifica può cambiare quantità e importi.",
      ],
      [
        "Come si legge il prezzo?",
        "Il criterio indicato per la voce principale è " +
          unit +
          ". Il dettaglio economico indica il criterio per ciascuna voce.",
      ],
      [
        "Cosa va richiesto a parte?",
        limit + " Verifica se è presente una voce dedicata.",
      ],
      [
        "Come si approva una modifica?",
        "Prima di procedere riepiloghiamo la differenza di costo e gli effetti sul calendario.",
      ],
      [
        "Qual è l’ultimo passaggio?",
        a.end + ". Segnaliamo insieme eventuali attività residue.",
      ],
    ],
    blocks: {
      comeFunziona: {
        title: "Come si definisce *l’intervento*",
        intro: approccio,
        photo: metodo,
        items: [
          ["Oggetto", s.title + "."],
          ["Parametro da verificare", detail],
          [
            "Unità di riferimento",
            unit.charAt(0).toUpperCase() + unit.slice(1) + ".",
          ],
        ],
      },
      compreso: {
        title: "Cosa è *compreso*",
        intro:
          "Il prezzo copre le voci e le quantità riportate nel piano economico.",
        photo: scope,
        items: [
          ["Attività principale", s.title + "."],
          ["Dettaglio", detail],
        ],
        excluded: [
          ["Da quotare separatamente", limit],
          [
            "Varianti",
            "Le richieste successive alla conferma richiedono un aggiornamento della proposta.",
          ],
        ],
      },
      protezione: {
        title: "Organizzazione e *accessi*",
        intro:
          "Per organizzare il lavoro verifichiamo i seguenti aspetti. " +
          a.survey +
          ".",
        photo: protection,
        items: [
          ["Referente", "Chi coordina accessi e approvazioni?"],
          ["Disponibilità", "Quali date e orari dobbiamo rispettare?"],
          ["Preparazione", a.start + "."],
        ],
      },
      controlli: {
        title: "Punti di *controllo*",
        intro:
          "Confrontiamo quanto concordato con le attività effettivamente svolte.",
        photo: control,
        items: checks,
      },
      documenti: {
        title: "Documenti e *consegna*",
        intro: "Il piano indica quali elaborati sono previsti nell’incarico.",
        photo: documents,
        items: [
          ["Riferimenti", "Proposta approvata e successive revisioni."],
          ["Allegati se previsti", allegati + "."],
          ["Chiusura", a.end + "."],
        ],
      },
      diario: {
        title: "Le fasi in *immagini*",
        intro:
          "Le immagini di esempio sono illustrative. Il resoconto fotografico è disponibile se previsto dall’incarico.",
        photo: record,
        items: [
          ["Inizio", a.start + "."],
          ["Avanzamento", s.title + ". " + detail],
          ["Esito", a.end + "."],
        ],
      },
    },
  };
}
