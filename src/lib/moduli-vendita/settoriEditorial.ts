import { fotoSettore, type specialita, type Settore } from "./settori";
import type { TetEditorialContent, TetEditorialPair } from "./fullTettiFactory";
import type { RstComputoVoce } from "@/types/ristrutturazione";

const domandeDiSettore: Record<Settore["id"], TetEditorialPair> = {
  "costruzioni": ["Perché due edifici della stessa superficie possono avere costi diversi?",
    "Il numero di livelli, le aperture e le finiture cambiano le quantità da realizzare. Confronta le singole opere oltre al prezzo al metro quadrato."],
  "scavi": ["Il volume scavato coincide con quello da trasportare?",
    "Una parte del terreno potrebbe restare sul posto. Verifica quali quantità si riferiscono allo scavo e quali al carico e al trasporto."],
  "industria": ["La produzione può proseguire durante i lavori?",
    "Dipende dagli spazi condivisi con il cantiere. Indica i percorsi dei mezzi e gli orari dei reparti che devono rimanere operativi."],
  "metallo": ["Perché conta anche il luogo di montaggio?",
    "Le dimensioni dei passaggi e lo spazio di manovra incidono sul trasporto dei pezzi e sul numero di elementi da assemblare sul posto."],
  "legno": ["Quando serve scegliere la finitura?",
    "Il colore e l’aspetto del legno possono cambiare con il trattamento. Prima dell’ordine indica il campione scelto e le superfici che resteranno a vista."],
  "strade": ["Da cosa dipende la durata delle limitazioni al traffico?",
    "Se il tratto deve restare percorribile, può essere necessario dividere il lavoro in più fasi. Segnala gli accessi che devono rimanere liberi."],
  "risanamento": ["L’intervento comprende anche la finitura finale?",
    "Il trattamento della parte danneggiata e la finitura possono riguardare superfici diverse. Controlla se è prevista la ripresa locale o dell’intera parete."],
  "condomini": ["Quali informazioni servono ai residenti?",
    "Sono utili le zone interessate, gli orari e le eventuali limitazioni di accesso. Segnala per tempo esigenze particolari relative a ingressi e parcheggi."],
  "strutture": ["Come individuo le parti interessate?",
    "Confronta i riferimenti alle tavole di progetto con le posizioni indicate nelle voci. Elementi simili possono richiedere interventi diversi."],
  "ponteggi": ["Cosa succede se il cantiere dura più del previsto?",
    "Verifica il periodo compreso nel prezzo e il costo degli eventuali giorni aggiuntivi. Montaggio e smontaggio possono avere voci separate."],
  "antincendio": ["Come confronto due proposte per lo stesso edificio?",
    "Confronta il numero dei dispositivi, la loro posizione e le attività indicate per ciascuno. Una verifica e una sostituzione hanno costi distinti."],
  "ascensori": ["Perché il numero di fermate conta?",
    "Ogni piano può richiedere interventi diversi sugli accessi. Controlla quali porte, soglie e finiture di piano sono comprese."],
  "falegnameria": ["Quali dettagli conviene scegliere prima dell’ordine?",
    "Oltre alle misure esterne, considera lo spazio per aprire ante e cassetti. Maniglie, ripiani e accessori interni possono cambiare il prezzo."],
  "pulizie": ["A parità di superficie, cosa cambia il costo?",
    "Un locale libero e uno arredato richiedono tempi diversi. Segnala residui particolari, superfici delicate e punti difficili da raggiungere."],
  "studi": ["Quale versione degli elaborati riceverò?",
    "Se ti servono file modificabili oltre alle copie da consultare, indica formato e uso previsto. Chiarisci anche quante revisioni sono comprese."],
  "trasporti": ["Perché due consegne dello stesso materiale possono costare diversamente?",
    "Oltre alla distanza contano il numero di viaggi e le modalità di scarico. Se sul posto manca un mezzo per scaricare, segnalalo prima di fissare la consegna."],
  "subappalti": ["Chi mette a disposizione mezzi e materiali?",
    "Per ogni fase individua le forniture e le attrezzature a carico di ciascuna impresa. È utile chiarirlo anche per sollevamenti e movimentazioni interne."],
  "florovivaismo": ["Come confronto piante della stessa varietà?",
    "Altezza, sviluppo e dimensione del contenitore possono variare. Verifica la dimensione alla consegna e lo spazio che la pianta avrà a disposizione."],
  "verde-ciclico": ["Il numero dei passaggi è uguale tutto l’anno?",
    "La crescita varia con la stagione. Confronta il numero di interventi nel periodo e le operazioni previste per ciascuna area."],
  "noli": ["Quando inizia e quando termina il conteggio del noleggio?",
    "Controlla come si calcola il periodo tra consegna e restituzione. Verifica anche come vengono conteggiati trasporto, soste e ore aggiuntive."],
  "igiene": ["Come organizziamo l’accesso ai locali?",
    "Indica quando gli ambienti sono liberi e a che ora devono tornare disponibili. Le diverse aree possono richiedere appuntamenti separati."],
  "spurghi": ["Perché serve conoscere la distanza dal mezzo?",
    "La lunghezza del percorso e gli ostacoli tra la sosta e il punto di intervento incidono sulle attrezzature necessarie e sui tempi di lavoro."],
  "recupero": ["Come viene determinata la quantità ritirata?",
    "Controlla se la voce si riferisce al peso, al volume o al singolo ritiro. Se la quantità è stimata, chiarisci come verrà calcolato il totale finale."],
  "bonifiche": ["Quale parte dell’area è compresa nella proposta?",
    "Confronta la delimitazione riportata negli elaborati con le superfici indicate nelle voci. Eventuali zone ancora da esaminare vanno identificate a parte."],
  "terra": ["Tutto il materiale deve essere portato altrove?",
    "Il progetto può prevedere spostamenti interni e trasporti esterni. Distingui i volumi delle due attività per capire quanti viaggi sono previsti."],
  "stabili": ["Come si distinguono visite periodiche e chiamate extra?",
    "Nel programma cerca il numero di passaggi e gli spazi interessati. Per le richieste fuori calendario verifica se è indicata una tariffa separata."],
  "impianti-fabbrica": ["Quanto tempo va riservato al fermo della linea?",
    "La durata complessiva dei lavori può includere attività svolte a linea attiva. Chiedi quali fasi richiedono un arresto e quando è previsto il riavvio."],
  "urgenze": ["L’intervento iniziale risolve anche il problema definitivo?",
    "La prima uscita può riguardare solo la situazione immediata. Verifica se la proposta comprende ricambi, ripristini e un eventuale secondo intervento."],
  "rurale": ["Perché è importante scegliere il periodo di intervento?",
    "L’accesso ai terreni può cambiare durante l’anno. Indica le fasi delle colture e i passaggi che devono restare disponibili per i mezzi agricoli."],
  "memoriali": ["Quali dettagli posso confermare prima della realizzazione?",
    "Se sono previste iscrizioni, controlla nomi, date e disposizione del testo. Indica anche eventuali elementi esistenti che desideri mantenere."],
  "segnaletica": ["Come si contano gli interventi?",
    "Una stessa posizione può richiedere più elementi. Confronta i punti indicati in planimetria con le quantità di segnali, supporti e tracciature."],
  "urbano": ["Come si valuta lo spazio necessario?",
    "Oltre all’ingombro degli elementi, considera i percorsi di chi usa lo spazio. Indica gli accessi e i passaggi che devono rimanere disponibili."],
  "officina": ["Come evitiamo di usare una versione superata del disegno?",
    "Indica il codice e la revisione del disegno da utilizzare. Una modifica alle misure può incidere sia sui materiali sia sulle lavorazioni già previste."],
  "interni-legno": ["Che cosa può cambiare dopo il rilievo?",
    "Pareti fuori squadra, battiscopa e prese possono richiedere adattamenti. Controlla quali tagli e raccordi sono compresi nella posa."],
  "tecnici": ["Che cosa devo indicare per ricevere un elaborato adatto?",
    "Spiega a chi è destinato il documento e per quale uso. Specifica anche se servono allegati, copie firmate o file in un formato particolare."],
};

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
  const domande: Record<string, string> = {
    costruzioni: "Quali opere e finiture sono incluse nel prezzo di costruzione?",
    scavi: "Quanto materiale va rimosso e dove va portato?",
    industria: "Quali reparti possono restare in attività durante i lavori?",
    metallo: "Quali misure e finiture servono per la produzione?",
    legno: "Quali elementi arrivano pronti e quali si montano sul posto?",
    strade: "Quali tratti richiedono lavori e come cambia la viabilità?",
    risanamento: "Quali zone presentano danni e quali finiture vanno ripristinate?",
    condomini: "Quali parti comuni sono interessate e quando saranno accessibili?",
    strutture: "Su quali elementi è previsto l’intervento indicato nel progetto?",
    ponteggi: "Quanto spazio occorre e per quanto tempo?",
    antincendio: "Quali dispositivi e quali attività comprende il preventivo?",
    ascensori: "Quali piani deve servire l’impianto e quanto spazio è disponibile?",
    falegnameria: "Quali misure, materiali e finiture vuoi confermare?",
    pulizie: "Quali superfici vanno trattate e quali richiedono attenzioni particolari?",
    studi: "Quali elaborati ti servono e per quale scadenza?",
    trasporti: "Cosa va trasportato e come si accede al punto di scarico?",
    subappalti: "Quali attività spettano a ciascuna impresa?",
    florovivaismo: "Quali piante si adattano allo spazio e alle cure disponibili?",
    "verde-ciclico": "Quali aree richiedono interventi regolari e con quale frequenza?",
    noli: "Per quanto tempo ti serve il mezzo e con quali accessori?",
    igiene: "Quali locali vanno trattati e quando sono disponibili?",
    spurghi: "Dove può sostare il mezzo e quanto dista il punto di accesso?",
    recupero: "Che cosa va ritirato e come si calcola la quantità?",
    bonifiche: "Quali aree sono interessate e quali dati sono già disponibili?",
    terra: "Quali volumi vanno movimentati e quali quote vanno raggiunte?",
    stabili: "Quali spazi rientrano nel servizio e quante visite sono previste?",
    "impianti-fabbrica": "Quando si può fermare la linea e per quanto tempo?",
    urgenze: "Che cosa richiede un intervento immediato e cosa può aspettare?",
    rurale: "Quali aree sono accessibili ai mezzi e in quale periodo?",
    memoriali: "Quali misure, materiali e dettagli vuoi confermare?",
    segnaletica: "In quali punti occorre intervenire e con quali vincoli di traffico?",
    urbano: "Chi userà lo spazio e quali ingombri vanno rispettati?",
    officina: "Quali dimensioni e finiture indicano i disegni di produzione?",
    "interni-legno": "Quali ingombri e aperture occorre verificare prima della posa?",
    tecnici: "A cosa servirà la relazione e quali verifiche occorrono?",
  };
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
    subtitle: domande[a.id] ?? a.summary,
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
      ["Da verificare", a.survey + "."],
      ["Prima di confermare", detail],
    ],
    solution: [
      ["Attività prevista", s.title + ". Per quantità e importi consulta le singole voci."],
      ["Verifica finale", a.end + "."],
    ],
    usp: checks,
    schedule,
    journey: [
      ["Preparazione", a.start + "."],
      ["Programmazione", "Indica eventuali scadenze o orari da rispettare."],
      ["Esecuzione", s.title + " secondo le voci approvate."],
      ["Chiusura", a.end + "."],
    ],
    guarantees: [
      ["Offerta", "Conserva la proposta approvata e le successive modifiche."],
      ["Condizioni", "Consulta le condizioni specifiche dell’offerta."],
      ["Segnalazioni", "Indica il numero del preventivo e la voce interessata."],
    ],
    faq: [
      ["Come controllo l’importo di una voce?", s.unit === "corpo"
        ? "Il prezzo a corpo riguarda l’insieme delle attività descritte nella voce."
        : "Moltiplica la quantità in " + unit + " per il prezzo unitario. Per confrontare due proposte, verifica che usino la stessa unità di misura."],
      ["Quando conviene chiedere un nuovo prezzo?", detail + " Se cambiano le condizioni indicate, chiedi una nuova stima prima di confermare la voce."],
      ["Quali costi vanno verificati a parte?", limit + " Se ti servono, verifica dove sono indicati e quale importo è previsto."],
      ["Come posso chiedere una modifica?", "Indica il numero della voce e cosa vuoi cambiare. Chiedi come variano prezzo e tempi."],
      ["Come concordiamo la data?", "Segnalaci le tue disponibilità. Prima di fissare la data occorre verificare accessi e tempi di esecuzione."],
      domandeDiSettore[a.id],
    ],
    blocks: {
      comeFunziona: {
        title: "Come si calcola *il prezzo*",
        intro: approccio + " Le voci qui sotto spiegano quali dati servono per stimare il lavoro e come leggere le quantità nel preventivo.",
        photo: metodo,
        items: [
          ["Voce principale", s.title + "."],
          ["Cosa incide sul costo", detail],
          [
            "Unità di riferimento",
            s.unit === "corpo" ? "Prezzo a corpo per le attività indicate." : s.unit === "cad" ? "Il prezzo unitario si riferisce a un singolo elemento." : "La quantità è espressa in " + unit + ".",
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
          ["Esclusioni salvo diverso accordo", limit],
          [
            "Lavori extra",
            "Se vuoi cambiare una voce, chiedi prima il nuovo importo.",
          ],
        ],
      },
      protezione: {
        title: "Organizzazione e *accessi*",
        intro:
          "Prima di fissare la data, verifica questi punti. " +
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
        intro: "Conserva i riferimenti dell’offerta e gli allegati previsti per il tuo intervento.",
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
          "Se desideri un resoconto fotografico, concorda prima le fasi da documentare.",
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
